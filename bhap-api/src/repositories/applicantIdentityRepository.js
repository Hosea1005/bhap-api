import BaseRepository from '../database/BaseRepository.js';
import { plain } from '../database/mapper.js';
import { ApplicantIdentity } from '../database/models/index.js';
import { now } from '../database/sql.js';
import pii from '../database/pii.js';

// Atribut per jenis dokumen. Nama atribut berasal dari sini, tidak pernah dari input.
const IDENTITY_FIELDS = Object.freeze({
  KTP: [
    'nik', 'ktpName', 'placeOfBirth', 'birthDate', 'gender', 'bloodType', 'address', 'rtRw',
    'village', 'district', 'religion', 'maritalStatus', 'occupation', 'nationality', 'ktpValidUntil',
  ],
  NPWP: ['npwpNumber', 'npwpName'],
});

const EXTRACTED_AT = Object.freeze({ KTP: 'ktpExtractedAt', NPWP: 'npwpExtractedAt' });

const ALL_FIELDS = Object.values(IDENTITY_FIELDS).flat();

/** '' dianggap tidak ada, supaya nilai lama dipertahankan. */
function blankToNull(value) {
  return value === undefined || value === '' ? null : value;
}

function toIdentity(row) {
  const r = plain(row);
  // Semua kolom identitas tersimpan terenkripsi (FieldCipher); response
  // menerima nilai aslinya.
  const section = (docType) => {
    const extractedAt = r[EXTRACTED_AT[docType]];
    if (!extractedAt) return null;
    const entries = IDENTITY_FIELDS[docType].map((key) => [
      key,
      key === 'birthDate' ? pii().decryptDate(r[key]) : pii().decrypt(r[key] ?? null),
    ]);
    return { ...Object.fromEntries(entries), extractedAt };
  };

  return { ktp: section('KTP'), npwp: section('NPWP') };
}

/**
 * Data identitas pemohon hasil ekstraksi KTP/NPWP -- tabel
 * gry_applicant_identities (sql/09-identitas-pemohon.sql), milik bhap-api.
 *
 * Dulu kolom-kolom ini menempel di gry_app_users. Dipisah supaya tabel akun
 * hanya punya satu penulis (service auth) dan data KYC hanya punya satu
 * penulis (bhap-api). Satu baris per user, dibuat saat ekstraksi pertama.
 */
class ApplicantIdentityRepository {
  #db = new BaseRepository();

  /**
   * Bagian yang belum pernah diekstrak bernilai null; user yang belum punya
   * baris sama sekali menghasilkan { ktp: null, npwp: null }.
   *
   * @returns {Promise<{ktp: object|null, npwp: object|null}>}
   */
  async findByUserId(appUsersId) {
    const row = await this.#db.run(() =>
      ApplicantIdentity.findByPk(appUsersId, {
        attributes: [...ALL_FIELDS, 'ktpExtractedAt', 'npwpExtractedAt'],
        raw: true,
      })
    );
    return row ? toIdentity(row) : { ktp: null, npwp: null };
  }

  /**
   * Menyimpan hasil ekstraksi satu jenis dokumen. Field yang tidak dikirim
   * (atau kosong) mempertahankan nilai lama; field dokumen jenis lain tidak
   * disentuh.
   *
   * Update dulu, buat bila belum ada. Dua ekstraksi bersamaan untuk user yang
   * belum punya baris: yang kalah menabrak primary key app_users_id lalu
   * mengulang sebagai update, jadi barisnya tidak pernah ganda.
   */
  async save(appUsersId, docType, profile, tx) {
    const fields = IDENTITY_FIELDS[docType];
    if (!fields) throw new Error(`docType tidak dikenal: ${docType}`);

    // Semua kolom identitas VARCHAR2 berisi ciphertext (scripts/encrypt-pii.js),
    // termasuk birth_date ('YYYY-MM-DD' terenkripsi).
    const encrypted = Object.fromEntries(fields.map((key) => [key, pii().encrypt(blankToNull(profile[key]))]));
    const changed = Object.fromEntries(Object.entries(encrypted).filter(([, value]) => value !== null));
    const extractedAt = { [EXTRACTED_AT[docType]]: now() };
    const options = BaseRepository.options(tx);

    const update = () =>
      ApplicantIdentity.update(
        { ...changed, ...extractedAt, updatedAt: now() },
        { where: { appUsersId }, ...options }
      );

    await this.#db.run(async () => {
      const [updated] = await update();
      if (updated > 0) return;
      try {
        await ApplicantIdentity.create({ appUsersId, ...encrypted, ...extractedAt }, options);
      } catch (error) {
        if (error?.name !== 'SequelizeUniqueConstraintError') throw error;
        await update();
      }
    });
  }
}

export default ApplicantIdentityRepository;
