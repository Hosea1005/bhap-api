'use strict';

const { ok, created, noContent, paginated, readPagination } = require('../presenters/response');

/**
 * @param {ReturnType<typeof import('../../../main/container').buildContainer>['useCases']} useCases
 */
function createUserController(useCases) {
  return {
    async me(req, res) {
      const user = await useCases.getCurrentUser.execute({ appUsersId: req.user.appUsersId });
      return ok(res, user);
    },

    async updateMe(req, res) {
      const user = await useCases.updateMyProfile.execute({
        appUsersId: req.user.appUsersId,
        ...req.body,
      });
      return ok(res, user);
    },

    async changePassword(req, res) {
      await useCases.changePassword.execute({
        appUsersId: req.user.appUsersId,
        ...req.body,
      });
      return noContent(res);
    },

    async listUsers(req, res) {
      const page = readPagination(req.query);
      const result = await useCases.listUsers.execute({ ...req.query, page });
      return paginated(res, result, page);
    },

    async createUser(req, res) {
      return created(res, await useCases.createUser.execute(req.body));
    },

    async setUserRole(req, res) {
      const user = await useCases.changeUserRole.execute({
        actorId: req.user.appUsersId,
        targetId: req.params.id,
        role: req.body.role,
      });
      return ok(res, user);
    },

    async setUserStatus(req, res) {
      const user = await useCases.setUserStatus.execute({
        actorId: req.user.appUsersId,
        targetId: req.params.id,
        isActive: req.body.isActive,
      });
      return ok(res, user);
    },
  };
}

module.exports = { createUserController };
