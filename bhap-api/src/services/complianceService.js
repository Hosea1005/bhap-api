import {
  NotFoundError,
  IdentityVerificationUnavailableError,
  CreditBureauUnavailableError,
} from '../errors/index.js';
import { evaluateIdentity } from '../rules/identityCheck.js';
import { evaluateCreditBureau } from '../rules/creditBureauCheck.js';

/**
 * Pemeriksaan kepatuhan/identitas tambahan di luar alur verifikasi dokumen
 * dan credit scoring inti: verifikasi NIK ke Dukcapil, cek riwayat kredit ke
 * biro kredit berlisensi. Keduanya murni memberi SARAN ke staf dan tidak
 * menulis apa pun ke database -- lihat VerifyIdentity.js dan
 * CheckCreditBureau.js.
 */

class ComplianceService {
  /**
   * @param {{
   *   applications: import('../repositories/applicationRepository.js').default,
   *   users: import('../repositories/userRepository.js').default,
   *   identityVerificationService: import('../integrations/identity/IdentityVerificationService.js').default | null,
   *   creditBureauService: import('../integrations/creditbureau/CreditBureauService.js').default | null
   * }} deps
   */
  constructor({ applications, users, identityVerificationService, creditBureauService }) {
    this.applications = applications;
    this.users = users;
    this.identityVerificationService = identityVerificationService;
    this.creditBureauService = creditBureauService;
  }

  /**
 * Verifikasi NIK ke Dukcapil lewat vendor e-KYC, lalu membandingkannya
 * dengan data yang sudah diisi nasabah sendiri. Hasilnya SARAN untuk staf --
 * tidak menulis apa pun ke database dan sama sekali tidak mengubah
 * verification_status dokumen KTP (PATCH .../documents/:docId/verify tetap
 * satu-satunya jalan untuk itu).
 *
 * NIK diterima lewat parameter `nik`, bukan dibaca dari kolom tersimpan --
 * gry_app_users/gry_applications tidak punya kolom NIK (lihat sql/01-ddl.sql).
 */
  async verifyIdentity({ actor, applicationsId, nik }) {
    if (!this.identityVerificationService) {
      throw new IdentityVerificationUnavailableError();
    }

    const application = await this.applications.findById(applicationsId);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');
    // Analis hanya untuk pengajuan cabangnya (35 §6); cabang lain 404.
    if (actor) application.assertVisibleTo(actor);

    const applicant = await this.users.findById(application.appUsersId);

    const dukcapil = await this.identityVerificationService.verifyNik({
      nik,
      name: applicant?.name,
      birthDate: application.birthDate,
    });

    const { findings, suggestion } = evaluateIdentity({ dukcapil, application, applicant });

    return {
      applicationsId: application.applicationsId,
      nik,
      dukcapilFound: dukcapil.found,
      findings,
      suggestion,
    };
  }

  /**
 * Cek riwayat kredit ke biro kredit berlisensi (bukan akses langsung SLIK
 * OJK -- lihat komentar di integrations/creditbureau/CreditBureauService.js).
 *
 * Hasilnya SARAN tambahan untuk staf di LUAR skor kredit yang sudah dihitung
 * deterministik oleh RunCreditScoring -- service ini tidak pernah mengubah
 * angka skor, risk tier, atau keputusan APPROVE/REJECT, dan tidak menulis
 * apa pun ke database.
 *
 * NIK diterima lewat parameter `nik`, bukan dibaca dari kolom tersimpan --
 * gry_app_users/gry_applications tidak punya kolom NIK (lihat sql/01-ddl.sql).
 */
  async checkCreditBureau({ actor, applicationsId, nik }) {
    if (!this.creditBureauService) {
      throw new CreditBureauUnavailableError();
    }

    const application = await this.applications.findById(applicationsId);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');
    // Analis hanya untuk pengajuan cabangnya (35 §6); cabang lain 404.
    if (actor) application.assertVisibleTo(actor);

    const applicant = await this.users.findById(application.appUsersId);

    const report = await this.creditBureauService.checkDebtor({
      nik,
      name: applicant?.name,
      birthDate: application.birthDate,
    });

    const { findings, suggestion } = evaluateCreditBureau(report);

    return {
      applicationsId: application.applicationsId,
      nik,
      worstCollectibility: report.worstCollectibility,
      asOfDate: report.asOfDate,
      findings,
      suggestion,
    };
  }
}

export default ComplianceService;
