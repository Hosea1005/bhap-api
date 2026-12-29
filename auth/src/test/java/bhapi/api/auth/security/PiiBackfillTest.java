package bhapi.api.auth.security;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.ArgumentMatchers.startsWith;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.sql.ResultSet;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

import tools.jackson.databind.json.JsonMapper;

/** Backfill saat start: mengenkripsi data pribadi lama yang masih plaintext. */
@SuppressWarnings("unchecked")
class PiiBackfillTest {

    private static final String COLUMNS = "SELECT column_name, data_length FROM user_tab_columns";
    private static final String USERS = "SELECT app_users_id, name, email, phone FROM gry_app_users";
    private static final String ACCOUNTS = "SELECT app_users_id, account_number FROM gry_app_users";
    private static final String OUTBOX = "SELECT outbox_events_id, payload FROM gry_auth_outbox_events";

    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final FieldCrypto crypto = new FieldCrypto(TestCrypto.KEY);
    private final JsonMapper json = JsonMapper.builder().build();
    private final PiiBackfill backfill = new PiiBackfill(jdbc, crypto, json);

    private static Map<String, Object> column(String name, int length) {
        return Map.of("COLUMN_NAME", name, "DATA_LENGTH", length);
    }

    private void columnsReady() {
        when(jdbc.queryForList(startsWith(COLUMNS))).thenReturn(List.of(
            column("NAME", 1000), column("EMAIL", 1000), column("PHONE", 1000), column("EMAIL_HASH", 64)));
    }

    @BeforeEach
    void defaults() {
        when(jdbc.queryForList(startsWith(USERS))).thenReturn(List.of());
        when(jdbc.query(startsWith(OUTBOX), any(RowMapper.class))).thenReturn(List.of());
    }

    @Test
    void kolomBelumDisiapkanBackfillDilewati() {
        when(jdbc.queryForList(startsWith(COLUMNS))).thenReturn(List.of(column("NAME", 1000), column("EMAIL", 1000)));
        backfill.run(null);

        when(jdbc.queryForList(startsWith(COLUMNS))).thenReturn(List.of(column("NAME", 150), column("EMAIL_HASH", 64)));
        backfill.run(null);

        verify(jdbc, never()).queryForList(startsWith(USERS));
    }

    @Test
    void penggunaPlaintextDienkripsiDanBlindIndexDiisi() {
        columnsReady();
        Map<String, Object> plain = new HashMap<>(Map.of("APP_USERS_ID", 7L, "NAME", "Andi", "EMAIL", " Andi@Example.com "));
        plain.put("PHONE", null);
        String encryptedEmail = crypto.encrypt("budi@example.com");
        Map<String, Object> half = new HashMap<>(Map.of("APP_USERS_ID", 8L, "NAME", crypto.encrypt("Budi"),
            "EMAIL", encryptedEmail, "PHONE", "0812"));
        when(jdbc.queryForList(startsWith(USERS))).thenReturn(List.of(plain, half));

        backfill.run(null);

        ArgumentCaptor<Object> name = ArgumentCaptor.forClass(Object.class);
        ArgumentCaptor<Object> email = ArgumentCaptor.forClass(Object.class);
        verify(jdbc).update(startsWith("UPDATE gry_app_users SET name"), name.capture(), email.capture(), isNull(),
            eq(crypto.blindIndex("andi@example.com")), eq(7L));
        assertEquals("Andi", crypto.decrypt((String) name.getValue()));
        assertTrue(FieldCrypto.isEncrypted((String) email.getValue()));

        // Kolom yang sudah terenkripsi tidak dienkripsi dua kali.
        verify(jdbc).update(startsWith("UPDATE gry_app_users SET name"), eq(half.get("NAME")), eq(encryptedEmail),
            org.mockito.ArgumentMatchers.argThat(v -> "0812".equals(crypto.decrypt((String) v))),
            eq(crypto.blindIndex("budi@example.com")), eq(8L));
    }

    @Test
    void nomorRekeningDienkripsiBilaKolomnyaAda() {
        columnsReady();
        when(jdbc.queryForObject(startsWith("SELECT COUNT(*)"), eq(Integer.class))).thenReturn(1);
        when(jdbc.queryForList(startsWith(ACCOUNTS))).thenReturn(List.of(Map.of("APP_USERS_ID", 7L, "ACCOUNT_NUMBER", "1234567890")));

        backfill.run(null);

        verify(jdbc).update(eq("UPDATE gry_app_users SET account_number = ? WHERE app_users_id = ?"),
            org.mockito.ArgumentMatchers.argThat(v -> "1234567890".equals(crypto.decrypt((String) v))), eq(7L));
    }

    @Test
    void kolomRekeningBelumAdaAtauTidakAdaBarisDilewati() {
        columnsReady();
        when(jdbc.queryForObject(startsWith("SELECT COUNT(*)"), eq(Integer.class))).thenReturn(0);
        backfill.run(null);
        when(jdbc.queryForObject(startsWith("SELECT COUNT(*)"), eq(Integer.class))).thenReturn(null);
        backfill.run(null);
        verify(jdbc, never()).queryForList(startsWith(ACCOUNTS));

        when(jdbc.queryForObject(startsWith("SELECT COUNT(*)"), eq(Integer.class))).thenReturn(1);
        when(jdbc.queryForList(startsWith(ACCOUNTS))).thenReturn(List.of());
        backfill.run(null);
        verify(jdbc, never()).update(startsWith("UPDATE gry_app_users SET account_number"), any(), any());
    }

    @Test
    void payloadOutboxPlaintextDienkripsiYangSudahAmanDilewati() throws Exception {
        columnsReady();
        String alreadyEncrypted = "{\"appUsersId\":8,\"name\":\"" + crypto.encrypt("Budi") + "\",\"email\":null}";
        when(jdbc.query(startsWith(OUTBOX), any(RowMapper.class))).thenReturn(List.of(
            Map.of("OUTBOX_EVENTS_ID", 1L, "PAYLOAD", "{\"appUsersId\":7,\"name\":\"Andi\",\"email\":\"andi@example.com\"}"),
            Map.of("OUTBOX_EVENTS_ID", 2L, "PAYLOAD", alreadyEncrypted)));

        backfill.run(null);

        ArgumentCaptor<String> payload = ArgumentCaptor.forClass(String.class);
        verify(jdbc).update(eq("UPDATE gry_auth_outbox_events SET payload = ? WHERE outbox_events_id = ?"), payload.capture(), eq(1L));
        var node = json.readTree(payload.getValue());
        assertEquals(7, node.get("appUsersId").asInt());
        assertEquals("Andi", crypto.decrypt(node.get("name").asString()));
        assertEquals("andi@example.com", crypto.decrypt(node.get("email").asString()));
        verify(jdbc, never()).update(anyString(), anyString(), eq(2L));

        ArgumentCaptor<RowMapper<Map<String, Object>>> mapper = ArgumentCaptor.forClass(RowMapper.class);
        verify(jdbc).query(startsWith(OUTBOX), mapper.capture());
        ResultSet rs = mock(ResultSet.class);
        when(rs.getLong(1)).thenReturn(5L);
        when(rs.getString(2)).thenReturn("{}");
        assertEquals(Map.of("OUTBOX_EVENTS_ID", 5L, "PAYLOAD", "{}"), mapper.getValue().mapRow(rs, 0));
    }

    @Test
    void errorDatabaseTidakMenggagalkanStartAplikasi() {
        when(jdbc.queryForList(startsWith(COLUMNS))).thenThrow(new RuntimeException("ORA-00942: table or view does not exist"));
        assertDoesNotThrow(() -> backfill.run(null));
    }
}
