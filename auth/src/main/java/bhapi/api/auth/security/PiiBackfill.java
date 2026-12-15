package bhapi.api.auth.security;

import java.util.List;
import java.util.Locale;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * Saat start: mengenkripsi data akun lama yang masih plaintext di gry_app_users
 * (nama, email, nomor HP, nomor rekening) dan mengisi email_hash (blind index
 * untuk login).
 *
 * Idempoten (hanya baris tanpa prefix enc:v1: atau tanpa email_hash) dan murah
 * setelah putaran pertama. Kalau kolomnya belum disiapkan (sql/03-pii-phone.sql,
 * sql/04-pii-name-email.sql), backfill dilewati dengan peringatan -- auth tetap
 * start. Tidak pernah menulis data pribadi ke log.
 */
@Component
public class PiiBackfill implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(PiiBackfill.class);
    private static final int MIN_WIDTH = 1000;
    private static final String NOT_ENCRYPTED = " NOT LIKE '" + FieldCrypto.PREFIX + "%'";

    private final JdbcTemplate jdbc;
    private final FieldCrypto crypto;
    private final JsonMapper json;

    public PiiBackfill(JdbcTemplate jdbc, FieldCrypto crypto, JsonMapper json) {
        this.jdbc = jdbc;
        this.crypto = crypto;
        this.json = json;
    }

    @Override
    public void run(ApplicationArguments args) {
        try {
            if (!ready()) return;

            List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT app_users_id, name, email, phone FROM gry_app_users "
                    + "WHERE name" + NOT_ENCRYPTED + " OR email" + NOT_ENCRYPTED
                    + " OR (phone IS NOT NULL AND phone" + NOT_ENCRYPTED + ") OR email_hash IS NULL");
            for (Map<String, Object> row : rows) {
                String email = crypto.decrypt((String) row.get("EMAIL"));
                jdbc.update(
                    "UPDATE gry_app_users SET name = ?, email = ?, phone = ?, email_hash = ? WHERE app_users_id = ?",
                    encryptIfPlain((String) row.get("NAME")),
                    encryptIfPlain((String) row.get("EMAIL")),
                    encryptIfPlain((String) row.get("PHONE")),
                    crypto.blindIndex(email.trim().toLowerCase(Locale.ROOT)),
                    row.get("APP_USERS_ID"));
            }
            if (!rows.isEmpty()) log.info("event=pii_backfill_done table=gry_app_users rows={}", rows.size());
            encryptAccountNumbers();
            encryptOutboxPayloads();
        } catch (RuntimeException e) {
            log.error("event=pii_backfill_failed reason={}", e.getMessage());
        }
    }

    /** gry_app_users.account_number (sql/05-wondr-account.sql) yang masih plaintext. */
    private void encryptAccountNumbers() {
        Integer present = jdbc.queryForObject(
            "SELECT COUNT(*) FROM user_tab_columns WHERE table_name = 'GRY_APP_USERS' AND column_name = 'ACCOUNT_NUMBER'",
            Integer.class);
        if (present == null || present == 0) return;
        List<Map<String, Object>> rows = jdbc.queryForList(
            "SELECT app_users_id, account_number FROM gry_app_users "
                + "WHERE account_number IS NOT NULL AND account_number" + NOT_ENCRYPTED);
        for (Map<String, Object> row : rows) {
            jdbc.update("UPDATE gry_app_users SET account_number = ? WHERE app_users_id = ?",
                crypto.encrypt((String) row.get("ACCOUNT_NUMBER")), row.get("APP_USERS_ID"));
        }
        if (!rows.isEmpty()) log.info("event=pii_backfill_done table=gry_app_users column=account_number rows={}", rows.size());
    }

    /** Event lama di outbox auth menyimpan nama/email apa adanya; enkripsi field-nya. */
    private void encryptOutboxPayloads() {
        // payload CLOB: dibaca dengan getString, bukan queryForList (yang memberi java.sql.Clob).
        List<Map<String, Object>> events = jdbc.query(
            "SELECT outbox_events_id, payload FROM gry_auth_outbox_events",
            (rs, i) -> Map.of("OUTBOX_EVENTS_ID", rs.getLong(1), "PAYLOAD", rs.getString(2)));
        int changed = 0;
        for (Map<String, Object> event : events) {
            ObjectNode payload = (ObjectNode) json.readTree((String) event.get("PAYLOAD"));
            boolean dirty = false;
            for (String field : List.of("name", "email")) {
                if (payload.hasNonNull(field) && !FieldCrypto.isEncrypted(payload.get(field).asString())) {
                    payload.put(field, crypto.encrypt(payload.get(field).asString()));
                    dirty = true;
                }
            }
            if (!dirty) continue;
            jdbc.update("UPDATE gry_auth_outbox_events SET payload = ? WHERE outbox_events_id = ?",
                json.writeValueAsString(payload), event.get("OUTBOX_EVENTS_ID"));
            changed++;
        }
        if (changed > 0) log.info("event=pii_backfill_done table=gry_auth_outbox_events rows={}", changed);
    }

    /** Kolom sudah cukup lebar dan email_hash sudah ada? */
    private boolean ready() {
        List<Map<String, Object>> columns = jdbc.queryForList(
            "SELECT column_name, data_length FROM user_tab_columns "
                + "WHERE table_name = 'GRY_APP_USERS' AND column_name IN ('NAME', 'EMAIL', 'PHONE', 'EMAIL_HASH')");
        boolean hasHash = columns.stream().anyMatch(c -> "EMAIL_HASH".equals(c.get("COLUMN_NAME")));
        boolean wide = columns.stream()
            .filter(c -> !"EMAIL_HASH".equals(c.get("COLUMN_NAME")))
            .allMatch(c -> ((Number) c.get("DATA_LENGTH")).intValue() >= MIN_WIDTH);
        if (!hasHash || !wide) {
            log.warn("event=pii_backfill_skipped reason=columns_not_ready hint=run_auth_sql_03_and_04");
            return false;
        }
        return true;
    }

    private String encryptIfPlain(String value) {
        return value == null || FieldCrypto.isEncrypted(value) ? value : crypto.encrypt(value);
    }
}
