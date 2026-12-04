import {
  ok,
  created,
  noContent,
  paginated,
  readPagination,
} from '../presenters/response.js';

/**
 * @param {{
 *   authService: import('../services/authService.js').default,
 *   userService: import('../services/userService.js').default
 * }} services
 */
function createUserController({ authService, userService }) {
  return {
    async me(req, res) {
      const user = await authService.getCurrentUser({ appUsersId: req.user.appUsersId });
      return ok(res, user);
    },

    async updateMe(req, res) {
      const user = await userService.updateMyProfile({
        appUsersId: req.user.appUsersId,
        ...req.body,
      });
      return ok(res, user);
    },

    async changePassword(req, res) {
      await authService.changePassword({
        appUsersId: req.user.appUsersId,
        ...req.body,
      });
      return noContent(res);
    },

    async listUsers(req, res) {
      const page = readPagination(req.query);
      const result = await userService.listUsers({ ...req.query, page });
      return paginated(res, result, page);
    },

    async createUser(req, res) {
      return created(res, await userService.createUser(req.body));
    },

    async setUserRole(req, res) {
      const user = await userService.changeUserRole({
        actorId: req.user.appUsersId,
        targetId: req.params.id,
        role: req.body.role,
      });
      return ok(res, user);
    },

    async setUserStatus(req, res) {
      const user = await userService.setUserStatus({
        actorId: req.user.appUsersId,
        targetId: req.params.id,
        isActive: req.body.isActive,
      });
      return ok(res, user);
    },
  };
}

export { createUserController };
