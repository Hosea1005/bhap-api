package bhapi.api.auth.messaging;

import java.nio.charset.StandardCharsets;
import java.sql.PreparedStatement;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Date;
import java.util.List;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageDeliveryMode;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import bhapi.api.auth.security.FieldCrypto;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * Relay outbox auth -> RabbitMQ. Padanan OutboxRelayService di bhap-api, tapi
 * hanya untuk tabel milik auth (gry_auth_outbox_events).
 *
 * Setiap putaran:
 *   1. kunci sampai batchSize event yang belum terkirim (FOR UPDATE SKIP LOCKED,
 *      jadi beberapa instance auth tidak mengambil baris yang sama);
 *   2. publish satu per satu ke exchange bhap.events, routing key = event_type,
 *      dan tunggu publisher confirm -- "terkirim" berarti broker sudah menyimpannya;
 *   3. tandai published_at; kalau gagal, catat last_error, berhenti, dan tunda
 *      putaran berikutnya (backoff) supaya log tidak banjir saat broker mati.
 *
 * At-least-once: kalau proses mati setelah publish tapi sebelum commit, event
 * terkirim dua kali. notification-service sudah idempoten per eventId.
 */
@Component
@ConditionalOnProperty(prefix = "app.messaging", name = "enabled", havingValue = "true", matchIfMissing = true)
public class OutboxRelay {

    private static final Logger log = LoggerFactory.getLogger(OutboxRelay.class);
    private static final String SOURCE = "auth";
    private static final long CONFIRM_TIMEOUT_MS = 5_000;

    private static final String SELECT_PENDING = """
        SELECT outbox_events_id, event_id, event_type, payload, trace_id, created_at
          FROM gry_auth_outbox_events
         WHERE published_at IS NULL
         ORDER BY outbox_events_id
           FOR UPDATE SKIP LOCKED""";

    private static final RowMapper<PendingEvent> ROW = (rs, i) -> new PendingEvent(
        rs.getLong("outbox_events_id"),
        rs.getString("event_id"),
        rs.getString("event_type"),
        rs.getString("payload"),
        rs.getString("trace_id"),
        // Kolom TIMESTAMP menyimpan jam UTC (lihat hibernate.jdbc.time_zone).
        rs.getObject("created_at", LocalDateTime.class).toInstant(ZoneOffset.UTC));

    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final RabbitTemplate rabbit;
    private final JsonMapper json;
    private final FieldCrypto crypto;
    private final String exchange;
    private final int batchSize;
    private final long errorBackoffMs;

    private volatile Instant pausedUntil = Instant.MIN;

    public OutboxRelay(
        JdbcTemplate jdbc,
        TransactionTemplate tx,
        RabbitTemplate rabbit,
        JsonMapper json,
        FieldCrypto crypto,
        @Value("${app.messaging.exchange}") String exchange,
        @Value("${app.messaging.relay-batch-size:50}") int batchSize,
        @Value("${app.messaging.relay-error-backoff-ms:30000}") long errorBackoffMs
    ) {
        this.jdbc = jdbc;
        this.tx = tx;
        this.rabbit = rabbit;
        this.json = json;
        this.crypto = crypto;
        this.exchange = exchange;
        this.batchSize = batchSize;
        this.errorBackoffMs = errorBackoffMs;
    }

    @Scheduled(
        initialDelayString = "${app.messaging.relay-interval-ms:2000}",
        fixedDelayString = "${app.messaging.relay-interval-ms:2000}")
    public void run() {
        if (Instant.now().isBefore(pausedUntil)) return;
        try {
            Integer published;
            // Batch penuh: kemungkinan masih ada antrean, langsung lanjut.
            do {
                published = tx.execute(status -> relayOnce());
            } while (published != null && published == batchSize);
        } catch (RuntimeException e) {
            // Mis. tabel belum dibuat (sql/02-outbox.sql) atau database mati.
            log.error("event=outbox_relay_failed reason={}", e.getMessage());
            pause();
        }
    }

