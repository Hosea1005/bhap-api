'use strict';

const { ok, created, noContent, paginated, readPagination } = require('../presenters/response');

/**
 * @param {ReturnType<typeof import('../../../container').buildContainer>['useCases']} useCases
 */
function createSimulationController(useCases) {
  return {
    async installment(req, res) {
      return ok(res, await useCases.calculateInstallment.execute(req.body));
    },

    async affordability(req, res) {
      return ok(res, await useCases.calculateAffordability.execute(req.body));
    },

    async save(req, res) {
      const saved = await useCases.saveSimulation.execute({
        appUsersId: req.user.appUsersId,
        ...req.body,
      });
      return created(res, saved);
    },

    async listMine(req, res) {
      const page = readPagination(req.query);
      const result = await useCases.listMySimulations.execute({
        appUsersId: req.user.appUsersId,
        simulationType: req.query.simulationType,
        page,
      });
      return paginated(res, result, page);
    },

    async remove(req, res) {
      await useCases.deleteMySimulation.execute({
        appUsersId: req.user.appUsersId,
        id: req.params.id,
      });
      return noContent(res);
    },
  };
}

/**
 * @param {ReturnType<typeof import('../../../container').buildContainer>['useCases']} useCases
 */
function createApplicationController(useCases) {
  return {
    async create(req, res) {
      const application = await useCases.createApplication.execute({
        appUsersId: req.user.appUsersId,
        ...req.body,
      });
      return created(res, application);
    },

    async search(req, res) {
      const page = readPagination(req.query);
      // actor diteruskan utuh; use case yang memutuskan penyaringan per peran.
      // Controller tidak boleh memutuskan itu sendiri -- aturan kepemilikan
      // adalah aturan bisnis, bukan urusan HTTP.
      const result = await useCases.searchApplications.execute({
        actor: req.user,
        filter: req.query,
        page,
      });
      return paginated(res, result, page);
    },

    async detail(req, res) {
      return ok(
        res,
        await useCases.getApplicationDetail.execute({ actor: req.user, id: req.params.id })
      );
    },

    async timeline(req, res) {
      return ok(
        res,
        await useCases.getApplicationTimeline.execute({ actor: req.user, id: req.params.id })
      );
    },

    // ------------------------------------------------------------ dokumen
    async uploadDocument(req, res) {
      const document = await useCases.uploadDocument.execute({
        actor: req.user,
        applicationsId: req.params.id,
        docType: req.body.docType,
        file: req.uploadedFile,
      });
      return created(res, document);
    },

    async listDocuments(req, res) {
      return ok(
        res,
        await useCases.listDocuments.execute({ actor: req.user, applicationsId: req.params.id })
      );
    },

    async downloadDocument(req, res) {
      const { stream, mimeType, fileName } = await useCases.downloadDocument.execute({
        actor: req.user,
        applicationsId: req.params.id,
        documentsId: req.params.docId,
      });

      res.setHeader('Content-Type', mimeType);
      // inline, bukan attachment: klien menampilkannya sebagai pratinjau.
      res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
      // Berkas berisi data identitas. Tanpa header ini, proxy atau CDN di
      // tengah jalan boleh menyimpan salinannya.
      res.setHeader('Cache-Control', 'private, no-store');

      stream.on('error', (error) => res.destroy(error));
      return stream.pipe(res);
    },

    async verifyDocument(req, res) {
      const document = await useCases.verifyDocument.execute({
        actor: req.user,
        applicationsId: req.params.id,
        documentsId: req.params.docId,
        ...req.body,
      });
      return ok(res, document);
    },

    // ------------------------------------------------------------ scoring
    async runScoring(req, res) {
      const score = await useCases.runCreditScoring.execute({
        actor: req.user,
        applicationsId: req.params.id,
      });
      return created(res, score);
    },

    async getScore(req, res) {
      return ok(
        res,
        await useCases.getLatestScore.execute({ actor: req.user, applicationsId: req.params.id })
      );
    },

    // ---------------------------------------------------------- keputusan
    async decide(req, res) {
      const application = await useCases.decideApplication.execute({
        actor: req.user,
        applicationsId: req.params.id,
        ...req.body,
      });
      return ok(res, application);
    },
  };
}

/**
 * @param {ReturnType<typeof import('../../../container').buildContainer>['useCases']} useCases
 */
function createDashboardController(useCases) {
  return {
    async summary(req, res) {
      return ok(res, await useCases.getDashboardSummary.execute());
    },
    async byCity(req, res) {
      return ok(res, await useCases.getDashboardByCity.execute());
    },
    async pipeline(req, res) {
      return ok(res, await useCases.getDashboardPipeline.execute());
    },
    async health(req, res) {
      const result = await useCases.checkHealth.execute();
      // 503 ketika database tidak terjangkau: pemantau membaca status code,
      // bukan isi body.
      return res.status(result.database === 'up' ? 200 : 503).json({ data: result });
    },
  };
}

module.exports = {
  createSimulationController,
  createApplicationController,
  createDashboardController,
};
