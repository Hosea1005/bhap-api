/**
 * Kerangka email BHAP KPR dengan identitas visual BNI.
 *
 * Dibuat untuk klien email, bukan browser: tata letak tabel, gaya inline, lebar
 * 600 px, tanpa CSS eksternal, tanpa JavaScript, dan tanpa gambar dari internet
 * (sering diblokir klien email) -- wordmark BNI ditulis sebagai teks.
 * Setiap nilai dinamis di-escape. Versi teks biasa selalu ikut dibuat untuk
 * klien yang tidak menampilkan HTML.
 */

const COLORS = Object.freeze({
  teal: '#005E6A',
  tealDark: '#004A54',
  tealSoft: '#E6F2F3',
  orange: '#F15A23',
  text: '#1F2937',
  muted: '#6B7280',
  border: '#E5E7EB',
  page: '#F2F4F5',
  warnBg: '#FFF7ED',
  warnBorder: '#FDBA74',
});

const FONT = "'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

const SECURITY_NOTICE =
  'BNI tidak pernah meminta kata sandi, PIN, atau kode OTP melalui email, telepon, maupun pesan singkat. Jangan berikan data tersebut kepada siapa pun.';
const AUTO_NOTICE = 'Email ini dikirim otomatis oleh sistem BHAP KPR BNI. Mohon tidak membalas email ini.';
const LEGAL =
  'PT Bank Negara Indonesia (Persero) Tbk terdaftar dan diawasi oleh Otoritas Jasa Keuangan (OJK) serta merupakan peserta penjaminan Lembaga Penjamin Simpanan (LPS).';

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const paragraph = (text) =>
  `<p style="margin:0 0 16px;font-family:${FONT};font-size:15px;line-height:24px;color:${COLORS.text}">${escapeHtml(text)}</p>`;

