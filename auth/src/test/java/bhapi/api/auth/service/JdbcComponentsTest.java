package bhapi.api.auth.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.ArgumentMatchers.startsWith;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.sql.ResultSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.slf4j.MDC;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

import bhapi.api.auth.config.RequestLoggingFilter;
import bhapi.api.auth.model.AppUser;
import bhapi.api.auth.security.FieldCrypto;
import bhapi.api.auth.security.TestCrypto;

/** Komponen yang menulis/membaca lewat JdbcTemplate: audit, outbox registrasi, direktori cabang. */
class JdbcComponentsTest {

    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);

    @AfterEach
    void clearMdc() {
        MDC.clear();
    }

    // ---- UserAuditLog ---------------------------------------------------------------

    @Test
    void auditHanyaMencatatNilaiYangBerubahSebagaiTeks() {
        UserAuditLog audit = new UserAuditLog(jdbc);

        audit.record(8L, "role", "STAFF", "STAFF", 1L);
        audit.record(8L, "branchesId", null, null, 1L);
        audit.record(8L, "branchesId", 3L, "3", 1L);
        verifyNoInteractions(jdbc);

        audit.record(8L, "isActive", true, false, 1L);
        verify(jdbc).update(startsWith("INSERT INTO gry_audit_logs"), eq(8L), eq("isActive"), eq("true"), eq("false"), eq(1L));

        audit.record(8L, "branchesId", null, 4L, null);
        verify(jdbc).update(startsWith("INSERT INTO gry_audit_logs"), eq(8L), eq("branchesId"), isNull(), eq("4"), isNull());
    }

    // ---- OutboxEvents ---------------------------------------------------------------

    @Test
    void registrasiMencatatEventDenganNamaDanEmailTerenkripsiSertaTraceId() {
        FieldCrypto crypto = new FieldCrypto(TestCrypto.KEY);
        MDC.put(RequestLoggingFilter.MDC_KEY, "trace-reg-1");
        AppUser user = new AppUser();
        user.setId(7L);
        user.setName("Andi");
        user.setEmail("andi@example.com");

        new OutboxEvents(jdbc, crypto).userRegistered(user);

        ArgumentCaptor<Object> args = ArgumentCaptor.forClass(Object.class);
        verify(jdbc).update(startsWith("INSERT INTO gry_auth_outbox_events"), args.capture(), args.capture(),
            args.capture(), args.capture(), args.capture(), args.capture());
        List<Object> values = args.getAllValues();
        assertEquals(36, ((String) values.get(0)).length(), "eventId UUID");
        assertEquals(OutboxEvents.USER_REGISTERED, values.get(1));
        assertEquals("trace-reg-1", values.get(2));
        assertEquals(7L, values.get(3));
        assertTrue(FieldCrypto.isEncrypted((String) values.get(4)), "nama tidak boleh plaintext di outbox");
        assertEquals("Andi", crypto.decrypt((String) values.get(4)));
        assertEquals("andi@example.com", crypto.decrypt((String) values.get(5)));
    }

    // ---- BranchDirectory -----------------------------------------------------------

    @SuppressWarnings("unchecked")
    private RowMapper<BranchDirectory.Branch> captureMapper(long id) {
        ArgumentCaptor<RowMapper<BranchDirectory.Branch>> mapper = ArgumentCaptor.forClass(RowMapper.class);
        verify(jdbc).query(anyString(), mapper.capture(), eq(id));
        return mapper.getValue();
    }

    @Test
    @SuppressWarnings("unchecked")
    void cabangDibacaDariDatabaseLaluDisimpanDiCache() throws Exception {
        BranchDirectory.Branch bekasi = new BranchDirectory.Branch(1L, "KC Bekasi", true);
        when(jdbc.query(anyString(), any(RowMapper.class), eq(1L))).thenReturn(List.of(bekasi));
        BranchDirectory directory = new BranchDirectory(jdbc);

        assertEquals(Optional.of(bekasi), directory.find(1L));
        assertEquals(Optional.of(bekasi), directory.find(1L));
        verify(jdbc, times(1)).query(anyString(), any(RowMapper.class), eq(1L));

        assertEquals(Map.of("branchesId", 1L, "name", "KC Bekasi"), directory.summary(1L));

        ResultSet rs = mock(ResultSet.class);
        when(rs.getLong("branches_id")).thenReturn(1L);
        when(rs.getString("name")).thenReturn("KC Bekasi");
        when(rs.getInt("is_active")).thenReturn(1, 0);
        RowMapper<BranchDirectory.Branch> mapper = captureMapper(1L);
        assertEquals(bekasi, mapper.mapRow(rs, 0));
        assertEquals(new BranchDirectory.Branch(1L, "KC Bekasi", false), mapper.mapRow(rs, 1));
    }

    @Test
    @SuppressWarnings("unchecked")
    void cacheKedaluwarsaDibacaUlang() throws Exception {
        BranchDirectory.Branch bekasi = new BranchDirectory.Branch(1L, "KC Bekasi", true);
        when(jdbc.query(anyString(), any(RowMapper.class), eq(1L))).thenReturn(List.of(bekasi));
        BranchDirectory directory = new BranchDirectory(jdbc);
        directory.find(1L);

        // Mundurkan waktu simpan entri cache lebih dari 60 detik.
        Field cacheField = BranchDirectory.class.getDeclaredField("cache");
        cacheField.setAccessible(true);
        Map<Long, Object> cache = (Map<Long, Object>) cacheField.get(directory);
        Constructor<?> cached = cache.get(1L).getClass().getDeclaredConstructors()[0];
        cached.setAccessible(true);
        cache.put(1L, cached.newInstance(bekasi, System.currentTimeMillis() - 61_000));

        directory.find(1L);
        verify(jdbc, times(2)).query(anyString(), any(RowMapper.class), eq(1L));
    }

    @Test
    @SuppressWarnings("unchecked")
    void cabangTidakAdaAtauIdKosong() {
        when(jdbc.query(anyString(), any(RowMapper.class), eq(404L))).thenReturn(List.of());
        BranchDirectory directory = new BranchDirectory(jdbc);

        assertTrue(directory.find(404L).isEmpty());
        assertNull(directory.summary(404L));
        assertTrue(directory.find(null).isEmpty());
        assertNull(directory.summary(null));
        verify(jdbc, times(2)).query(anyString(), any(RowMapper.class), eq(404L));
    }
}
