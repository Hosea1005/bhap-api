import fs from 'node:fs';

import env from './config/env.js';
import logger from './utils/logger.js';

// Database & repository
import UnitOfWork from './database/UnitOfWork.js';
import { configurePii } from './database/pii.js';
import UserRepository from './repositories/userRepository.js';
import ApplicantIdentityRepository from './repositories/applicantIdentityRepository.js';
import DeveloperRepository from './repositories/developerRepository.js';
import RateRepository from './repositories/rateRepository.js';
import PropertyRepository from './repositories/propertyRepository.js';
import PropertyImageRepository from './repositories/propertyImageRepository.js';
import ApplicationRepository from './repositories/applicationRepository.js';
import DocumentRepository from './repositories/documentRepository.js';
import ScoreRepository from './repositories/scoreRepository.js';
import StatusHistoryRepository from './repositories/statusHistoryRepository.js';
import ApprovalRepository from './repositories/approvalRepository.js';
import SimulationRepository from './repositories/simulationRepository.js';
import DashboardRepository from './repositories/dashboardRepository.js';
import OutboxRepository from './repositories/outboxRepository.js';
import BranchRepository from './repositories/branchRepository.js';
import RevisionRequestRepository from './repositories/revisionRequestRepository.js';
import ConfirmationRepository from './repositories/confirmationRepository.js';
import AuditLogRepository from './repositories/auditLogRepository.js';
import SimulationParameterRepository from './repositories/simulationParameterRepository.js';
import InboxNotificationRepository from './repositories/inboxNotificationRepository.js';
import DeviceRepository from './repositories/deviceRepository.js';
import AnnouncementRepository from './repositories/announcementRepository.js';
import AkadScheduleRepository from './repositories/akadScheduleRepository.js';
import CreditLetterRepository from './repositories/creditLetterRepository.js';

// Layanan teknis (integrasi luar)
import JwtTokenService from './integrations/security/JwtTokenService.js';
import LocalFileStorage from './integrations/storage/LocalFileStorage.js';
import RabbitMqEventPublisher from './integrations/messaging/RabbitMqEventPublisher.js';
import HttpIdentityVerificationService from './integrations/identity/HttpIdentityVerificationService.js';
import MockIdentityVerificationService from './integrations/identity/MockIdentityVerificationService.js';
import HttpCreditBureauService from './integrations/creditbureau/HttpCreditBureauService.js';
import MockCreditBureauService from './integrations/creditbureau/MockCreditBureauService.js';
import GoogleServiceAccountToken from './integrations/firebase/GoogleServiceAccountToken.js';
import FirestoreClient, { FIRESTORE_SCOPE } from './integrations/firebase/FirestoreClient.js';
import FirebaseCustomTokenSigner from './integrations/firebase/FirebaseCustomTokenSigner.js';
import PdfKitCreditLetterRenderer from './integrations/pdf/PdfKitCreditLetterRenderer.js';

// Service
import DeveloperService from './services/developerService.js';
import RateService from './services/rateService.js';
import PropertyService from './services/propertyService.js';
import PropertyImageService from './services/propertyImageService.js';
import SimulationService from './services/simulationService.js';
import ApplicationService from './services/applicationService.js';
import DocumentService from './services/documentService.js';
import ScoringService from './services/scoringService.js';
import DecisionService from './services/decisionService.js';
import DashboardService from './services/dashboardService.js';
import HealthService from './services/healthService.js';
import ComplianceService from './services/complianceService.js';
import OutboxRelayService from './services/outboxRelayService.js';
import SimulationParameterService from './services/simulationParameterService.js';
import BranchService from './services/branchService.js';
import NotificationService from './services/notificationService.js';
import DeviceService from './services/deviceService.js';
import FirebaseSessionService from './services/firebaseSessionService.js';
import AuditLogService from './services/auditLogService.js';
import AnnouncementService from './services/announcementService.js';
import AkadService from './services/akadService.js';

// Versi untuk /health (Q1), dibaca sekali saat start.
const APP_VERSION = (() => {
  try {
    return JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
  } catch {
    return 'unknown';
  }
})();

/**
 * Satu-satunya tempat repository, integrasi, dan service dirakit.
 *
 * Service tidak meng-`import` repository secara langsung; ia menerimanya lewat
 * constructor. Itu yang membuat service bisa diuji dengan objek tiruan, tanpa
 * database menyala. Menambah dependensi baru berarti mengubah dua tempat:
 * constructor service-nya dan baris perakitannya di bawah.
 */
