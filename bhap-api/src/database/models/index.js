import AppConfirmation from './AppConfirmation.js';
import AppUser from './AppUser.js';
import ApplicantIdentity from './ApplicantIdentity.js';
import Application from './Application.js';
import ApplicationCounter from './ApplicationCounter.js';
import Approval from './Approval.js';
import AuditLog from './AuditLog.js';
import Branch from './Branch.js';
import Developer from './Developer.js';
import Device from './Device.js';
import Document from './Document.js';
import InboxNotification from './InboxNotification.js';
import OutboxEvent from './OutboxEvent.js';
import Property from './Property.js';
import PropertyFacility from './PropertyFacility.js';
import PropertyImage from './PropertyImage.js';
import Rate from './Rate.js';
import RevisionRequest from './RevisionRequest.js';
import Score from './Score.js';
import Simulation from './Simulation.js';
import SimulationParameter from './SimulationParameter.js';
import StatusHistory from './StatusHistory.js';

const MODELS = [
  AppConfirmation,
  AppUser,
  ApplicantIdentity,
  Application,
  ApplicationCounter,
  Approval,
  AuditLog,
  Branch,
  Developer,
  Device,
  Document,
  InboxNotification,
  OutboxEvent,
  Property,
  PropertyFacility,
  PropertyImage,
  Rate,
  RevisionRequest,
  Score,
  Simulation,
  SimulationParameter,
  StatusHistory,
];

/**
 * Relasi yang dipakai untuk join (include). Sama dengan FK di database (lihat
 * docs/erd-bhap.drawio). constraints: false karena skema dikelola skrip
 * sql/, bukan sequelize.sync(): model tidak pernah membuat atau mengubah tabel.
 */
function associate() {
  const fk = (foreignKey, as) => ({ foreignKey, as, constraints: false });

  Property.belongsTo(Developer, fk('developersId', 'developer'));
  PropertyImage.belongsTo(Property, fk('propertiesId', 'property'));
  PropertyFacility.belongsTo(Property, fk('propertiesId', 'property'));

  Application.belongsTo(Property, fk('propertiesId', 'property'));
  Application.belongsTo(Rate, fk('ratesId', 'rate'));
  Application.belongsTo(Branch, fk('branchesId', 'branch'));
  Application.belongsTo(AppUser, fk('appUsersId', 'applicant'));

  Simulation.belongsTo(Property, fk('propertiesId', 'property'));
  InboxNotification.belongsTo(Application, fk('applicationsId', 'application'));

  // Pelaku: kolom FK ke gry_app_users dengan nama yang berbeda-beda.
  Approval.belongsTo(AppUser, fk('reviewerId', 'reviewer'));
  Document.belongsTo(AppUser, fk('verifiedBy', 'verifier'));
  StatusHistory.belongsTo(AppUser, fk('changedBy', 'actor'));
  AuditLog.belongsTo(AppUser, fk('changedBy', 'actor'));
}

/**
 * Dipanggil satu kali oleh connection.js setelah instance Sequelize dibuat.
 * @param {import('sequelize').Sequelize} sequelize
 */
function initModels(sequelize) {
  for (const model of MODELS) model.initModel(sequelize);
  associate();
}

export {
  initModels,
  AppConfirmation,
  AppUser,
  ApplicantIdentity,
  Application,
  ApplicationCounter,
  Approval,
  AuditLog,
  Branch,
  Developer,
  Device,
  Document,
  InboxNotification,
  OutboxEvent,
  Property,
  PropertyFacility,
  PropertyImage,
  Rate,
  RevisionRequest,
  Score,
  Simulation,
  SimulationParameter,
  StatusHistory,
};
