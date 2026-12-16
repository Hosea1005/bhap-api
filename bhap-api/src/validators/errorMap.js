import { z } from 'zod';

/**
 * Pesan validasi berbahasa Indonesia, dengan nada yang sama dengan frontend
 * (shared/copy.id.ts): "Nama wajib diisi.", bukan "Required".
 *
 * Dipasang global sekali (z.setErrorMap) karena dipakai semua skema. Pesan
 * yang ditulis langsung di skema (.refine(..., 'pesan')) tetap menang.
 *
 * Label diambil dari nama field terakhir di path. Field yang belum terdaftar
 * memakai namanya sendiri, jadi lupa menambah label tidak membuat pesan
 * hilang, hanya kurang enak dibaca.
 */
const FIELD_LABELS = Object.freeze({
  name: 'Nama',
  email: 'Email',
  password: 'Kata sandi',
  phone: 'Nomor HP',
  page: 'Halaman',
  pageSize: 'Jumlah per halaman',
  q: 'Kata kunci',
  city: 'Kota',
  province: 'Provinsi',
  area: 'Area',
  address: 'Alamat',
  description: 'Deskripsi',
  price: 'Harga',
  propertyPrice: 'Harga properti',
  propertiesId: 'Properti',
  developersId: 'Developer',
  branchesId: 'Cabang',
  ratesId: 'Produk bunga',
  previousApplicationsId: 'Pengajuan sebelumnya',
  reuseDocumentIds: 'Dokumen yang dipakai ulang',
  tenorMonths: 'Tenor',
  dpPercentage: 'DP',
  dpSource: 'Sumber DP',
  monthlyIncome: 'Penghasilan bulanan',
  existingInstallment: 'Cicilan berjalan',
  birthDate: 'Tanggal lahir',
  maritalStatus: 'Status pernikahan',
  employmentStatus: 'Status pekerjaan',
  employmentDurationMonths: 'Masa kerja',
  companyName: 'Nama perusahaan',
  position: 'Jabatan',
  statementsAccepted: 'Pernyataan',
  docType: 'Jenis dokumen',
  verificationStatus: 'Status verifikasi',
  rejectionReason: 'Alasan penolakan',
  action: 'Keputusan',
  notes: 'Catatan',
  requestedDocs: 'Dokumen yang diminta',
  reason: 'Alasan',
  dueDate: 'Tenggat',
  approvedAmount: 'Plafon disetujui',
  suggestions: 'Saran',
  rateName: 'Nama produk',
  interestRate: 'Suku bunga',
  minTenorMonths: 'Tenor minimum',
  maxTenorMonths: 'Tenor maksimum',
  fixedPeriodMonths: 'Masa bunga tetap',
  effectiveDate: 'Tanggal berlaku',
  isActive: 'Status aktif',
  contactPerson: 'Narahubung',
  pksValidUntil: 'Masa berlaku PKS',
  bedrooms: 'Kamar tidur',
  bathrooms: 'Kamar mandi',
  landArea: 'Luas tanah',
  buildingArea: 'Luas bangunan',
  minBedrooms: 'Minimal kamar tidur',
  minPrice: 'Harga minimum',
  maxPrice: 'Harga maksimum',
  type: 'Tipe',
  status: 'Status',
  sort: 'Urutan',
  from: 'Tanggal awal',
  to: 'Tanggal akhir',
  simulationType: 'Jenis simulasi',
  isPrimary: 'Foto utama',
  displayOrder: 'Urutan foto',
  sortOrder: 'Urutan foto',
  channel: 'Kanal konfirmasi',
  pinToken: 'Token PIN',
  dsrLimitPercent: 'Batas DSR',
  dpMinPercent: 'DP minimum',
  dpMaxPercent: 'DP maksimum',
  minAgeYears: 'Umur minimum',
  maxFileSizeBytes: 'Ukuran file maksimum',
  previewDpPercent: 'DP pratinjau',
  previewTenorMonths: 'Tenor pratinjau',
  previewRatesId: 'Produk bunga pratinjau',
  estimatedProcessingDays: 'Estimasi hari proses',
  entityType: 'Jenis data',
  entityId: 'Id data',
  unread: 'Belum dibaca',
  includeInactive: 'Termasuk nonaktif',
  narrative: 'Ringkasan AI',
  id: 'Id',
  docId: 'Id dokumen',
  imageId: 'Id foto',
});

function labelFor(path) {
  const key = [...path].reverse().find((part) => typeof part === 'string');
  return FIELD_LABELS[key] ?? key ?? 'Isian';
}

const nf = new Intl.NumberFormat('id-ID');

function indonesianErrorMap(issue, ctx) {
  const label = labelFor(issue.path);
  switch (issue.code) {
    case z.ZodIssueCode.invalid_type:
      if (issue.received === 'undefined' || issue.received === 'null') {
        return { message: `${label} wajib diisi.` };
      }
      if (issue.expected === 'number' || issue.expected === 'integer') {
        return { message: `${label} harus berupa angka.` };
      }
      if (issue.expected === 'boolean') return { message: `${label} harus true atau false.` };
      return { message: `${label} formatnya belum sesuai.` };
    case z.ZodIssueCode.invalid_enum_value:
      return { message: `${label} harus salah satu dari: ${issue.options.join(', ')}.` };
    case z.ZodIssueCode.invalid_literal:
    case z.ZodIssueCode.invalid_union:
      return { message: `${label} belum sesuai.` };
    case z.ZodIssueCode.too_small:
      if (issue.type === 'string') {
        return Number(issue.minimum) <= 1
          ? { message: `${label} wajib diisi.` }
          : { message: `${label} minimal ${issue.minimum} karakter.` };
      }
      if (issue.type === 'array') {
        return { message: `${label} minimal berisi ${issue.minimum} data.` };
      }
      if (issue.type === 'date') return { message: `${label} terlalu awal.` };
      return {
        message: issue.inclusive
          ? `${label} minimal ${nf.format(Number(issue.minimum))}.`
          : `${label} harus lebih dari ${nf.format(Number(issue.minimum))}.`,
      };
    case z.ZodIssueCode.too_big:
      if (issue.type === 'string') return { message: `${label} maksimal ${issue.maximum} karakter.` };
      if (issue.type === 'array') return { message: `${label} maksimal berisi ${issue.maximum} data.` };
      return {
        message: issue.inclusive
          ? `${label} maksimal ${nf.format(Number(issue.maximum))}.`
          : `${label} harus kurang dari ${nf.format(Number(issue.maximum))}.`,
      };
    case z.ZodIssueCode.invalid_string:
      if (issue.validation === 'email') return { message: 'Format email belum benar.' };
      return { message: `${label} formatnya belum sesuai.` };
    case z.ZodIssueCode.not_multiple_of:
      return { message: `${label} harus kelipatan ${issue.multipleOf}.` };
    case z.ZodIssueCode.unrecognized_keys:
      return { message: `Isian tidak dikenal: ${issue.keys.join(', ')}.` };
    default:
      return { message: ctx.defaultError };
  }
}

z.setErrorMap(indonesianErrorMap);

export { indonesianErrorMap, FIELD_LABELS };