async function buildContainer(config = env) {
  // --------------------------------------------------------------- repository
  // Kolom data nasabah yang rahasia dienkripsi/didekripsi di repository.
  configurePii(config.security.fieldEncryptionKey);
  const unitOfWork = new UnitOfWork();

  // gry_app_users milik service auth (Java). Di sini hanya dibaca: cek token
  // dan nama pemohon. Membuat/mengubah akun lewat /api/v1/users di auth.
  const users = new UserRepository();
  const identities = new ApplicantIdentityRepository();
  const developers = new DeveloperRepository();
  const rates = new RateRepository();
  const properties = new PropertyRepository();
  const propertyImages = new PropertyImageRepository();
  const applications = new ApplicationRepository({
    numberPrefix: config.business.applicationNumberPrefix,
  });
  const documents = new DocumentRepository();
  const scores = new ScoreRepository();
  // Setiap perubahan status ikut mencatat event outbox di transaksi yang sama.
  const outbox = new OutboxRepository();
  const statusHistory = new StatusHistoryRepository({ outbox });
  const approvals = new ApprovalRepository();
  const simulations = new SimulationRepository();
  const dashboard = new DashboardRepository();
  const branches = new BranchRepository();
  const revisionRequests = new RevisionRequestRepository();
  const confirmations = new ConfirmationRepository();
  const auditLogs = new AuditLogRepository();
  const simulationParameterRows = new SimulationParameterRepository();
  const inboxNotifications = new InboxNotificationRepository();
  const devices = new DeviceRepository();
  const akadSchedules = new AkadScheduleRepository();
  const creditLetters = new CreditLetterRepository();

  // Satu sumber aturan simulasi (G4/G5) untuk simulasi, pengajuan, dokumen,
  // scoring, keputusan, dan harga pratinjau katalog. Menggantikan
  // DSR_LIMIT_PERCENT di config.
  const parameters = new SimulationParameterService({
    parameters: simulationParameterRows,
    auditLogs,
    rates,
    unitOfWork,
  });

  // ---------------------------------------------------------------- integrasi
  const tokenService = new JwtTokenService(config.jwt);

  // Provider dipilih lewat STORAGE_PROVIDER (lihat config.js dan README bagian
  // "Penyimpanan berkas"). 'local' adalah default -- tidak butuh paket atau
  // kredensial apa pun, jadi npm install/npm test tetap jalan tanpa setup
  // Supabase. @supabase/supabase-js diimpor dinamis supaya hanya dibutuhkan
  // saat provider memang 'supabase'. Beda dengan asisten AI, storage bukan
  // fitur opsional -- kalau provider di-set ke 'supabase' tapi gagal dimuat,
  // itu sengaja dibiarkan melempar error dan menghentikan start (sama seperti
  // required() lain di config.js), bukan diam-diam jatuh ke local.
  const fileStorage =
    config.storage.provider === 'supabase'
      ? await (async () => {
          const { default: SupabaseFileStorage } = await import(
            './integrations/storage/SupabaseFileStorage.js'
          );
          return new SupabaseFileStorage(config.storage.supabase);
        })()
      : new LocalFileStorage({ directory: config.storage.directory });

  // Opsional: hanya dimuat kalau GEMINI_API_KEY diisi. Paket
  // @google/genai juga baru dibutuhkan saat itu -- import dinamis supaya
  // instalasi tanpa paket ini, atau tanpa API key, tetap bisa boot normal dan
  // tetap lulus seluruh test. Kegagalan di sini (paket belum terpasang, API
  // key tidak valid, dst) tidak pernah menjatuhkan aplikasi: fitur asisten
  // cuma akan menjawab 503 AI_UNAVAILABLE lewat DocumentService.
  let documentExtractionService = null;
  if (config.ai.geminiApiKey) {
    try {
      const { default: GeminiDocumentExtractionService } = await import(
        './integrations/ai/GeminiDocumentExtractionService.js'
      );
      documentExtractionService = new GeminiDocumentExtractionService({
        apiKey: config.ai.geminiApiKey,
        model: config.ai.model,
      });
    } catch (error) {
      logger.error(
        { err: error },
        'GEMINI_API_KEY diisi tapi @google/genai gagal dimuat -- asisten dokumen AI dimatikan'
      );
    }
  }

  // Sama-sama opsional dan sama-sama di belakang GEMINI_API_KEY, tapi
  // dirangkai terpisah dari documentExtractionService di atas (kontrak beda,
  // try/catch sendiri) supaya satu fitur yang gagal dimuat tidak ikut
  // mematikan fitur lain. Tidak pernah menghitung skor -- hanya
  // menerjemahkan skor yang sudah dihitung scoreApplication() jadi teks,
  // lihat komentar di integrations/ai/CreditInsightService.js.
  let creditInsightService = null;
  if (config.ai.geminiApiKey) {
    try {
      const { default: GeminiCreditInsightService } = await import(
        './integrations/ai/GeminiCreditInsightService.js'
      );
      creditInsightService = new GeminiCreditInsightService({
        apiKey: config.ai.geminiApiKey,
        model: config.ai.model,
      });
    } catch (error) {
      logger.error(
        { err: error },
        'GEMINI_API_KEY diisi tapi GeminiCreditInsightService gagal dimuat -- ' +
          'penjelasan skor & draft catatan AI dimatikan'
      );
    }
  }

  // Opsional dengan sengaja, sama seperti documentExtractionService di atas:
  // aplikasi tetap boot dan verifikasi dokumen manual tetap jalan tanpa ini
  // diisi. Adapter fetch() generik (bukan SDK vendor tertentu), jadi tidak
  // perlu import dinamis seperti @google/genai -- tidak ada paket npm
  // tambahan yang bisa gagal dimuat. Lihat README bagian "Verifikasi
  // identitas (Dukcapil)" dan integrations/identity/IdentityVerificationService.js
  // untuk kenapa ini baru berupa template, bukan integrasi vendor nyata.
  //
  // EKYC_PROVIDER=mock memilih MockIdentityVerificationService -- dummy
  // dengan delay ~3 detik, tidak butuh baseUrl/apiKey sama sekali, berguna
  // untuk demo sebelum vendor e-KYC sungguhan dipasang.
  let identityVerificationService = null;
  if (config.ekyc.provider === 'mock') {
    identityVerificationService = new MockIdentityVerificationService({
      scenario: config.ekyc.mockScenario,
    });
  } else if (config.ekyc.apiKey) {
    identityVerificationService = new HttpIdentityVerificationService(config.ekyc);
  }

  // Sama seperti identityVerificationService di atas, tapi untuk cek riwayat
  // kredit. BUKAN akses langsung SLIK OJK -- lihat README bagian "Cek
  // riwayat kredit (SLIK/biro kredit)" dan
  // integrations/creditbureau/CreditBureauService.js.
  let creditBureauService = null;
  if (config.slikOjk.provider === 'mock') {
    creditBureauService = new MockCreditBureauService({
      scenario: config.slikOjk.mockScenario,
    });
  } else if (config.slikOjk.apiKey) {
    creditBureauService = new HttpCreditBureauService(config.slikOjk);
  }

  // Opsional: tanpa service account, endpoint pengumuman menjawab 503 dan
  // fitur lain tetap jalan. File yang salah juga hanya mematikan fitur ini.
  const serviceAccount = readServiceAccount(config.firebase.serviceAccountFile);
  const firestore = createFirestore(serviceAccount, config.firebase);
  // Custom token untuk sinkron favorit; null = POST /firebase/token menjawab 503.
  const firebaseTokenSigner = serviceAccount ? new FirebaseCustomTokenSigner(serviceAccount) : null;
  const announcements = new AnnouncementRepository({ firestore });

  // ------------------------------------------------------------------ service
  const services = {
    developerService: new DeveloperService({ developers, fileStorage }),
    rateService: new RateService({ rates, auditLogs, unitOfWork }),
    propertyService: new PropertyService({
      properties,
      propertyImages,
      developers,
      rates,
      parameters,
      auditLogs,
      fileStorage,
      unitOfWork,
    }),
    propertyImageService: new PropertyImageService({
      properties,
      propertyImages,
      fileStorage,
      unitOfWork,
    }),
    simulationParameterService: parameters,
    simulationService: new SimulationService({
      rates,
      simulations,
      properties,
      parameters,
    }),
    applicationService: new ApplicationService({
      applications,
      properties,
      rates,
      branches,
      statusHistory,
      unitOfWork,
      documents,
      scores,
      approvals,
      revisionRequests,
      confirmations,
      simulations,
      identities,
      parameters,
      requireConfirmation: config.business.requireApplicationConfirmation,
      ruleVersion: config.business.scoringRuleVersion,
    }),
    documentService: new DocumentService({
      applications,
      documents,
      statusHistory,
      revisionRequests,
      fileStorage,
      unitOfWork,
      scores,
      parameters,
      ruleVersion: config.business.scoringRuleVersion,
      users,
      identities,
      documentExtractionService,
      checkUploadContent: config.ai.checkUploadContent,
    }),
    scoringService: new ScoringService({
      applications,
      documents,
      scores,
      statusHistory,
      unitOfWork,
      parameters,
      ruleVersion: config.business.scoringRuleVersion,
      creditInsightService,
    }),
    decisionService: new DecisionService({
      applications,
      approvals,
      scores,
      statusHistory,
      revisionRequests,
      properties,
      auditLogs,
      unitOfWork,
      parameters,
    }),
    // R1-R4: jadwal akad dan SPK (PDF dibuat pdfkit, disimpan di fileStorage).
    akadService: new AkadService({
      applications,
      akadSchedules,
      creditLetters,
      branches,
      approvals,
      properties,
      statusHistory,
      identities,
      fileStorage,
      letterRenderer: new PdfKitCreditLetterRenderer(),
      unitOfWork,
      numberPrefix: config.business.applicationNumberPrefix,
    }),
    dashboardService: new DashboardService({ dashboard }),
    healthService: new HealthService({ dashboard, version: APP_VERSION }),
    branchService: new BranchService({ branches, properties }),
    notificationService: new NotificationService({ inboxNotifications }),
    deviceService: new DeviceService({ devices }),
    firebaseSessionService: new FirebaseSessionService({
      signer: firebaseTokenSigner,
      uidPrefix: config.firebase.uidPrefix,
    }),
    auditLogService: new AuditLogService({ auditLogs }),
    announcementService: new AnnouncementService({ announcements, outbox }),
    complianceService: new ComplianceService({
      applications,
      users,
      identityVerificationService,
      creditBureauService,
    }),
  };

  // ------------------------------------------------------- proses latar belakang
  // Dibuat di sini, DIJALANKAN oleh server.js -- test yang memanggil
  // buildContainer() tidak pernah menyambung ke RabbitMQ.
  const eventPublisher = config.messaging.rabbitmqUrl
    ? new RabbitMqEventPublisher({ url: config.messaging.rabbitmqUrl, exchange: config.messaging.exchange })
    : null;
  const outboxRelay = eventPublisher
    ? new OutboxRelayService({
        outbox,
        unitOfWork,
        publisher: eventPublisher,
        intervalMs: config.messaging.relayIntervalMs,
      })
    : null;

  return {
    env: config,
    services,
    background: { eventPublisher, outboxRelay },
    integrations: { tokenService, fileStorage },
    repositories: { users },
  };
}

