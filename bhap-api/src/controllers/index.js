import { createDeveloperController } from './developerController.js';
import { createRateController } from './rateController.js';
import { createPropertyController } from './propertyController.js';
import { createPropertyImageController } from './propertyImageController.js';
import { createSimulationController } from './simulationController.js';
import { createApplicationController } from './applicationController.js';
import { createDocumentController } from './documentController.js';
import { createReviewController } from './reviewController.js';
import { createAkadController } from './akadController.js';
import { createDashboardController } from './dashboardController.js';
import { createComplianceController } from './complianceController.js';
import { createBranchController } from './branchController.js';
import { createNotificationController } from './notificationController.js';
import { createDeviceController } from './deviceController.js';
import { createFirebaseController } from './firebaseController.js';
import { createAuditLogController } from './auditLogController.js';
import { createAnnouncementController } from './announcementController.js';

/**
 * @param {{
 *   developerService: import('../services/developerService.js').default,
 *   rateService: import('../services/rateService.js').default,
 *   propertyService: import('../services/propertyService.js').default,
 *   propertyImageService: import('../services/propertyImageService.js').default,
 *   simulationService: import('../services/simulationService.js').default,
 *   applicationService: import('../services/applicationService.js').default,
 *   documentService: import('../services/documentService.js').default,
 *   scoringService: import('../services/scoringService.js').default,
 *   decisionService: import('../services/decisionService.js').default,
 *   akadService: import('../services/akadService.js').default,
 *   dashboardService: import('../services/dashboardService.js').default,
 *   healthService: import('../services/healthService.js').default,
 *   complianceService: import('../services/complianceService.js').default,
 *   branchService: import('../services/branchService.js').default,
 *   notificationService: import('../services/notificationService.js').default,
 *   deviceService: import('../services/deviceService.js').default,
 *   firebaseSessionService: import('../services/firebaseSessionService.js').default,
 *   auditLogService: import('../services/auditLogService.js').default,
 *   announcementService: import('../services/announcementService.js').default
 * }} services
 */
function createControllers(services) {
  return {
    developer: createDeveloperController(services),
    rate: createRateController(services),
    property: createPropertyController(services),
    propertyImage: createPropertyImageController(services),
    simulation: createSimulationController(services),
    application: createApplicationController(services),
    document: createDocumentController(services),
    review: createReviewController(services),
    akad: createAkadController(services),
    dashboard: createDashboardController(services),
    compliance: createComplianceController(services),
    branch: createBranchController(services),
    notification: createNotificationController(services),
    device: createDeviceController(services),
    firebase: createFirebaseController(services),
    auditLog: createAuditLogController(services),
    announcement: createAnnouncementController(services),
  };
}

export { createControllers };
