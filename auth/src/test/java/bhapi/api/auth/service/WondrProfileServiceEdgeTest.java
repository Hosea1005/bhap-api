package bhapi.api.auth.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.BadSqlGrammarException;
import org.springframework.jdbc.core.JdbcTemplate;

import bhapi.api.auth.exception.ApiException;
import bhapi.api.auth.model.AppUser;
import bhapi.api.auth.security.FieldCrypto;
import bhapi.api.auth.security.TestCrypto;

/** Kasus tepi profil wondr: akses, persetujuan, format tanggal, dan masker data pribadi. */
class WondrProfileServiceEdgeTest {

    private final FieldCrypto crypto = new FieldCrypto(TestCrypto.KEY);

    private static AppUser nasabah() {
        AppUser me = new AppUser();
        me.setId(7L);
        me.setRole("NASABAH");
        me.setDataConsentAt(Instant.now());
        return me;
    }

    private WondrProfileService service(Map<String, Object> identity, Map<String, Object> application, boolean accountColumn) {
        JdbcTemplate jdbc = new JdbcTemplate() {
            @Override
            public List<Map<String, Object>> queryForList(String sql, Object... args) {
                if (sql.contains("account_number")) {
                    if (!accountColumn) throw new BadSqlGrammarException("q", sql, new SQLException("ORA-00904"));
                    return List.of();
                }
                Map<String, Object> row = sql.contains("gry_applicant_identities") ? identity : application;
                return row == null ? List.of() : List.of(row);
            }
        };
        return new WondrProfileService(jdbc, crypto);
    }

    @Test
    void hanyaNasabahYangSudahMemberiPersetujuan() {
        WondrProfileService service = service(null, null, true);
        AppUser staff = nasabah();
        staff.setRole("STAFF");
        assertEquals("ROLE_FORBIDDEN", assertThrows(ApiException.class, () -> service.profileOf(staff)).getCode());

        AppUser noConsent = nasabah();
        noConsent.setDataConsentAt(null);
        assertEquals("CONSENT_REQUIRED", assertThrows(ApiException.class, () -> service.profileOf(noConsent)).getCode());
    }

    @Test
    void tanpaDataIdentitasPengajuanMaupunRekeningSemuaNull() {
        Map<String, Object> data = service(null, null, false).profileOf(nasabah());
        for (String key : List.of("nikMasked", "accountMasked", "birthDate", "address", "maritalStatus",
                "companyName", "phoneMasked", "emailMasked")) {
            assertNull(data.get(key), key);
        }
    }

    @Test
    void tanggalLahirDariBerbagaiTipeKolom() {
        Object[][] cases = {
            { java.sql.Timestamp.valueOf("1990-05-17 00:00:00"), "1990-05-17" },
            { java.sql.Date.valueOf("1991-06-18"), "1991-06-18" },
            { LocalDateTime.of(1992, 7, 19, 8, 0), "1992-07-19" },
            { LocalDate.of(1993, 8, 20), "1993-08-20" },
            { "1994-09-21T00:00:00", "1994-09-21" },
            { "1995", null },
            { 12345, null },
        };
        for (Object[] c : cases) {
            Map<String, Object> identity = new HashMap<>();
            identity.put("BIRTH_DATE", c[0]);
            assertEquals(c[1], service(identity, null, true).profileOf(nasabah()).get("birthDate"), String.valueOf(c[0]));
        }
    }

    @Test
    void tanggalLahirKtpKosongMemakaiTanggalDiPengajuan() {
        Map<String, Object> application = new HashMap<>();
        application.put("BIRTH_DATE", LocalDate.of(1988, 1, 2));
        application.put("COMPANY_NAME", "PT Maju");
        Map<String, Object> data = service(new HashMap<>(), application, true).profileOf(nasabah());
        assertEquals("1988-01-02", data.get("birthDate"));
        assertEquals("PT Maju", data.get("companyName"));
    }

    @Test
    void alamatKtpDisusunDariBagianYangTerisi() {
        assertNull(WondrProfileService.ktpAddress(Map.of()));
        assertNull(WondrProfileService.ktpAddress(Map.of("ADDRESS", "  ")));
        assertEquals("Jl. Melati", WondrProfileService.ktpAddress(Map.of("ADDRESS", "Jl. Melati")));
        assertEquals("Jl. Mawar 1", WondrProfileService.ktpAddress(Map.of("ADDRESS", " Jl. Mawar 1 ", "RT_RW", " ", "VILLAGE", "")));
        assertEquals("Jl. Mawar 1, RT/RW 001/002, Cempaka, Bekasi Barat", WondrProfileService.ktpAddress(Map.of(
            "ADDRESS", "Jl. Mawar 1", "RT_RW", "001/002", "VILLAGE", " Cempaka ", "DISTRICT", "Bekasi Barat")));
    }

    @Test
    void statusKawinKtpDiterjemahkan() {
        assertNull(WondrProfileService.maritalFromKtp(null));
        assertEquals("BELUM_MENIKAH", WondrProfileService.maritalFromKtp("belum_kawin"));
        assertEquals("CERAI", WondrProfileService.maritalFromKtp("CERAI HIDUP"));
        assertEquals("MENIKAH", WondrProfileService.maritalFromKtp(" kawin "));
        assertEquals("MENIKAH", WondrProfileService.maritalFromKtp("MENIKAH"));
        assertNull(WondrProfileService.maritalFromKtp("LAINNYA"));
    }

    @Test
    void maskerMenolakDataTerlaluPendek() {
        assertNull(WondrProfileService.maskNik(null));
        assertNull(WondrProfileService.maskNik("1234567"));
        assertEquals("3201 •••• •••• 0004", WondrProfileService.maskNik("3201-0101-0101-0004"));

        assertNull(WondrProfileService.maskAccount(null));
        assertNull(WondrProfileService.maskAccount("12345"));
        assertEquals("•••• 7890", WondrProfileService.maskAccount("123-456-7890"));

        assertNull(WondrProfileService.maskPhone(null));
        assertNull(WondrProfileService.maskPhone("0812345"));
        assertEquals("0812 •••• 1111", WondrProfileService.maskPhone("+62 0812-9876-1111".replace("+62 ", "")));

        assertNull(WondrProfileService.maskEmail(null));
        assertNull(WondrProfileService.maskEmail("tanpa-at"));
        assertEquals("ab•••@x.id", WondrProfileService.maskEmail("ab@x.id"));
        assertEquals("and•••@example.com", WondrProfileService.maskEmail("andi@example.com"));
    }
}
