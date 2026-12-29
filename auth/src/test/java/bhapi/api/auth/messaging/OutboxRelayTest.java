package bhapi.api.auth.messaging;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageDeliveryMode;
import org.springframework.amqp.core.TopicExchange;
import org.springframework.amqp.rabbit.core.RabbitOperations;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.PreparedStatementCreator;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.transaction.support.TransactionCallback;
import org.springframework.transaction.support.TransactionTemplate;

import bhapi.api.auth.security.FieldCrypto;
import bhapi.api.auth.security.TestCrypto;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Relay outbox auth: publish berurutan, dekripsi data, tandai terkirim, dan jeda saat gagal. */
@SuppressWarnings("unchecked")
class OutboxRelayTest {

    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final TransactionTemplate tx = mock(TransactionTemplate.class);
    private final RabbitTemplate rabbit = mock(RabbitTemplate.class);
    private final RabbitOperations ops = mock(RabbitOperations.class);
    private final JsonMapper json = JsonMapper.builder().build();
    private final FieldCrypto crypto = new FieldCrypto(TestCrypto.KEY);
    private final List<List<OutboxRelay.PendingEvent>> batches = new ArrayList<>();

    private static String sql(String fragment) {
        return org.mockito.ArgumentMatchers.argThat((String s) -> s != null && s.contains(fragment));
    }

    private OutboxRelay relay(int batchSize, long backoffMs) {
        return new OutboxRelay(jdbc, tx, rabbit, json, crypto, "bhap.events", batchSize, backoffMs);
    }

    @BeforeEach
    void wire() {
        when(tx.execute(any())).thenAnswer(inv -> inv.<TransactionCallback<Integer>>getArgument(0).doInTransaction(null));
        when(rabbit.invoke(any(RabbitOperations.OperationsCallback.class)))
            .thenAnswer(inv -> inv.<RabbitOperations.OperationsCallback<Object>>getArgument(0).doInRabbit(ops));
        when(jdbc.query(any(PreparedStatementCreator.class), any(RowMapper.class)))
            .thenAnswer(inv -> batches.isEmpty() ? List.of() : batches.remove(0));
    }

    private OutboxRelay.PendingEvent event(long id, String payload, String traceId) {
        return new OutboxRelay.PendingEvent(id, "evt-" + id, "user.registered", payload, traceId,
            Instant.parse("2026-12-29T01:02:03Z"));
    }

    private String encryptedPayload() {
        return "{\"appUsersId\":7,\"name\":\"" + crypto.encrypt("Andi") + "\",\"email\":\""
            + crypto.encrypt("andi@example.com") + "\",\"meta\":{\"note\":\"" + crypto.encrypt("rahasia")
            + "\",\"tags\":[\"a\"]},\"phone\":null,\"channel\":\"web\"}";
    }

    @Test
    void eventDipublishDenganAmplopLengkapDanDataSudahDidekripsi() throws Exception {
        batches.add(List.of(event(1, encryptedPayload(), "trace-1")));

        assertEquals(1, relay(50, 30_000).relayOnce());

        ArgumentCaptor<Message> sent = ArgumentCaptor.forClass(Message.class);
        verify(ops).send(eq("bhap.events"), eq("user.registered"), sent.capture());
        verify(ops).waitForConfirmsOrDie(5_000);
        Message message = sent.getValue();
        JsonNode body = json.readTree(message.getBody());
        assertEquals("evt-1", body.get("eventId").asString());
        assertEquals(1, body.get("version").asInt());
        assertEquals("auth", body.get("source").asString());
        assertEquals("2026-12-29T01:02:03Z", body.get("occurredAt").asString());
        assertEquals("trace-1", body.get("traceId").asString());
        assertEquals("Andi", body.get("data").get("name").asString());
        assertEquals("andi@example.com", body.get("data").get("email").asString());
        assertEquals("rahasia", body.get("data").get("meta").get("note").asString());
        assertEquals("web", body.get("data").get("channel").asString());

        var props = message.getMessageProperties();
        assertEquals("application/json", props.getContentType());
        assertEquals(MessageDeliveryMode.PERSISTENT, props.getDeliveryMode());
        assertEquals("evt-1", props.getMessageId());
        assertEquals("user.registered", props.getType());
        assertEquals("auth", props.getAppId());
        assertEquals("trace-1", props.getHeaders().get("x-trace-id"));
        verify(jdbc).update(sql("SET published_at"), eq(1L));
    }

