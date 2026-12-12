-- Riwayat notifikasi tidak menyimpan email penerima utuh: cukup b***@example.com.
-- notificationService sudah menyimpan versi ter-mask untuk baris baru; skrip ini
-- me-mask baris lama. Pengiriman ulang memakai alamat dari event RabbitMQ,
-- bukan kolom ini, jadi tidak ada yang rusak.
--
-- Aman dijalankan berkali-kali.

UPDATE gry_notifications
   SET recipient_email = SUBSTR(recipient_email, 1, 1) || '***' ||
                         SUBSTR(recipient_email, INSTR(recipient_email, '@'))
 WHERE INSTR(recipient_email, '@') > 1
   AND recipient_email NOT LIKE '_***@%';

COMMIT;
