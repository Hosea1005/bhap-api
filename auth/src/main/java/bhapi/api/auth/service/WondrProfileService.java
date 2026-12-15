package bhapi.api.auth.service;

import java.time.LocalDate;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import bhapi.api.auth.exception.ApiException;
import bhapi.api.auth.model.AppUser;
import bhapi.api.auth.security.FieldCrypto;
import bhapi.api.auth.security.Roles;

/**
 * B3: data prefill form pengajuan "dari wondr".
 *
 * Data diambil dari database milik nasabah yang sedang login (id dari token):
 * akun (gry_app_users), identitas hasil ekstraksi KTP
 * (gry_applicant_identities), dan isian pengajuan terakhir. Isian pengajuan
 * didahulukan karena itu yang terakhir dikonfirmasi nasabah; KTP menjadi
 * cadangan. Semua hanya dibaca. NIK, HP, dan email selalu disamarkan; NIK
 * utuh tidak pernah keluar dari server. Field yang tidak ada sumbernya
 * dikirim null. accountMasked dari gry_app_users.account_number
 * (sql/05-wondr-account.sql), null bila kolom/nilainya belum ada.
 */
@Service
public class WondrProfileService {

    private static final String BULLETS = "••••";

    private final JdbcTemplate jdbc;
    private final FieldCrypto crypto;

    public WondrProfileService(JdbcTemplate jdbc, FieldCrypto crypto) {
        this.jdbc = jdbc;
        this.crypto = crypto;
    }

    public Map<String, Object> profileOf(AppUser me) {
        Roles.require(me, Roles.NASABAH);
        if (me.getDataConsentAt() == null) throw ApiException.consentRequired();

        // Kolom-kolom ini terenkripsi di DB (enc:v1, ditulis bhap-api);
        // dikembalikan ke nilai aslinya sebelum diolah.
        Map<String, Object> identity = decrypted(first(jdbc.queryForList(
            "SELECT nik, birth_date, address, rt_rw, village, district, marital_status "
                + "FROM gry_applicant_identities WHERE app_users_id = ?",
            me.getId())));
        Map<String, Object> application = decrypted(first(jdbc.queryForList(
            "SELECT birth_date, address, marital_status, company_name FROM gry_applications "
                + "WHERE app_users_id = ? ORDER BY submitted_at DESC, applications_id DESC FETCH FIRST 1 ROWS ONLY",
            me.getId())));

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("nikMasked", maskNik(text(identity.get("NIK"))));
        data.put("accountMasked", maskAccount(accountNumberOf(me.getId())));
        data.put("birthDate", date(identity.get("BIRTH_DATE"), application.get("BIRTH_DATE")));
        data.put("address", firstText(application.get("ADDRESS"), ktpAddress(identity)));
        data.put("maritalStatus", firstText(application.get("MARITAL_STATUS"),
            maritalFromKtp(text(identity.get("MARITAL_STATUS")))));
        data.put("companyName", text(application.get("COMPANY_NAME")));
        data.put("phoneMasked", maskPhone(me.getPhone()));
        data.put("emailMasked", maskEmail(me.getEmail()));
        return data;
    }

    /** "Jl. Melati No. 12, RT 03/RW 05, Bekasi Timur, Kota Bekasi" dari kolom KTP. */
    static String ktpAddress(Map<String, Object> identity) {
        String street = text(identity.get("ADDRESS"));
        if (street == null || street.isBlank()) return null;
        StringBuilder out = new StringBuilder(street.trim());
        String rtRw = text(identity.get("RT_RW"));
        if (rtRw != null && !rtRw.isBlank()) out.append(", RT/RW ").append(rtRw.trim());
        for (String part : new String[] { text(identity.get("VILLAGE")), text(identity.get("DISTRICT")) }) {
            if (part != null && !part.isBlank()) out.append(", ").append(part.trim());
        }
        return out.toString();
    }

    /** Status kawin di KTP ("BELUM KAWIN", "KAWIN", "CERAI HIDUP/MATI") -> enum BHAP. */
    static String maritalFromKtp(String ktp) {
        if (ktp == null) return null;
        String v = ktp.trim().toUpperCase().replace('_', ' ');
        if (v.startsWith("BELUM")) return "BELUM_MENIKAH";
        if (v.startsWith("CERAI")) return "CERAI";
        if (v.equals("KAWIN") || v.equals("MENIKAH")) return "MENIKAH";
        return null;
    }

    /** "3175 •••• •••• 0012", sama dengan maskNik di bhap-api. */
    static String maskNik(String nik) {
        if (nik == null) return null;
        String digits = nik.replaceAll("[^0-9]", "");
        if (digits.length() < 8) return null;
        return digits.substring(0, 4) + " " + BULLETS + " " + BULLETS + " " + digits.substring(digits.length() - 4);
    }

    /** Nomor rekening (didekripsi), atau null bila kolom belum dibuat / belum diisi. */
    private String accountNumberOf(long appUsersId) {
        try {
            List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT account_number FROM gry_app_users WHERE app_users_id = ?", appUsersId);
            return rows.isEmpty() ? null : crypto.decrypt(text(rows.get(0).get("ACCOUNT_NUMBER")));
        } catch (org.springframework.jdbc.BadSqlGrammarException e) {
            // ORA-00904: sql/05-wondr-account.sql belum dijalankan.
            return null;
        }
    }

    /** "1234567801" -> "•••• 7801". */
    static String maskAccount(String account) {
        if (account == null) return null;
        String digits = account.replaceAll("[^0-9]", "");
        if (digits.length() < 6) return null;
        return BULLETS + " " + digits.substring(digits.length() - 4);
    }

    /** "0812 •••• 7781". */
    static String maskPhone(String phone) {
        if (phone == null) return null;
        String digits = phone.replaceAll("[^0-9]", "");
        if (digits.length() < 8) return null;
        return digits.substring(0, 4) + " " + BULLETS + " " + digits.substring(digits.length() - 4);
    }

    /** "jas•••@mail.com". */
    static String maskEmail(String email) {
        if (email == null || !email.contains("@")) return null;
        int at = email.indexOf('@');
        String local = email.substring(0, at);
        String visible = local.substring(0, Math.min(3, local.length()));
        return visible + "•••" + email.substring(at);
    }

    private static Map<String, Object> first(List<Map<String, Object>> rows) {
        return rows.isEmpty() ? Map.of() : rows.get(0);
    }

    /** Salinan baris dengan setiap nilai teks didekripsi (nilai polos lewat apa adanya). */
    private Map<String, Object> decrypted(Map<String, Object> row) {
        Map<String, Object> out = new HashMap<>();
        row.forEach((key, value) -> out.put(key, value instanceof String s ? crypto.decrypt(s) : value));
        return out;
    }

    private static String text(Object value) {
        return value == null ? null : value.toString();
    }

    private static String firstText(Object... values) {
        for (Object value : values) if (value != null) return value.toString();
        return null;
    }

    /** DATE Oracle -> "YYYY-MM-DD" tanpa geser zona waktu. */
    private static String date(Object... values) {
        for (Object value : values) {
            if (value instanceof java.sql.Timestamp ts) return ts.toLocalDateTime().toLocalDate().toString();
            if (value instanceof java.sql.Date d) return d.toLocalDate().toString();
            if (value instanceof java.time.LocalDateTime ldt) return ldt.toLocalDate().toString();
            if (value instanceof LocalDate ld) return ld.toString();
            // birth_date terenkripsi disimpan sebagai teks "YYYY-MM-DD".
            if (value instanceof String s && s.length() >= 10) return s.substring(0, 10);
        }
        return null;
    }
}
