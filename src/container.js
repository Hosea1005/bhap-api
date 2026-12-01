'use strict';

const env = require('./config/env');

// Infrastructure
const OracleUnitOfWork = require('./infrastructure/database/OracleUnitOfWork');
const OracleUserRepository = require('./infrastructure/repositories/OracleUserRepository');
const {
  OracleDeveloperRepository,
  OracleRateRepository,
} = require('./infrastructure/repositories/OracleMasterRepositories');
const {
  OraclePropertyRepository,
  OraclePropertyImageRepository,
} = require('./infrastructure/repositories/OraclePropertyRepository');
const OracleApplicationRepository = require('./infrastructure/repositories/OracleApplicationRepository');
const {
  OracleDocumentRepository,
  OracleScoreRepository,
  OracleStatusHistoryRepository,
  OracleApprovalRepository,
} = require('./infrastructure/repositories/OracleApplicationChildRepositories');
const OracleSimulationRepository = require('./infrastructure/repositories/OracleSimulationRepository');
const OracleDashboardRepository = require('./infrastructure/repositories/OracleDashboardRepository');
const JwtTokenService = require('./infrastructure/security/JwtTokenService');
const BcryptPasswordHasher = require('./infrastructure/security/BcryptPasswordHasher');
const LocalFileStorage = require('./infrastructure/storage/LocalFileStorage');

// Application
const authUseCases = require('./application/use-cases/auth');
const userUseCases = require('./application/use-cases/users');
const catalogUseCases = require('./application/use-cases/catalog');
const simulationUseCases = require('./application/use-cases/simulations');
const applicationUseCases = require('./application/use-cases/applications');
const reviewUseCases = require('./application/use-cases/review');
const dashboardUseCases = require('./application/use-cases/dashboard');

/**
 * Composition root: satu-satunya tempat implementasi konkret dipasangkan ke
 * port.
 *
 * Inilah yang membuat aturan dependensi bisa ditegakkan. Di seluruh berkas
 * lain, `require` hanya boleh menunjuk ke lapisan yang sama atau ke dalam --
 * domain tidak pernah menyebut Oracle, application tidak pernah menyebut
 * Express. Yang menyebut keduanya hanya berkas ini, dan ia tidak dipanggil
 * siapa-siapa kecuali saat aplikasi start.
 *
 * Konsekuensi yang bisa diuji: mengganti Oracle dengan Postgres berarti
 * menulis repository baru dan mengubah sepuluh baris di sini. Tidak ada satu
 * pun berkas di domain/ atau application/ yang ikut berubah.
 */
