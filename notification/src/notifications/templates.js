/**
 * Template email per perubahan status pengajuan.
 *
 * Isi email SENGAJA minim: nomor pengajuan, status, dan tautan ke aplikasi.
 * Tidak ada nominal pinjaman, penghasilan, skor, NIK, atau catatan/alasan
 * petugas -- email bukan kanal yang aman dan mudah diteruskan. Detailnya
 * dilihat setelah login.
 *
 * Mengembalikan null untuk transisi yang tidak dikirimi email.
 *
 * push() adalah versi push notification-nya: satu kalimat pendek tanpa nama
 * pemohon, karena push tampil di layar kunci HP.
 */

import { renderEmail, formatDate, formatDateTimeWib } from './emailLayout.js';

const TEMPLATES = {
  SUBMITTED: {
    id: 'APPLICATION_SUBMITTED',
    title: 'Pengajuan KPR Diterima',
    statusLabel: 'Diterima',
    subject: (no) => `Pengajuan KPR ${no} sudah kami terima`,
    push: (no) => `Pengajuan ${no} sudah kami terima. Unggah dokumen agar segera diverifikasi.`,
    lines: () => [
      'Pengajuan KPR kamu sudah kami terima.',
      'Langkah berikutnya: unggah KTP, NPWP, slip gaji 3 bulan terakhir, dan rekening koran 3 bulan lewat aplikasi agar pengajuan segera diverifikasi.',
    ],
  },
  DOCUMENT_VERIFICATION: {
    id: 'DOCUMENTS_IN_VERIFICATION',
    title: 'Dokumen Sedang Diverifikasi',
    statusLabel: 'Verifikasi dokumen',
    subject: (no) => `Dokumen pengajuan KPR ${no} sedang diverifikasi`,
    push: (no) => `Dokumen pengajuan ${no} sedang diverifikasi petugas.`,
    lines: () => [
      'Dokumen kamu sudah kami terima dan sedang diverifikasi oleh petugas.',
      'Kami akan mengabari kamu lagi setelah verifikasi selesai.',
    ],
  },
  REVISION_REQUESTED: {
    id: 'REVISION_REQUESTED',
    title: 'Perbaikan Dokumen Diperlukan',
    statusLabel: 'Perlu perbaikan dokumen',
    subject: (no) => `Pengajuan KPR ${no} memerlukan perbaikan dokumen`,
    push: (no, data) =>
      data.revisionDueDate
        ? `Pengajuan ${no} perlu perbaikan dokumen paling lambat ${formatDate(data.revisionDueDate)}.`
        : `Pengajuan ${no} perlu perbaikan dokumen. Buka aplikasi untuk detailnya.`,
    lines: (data) => [
      'Petugas meminta perbaikan dokumen untuk pengajuan kamu.',
      data.revisionDueDate
        ? `Kirim perbaikan paling lambat ${formatDate(data.revisionDueDate)} lewat aplikasi.`
        : 'Masuk ke aplikasi untuk melihat dokumen yang diminta dan mengunggah ulang.',
    ],
  },
  UNDER_REVIEW: {
    id: 'UNDER_REVIEW',
    title: 'Pengajuan Sedang Ditinjau',
    statusLabel: 'Ditinjau petugas',
    subject: (no) => `Pengajuan KPR ${no} sedang ditinjau`,
    push: (no) => `Dokumen pengajuan ${no} lengkap dan sedang ditinjau petugas.`,
    lines: () => [
      'Seluruh dokumen kamu sudah terverifikasi.',
      'Pengajuan kamu kini sedang ditinjau petugas untuk diputuskan.',
    ],
  },
  // APPROVED = persetujuan awal, bukan persetujuan kredit final. Jangan pakai
  // kata "disetujui" di judul, subjek, atau label (bhap-api README, Catatan produk).
  APPROVED: {
    id: 'APPLICATION_APPROVED',
    title: 'Pengajuan Mendapat Persetujuan Awal',
    statusLabel: 'Persetujuan awal',
    subject: (no) => `Pengajuan KPR ${no} mendapat persetujuan awal`,
    push: (no) => `Pengajuan KPR ${no} mendapat persetujuan awal. Petugas akan segera menghubungi kamu.`,
    lines: () => [
      'Selamat! Pengajuan KPR kamu mendapat persetujuan awal.',
      'Ini belum persetujuan kredit final. Petugas kami akan menghubungi kamu untuk langkah selanjutnya.',
    ],
  },
  REJECTED: {
    id: 'APPLICATION_REJECTED',
    title: 'Keputusan Pengajuan KPR',
    statusLabel: 'Belum dapat disetujui',
    subject: (no) => `Keputusan pengajuan KPR ${no}`,
    push: (no) => `Pengajuan KPR ${no} belum dapat disetujui. Buka aplikasi untuk informasi selengkapnya.`,
    lines: () => [
      'Mohon maaf, pengajuan KPR kamu belum dapat kami setujui saat ini.',
      'Masuk ke aplikasi untuk melihat saran dan informasi selengkapnya.',
    ],
  },
};

