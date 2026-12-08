import nodemailer from 'nodemailer';

import EmailSender from './EmailSender.js';

/**
 * Kirim lewat SMTP. Dev: Mailpit (docker-compose) di localhost:1025 tanpa
 * login; produksi: SMTP layanan email (SES, Brevo, Mailgun, ...).
 * Error SMTP dilempar apa adanya -- konsumen yang memutuskan retry.
 */
class SmtpEmailSender extends EmailSender {
  #transport;
  #from;

  constructor({ host, port, secure, user, password }, from) {
    super();
    this.#from = from;
    this.#transport = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: user ? { user, pass: password } : undefined,
      pool: true,
      maxConnections: 2,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }

  async send({ to, subject, text, html }) {
    await this.#transport.sendMail({ from: this.#from, to, subject, text, html });
  }

  async close() {
    this.#transport.close();
  }
}

export default SmtpEmailSender;
