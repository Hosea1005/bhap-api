package bhapi.api.auth.service;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import bhapi.api.auth.model.AppUser;
import bhapi.api.auth.security.FieldCrypto;

/** B3 harus mendekripsi kolom identitas dan pengajuan sebelum diolah. Tanpa Spring dan database. */
class WondrProfileServiceTest {

    // Kunci uji: byte 1..32. Bukan kunci sungguhan.
    private final FieldCrypto crypto = new FieldCrypto("AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA=");

    /** JdbcTemplate palsu: baris identitas untuk query pertama, baris pengajuan untuk yang kedua. */
    private static JdbcTemplate jdbcReturning(Map<String, Object> identity, Map<String, Object> application) {
        return jdbcReturning(identity, application, null);
    }

    /** account: baris gry_app_users untuk query nomor rekening. */
    private static JdbcTemplate jdbcReturning(Map<String, Object> identity, Map<String, Object> application,
            Map<String, Object> account) {
        return new JdbcTemplate() {
            @Override
            public List<Map<String, Object>> queryForList(String sql, Object... args) {
                Map<String, Object> row = sql.contains("account_number") ? account
                    : sql.contains("gry_applicant_identities") ? identity : application;
                return row == null ? List.of() : List.of(row);
            }
        };
    }

    private static AppUser nasabah() {
        AppUser me = new AppUser();
        me.setId(7L);
        me.setRole("NASABAH");
        me.setDataConsentAt(Instant.now());
        me.setPhone("081298761111");
        me.setEmail("andi@example.com");
        return me;
    }

    @Test
    void encryptedColumnsAreDecryptedBeforeMasking() {
        Map<String, Object> identity = new HashMap<>();
        identity.put("NIK", crypto.encrypt("3171012345670123"));
        identity.put("BIRTH_DATE", crypto.encrypt("1986-02-18"));
        identity.put("ADDRESS", crypto.encrypt("JL. MELATI 12"));
        identity.put("RT_RW", crypto.encrypt("007/008"));
        identity.put("VILLAGE", crypto.encrypt("PEGADUNGAN"));
        identity.put("DISTRICT", crypto.encrypt("KALIDERES"));
        identity.put("MARITAL_STATUS", crypto.encrypt("KAWIN"));

        Map<String, Object> data = new WondrProfileService(jdbcReturning(identity, null), crypto).profileOf(nasabah());

        assertEquals("3171 •••• •••• 0123", data.get("nikMasked"));
        assertEquals("1986-02-18", data.get("birthDate"));
        assertEquals("JL. MELATI 12, RT/RW 007/008, PEGADUNGAN, KALIDERES", data.get("address"));
        assertEquals("MENIKAH", data.get("maritalStatus"));
        assertEquals("0812 •••• 1111", data.get("phoneMasked"));
        assertEquals("and•••@example.com", data.get("emailMasked"));
    }

    @Test
    void accountNumberIsDecryptedAndMasked() {
        Map<String, Object> account = new HashMap<>();
        account.put("ACCOUNT_NUMBER", crypto.encrypt("1234567801"));

        Map<String, Object> data = new WondrProfileService(jdbcReturning(Map.of(), null, account), crypto)
            .profileOf(nasabah());

        assertEquals("•••• 7801", data.get("accountMasked"));
        assertEquals(null, new WondrProfileService(jdbcReturning(Map.of(), null), crypto)
            .profileOf(nasabah()).get("accountMasked"));
    }

    @Test
    void latestApplicationWinsAndIsDecrypted() {
        Map<String, Object> application = new HashMap<>();
        application.put("BIRTH_DATE", crypto.encrypt("1990-05-01"));
        application.put("ADDRESS", crypto.encrypt("JL. MAWAR 3"));
        application.put("MARITAL_STATUS", crypto.encrypt("BELUM_MENIKAH"));
        application.put("COMPANY_NAME", crypto.encrypt("PT MAJU"));

        Map<String, Object> data = new WondrProfileService(jdbcReturning(Map.of(), application), crypto).profileOf(nasabah());

        assertEquals("1990-05-01", data.get("birthDate"));
        assertEquals("JL. MAWAR 3", data.get("address"));
        assertEquals("BELUM_MENIKAH", data.get("maritalStatus"));
        assertEquals("PT MAJU", data.get("companyName"));
    }
}
