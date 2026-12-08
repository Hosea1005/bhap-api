/**
 * Template email per perubahan status pengajuan.
 *
 * Isi email SENGAJA minim: nomor pengajuan, status, dan tautan ke aplikasi.
 * Tidak ada nominal pinjaman, penghasilan, skor, NIK, atau catatan/alasan
 * petugas -- email bukan kanal yang aman dan mudah diteruskan. Detailnya
 * dilihat setelah login.
 *
 * Mengembalikan null untuk transisi yang tidak dikirimi email.
 */

const TEMPLATES = {
  SUBMITTED: {
    id: 'APPLICATION_SUBMITTED',
    subject: (no) => `Pengajuan KPR ${no} sudah kami terima`,
    lines: [
      'Pengajuan KPR Anda sudah kami terima.',
      'Langkah berikutnya: unggah dokumen KTP, NPWP, dan slip gaji melalui aplikasi agar pengajuan dapat segera diverifikasi.',
    ],
  },
  DOCUMENT_VERIFICATION: {
    id: 'DOCUMENTS_IN_VERIFICATION',
    subject: (no) => `Dokumen pengajuan KPR ${no} sedang diverifikasi`,
    lines: [
      'Dokumen Anda sudah kami terima dan sedang diverifikasi oleh petugas.',
      'Kami akan mengabari Anda kembali setelah verifikasi selesai.',
    ],
  },
  REVISION_REQUESTED: {
    id: 'REVISION_REQUESTED',
    subject: (no) => `Pengajuan KPR ${no} memerlukan perbaikan dokumen`,
    lines: [
      'Petugas meminta perbaikan dokumen untuk pengajuan Anda.',
      'Silakan masuk ke aplikasi untuk melihat catatan petugas dan mengunggah ulang dokumen yang diminta.',
    ],
  },
  UNDER_REVIEW: {
    id: 'UNDER_REVIEW',
    subject: (no) => `Pengajuan KPR ${no} sedang ditinjau`,
    lines: [
      'Seluruh dokumen Anda sudah terverifikasi.',
      'Pengajuan Anda kini sedang ditinjau oleh petugas untuk diputuskan.',
    ],
  },
  APPROVED: {
    id: 'APPLICATION_APPROVED',
    subject: (no) => `Selamat, pengajuan KPR ${no} disetujui`,
    lines: [
      'Selamat! Pengajuan KPR Anda telah disetujui.',
      'Petugas kami akan menghubungi Anda untuk langkah selanjutnya.',
    ],
  },
  REJECTED: {
    id: 'APPLICATION_REJECTED',
    subject: (no) => `Keputusan pengajuan KPR ${no}`,
    lines: [
      'Mohon maaf, pengajuan KPR Anda belum dapat kami setujui saat ini.',
      'Silakan masuk ke aplikasi untuk melihat informasi selengkapnya.',
    ],
  },
};

function pickTemplate({ fromStatus, toStatus }) {
  // Diminta revisi: dari UNDER_REVIEW kembali ke DOCUMENT_VERIFICATION.
  if (toStatus === 'DOCUMENT_VERIFICATION' && fromStatus === 'UNDER_REVIEW') {
    return TEMPLATES.REVISION_REQUESTED;
  }
  // CREDIT_SCORING tidak dikirimi email: di bhap-api status ini langsung
  // berlanjut ke UNDER_REVIEW di transaksi yang sama (skor otomatis), jadi
  // pemohon akan menerima dua email berselang beberapa detik.
  return TEMPLATES[toStatus] ?? null;
}

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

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
  const link = `${appBaseUrl}/applications/${data.applicationsId}`;
  const subject = template.subject(no);
  const greeting = `Halo ${data.applicant.name},`;
  const footer = 'Email ini dikirim otomatis, mohon tidak membalas email ini.';

  const text = [
    greeting,
    '',
    ...template.lines,
    '',
    `Nomor pengajuan: ${no}`,
    `Lihat pengajuan: ${link}`,
    '',
    footer,
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="id"><body style="font-family:Arial,sans-serif;color:#1f2937;line-height:1.5">
<p>${escapeHtml(greeting)}</p>
${template.lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('\n')}
<p>Nomor pengajuan: <strong>${escapeHtml(no)}</strong></p>
<p><a href="${escapeHtml(link)}" style="background:#f15a23;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Lihat pengajuan</a></p>
<p style="color:#6b7280;font-size:12px">${escapeHtml(footer)}</p>
</body></html>`;

  return { template: template.id, subject, text, html };
}

export { renderApplicationStatusEmail };