/**
 * Service account Firebase (dipakai Firestore dan custom token), atau null.
 * Pesan error sengaja tidak memuat isi file: ada kunci privat di dalamnya.
 * @returns {{ type: string, project_id: string, client_email: string, private_key: string } | null}
 */
function readServiceAccount(serviceAccountFile) {
  if (!serviceAccountFile) return null;
  try {
    const account = JSON.parse(fs.readFileSync(serviceAccountFile, 'utf8'));
    if (account.type !== 'service_account') throw new Error('bukan service account');
    if (!account.client_email || !account.private_key) throw new Error('client_email/private_key kosong');
    return account;
  } catch (error) {
    logger.error(
      { file: serviceAccountFile, reason: error.code ?? error.message },
      'FIREBASE_SERVICE_ACCOUNT_FILE tidak bisa dipakai -- pengumuman dan sinkron favorit dimatikan'
    );
    return null;
  }
}

/** @returns {FirestoreClient|null} */
function createFirestore(account, { projectId, firestoreDatabaseId }) {
  if (!account) return null;
  return new FirestoreClient({
    projectId: projectId ?? account.project_id,
    databaseId: firestoreDatabaseId,
    token: new GoogleServiceAccountToken(account, { scope: FIRESTORE_SCOPE }),
  });
}

export { buildContainer, readServiceAccount, createFirestore };
