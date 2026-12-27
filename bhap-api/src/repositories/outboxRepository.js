import { randomUUID } from 'node:crypto';

import BaseRepository from '../database/BaseRepository.js';
import { toCamel, toDateOnly } from '../database/mapper.js';
import { AppUser, Application, OutboxEvent } from '../database/models/index.js';
import DeviceRepository from './deviceRepository.js';
import { now, literal } from '../database/sql.js';
import pii from '../database/pii.js';
import { currentTraceId } from '../utils/requestContext.js';

/** Nama event yang dikirim ke RabbitMQ (juga routing key-nya). */
const EVENT_TYPES = Object.freeze({
  APPLICATION_STATUS_CHANGED: 'application.status_changed',
  ANNOUNCEMENT_PUBLISHED: 'announcement.published',
});

/**
 * Tabel gry_outbox_events (sql/11-outbox.sql). Lihat komentar di skrip itu
 * untuk alasan pola outbox.
 */
class OutboxRepository {
  #db = new BaseRepository();
  #devices = new DeviceRepository();

  /**
   * Mencatat event perubahan status pengajuan. WAJIB dipanggil dengan tx yang
   * sama dengan perubahan statusnya -- itu inti pola outbox.
   *
   * Payload dibangun dari baris pengajuan dan akun pemohon yang dibaca di
   * transaksi yang sama. Catatan staf (notes) sengaja TIDAK ikut: bisa memuat
   * alasan penolakan yang sensitif, dan event ini berakhir di email. Nama dan
   * email pemohon disalin apa adanya dari gry_app_users, yaitu TERENKRIPSI;
   * relay mendekripsinya tepat sebelum publish (lockPending).
   */
  async addApplicationStatusChanged({ applicationsId, fromStatus, toStatus, akad = null }, tx) {
    const application = await this.#db.run(() =>
      Application.findByPk(applicationsId, {
        attributes: ['applicationsId', 'applicationNumber', 'revisionDueDate'],
        include: [{ model: AppUser, as: 'applicant', attributes: ['appUsersId', 'name', 'email'], required: true }],
        raw: true,
        nest: true,
        ...BaseRepository.options(tx),
      })
    );
    // Tidak ada berarti pengajuannya tidak ada -- bug pemanggil. Melempar
    // membatalkan transaksi, jadi tidak ada perubahan status tanpa event.
    if (!application) {
      throw new Error(`Event outbox tidak tercatat: pengajuan ${applicationsId} tidak ditemukan.`);
    }

    // Kunci, urutan, dan null sama dengan JSON_OBJECT(... NULL ON NULL)
    // versi SQL sebelumnya, ditambah devices untuk push.
    const payload = {
      applicationsId: application.applicationsId,
      applicationNumber: application.applicationNumber,
      fromStatus: fromStatus ?? null,
      toStatus,
      revisionDueDate: toDateOnly(application.revisionDueDate),
      // Jadwal akad (dijadwalkan atau diubah). Waktu dalam UTC; template
      // notification-service mengubahnya ke WIB. Catatan petugas tidak ikut.
      ...(akad
        ? { akad: { scheduledAt: new Date(akad.scheduledAt).toISOString(), branchName: akad.branchName } }
        : {}),
      applicant: {
        appUsersId: application.applicant.appUsersId,
        name: application.applicant.name ?? null,
        email: application.applicant.email ?? null,
      },
      // Tujuan push (HP nasabah) ikut di event supaya notification-service
      // tidak membaca gry_devices milik bhap-api. [] = tanpa push.
      devices: await this.#devices.listPushTargets(application.applicant.appUsersId, tx),
    };

    await this.#db.run(() =>
      OutboxEvent.create(
        {
          eventId: randomUUID(),
          eventType: EVENT_TYPES.APPLICATION_STATUS_CHANGED,
          traceId: currentTraceId(),
          payload: JSON.stringify(payload),
        },
        BaseRepository.options(tx)
      )
    );
  }

  /**
   * Pengumuman baru tampil: notification-service mengirim push ke topik FCM
   * "announcements" (semua HP). Tanpa data pribadi. Ditulis tanpa transaksi
   * karena pengumumannya sendiri disimpan di Firestore, bukan di Oracle.
   */
  async addAnnouncementPublished({ announcementId, title, body, category }) {
    await this.#db.run(() =>
      OutboxEvent.create({
        eventId: randomUUID(),
        eventType: EVENT_TYPES.ANNOUNCEMENT_PUBLISHED,
        traceId: currentTraceId(),
        payload: JSON.stringify({ announcementId, title, body, category }),
      })
    );
  }

  /**
   * Mengambil dan MENGUNCI event yang belum terkirim, urut dari yang terlama.
   * SKIP LOCKED: kalau bhap-api berjalan lebih dari satu instance, setiap
   * relay mengambil baris yang berbeda. Kunci bertahan sampai tx di-commit.
   *
   * Satu-satunya SQL mentah di repository: Oracle menolak FETCH FIRST
   * bersama FOR UPDATE, jadi batasnya memakai opsi driver maxRows -- opsi yang
   * tidak tersedia lewat Sequelize. Koneksinya tetap koneksi transaksi
   * Sequelize (tx.connection dari UnitOfWork).
   */
  async lockPending(limit, tx) {
    const result = await this.#db.run(() =>
      tx.connection.execute(
        `SELECT outbox_events_id, event_id, event_type, payload, trace_id, created_at, attempts
           FROM gry_outbox_events
          WHERE published_at IS NULL
          ORDER BY outbox_events_id
            FOR UPDATE SKIP LOCKED`,
        {},
        { maxRows: limit, autoCommit: false }
      )
    );
    // Nama dan email pemohon tersalin ke payload dalam bentuk terenkripsi
    // (dari gry_app_users); konsumen RabbitMQ menerima nilai aslinya.
    return BaseRepository.all(result, (row) => {
      const r = toCamel(row);
      const payload = typeof r.payload === 'string' ? JSON.parse(r.payload) : r.payload;
      return { ...r, payload: pii().decryptDeep(payload) };
    });
  }

  async markPublished(outboxEventsId, tx) {
    await this.#db.run(() =>
      OutboxEvent.update(
        { publishedAt: now(), attempts: literal('ATTEMPTS + 1'), lastError: null },
        { where: { outboxEventsId }, ...BaseRepository.options(tx) }
      )
    );
  }

  async markFailed(outboxEventsId, message, tx) {
    await this.#db.run(() =>
      OutboxEvent.update(
        { attempts: literal('ATTEMPTS + 1'), lastError: String(message ?? '').slice(0, 500) },
        { where: { outboxEventsId }, ...BaseRepository.options(tx) }
      )
    );
  }
}

export { EVENT_TYPES };
export default OutboxRepository;
