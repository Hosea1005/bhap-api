import { createAuthController } from './authController.js';
import { createUserController } from './userController.js';
import { createDeveloperController } from './developerController.js';
import { createRateController } from './rateController.js';
import { createPropertyController } from './propertyController.js';
import { createPropertyImageController } from './propertyImageController.js';
import { createSimulationController } from './simulationController.js';
import { createApplicationController } from './applicationController.js';
import { createDocumentController } from './documentController.js';
import { createReviewController } from './reviewController.js';
import { createDashboardController } from './dashboardController.js';
import { createComplianceController } from './complianceController.js';

/**
 * @param {{
 *   authService: import('../services/authService.js').default,
 *   userService: import('../services/userService.js').default,
 *   developerService: import('../services/developerService.js').default,
 *   rateService: import('../services/rateService.js').default,
 *   propertyService: import('../services/propertyService.js').default,
 *   propertyImageService: import('../services/propertyImageService.js').default,
 *   simulationService: import('../services/simulationService.js').default,
 *   applicationService: import('../services/applicationService.js').default,
 *   documentService: import('../services/documentService.js').default,
 *   scoringService: import('../services/scoringService.js').default,
 *   decisionService: import('../services/decisionService.js').default,
 *   dashboardService: import('../services/dashboardService.js').default,
 *   healthService: import('../services/healthService.js').default,
 *   complianceService: import('../services/complianceService.js').default
 * }} services
 */
function createControllers(services) {
  return {
    auth: createAuthController(services),
    user: createUserController(services),
    developer: createDeveloperController(services),
    rate: createRateController(services),
    property: createPropertyController(services),
    propertyImage: createPropertyImageController(services),
    simulation: createSimulationController(services),
    application: createApplicationController(services),
    document: createDocumentController(services),
    review: createReviewController(services),
    dashboard: createDashboardController(services),
    compliance: createComplianceController(services),
  };
}

export { createControllers };