function buildContainer() {
  // ------------------------------------------------------- infrastructure
  const unitOfWork = new OracleUnitOfWork();

  const users = new OracleUserRepository();
  const developers = new OracleDeveloperRepository();
  const rates = new OracleRateRepository();
  const properties = new OraclePropertyRepository();
  const propertyImages = new OraclePropertyImageRepository();
  const applications = new OracleApplicationRepository({
    numberPrefix: env.business.applicationNumberPrefix,
  });
  const documents = new OracleDocumentRepository();
  const scores = new OracleScoreRepository();
  const statusHistory = new OracleStatusHistoryRepository();
  const approvals = new OracleApprovalRepository();
  const simulations = new OracleSimulationRepository();
  const dashboard = new OracleDashboardRepository();

  const tokenService = new JwtTokenService(env.jwt);
  const passwordHasher = new BcryptPasswordHasher();
  const fileStorage = new LocalFileStorage({ directory: env.storage.directory });

  // Dirangkai lebih dulu karena dipakai ulang oleh SaveSimulation.
  const calculateInstallment = new simulationUseCases.CalculateInstallment({ rates });
  const calculateAffordability = new simulationUseCases.CalculateAffordability({
    rates,
    dsrLimitPercent: env.business.dsrLimitPercent,
  });

  // ------------------------------------------------------------ use cases
  const useCases = {
    // auth
    registerUser: new authUseCases.RegisterUser({ users, passwordHasher }),
    loginUser: new authUseCases.LoginUser({ users, passwordHasher, tokenService }),
    refreshAccessToken: new authUseCases.RefreshAccessToken({ users, tokenService }),
    getCurrentUser: new authUseCases.GetCurrentUser({ users }),
    changePassword: new authUseCases.ChangePassword({ users, passwordHasher }),

    // users
    updateMyProfile: new userUseCases.UpdateMyProfile({ users }),
    listUsers: new userUseCases.ListUsers({ users }),
    setUserStatus: new userUseCases.SetUserStatus({ users }),

    // developers
    listDevelopers: new catalogUseCases.ListDevelopers({ developers }),
    getDeveloper: new catalogUseCases.GetDeveloper({ developers }),
    createDeveloper: new catalogUseCases.CreateDeveloper({ developers }),
    updateDeveloper: new catalogUseCases.UpdateDeveloper({ developers }),

    // rates
    listRates: new catalogUseCases.ListRates({ rates }),
    getRate: new catalogUseCases.GetRate({ rates }),
    createRate: new catalogUseCases.CreateRate({ rates }),
    updateRate: new catalogUseCases.UpdateRate({ rates }),

    // properties
    searchProperties: new catalogUseCases.SearchProperties({ properties }),
    getPropertyDetail: new catalogUseCases.GetPropertyDetail({ properties, propertyImages }),
    createProperty: new catalogUseCases.CreateProperty({ properties, developers }),
    updateProperty: new catalogUseCases.UpdateProperty({ properties }),
    setPropertyStatus: new catalogUseCases.SetPropertyStatus({ properties }),
    listPropertyImages: new catalogUseCases.ListPropertyImages({ properties, propertyImages }),
    addPropertyImage: new catalogUseCases.AddPropertyImage({
      properties, propertyImages, fileStorage, unitOfWork,
    }),
    setPrimaryImage: new catalogUseCases.SetPrimaryImage({ propertyImages, unitOfWork }),
    removePropertyImage: new catalogUseCases.RemovePropertyImage({
      propertyImages, fileStorage, unitOfWork,
    }),

    // simulations
    calculateInstallment,
    calculateAffordability,
    saveSimulation: new simulationUseCases.SaveSimulation({
      simulations, rates, properties, calculateInstallment, calculateAffordability,
    }),
    listMySimulations: new simulationUseCases.ListMySimulations({ simulations }),
    deleteMySimulation: new simulationUseCases.DeleteMySimulation({ simulations }),

    // applications
    createApplication: new applicationUseCases.CreateApplication({
      applications, properties, rates, statusHistory, unitOfWork,
    }),
    searchApplications: new applicationUseCases.SearchApplications({ applications }),
    getApplicationDetail: new applicationUseCases.GetApplicationDetail({
      applications, documents, scores,
    }),
    getApplicationTimeline: new applicationUseCases.GetApplicationTimeline({
      applications, statusHistory,
    }),

    // review
    uploadDocument: new reviewUseCases.UploadDocument({
      applications, documents, statusHistory, fileStorage, unitOfWork,
    }),
    listDocuments: new reviewUseCases.ListDocuments({ applications, documents }),
    downloadDocument: new reviewUseCases.DownloadDocument({
      applications, documents, fileStorage,
    }),
    verifyDocument: new reviewUseCases.VerifyDocument({
      applications, documents, statusHistory, unitOfWork,
    }),
    runCreditScoring: new reviewUseCases.RunCreditScoring({
      applications, documents, scores, statusHistory, unitOfWork,
      dsrLimitPercent: env.business.dsrLimitPercent,
      ruleVersion: env.business.scoringRuleVersion,
    }),
    getLatestScore: new reviewUseCases.GetLatestScore({ applications, scores }),
    decideApplication: new reviewUseCases.DecideApplication({
      applications, approvals, statusHistory, unitOfWork,
    }),

    // dashboard
    getDashboardSummary: new dashboardUseCases.GetDashboardSummary({ dashboard }),
    getDashboardByCity: new dashboardUseCases.GetDashboardByCity({ dashboard }),
    getDashboardPipeline: new dashboardUseCases.GetDashboardPipeline({ dashboard }),
    checkHealth: new dashboardUseCases.CheckHealth({ dashboard }),
  };

  return {
    env,
    useCases,
    services: { tokenService, passwordHasher, fileStorage },
    repositories: { users },
  };
}

module.exports = { buildContainer };
