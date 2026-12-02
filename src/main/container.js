'use strict';

const env = require('./config/env');

// Infrastructure
const OracleUnitOfWork = require('../infrastructure/database/oracle/OracleUnitOfWork');
const {
  OracleUserRepository,
  OracleDeveloperRepository,
  OracleRateRepository,
  OraclePropertyRepository,
  OraclePropertyImageRepository,
  OracleApplicationRepository,
  OracleDocumentRepository,
  OracleScoreRepository,
  OracleStatusHistoryRepository,
  OracleApprovalRepository,
  OracleSimulationRepository,
  OracleDashboardRepository,
} = require('../infrastructure/repositories/oracle');
const JwtTokenService = require('../infrastructure/security/JwtTokenService');
const BcryptPasswordHasher = require('../infrastructure/security/BcryptPasswordHasher');
const LocalFileStorage = require('../infrastructure/storage/LocalFileStorage');

// Application
const authUseCases = require('../application/use-cases/auth');
const usersUseCases = require('../application/use-cases/users');
const developersUseCases = require('../application/use-cases/developers');
const ratesUseCases = require('../application/use-cases/rates');
const propertiesUseCases = require('../application/use-cases/properties');
const propertyImagesUseCases = require('../application/use-cases/property-images');
const simulationsUseCases = require('../application/use-cases/simulations');
const applicationsUseCases = require('../application/use-cases/applications');
const documentsUseCases = require('../application/use-cases/documents');
const scoringUseCases = require('../application/use-cases/scoring');
const decisionsUseCases = require('../application/use-cases/decisions');
const dashboardUseCases = require('../application/use-cases/dashboard');
const healthUseCases = require('../application/use-cases/health');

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
  const calculateInstallment = new simulationsUseCases.CalculateInstallment({ rates });
  const calculateAffordability = new simulationsUseCases.CalculateAffordability({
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
    updateMyProfile: new usersUseCases.UpdateMyProfile({ users }),
    listUsers: new usersUseCases.ListUsers({ users }),
    setUserStatus: new usersUseCases.SetUserStatus({ users }),
    createUser: new usersUseCases.CreateUser({ users, passwordHasher }),
    changeUserRole: new usersUseCases.ChangeUserRole({ users, applications }),

    // developers
    listDevelopers: new developersUseCases.ListDevelopers({ developers }),
    getDeveloper: new developersUseCases.GetDeveloper({ developers }),
    createDeveloper: new developersUseCases.CreateDeveloper({ developers }),
    updateDeveloper: new developersUseCases.UpdateDeveloper({ developers }),

    // rates
    listRates: new ratesUseCases.ListRates({ rates }),
    getRate: new ratesUseCases.GetRate({ rates }),
    createRate: new ratesUseCases.CreateRate({ rates }),
    updateRate: new ratesUseCases.UpdateRate({ rates }),

    // properties
    searchProperties: new propertiesUseCases.SearchProperties({ properties }),
    getPropertyDetail: new propertiesUseCases.GetPropertyDetail({ properties, propertyImages }),
    createProperty: new propertiesUseCases.CreateProperty({ properties, developers }),
    updateProperty: new propertiesUseCases.UpdateProperty({ properties }),
    setPropertyStatus: new propertiesUseCases.SetPropertyStatus({ properties }),
    deleteProperty: new propertiesUseCases.DeleteProperty({
      properties, propertyImages, fileStorage, unitOfWork,
    }),
    getPropertyImageFile: new propertyImagesUseCases.GetPropertyImageFile({
      propertyImages, fileStorage,
    }),
    listPropertyImages: new propertyImagesUseCases.ListPropertyImages({ properties, propertyImages }),
    addPropertyImage: new propertyImagesUseCases.AddPropertyImage({
      properties, propertyImages, fileStorage, unitOfWork,
    }),
    setPrimaryImage: new propertyImagesUseCases.SetPrimaryImage({ propertyImages, unitOfWork }),
    removePropertyImage: new propertyImagesUseCases.RemovePropertyImage({
      propertyImages, fileStorage, unitOfWork,
    }),

    // simulations
    calculateInstallment,
    calculateAffordability,
    saveSimulation: new simulationsUseCases.SaveSimulation({
      simulations, rates, properties, calculateInstallment, calculateAffordability,
    }),
    listMySimulations: new simulationsUseCases.ListMySimulations({ simulations }),
    deleteMySimulation: new simulationsUseCases.DeleteMySimulation({ simulations }),

    // applications
    createApplication: new applicationsUseCases.CreateApplication({
      applications, properties, rates, statusHistory, unitOfWork,
    }),
    searchApplications: new applicationsUseCases.SearchApplications({ applications }),
    getApplicationDetail: new applicationsUseCases.GetApplicationDetail({
      applications, documents, scores, simulations,
    }),
    getApplicationTimeline: new applicationsUseCases.GetApplicationTimeline({
      applications, statusHistory,
    }),

    // review
    uploadDocument: new documentsUseCases.UploadDocument({
      applications, documents, statusHistory, fileStorage, unitOfWork,
    }),
    listDocuments: new documentsUseCases.ListDocuments({ applications, documents }),
    downloadDocument: new documentsUseCases.DownloadDocument({
      applications, documents, fileStorage,
    }),
    verifyDocument: new documentsUseCases.VerifyDocument({
      applications, documents, scores, statusHistory, unitOfWork,
      dsrLimitPercent: env.business.dsrLimitPercent,
      ruleVersion: env.business.scoringRuleVersion,
    }),
    runCreditScoring: new scoringUseCases.RunCreditScoring({
      applications, documents, scores, statusHistory, unitOfWork,
      dsrLimitPercent: env.business.dsrLimitPercent,
      ruleVersion: env.business.scoringRuleVersion,
    }),
    getLatestScore: new scoringUseCases.GetLatestScore({ applications, scores }),
    decideApplication: new decisionsUseCases.DecideApplication({
      applications, approvals, documents, scores, statusHistory, unitOfWork,
    }),

    // dashboard
    getDashboardSummary: new dashboardUseCases.GetDashboardSummary({ dashboard }),
    getDashboardByCity: new dashboardUseCases.GetDashboardByCity({ dashboard }),
    getDashboardPipeline: new dashboardUseCases.GetDashboardPipeline({ dashboard }),
    checkHealth: new healthUseCases.CheckHealth({ dashboard }),
  };

  return {
    env,
    useCases,
    services: { tokenService, passwordHasher, fileStorage },
    repositories: { users },
  };
}

module.exports = { buildContainer };
