import BaseRepository from '../database/BaseRepository.js';
import { plain } from '../database/mapper.js';
import { AppUser, Application, InboxNotification, StatusHistory } from '../database/models/index.js';
import pii from '../database/pii.js';
import { inboxCopyFor, isInternalTransition } from '../models/inboxNotification.js';
import { formatAkadWib } from '../models/akad.js';
import { TIMELINE_EVENT } from '../constants.js';

const BULAN = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

/**
 * Kolom DATE -> "5 Januari 2027" (sama dengan TO_CHAR(..., 'FMDD Month YYYY',
 * 'NLS_DATE_LANGUAGE=INDONESIAN')). Komponen dibaca UTC: kolom DATE sudah
 * dikoreksi ke UTC oleh connection.js. null -> '-'.
 */
function formatTanggal(value) {
  if (!value) return '-';
  const date = value instanceof Date ? value : new Date(value);
  return `${date.getUTCDate()} ${BULAN[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

class StatusHistoryRepository {
  #db = new BaseRepository();
  #outbox;

  /** @param {{ outbox: import('./outboxRepository.js').default }} deps */
  constructor({ outbox }) {
    this.#outbox = outbox;
  }

  /**
   * Mencatat satu baris timeline.
   *
   * Perpindahan status (event kosong) juga mencatat event outbox (email) dan
   * notifikasi in-app di transaksi yang sama: satu tempat yang menjamin "tidak
   * ada perubahan status tanpa notifikasi", dan keduanya ikut batal kalau
   * transaksinya di-rollback.
   *
   * Baris aktivitas dokumen (event DOCUMENT_UPLOADED/VERIFIED/REJECTED) hanya
   * masuk timeline, dengan fromStatus = toStatus = status saat itu.
   *
   * Pengecualian (35 §9): perpindahan internal analis <-> pemutus tidak
   * membuat event maupun notifikasi. Sebaliknya, AKAD_RESCHEDULED (status
   * tidak berubah) tetap memberi tahu nasabah dengan template ubah jadwal.
   *
   * @param {{applicationsId: number, fromStatus?: string|null, toStatus: string,
   *          changedBy?: number|null, notes?: string|null, actorRole?: string,
   *          event?: string|null, docType?: string|null,
   *          akad?: {scheduledAt: Date|string, branchName: string}|null,
   *          notify?: boolean}} entry
   *   akad: jadwal yang berlaku, untuk notifikasi AKAD_SCHEDULED dan AKAD_RESCHEDULED.
   *   notify: false = hanya baris timeline (mis. ubah jadwal tanpa ganti waktu/tempat).
   */
  async create({ applicationsId, fromStatus, toStatus, changedBy, notes, actorRole, event, docType, akad, notify = true }, tx) {
    await this.#db.run(() =>
      StatusHistory.create(
        {
          applicationsId,
          fromStatus: fromStatus ?? null,
          toStatus,
          changedBy: changedBy ?? null,
          notes: notes ? String(notes).slice(0, 500) : null,
          actorRole: actorRole ?? null,
          event: event ?? null,
          docType: docType ?? null,
        },
        BaseRepository.options(tx)
      )
    );
    const rescheduled = event === TIMELINE_EVENT.AKAD_RESCHEDULED;
    if (!notify || (event && !rescheduled)) return;
    if (isInternalTransition(fromStatus, toStatus)) return;

    await this.#outbox.addApplicationStatusChanged({ applicationsId, fromStatus, toStatus, akad }, tx);
    await this.#addInboxNotification(applicationsId, toStatus, tx, { rescheduled, akad });
  }

  /**
   * Salinan pesan in-app untuk pemohon; {no} dan {tgl} diisi dari pengajuan,
   * {waktu} dan {cabang} dari jadwal akad.
   */
  async #addInboxNotification(applicationsId, toStatus, tx, { rescheduled = false, akad = null } = {}) {
    const copy = inboxCopyFor(toStatus, { rescheduled });
    if (!copy) return;

    const application = await this.#db.run(() =>
      Application.findByPk(applicationsId, {
        attributes: ['applicationsId', 'appUsersId', 'applicationNumber', 'revisionDueDate'],
        raw: true,
        ...BaseRepository.options(tx),
      })
    );
    if (!application) return;

    const body = copy.body
      .replaceAll('{no}', application.applicationNumber)
      .replaceAll('{tgl}', formatTanggal(application.revisionDueDate))
      .replaceAll('{waktu}', akad?.scheduledAt ? formatAkadWib(akad.scheduledAt) : '-')
      .replaceAll('{cabang}', akad?.branchName ?? 'cabang');

    await this.#db.run(() =>
      InboxNotification.create(
        {
          appUsersId: application.appUsersId,
          applicationsId: application.applicationsId,
          type: copy.type,
          title: copy.title,
          body,
        },
        BaseRepository.options(tx)
      )
    );
  }

  /** Timeline M1, urut waktu naik. actorRole SYSTEM bila tanpa pelaku. */
  async listByApplication(applicationsId) {
    const rows = await this.#db.run(() =>
      StatusHistory.findAll({
        attributes: ['fromStatus', 'toStatus', 'changedAt', 'actorRole', 'notes', 'event', 'docType'],
        include: [{ model: AppUser, as: 'actor', attributes: ['name', 'role'], required: false }],
        where: { applicationsId },
        order: [['changedAt', 'ASC'], ['statusHistoryId', 'ASC']],
        raw: true,
        nest: true,
      })
    );
    return rows.map((row) => {
      const { actor, ...r } = plain(row);
      return {
        fromStatus: r.fromStatus ?? null,
        toStatus: r.toStatus,
        changedAt: r.changedAt,
        changedByName: pii().decrypt(actor?.name ?? null),
        actorRole: r.actorRole ?? actor?.role ?? 'SYSTEM',
        notes: r.notes ?? null,
        event: r.event ?? null,
        docType: r.docType ?? null,
      };
    });
  }
}

export { formatTanggal };
export default StatusHistoryRepository;