    /** Satu batch dalam satu transaksi; kunci baris lepas saat commit. */
    int relayOnce() {
        List<PendingEvent> pending = jdbc.query(con -> {
            PreparedStatement ps = con.prepareStatement(SELECT_PENDING);
            // Oracle menolak FETCH FIRST bersama FOR UPDATE; batasi di driver.
            ps.setMaxRows(batchSize);
            return ps;
        }, ROW);

        int published = 0;
        for (PendingEvent event : pending) {
            try {
                publish(event);
            } catch (RuntimeException e) {
                markFailed(event.id(), e.getMessage());
                log.warn("event=outbox_publish_failed eventId={} eventType={} reason={}",
                    event.eventId(), event.eventType(), e.getMessage());
                // Broker kemungkinan mati: sisanya pasti gagal juga.
                pause();
                return published;
            }
            markPublished(event.id());
            published++;
            log.info("event=outbox_published eventId={} eventType={}", event.eventId(), event.eventType());
        }
        return published;
    }

    private void publish(PendingEvent event) {
        ObjectNode envelope = json.createObjectNode();
        envelope.put("eventId", event.eventId());
        envelope.put("eventType", event.eventType());
        envelope.put("version", 1);
        envelope.put("source", SOURCE);
        envelope.put("occurredAt", event.occurredAt().toString());
        envelope.put("traceId", event.traceId());
        // Data pribadi di outbox tersimpan terenkripsi; konsumen menerima nilai aslinya.
        envelope.set("data", decryptFields(json.readTree(event.payload())));

        MessageProperties props = new MessageProperties();
        props.setContentType(MessageProperties.CONTENT_TYPE_JSON);
        props.setContentEncoding(StandardCharsets.UTF_8.name());
        props.setDeliveryMode(MessageDeliveryMode.PERSISTENT);
        props.setMessageId(event.eventId());
        props.setType(event.eventType());
        props.setAppId(SOURCE);
        props.setTimestamp(Date.from(event.occurredAt()));
        if (event.traceId() != null) props.setHeader("x-trace-id", event.traceId());

        Message message = new Message(json.writeValueAsBytes(envelope), props);
        // Channel khusus + tunggu ack broker (spring.rabbitmq.publisher-confirm-type=simple).
        rabbit.invoke(ops -> {
            ops.send(exchange, event.eventType(), message);
            ops.waitForConfirmsOrDie(CONFIRM_TIMEOUT_MS);
            return null;
        });
    }

    /** Mendekripsi setiap nilai teks berprefix enc:v1: (termasuk objek bersarang). */
    private JsonNode decryptFields(JsonNode node) {
        if (node instanceof ObjectNode object) {
            for (String field : java.util.List.copyOf(object.propertyNames())) {
                JsonNode child = object.get(field);
                if (child.isString() && FieldCrypto.isEncrypted(child.asString())) {
                    object.put(field, crypto.decrypt(child.asString()));
                } else if (child.isContainer()) {
                    decryptFields(child);
                }
            }
        }
        return node;
    }

    private void markPublished(long id) {
        jdbc.update("""
            UPDATE gry_auth_outbox_events
               SET published_at = SYS_EXTRACT_UTC(SYSTIMESTAMP), attempts = attempts + 1, last_error = NULL
             WHERE outbox_events_id = ?""", id);
    }

    private void markFailed(long id, String message) {
        String reason = message == null ? "unknown" : message.substring(0, Math.min(message.length(), 500));
        jdbc.update("""
            UPDATE gry_auth_outbox_events
               SET attempts = attempts + 1, last_error = ?
             WHERE outbox_events_id = ?""", reason, id);
    }

    private void pause() {
        pausedUntil = Instant.now().plusMillis(errorBackoffMs);
    }

    record PendingEvent(long id, String eventId, String eventType, String payload, String traceId, Instant occurredAt) {}
}
