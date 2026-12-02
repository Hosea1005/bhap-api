'use strict';

const { createAuthController } = require('./authController');
const { createUserController } = require('./userController');
const { createDeveloperController } = require('./developerController');
const { createRateController } = require('./rateController');
const { createPropertyController } = require('./propertyController');
const { createPropertyImageController } = require('./propertyImageController');
const { createSimulationController } = require('./simulationController');
const { createApplicationController } = require('./applicationController');
const { createDocumentController } = require('./documentController');
const { createReviewController } = require('./reviewController');
const { createDashboardController } = require('./dashboardController');

/**
 * @param {ReturnType<typeof import('../../../main/container').buildContainer>['useCases']} useCases
 */
function createControllers(useCases) {
  return {
    auth: createAuthController(useCases),
    user: createUserController(useCases),
    developer: createDeveloperController(useCases),
    rate: createRateController(useCases),
    property: createPropertyController(useCases),
    propertyImage: createPropertyImageController(useCases),
    simulation: createSimulationController(useCases),
    application: createApplicationController(useCases),
    document: createDocumentController(useCases),
    review: createReviewController(useCases),
    dashboard: createDashboardController(useCases),
  };
}

module.exports = { createControllers };
