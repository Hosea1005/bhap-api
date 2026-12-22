import PushSender, { maskToken } from './PushSender.js';

/**
 * Tidak mengirim apa pun -- hanya mencatat judul dan ujung token ke log.
 * Default saat PUSH_PROVIDER belum diisi, supaya service bisa dicoba tanpa
 * proyek Firebase. Isi push dan token utuh sengaja tidak dicatat.
 */
class LogPushSender extends PushSender {
  #logger;

  constructor(logger) {
    super();
    this.#logger = logger;
  }

  async send(targets, { title }) {
    this.#logger.info(
      { title, devices: targets.map((t) => `${t.platform}:${maskToken(t.pushToken)}`) },
      'push (mode log, tidak benar-benar dikirim)'
    );
    return { sent: targets.length, invalid: [], failed: [] };
  }

  async sendToTopic(topic, { title }) {
    this.#logger.info({ title, topic }, 'push topik (mode log, tidak benar-benar dikirim)');
  }
}

export default LogPushSender;
