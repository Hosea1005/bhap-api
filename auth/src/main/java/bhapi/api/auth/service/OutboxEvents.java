package bhapi.api.auth.service;

import java.util.UUID;

import org.slf4j.MDC;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import bhapi.api.auth.config.RequestLoggingFilter;
import bhapi.api.auth.model.AppUser;
import bhapi.api.auth.security.FieldCrypto;

/**
 * Mencatat event ke gry_auth_outbox_events (outbox milik auth, sql/02-outbox.sql).
 *
 * Pola outbox: baris event ditulis di transaksi yang SAMA dengan perubahan
 * datanya, jadi tidak ada akun tanpa event atau event tanpa akun. Relay milik
 * auth sendiri ({@link bhapi.api.auth.messaging.OutboxRelay}) lalu
 * meneruskannya ke RabbitMQ (exchange bhap.events, routing key = event_type),
 * dan notification-service yang mengirim emailnya. Tidak bergantung pada
 * bhap-api.
 *
 * Payload sengaja minim: id, nama, dan email penerima. Tidak pernah password,
 * nomor HP, atau data lain. Nama dan email disimpan TERENKRIPSI di outbox;
 * OutboxRelay mendekripsinya tepat sebelum publish ke RabbitMQ.
 */
@Service
public class OutboxEvents {

    public static final String USER_REGISTERED = "user.registered";

    private final JdbcTemplate jdbc;
    private final FieldCrypto crypto;

    public OutboxEvents(JdbcTemplate jdbc, FieldCrypto crypto) {
        this.jdbc = jdbc;
        this.crypto = crypto;
    }

    /** Wajib dipanggil di dalam transaksi register. */
    public void userRegistered(AppUser user) {
        jdbc.update(
            "INSERT INTO gry_auth_outbox_events (event_id, event_type, trace_id, payload) "
                + "VALUES (?, ?, ?, JSON_OBJECT("
                + "'appUsersId' VALUE ?, 'name' VALUE ?, 'email' VALUE ? RETURNING CLOB))",
            UUID.randomUUID().toString(),
            USER_REGISTERED,
            MDC.get(RequestLoggingFilter.MDC_KEY),
            user.getId(),
            crypto.encrypt(user.getName()),
            crypto.encrypt(user.getEmail()));
    }
}