    @Test
    void tanpaTraceIdTidakAdaHeaderTrace() {
        batches.add(List.of(event(2, "{\"appUsersId\":7}", null)));
        relay(50, 30_000).relayOnce();
        ArgumentCaptor<Message> sent = ArgumentCaptor.forClass(Message.class);
        verify(ops).send(anyString(), anyString(), sent.capture());
        assertFalse(sent.getValue().getMessageProperties().getHeaders().containsKey("x-trace-id"));
    }

    @Test
    void publishGagalMencatatAlasanBerhentiDanMenjeda() {
        batches.add(List.of(event(1, "{}", null), event(2, "{}", null)));
        doThrow(new RuntimeException("x".repeat(600))).when(ops).waitForConfirmsOrDie(anyLong());
        OutboxRelay relay = relay(50, 60_000);

        assertEquals(0, relay.relayOnce());

        ArgumentCaptor<String> reason = ArgumentCaptor.forClass(String.class);
        verify(jdbc).update(sql("SET attempts = attempts + 1, last_error = ?"), reason.capture(), eq(1L));
        assertEquals(500, reason.getValue().length());
        verify(ops, times(1)).send(anyString(), anyString(), any(Message.class));

        // Dijeda: run() berikutnya tidak menyentuh database.
        relay.run();
        verify(tx, never()).execute(any());
    }

    @Test
    void errorTanpaPesanDicatatSebagaiUnknown() {
        batches.add(List.of(event(1, "{}", null)));
        doThrow(new RuntimeException()).when(ops).waitForConfirmsOrDie(anyLong());
        relay(50, 0).relayOnce();
        verify(jdbc).update(sql("SET attempts = attempts + 1, last_error = ?"), eq("unknown"), eq(1L));
    }

    @Test
    void runMengulangSelamaBatchPenuhLaluBerhenti() {
        batches.add(List.of(event(1, "{}", null), event(2, "{}", null)));
        batches.add(List.of(event(3, "{}", null)));

        relay(2, 30_000).run();

        verify(tx, times(2)).execute(any());
        verify(ops, times(3)).send(anyString(), anyString(), any(Message.class));
    }

    @Test
    void runTransaksiNullBerhentiTanpaError() {
        org.mockito.Mockito.doReturn(null).when(tx).execute(any());
        relay(2, 30_000).run();
        verify(tx, times(1)).execute(any());
    }

    @Test
    void errorDatabaseSaatRunDijedaLaluDicobaLagiSetelahJeda() throws Exception {
        doThrow(new RuntimeException("ORA-03113")).when(tx).execute(any());
        OutboxRelay relay = relay(2, 0);
        relay.run();
        Thread.sleep(5);
        relay.run();
        verify(tx, times(2)).execute(any());
    }

    @Test
    void queryPendingMemakaiBatasBarisDanPemetaanKolom() throws Exception {
        relay(25, 30_000).relayOnce();
        ArgumentCaptor<PreparedStatementCreator> creator = ArgumentCaptor.forClass(PreparedStatementCreator.class);
        ArgumentCaptor<RowMapper<OutboxRelay.PendingEvent>> mapper = ArgumentCaptor.forClass(RowMapper.class);
        verify(jdbc).query(creator.capture(), mapper.capture());

        Connection con = mock(Connection.class);
        PreparedStatement ps = mock(PreparedStatement.class);
        when(con.prepareStatement(anyString())).thenReturn(ps);
        creator.getValue().createPreparedStatement(con);
        ArgumentCaptor<String> sql = ArgumentCaptor.forClass(String.class);
        verify(con).prepareStatement(sql.capture());
        assertTrue(sql.getValue().contains("FOR UPDATE SKIP LOCKED"));
        verify(ps).setMaxRows(25);

        ResultSet rs = mock(ResultSet.class);
        when(rs.getLong("outbox_events_id")).thenReturn(9L);
        when(rs.getString("event_id")).thenReturn("evt-9");
        when(rs.getString("event_type")).thenReturn("user.registered");
        when(rs.getString("payload")).thenReturn("{}");
        when(rs.getString("trace_id")).thenReturn(null);
        when(rs.getObject("created_at", LocalDateTime.class)).thenReturn(LocalDateTime.of(2026, 12, 29, 1, 2, 3));
        OutboxRelay.PendingEvent row = mapper.getValue().mapRow(rs, 0);
        assertEquals(new OutboxRelay.PendingEvent(9L, "evt-9", "user.registered", "{}", null,
            Instant.parse("2026-12-29T01:02:03Z")), row);
        assertNull(row.traceId());
    }

    @Test
    void exchangeTopicDurable() {
        TopicExchange exchange = new MessagingConfig().bhapEventsExchange("bhap.events");
        assertEquals("bhap.events", exchange.getName());
        assertTrue(exchange.isDurable());
        assertFalse(exchange.isAutoDelete());
    }
}
