/**
 * Ringkasan dan status sukses tiap route -- satu-satunya hal yang tidak bisa
 * diturunkan dari kode. Peran, autentikasi, parameter, dan bentuk body dibaca
 * langsung dari router (lihat openapi.js).
 *
 * test/http/docs.test.js gagal kalau ada route yang belum terdaftar di sini,
 * atau entri yang route-nya sudah tidak ada.
 */
export default Object.freeze({
  'GET /health': ['Status API dan koneksi database (503 bila database mati)'],

  'POST /auth/register': ['Daftar sebagai nasabah', 201],
  'POST /auth/login': ['Login; dibatasi 5 percobaan per 15 menit per email'],
  'POST /auth/refresh': ['Access token baru; refresh token dari cookie atau body'],
  'POST /auth/logout': ['Hapus cookie refresh token', 204],

  'GET /users/me': ['Profil sendiri'],
  'PATCH /users/me': ['Ubah nama atau telepon'],
  'PATCH /users/me/password': ['Ganti password', 204],
  'GET /users': ['Daftar pengguna'],
  'POST /users': ['Buat akun dengan peran tertentu, termasuk STAFF', 201],
  'PATCH /users/:id/status': ['Aktifkan atau nonaktifkan akun'],
  'PATCH /users/:id/role': ['Ubah peran; nasabah yang punya pengajuan ditolak'],

  'GET /developers': ['Daftar developer'],
  'GET /developers/:id': ['Detail developer'],
  'POST /developers': ['Tambah developer', 201],
  'PATCH /developers/:id': ['Ubah developer'],

  'GET /rates': ['Daftar produk bunga aktif; includeInactive=true hanya berlaku dengan token ADMIN'],
  'GET /rates/:id': ['Detail produk bunga'],
  'POST /rates': ['Tambah produk bunga', 201],
  'PATCH /rates/:id': ['Ubah produk bunga'],

  'GET /properties': ['Showcase properti; status=ALL atau INACTIVE hanya berlaku dengan token ADMIN'],
  'GET /properties/:id': ['Detail properti, developer, dan galeri foto'],
  'POST /properties': ['Tambah properti', 201],
  'PATCH /properties/:id': ['Ubah data properti'],
  'PATCH /properties/:id/status': ['Ubah status; INACTIVE ditolak bila ada pengajuan aktif'],
  'DELETE /properties/:id': [
    'Hapus properti; ditolak bila ada pengajuan aktif, INACTIVE bila punya riwayat',
  ],

  'GET /properties/:id/images': ['Daftar foto properti'],
  'GET /properties/:id/images/:imageId/file': ['Berkas foto'],
  'POST /properties/:id/images': ['Unggah foto properti', 201],
  'PATCH /properties/:id/images/:imageId/primary': ['Jadikan foto utama'],
  'DELETE /properties/:id/images/:imageId': ['Hapus foto selain foto utama', 204],

  'POST /simulations/installment': ['Simulasi cicilan'],
  'POST /simulations/affordability': ['Cek kemampuan'],
  'POST /simulations': ['Simpan simulasi', 201],
  'GET /simulations': ['Simulasi tersimpan milik sendiri'],
  'DELETE /simulations/:id': ['Hapus simulasi milik sendiri', 204],

  'POST /applications': ['Buat pengajuan KPR', 201],
  'GET /applications': ['Daftar pengajuan; nasabah hanya melihat miliknya'],
  'GET /applications/:id': ['Detail pengajuan, dokumen, skor, dan simulasi terkait (pemilik, STAFF, ADMIN); STAFF juga menerima applicant.identity'],
  'GET /applications/:id/timeline': ['Linimasa status (pemilik, STAFF, ADMIN)'],

  'POST /applications/:id/documents': ['Unggah dokumen (pemilik)', 201],
  'GET /applications/:id/documents': ['Daftar dokumen (pemilik, STAFF, ADMIN)'],
  'GET /applications/:id/documents/:docId/file': ['Unduh dokumen (pemilik, STAFF, ADMIN)'],
  'PATCH /applications/:id/documents/:docId/verify': [
    'Verifikasi dokumen; dokumen terakhir memicu scoring otomatis',
  ],
  'POST /applications/:id/documents/:docId/assist': [
    'Saran AI: ekstrak data dokumen & bandingkan dengan data pengajuan; data KTP/NPWP disimpan ke profil pemohon (tidak mengubah status, butuh GEMINI_API_KEY)',
  ],

  'POST /applications/:id/score': ['Hitung ulang skor sebelum keputusan', 201],
  'GET /applications/:id/score': ['Skor terbaru beserta rinciannya (pemilik, STAFF, ADMIN)'],
  'GET /applications/:id/score/explain': [
    'Narasi AI dari skor terakhir, tidak mengubah angka (butuh GEMINI_API_KEY)',
  ],
  'POST /applications/:id/decision': [
    'Keputusan; notes wajib untuk menyetujui risiko HIGH',
  ],
  'POST /applications/:id/decision/draft-notes': [
    'Draft catatan keputusan dari AI; staf tetap mengirim lewat endpoint decision (butuh GEMINI_API_KEY)',
  ],

  'GET /dashboard/summary': ['Ringkasan pengajuan; from/to berdasarkan tanggal pengajuan'],
  'GET /dashboard/by-city': ['Ringkasan per kota'],
  'GET /dashboard/pipeline': ['Jumlah dan umur pengajuan per status'],

  'POST /applications/:id/identity-check': [
    'Verifikasi NIK ke Dukcapil & bandingkan dengan data pengajuan (saran saja; EKYC_PROVIDER=mock untuk dummy ~3 detik, atau EKYC_API_KEY untuk vendor asli)',
  ],
  'POST /applications/:id/credit-bureau-check': [
    'Cek riwayat kredit ke biro kredit berlisensi; bukan akses langsung SLIK OJK (saran saja; SLIK_OJK_PROVIDER=mock untuk dummy ~3 detik, atau SLIK_OJK_API_KEY untuk vendor asli)',
  ],
});
