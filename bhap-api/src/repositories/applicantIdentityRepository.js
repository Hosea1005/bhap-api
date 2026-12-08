import BaseRepository from '../database/BaseRepository.js';
import { toCamel, toDateOnly } from '../database/mapper.js';

// properti -> kolom. Nama kolom berasal dari sini, tidak pernah dari input.
const IDENTITY_COLUMNS = Object.freeze({
  KTP: {
    nik: 'nik',
    ktpName: 'ktp_name',
    placeOfBirth: 'place_of_birth',
    birthDate: 'birth_date',
    gender: 'gender',
    bloodType: 'blood_type',
    address: 'address',
    rtRw: 'rt_rw',
    village: 'village',
    district: 'district',
    religion: 'religion',
    maritalStatus: 'marital_status',
    occupation: 'occupation',
    nationality: 'nationality',
    ktpValidUntil: 'ktp_valid_until',
  },
  NPWP: {
    npwpNumber: 'npwp_number',
    npwpName: 'npwp_name',
  },
});

const ALL_COLUMNS = Object.values(IDENTITY_COLUMNS).flatMap((group) => Object.values(group));

function toIdentity(row) {
  const r = toCamel(row);
  const section = (docType, extractedAt) => {
    if (!extractedAt) return null;
    const entries = Object.keys(IDENTITY_COLUMNS[docType]).map((key) => [key, r[key] ?? null]);
    return { ...Object.fromEntries(entries), extractedAt };
  };

  const ktp = section('KTP', r.ktpExtractedAt);
  // birth_date bertipe DATE: dikirim tanpa jam supaya tidak bergeser sehari.
  if (ktp?.birthDate) ktp.birthDate = toDateOnly(r.birthDate);
  return { ktp, npwp: section('NPWP', r.npwpExtractedAt) };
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
    const result = await this.#db.read(
      `SELECT ${ALL_COLUMNS.join(', ')}, ktp_extracted_at, npwp_extracted_at
         FROM gry_applicant_identities WHERE app_users_id = :id`,
      { id: appUsersId }
    );
    return BaseRepository.first(result, toIdentity) ?? { ktp: null, npwp: null };
  }

  /**
   * Menyimpan hasil ekstraksi satu jenis dokumen. Field yang tidak dikirim
   * (atau null) mempertahankan nilai lama; field dokumen jenis lain tidak
   * disentuh. MERGE membuat barisnya kalau belum ada, dalam satu pernyataan,
   * sehingga dua ekstraksi bersamaan tidak saling menggandakan baris.
   */
  async save(appUsersId, docType, profile, tx) {
    const columns = IDENTITY_COLUMNS[docType];
    if (!columns) throw new Error(`docType tidak dikenal: ${docType}`);

    const value = (key) => (key === 'birthDate' ? `TO_DATE(:${key}, 'YYYY-MM-DD')` : `:${key}`);
    const extractedAt = `${docType.toLowerCase()}_extracted_at`;
    const entries = Object.entries(columns);

    const updates = entries.map(([key, column]) => `t.${column} = COALESCE(${value(key)}, t.${column})`);
    const binds = Object.fromEntries(Object.keys(columns).map((key) => [key, profile[key] ?? null]));

    await this.#db.write(
      `MERGE INTO gry_applicant_identities t
       USING (SELECT :id AS app_users_id FROM dual) s
          ON (t.app_users_id = s.app_users_id)
        WHEN MATCHED THEN UPDATE SET
             ${updates.join(',\n             ')},
             t.${extractedAt} = SYSTIMESTAMP,
             t.updated_at = SYSTIMESTAMP
        WHEN NOT MATCHED THEN INSERT
             (app_users_id, ${entries.map(([, column]) => column).join(', ')}, ${extractedAt})
             VALUES (s.app_users_id, ${entries.map(([key]) => value(key)).join(', ')}, SYSTIMESTAMP)`,
      { id: appUsersId, ...binds },
      tx
    );
  }
}

export default ApplicantIdentityRepository;
