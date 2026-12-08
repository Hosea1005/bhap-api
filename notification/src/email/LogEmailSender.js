import EmailSender from './EmailSender.js';

/**
 * Tidak mengirim apa pun -- hanya mencatat subjek ke log. Default saat
 * EMAIL_PROVIDER belum diisi, supaya service bisa dicoba tanpa SMTP.
 * Alamat dan isi email sengaja tidak dicatat (data pribadi).
 */
class LogEmailSender extends EmailSender {
  #logger;

  constructor(logger) {
    super();
    this.#logger = logger;
  }

  async send({ subject }) {
    this.#logger.info({ subject }, 'email (mode log, tidak benar-benar dikirim)');
  }
}

export default LogEmailSender;
