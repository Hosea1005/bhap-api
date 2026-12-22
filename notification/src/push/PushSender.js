/**
 * Kontrak pengirim push. NotificationService hanya mengenal ini, jadi FCM
 * atau mode log bisa ditukar tanpa mengubah logika notifikasi.
 *
 * send() mengirim ke SETIAP perangkat dan tidak melempar karena satu
 * perangkat gagal; hasil per perangkat dikembalikan supaya pemanggil yang
 * memutuskan (lihat NotificationService).
 *
 * @typedef {{ pushToken: string, platform: 'android'|'ios' }} PushTarget
 * @typedef {{ title: string, body: string, data: Record<string, string> }} PushMessage
 * @typedef {{
 *   sent: number,
 *   invalid: { pushToken: string, reason: string }[],   // token mati/salah: jangan dicoba lagi
 *   failed: { pushToken: string, reason: string }[]     // gangguan sementara: boleh dicoba lagi
 * }} PushResult
 */
class PushSender {
  /**
   * @param {PushTarget[]} targets
   * @param {PushMessage} message
   * @returns {Promise<PushResult>}
   */
  async send(targets, message) {
    throw new Error('PushSender.send() belum diimplementasikan.');
  }

  /**
   * Satu kiriman ke semua HP yang berlangganan topik (FCM topic messaging).
   * Melempar bila gagal, supaya event dicoba lagi.
   * @param {string} topic
   * @param {PushMessage} message
   */
  async sendToTopic(topic, message) {
    throw new Error('PushSender.sendToTopic() belum diimplementasikan.');
  }

  async close() {}
}

/** "dQw4...xyz789" -> "…xyz789": cukup untuk mencocokkan log, tanpa membocorkan token. */
function maskToken(token) {
  const value = String(token ?? '');
  return value.length > 6 ? `…${value.slice(-6)}` : '…';
}

export { maskToken };
export default PushSender;