function pickTemplate({ toStatus }) {
  if (toStatus === 'DOCUMENT_REVISION') return TEMPLATES.REVISION_REQUESTED;
  // CREDIT_SCORING tidak dikirimi email: di bhap-api status ini langsung
  // berlanjut ke UNDER_REVIEW di transaksi yang sama (skor otomatis), jadi
  // pemohon akan menerima dua email berselang beberapa detik.
  return TEMPLATES[toStatus] ?? null;
}

/**
 * @param {{ applicationsId: number, applicationNumber: string, fromStatus: string|null,
 *           toStatus: string, applicant: { name: string } }} data
 * @param {{ appBaseUrl: string }} options
 * @returns {{ template: string, subject: string, text: string, html: string } | null}
 */
function renderApplicationStatusEmail(data, { appBaseUrl }) {
  const template = pickTemplate(data);
  if (!template) return null;

  const no = data.applicationNumber;
  const subject = template.subject(no);
  const { html, text } = renderEmail({
    subject,
    preheader: `${template.statusLabel} — pengajuan KPR ${no}`,
    title: template.title,
    greeting: `Halo ${data.applicant.name},`,
    paragraphs: template.lines(data),
    details: [
      ['Nomor pengajuan', no],
      ['Status', template.statusLabel],
    ],
    // Rute detail di web nasabah adalah /pengajuan/:id.
    cta: { label: 'Lihat pengajuan', url: `${appBaseUrl}/pengajuan/${data.applicationsId}` },
  });
  return { template: template.id, subject, text, html };
}

/**
 * Push notification untuk perubahan status, dengan template yang sama dengan
 * email (null = transisi ini tidak dikirimi). `data` dipakai aplikasi mobile
 * untuk membuka layar detail pengajuan saat notifikasi diketuk.
 *
 * @returns {{ template: string, title: string, body: string, data: Record<string, string> } | null}
 */
function renderApplicationStatusPush(data) {
  const template = pickTemplate(data);
  if (!template) return null;
  const no = data.applicationNumber;
  return {
    template: template.id,
    title: template.title,
    body: template.push(no, data),
    data: {
      type: 'APPLICATION_STATUS',
      applicationsId: String(data.applicationsId),
      applicationNumber: no,
      toStatus: data.toStatus,
    },
  };
}

/**
 * Email selamat datang setelah registrasi berhasil (event user.registered).
 * Tidak memuat kata sandi atau data lain selain nama dan email akun.
 *
 * @param {{ appUsersId: number, name: string, email: string }} data
 * @param {{ appBaseUrl: string, occurredAt: string }} options
 */
function renderWelcomeEmail(data, { appBaseUrl, occurredAt }) {
  const subject = 'Registrasi akun BHAP KPR BNI berhasil';
  const { html, text } = renderEmail({
    subject,
    preheader: 'Akunmu sudah aktif. Mulai simulasi dan ajukan KPR impianmu.',
    title: 'Registrasi Berhasil',
    greeting: `Halo ${data.name},`,
    paragraphs: [
      'Terima kasih telah mendaftar di BHAP KPR BNI. Akunmu sudah aktif dan siap digunakan untuk menghitung simulasi, memilih properti, hingga mengajukan KPR secara online.',
    ],
    details: [
      ['Nama', data.name],
      ['Email', data.email],
      ['Waktu registrasi', formatDateTimeWib(occurredAt)],
    ],
    steps: [
      'Masuk menggunakan email dan kata sandi yang kamu daftarkan.',
      'Berikan persetujuan berbagi data agar formulir pengajuan terisi otomatis.',
      'Hitung simulasi cicilan dan pilih properti yang sesuai kemampuanmu.',
      'Ajukan KPR dan unggah dokumen langsung dari aplikasi.',
    ],
    cta: { label: 'Masuk ke BHAP KPR', url: appBaseUrl },
    closing: [
      'Jika kamu tidak merasa melakukan pendaftaran ini, abaikan email ini dan segera hubungi kantor cabang BNI terdekat.',
    ],
  });
  return { template: 'USER_REGISTERED', subject, text, html };
}

/** Batas teks push agar tidak terpotong sembarangan di layar kunci. */
const PUSH_BODY_MAX = 150;

/**
 * Push pengumuman (event announcement.published). Isi lengkapnya dibaca
 * aplikasi dari Firestore lewat data.announcementId.
 */
function renderAnnouncementPush(data) {
  const text = data.body.replace(/\s+/g, ' ').trim();
  return {
    template: 'ANNOUNCEMENT',
    title: data.title,
    body: text.length > PUSH_BODY_MAX ? `${text.slice(0, PUSH_BODY_MAX - 1).trimEnd()}…` : text,
    data: { type: 'ANNOUNCEMENT', announcementId: data.announcementId, category: data.category },
  };
}

export { renderApplicationStatusEmail, renderApplicationStatusPush, renderWelcomeEmail, renderAnnouncementPush };
