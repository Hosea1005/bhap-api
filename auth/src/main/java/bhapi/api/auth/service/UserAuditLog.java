package bhapi.api.auth.service;

import java.util.Objects;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Mencatat perubahan akun ke gry_audit_logs (P1, entity USER) di transaksi
 * yang sama dengan perubahannya. Tabelnya dibuat bhap-api; service ini hanya
 * menambah baris USER dan tidak pernah membaca/mengubah baris lain.
 *
 * Nilai yang dicatat hanya peran, status, dan cabang -- tidak pernah email,
 * nama, atau password (UU PDP).
 */
@Service
public class UserAuditLog {

    private final JdbcTemplate jdbc;

    public UserAuditLog(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public void record(long userId, String field, Object oldValue, Object newValue, Long changedBy) {
        if (Objects.equals(asText(oldValue), asText(newValue))) return;
        jdbc.update(
            "INSERT INTO gry_audit_logs (entity_type, entity_id, field, old_value, new_value, changed_by) "
                + "VALUES ('USER', ?, ?, ?, ?, ?)",
            userId, field, asText(oldValue), asText(newValue), changedBy);
    }

    private static String asText(Object value) {
        return value == null ? null : String.valueOf(value);
    }
}
