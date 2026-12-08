/**
 * Kontrak pengirim email. NotificationService hanya mengenal ini, jadi
 * SMTP, layanan email (SES, Brevo, ...) atau mode log bisa ditukar tanpa
 * mengubah logika notifikasi.
 */
class EmailSender {
  /** @param {{ to: string, subject: string, text: string, html: string }} message */
  async send(message) {
    throw new Error('EmailSender.send() belum diimplementasikan.');
  }

  async close() {}
}

export default EmailSender;