function detailsBox(details) {
  if (!details?.length) return '';
  const rows = details
    .map(
      ([label, value]) => `<tr>
<td style="padding:6px 0;font-family:${FONT};font-size:13px;color:${COLORS.muted};width:40%;vertical-align:top">${escapeHtml(label)}</td>
<td style="padding:6px 0;font-family:${FONT};font-size:14px;color:${COLORS.text};font-weight:600;vertical-align:top">${escapeHtml(value)}</td>
</tr>`
    )
    .join('\n');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${COLORS.tealSoft};border-left:4px solid ${COLORS.teal};border-radius:6px;margin:4px 0 24px">
<tr><td style="padding:14px 18px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${rows}
</table>
</td></tr>
</table>`;
}

function stepsList(title, steps) {
  if (!steps?.length) return '';
  const rows = steps
    .map(
      (step, i) => `<tr>
<td width="36" style="padding:0 0 12px;vertical-align:top">
<div style="width:26px;height:26px;line-height:26px;border-radius:13px;background:${COLORS.orange};color:#ffffff;text-align:center;font-family:${FONT};font-size:13px;font-weight:700">${i + 1}</div>
</td>
<td style="padding:3px 0 12px;font-family:${FONT};font-size:14px;line-height:21px;color:${COLORS.text};vertical-align:top">${escapeHtml(step)}</td>
</tr>`
    )
    .join('\n');
  return `<p style="margin:8px 0 12px;font-family:${FONT};font-size:15px;font-weight:700;color:${COLORS.teal}">${escapeHtml(title)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 12px">
${rows}
</table>`;
}

function button(cta) {
  if (!cta) return '';
  const url = escapeHtml(cta.url);
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px">
<tr><td style="border-radius:6px;background:${COLORS.orange}">
<a href="${url}" target="_blank" style="display:inline-block;padding:13px 28px;font-family:${FONT};font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:6px">${escapeHtml(cta.label)}</a>
</td></tr>
</table>
<p style="margin:0 0 20px;font-family:${FONT};font-size:12px;line-height:18px;color:${COLORS.muted}">Jika tombol tidak berfungsi, salin tautan berikut ke browser:<br><a href="${url}" style="color:${COLORS.teal};word-break:break-all">${url}</a></p>`;
}

/**
 * @param {{
 *   subject: string, preheader: string, title: string, greeting: string,
 *   paragraphs: string[], details?: [string, string][],
 *   stepsTitle?: string, steps?: string[],
 *   cta?: { label: string, url: string }, closing?: string[], now?: Date
 * }} c
 * @returns {{ html: string, text: string }}
 */
function renderEmail(c) {
  const year = (c.now ?? new Date()).getFullYear();

  const html = `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<title>${escapeHtml(c.subject)}</title>
</head>
<body style="margin:0;padding:0;background:${COLORS.page}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${escapeHtml(c.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${COLORS.page}">
<tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">

<tr><td style="background:${COLORS.teal};border-radius:10px 10px 0 0;padding:22px 32px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="font-family:${FONT};font-size:28px;font-weight:800;letter-spacing:2px;color:#ffffff">BNI</td>
<td align="right" style="font-family:${FONT};font-size:12px;line-height:16px;color:#CDE5E8">BHAP<br><span style="color:#ffffff;font-weight:600">KPR Digital</span></td>
</tr></table>
</td></tr>
<tr><td style="background:${COLORS.orange};height:4px;line-height:4px;font-size:0">&nbsp;</td></tr>

<tr><td style="background:#ffffff;padding:32px 32px 8px">
<h1 style="margin:0 0 20px;font-family:${FONT};font-size:22px;line-height:30px;color:${COLORS.teal}">${escapeHtml(c.title)}</h1>
${paragraph(c.greeting)}
${c.paragraphs.map(paragraph).join('\n')}
${detailsBox(c.details)}
${stepsList(c.stepsTitle ?? 'Langkah selanjutnya', c.steps)}
${button(c.cta)}
${(c.closing ?? []).map(paragraph).join('\n')}
<p style="margin:0 0 24px;font-family:${FONT};font-size:15px;line-height:24px;color:${COLORS.text}">Salam hangat,<br><strong>Tim BHAP KPR BNI</strong></p>
</td></tr>

<tr><td style="background:#ffffff;padding:0 32px 28px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${COLORS.warnBg};border:1px solid ${COLORS.warnBorder};border-radius:6px">
<tr><td style="padding:12px 16px;font-family:${FONT};font-size:12px;line-height:18px;color:#7C2D12"><strong>Jaga keamanan akunmu.</strong> ${escapeHtml(SECURITY_NOTICE)}</td></tr>
</table>
</td></tr>

<tr><td style="background:${COLORS.tealDark};border-radius:0 0 10px 10px;padding:20px 32px">
<p style="margin:0 0 8px;font-family:${FONT};font-size:12px;line-height:18px;color:#CDE5E8">${escapeHtml(AUTO_NOTICE)}</p>
<p style="margin:0 0 8px;font-family:${FONT};font-size:11px;line-height:17px;color:#9FC7CC">${escapeHtml(LEGAL)}</p>
<p style="margin:0;font-family:${FONT};font-size:11px;color:#9FC7CC">&copy; ${year} PT Bank Negara Indonesia (Persero) Tbk</p>
</td></tr>

</table>
</td></tr>
</table>
</body>
</html>`;

  const text = [
    c.title.toUpperCase(),
    '',
    c.greeting,
    '',
    ...c.paragraphs.flatMap((p) => [p, '']),
    ...(c.details?.length ? [...c.details.map(([label, value]) => `${label}: ${value}`), ''] : []),
    ...(c.steps?.length ? [`${c.stepsTitle ?? 'Langkah selanjutnya'}:`, ...c.steps.map((s, i) => `${i + 1}. ${s}`), ''] : []),
    ...(c.cta ? [`${c.cta.label}: ${c.cta.url}`, ''] : []),
    ...(c.closing ?? []).flatMap((p) => [p, '']),
    'Salam hangat,',
    'Tim BHAP KPR BNI',
    '',
    '---',
    SECURITY_NOTICE,
    AUTO_NOTICE,
    LEGAL,
  ].join('\n');

  return { html, text };
}

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

/** '2026-12-15' -> '15 Desember 2026' */
function formatDate(value) {
  const [year, month, day] = value.split('-').map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

/** ISO UTC -> '10 Desember 2026, 09.46 WIB' (WIB = UTC+7, tanpa DST). */
function formatDateTimeWib(iso) {
  const wib = new Date(Date.parse(iso) + 7 * 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${wib.getUTCDate()} ${MONTHS[wib.getUTCMonth()]} ${wib.getUTCFullYear()}, ${pad(wib.getUTCHours())}.${pad(wib.getUTCMinutes())} WIB`;
}

const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

/** ISO -> 'Senin, 14 Desember 2026 pukul 10.00 WIB' (format jadwal akad, sama dengan bhap-api). */
function formatAkadWib(iso) {
  const wib = new Date(Date.parse(iso) + 7 * 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${DAYS[wib.getUTCDay()]}, ${wib.getUTCDate()} ${MONTHS[wib.getUTCMonth()]} ${wib.getUTCFullYear()} pukul ${pad(wib.getUTCHours())}.${pad(wib.getUTCMinutes())} WIB`;
}

export { renderEmail, escapeHtml, formatDate, formatDateTimeWib, formatAkadWib, COLORS };
