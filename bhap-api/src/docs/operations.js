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

  'GET /branches': ['Daftar cabang pemroses (publik); includeInactive=true hanya dengan token ADMIN'],
  'POST /branches': ['Tambah cabang', 201],
  'PATCH /branches/:id': ['Ubah / nonaktifkan cabang'],

  'GET /developers': ['Daftar developer; publik {developersId, name, description, logoUrl, propertyCount}, STAFF/ADMIN lengkap + meta'],
  'GET /developers/:id': ['Detail developer'],
  'POST /developers': ['Tambah developer', 201],
  'PATCH /developers/:id': ['Ubah developer'],
  'POST /developers/:id/logo': ['Unggah / ganti logo developer (JPG/PNG, sisi terpendek min. 64 px)'],
  'DELETE /developers/:id/logo': ['Hapus logo developer', 204],
  'GET /developers/:id/logo/file': ['Berkas logo developer (publik)'],

  'GET /announcements': ['Pengumuman yang tampil (publik); token ADMIN + includeInactive=true menampilkan semua'],
  'GET /announcements/:id': ['Detail pengumuman (publik)'],
  'POST /announcements': ['Buat pengumuman (Firestore) dan kirim push ke semua HP', 201],
  'PATCH /announcements/:id': ['Ubah / nonaktifkan pengumuman; notify=true mengirim push lagi'],
  'DELETE /announcements/:id': ['Hapus pengumuman', 204],

  'GET /rates': ['Daftar produk bunga aktif; includeInactive=true hanya berlaku dengan token ADMIN'],
  'GET /rates/:id': ['Detail produk bunga'],
  'POST /rates': ['Tambah produk bunga', 201],
  'PATCH /rates/:id': ['Ubah produk bunga (tercatat di audit)'],

  'GET /simulation-parameters': ['Aturan simulasi: DSR, DP, tenor, umur, ukuran file, asumsi pratinjau'],
  'PATCH /simulation-parameters': ['Ubah aturan simulasi (tercatat di audit)'],

  'GET /properties': ['Showcase properti; status=ALL/SOLD/INACTIVE hanya berlaku dengan token ADMIN'],
  'GET /properties/locations': ['Kota yang punya properti tersedia, beserta jumlahnya'],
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
  'DELETE /properties/:id/images/:imageId': ['Hapus foto; foto berikutnya otomatis jadi utama', 204],

  'POST /simulations/installment': ['Simulasi cicilan'],
  'POST /simulations/affordability': ['Cek kemampuan'],
  'POST /simulations': ['Simpan simulasi', 201],
  'GET /simulations': ['Simulasi tersimpan milik sendiri'],
  'DELETE /simulations/:id': ['Hapus simulasi milik sendiri', 204],

  'POST /confirmations': ['Minta konfirmasi wondr sebelum pengajuan dibuat (B1)', 201],
  'GET /confirmations/:confirmationId': ['Status konfirmasi wondr sebelum pengajuan (B1)'],
  'POST /applications': ['Buat pengajuan KPR; respons memuat preliminaryReview (ulasan awal dari data form). confirmationId (B1) opsional kecuali REQUIRE_APPLICATION_CONFIRMATION=true', 201],
  'GET /applications': ['Daftar pengajuan; nasabah hanya miliknya (PENDING_APPROVAL tampil UNDER_REVIEW), petugas cabang hanya cabangnya, ADMIN semua. Petugas menerima riskTier, approverRevisionCount, submittedForApprovalAt, decidedByRole, propertyUnavailable'],
  'GET /applications/:id': ['Detail pengajuan, dokumen, skor, ulasan awal (preliminaryReview), dan simulasi terkait (pemilik, petugas cabangnya, ADMIN). Petugas menerima objek internal; STAFF dan APPROVER juga applicant.identity'],
  'GET /applications/:id/timeline': ['Linimasa status (pemilik, petugas cabangnya, ADMIN); nasabah tidak melihat bolak-balik analis dan pemutus'],
  'POST /applications/:id/confirmations': ['Minta konfirmasi pengajuan lewat wondr', 201],
  'GET /applications/:id/confirmations/:confirmationId': ['Status konfirmasi wondr'],
  'POST /applications/:id/revision-submissions': ['Kirim perbaikan dokumen; kembali ke DOCUMENT_VERIFICATION'],

  'POST /documents/extract': [
    'OCR saat unggah (NASABAH): baca KTP/NPWP/slip gaji dengan AI dan kembalikan hasil ekstraksinya untuk mengisi form. Berkas tidak disimpan (butuh GEMINI_API_KEY)',
  ],
  'POST /applications/:id/documents': ['Unggah dokumen (pemilik); 422 FILE_CONTENT_INVALID bila rusak, tidak terbaca, atau bukan jenis yang dipilih', 201],
  'GET /applications/:id/documents': ['Daftar dokumen (pemilik dan petugas cabangnya)'],
  'GET /applications/:id/documents/:docId/file': ['Unduh dokumen (pemilik dan petugas cabangnya)'],
  'PATCH /applications/:id/documents/:docId/verify': [
    'Verifikasi dokumen; dokumen terakhir memicu scoring otomatis',
  ],
  'POST /applications/:id/documents/:docId/assist': [
    'Saran AI: ekstrak data dokumen & bandingkan dengan data pengajuan. STAFF: temuan lengkap, data KTP/NPWP disimpan ke profil pemohon. NASABAH (pemilik): ringkasan pemeriksaan dokumennya sendiri selama masih bisa unggah ulang, tanpa menulis data (tidak mengubah status, butuh GEMINI_API_KEY)',
  ],

  'POST /applications/:id/score': ['Hitung ulang skor sebelum keputusan', 201],
  'GET /applications/:id/score': ['Skor terbaru beserta rinciannya (pemilik, petugas cabangnya, ADMIN)'],
  'GET /applications/:id/prediction': [
    'Ringkasan dan prediksi peluang disetujui dari parameter penilaian (pemilik, petugas cabangnya, ADMIN); narrative=true menambah ringkasan AI. Tidak mengubah data',
  ],
  'GET /applications/:id/score/explain': [
    'Narasi AI dari skor terakhir untuk petugas cabangnya dan ADMIN, tidak mengubah angka (butuh GEMINI_API_KEY). Nasabah memakai GET /applications/:id/prediction',
  ],
  'POST /applications/:id/decision': [
    'Keputusan analis (L1); APPROVE mengirim ke pemutus (PENDING_APPROVAL). notes wajib untuk semua aksi',
  ],
  'POST /applications/:id/approval': [
    'Keputusan pemutus (L3) atas pengajuan PENDING_APPROVAL: APPROVE, REQUEST_REVISION (kembali ke analis), REJECT. notes wajib untuk REQUEST_REVISION (min. 10) dan REJECT (min. 5), serta APPROVE risiko HIGH. 403 SAME_REVIEWER bila pemutus juga analis pemberi rekomendasi',
  ],
  'POST /applications/:id/akad': ['Jadwalkan akad dan terbitkan SPK versi 1 (Administrasi Kredit); H+3 s.d. H+30, Senin-Jumat, 08.00-15.00 WIB', 201],
  'PATCH /applications/:id/akad': ['Ubah jadwal akad (RESCHEDULE, SPK versi baru) atau tandai akad selesai (COMPLETE, mulai tanggal akad)'],
  'GET /applications/:id/akad': ['Jadwal akad, riwayatnya, dan SPK terbaru; nasabah tanpa riwayat dan nama petugas'],
  'GET /applications/:id/credit-letter': ['Isi PDF SPK versi terbaru (pemilik dan petugas cabangnya)'],
  'POST /applications/:id/decision/draft-notes': [
    'Draft catatan keputusan dari AI; staf tetap mengirim lewat endpoint decision (butuh GEMINI_API_KEY)',
  ],

  'GET /dashboard/summary': ['Ringkasan pengajuan; from/to berdasarkan tanggal pengajuan. Petugas hanya cabangnya, ADMIN semua (atau branchesId)'],
  'GET /dashboard/by-city': ['Ringkasan per kota; petugas hanya cabangnya'],
  'GET /dashboard/pipeline': ['Jumlah dan umur pengajuan per status; STAFF hanya cabangnya, ADMIN semua'],
  'GET /dashboard/by-branch': ['Ringkasan per cabang + jumlah petugas aktif; petugas hanya cabangnya'],
  'GET /dashboard/attention': ['Hal yang perlu ditindak admin (hanya jumlah > 0)'],

  'GET /notifications': ['Notifikasi in-app milik sendiri'],
  'GET /notifications/unread-count': ['Jumlah notifikasi belum dibaca'],
  'PATCH /notifications/:id/read': ['Tandai satu notifikasi dibaca', 204],
  'PATCH /notifications/read-all': ['Tandai semua notifikasi dibaca', 204],
  'POST /devices': ['Daftarkan token push perangkat (nasabah)', 201],
  'DELETE /devices/:pushToken': ['Hapus token push perangkat saat logout (nasabah); selalu 204', 204],

  'POST /firebase/token': ['Custom token Firebase untuk sinkron favorit web & mobile (nasabah); 503 bila belum dikonfigurasi'],

  'GET /audit-logs': ['Riwayat perubahan bunga, parameter, properti, pengguna'],

  'POST /applications/:id/identity-check': [
    'Cabangnya saja. Verifikasi NIK ke Dukcapil & bandingkan dengan data pengajuan (saran saja; EKYC_PROVIDER=mock untuk dummy ~3 detik, atau EKYC_API_KEY untuk vendor asli)',
  ],
  'POST /applications/:id/credit-bureau-check': [
    'Cabangnya saja. Cek riwayat kredit ke biro kredit berlisensi; bukan akses langsung SLIK OJK (saran saja; SLIK_OJK_PROVIDER=mock untuk dummy ~3 detik, atau SLIK_OJK_API_KEY untuk vendor asli)',
  ],
});
