/**
 * Topologi RabbitMQ milik notification-service.
 *
 *   bhap-api ──publish──► [bhap.events] (topic, durable)
 *                              │ routing key application.status_changed, user.registered,
 *                              │             announcement.published
 *                              ▼
 *                 notification.application-events ──► konsumen
 *                    ▲                │ gagal (masih ada jatah)
 *          TTL habis │                ▼
 *                 notification.application-events.retry   (x-message-ttl)
 *
 *   gagal permanen / event tidak valid ──► [notification.dlx] ──► notification.application-events.dlq
 *
 * Exchange bhap.events juga dideklarasikan bhap-api dengan argumen yang sama;
 * siapa pun yang lebih dulu jalan, hasilnya identik.
 *
 * Queue retry memakai TTL queue, lalu di-dead-letter kembali ke queue utama.
 * Ini pola retry tertunda standar RabbitMQ tanpa plugin. Catatan: argumen
 * queue tidak bisa diubah setelah dibuat -- mengganti
 * NOTIFICATION_RETRY_DELAY_MS butuh menghapus queue retry dulu (dashboard
 * RabbitMQ > Queues > ... > Delete), lalu restart service ini.
 */
// Satu queue untuk semua event yang dikirimi email; konsumen memilih skema dari eventType.
const ROUTING_KEYS = ['application.status_changed', 'user.registered', 'announcement.published'];

function names() {
  return {
    queue: 'notification.application-events',
    retryQueue: 'notification.application-events.retry',
    deadLetterExchange: 'notification.dlx',
    deadLetterQueue: 'notification.application-events.dlq',
  };
}

/** @param {import('amqplib').Channel} channel */
async function assertTopology(channel, { exchange, retryDelayMs }) {
  const n = names();

  await channel.assertExchange(exchange, 'topic', { durable: true });
  await channel.assertExchange(n.deadLetterExchange, 'fanout', { durable: true });

  await channel.assertQueue(n.deadLetterQueue, { durable: true });
  await channel.bindQueue(n.deadLetterQueue, n.deadLetterExchange, '');

  await channel.assertQueue(n.queue, {
    durable: true,
    deadLetterExchange: n.deadLetterExchange,
  });
  for (const key of ROUTING_KEYS) {
    await channel.bindQueue(n.queue, exchange, key);
  }

  await channel.assertQueue(n.retryQueue, {
    durable: true,
    messageTtl: retryDelayMs,
    // Default exchange ('') + routing key = nama queue utama.
    deadLetterExchange: '',
    deadLetterRoutingKey: n.queue,
  });

  return n;
}

export { assertTopology, names, ROUTING_KEYS };
