'use strict';

const { NotFoundError, BusinessRuleError } = require('../../domain/errors');

class UpdateMyProfile {
  /**
   * @param {{
   *   users: import('../../domain/ports').UserRepository
   * }} deps
   */
  constructor({ users }) {
    this.users = users;
  }

  /**
   * Hanya name dan phone. Email adalah kunci login dan peran adalah batas
   * keamanan, jadi keduanya tidak disediakan di sini.
   *
   * Field lain yang ikut terkirim diabaikan, bukan ditolak: klien lama yang
   * masih mengirim field usang tetap jalan.
   */
  async execute({ appUsersId, name, phone }) {
    const updated = await this.users.updateProfile(appUsersId, { name, phone });
    if (!updated) throw new NotFoundError('Pengguna tidak ditemukan.');
    return updated;
  }
}

class ListUsers {
  /**
   * @param {{
   *   users: import('../../domain/ports').UserRepository
   * }} deps
   */
  constructor({ users }) {
    this.users = users;
  }

  async execute({ role, isActive, q, page }) {
    return this.users.search({ role, isActive, q }, page);
  }
}

class SetUserStatus {
  /**
   * @param {{
   *   users: import('../../domain/ports').UserRepository
   * }} deps
   */
  constructor({ users }) {
    this.users = users;
  }

  async execute({ actorId, targetId, isActive }) {
    // ADMIN tidak boleh menonaktifkan dirinya sendiri. Kalau hanya ada satu
    // ADMIN, sistem jadi tidak punya administrator dan hanya bisa diperbaiki
    // lewat SQL langsung ke database.
    if (Number(actorId) === Number(targetId) && !isActive) {
      throw new BusinessRuleError('Anda tidak bisa menonaktifkan akun Anda sendiri.');
    }

    const target = await this.users.findById(targetId);
    if (!target) throw new NotFoundError('Pengguna tidak ditemukan.');

    return this.users.setActive(targetId, isActive);
  }
}

module.exports = { UpdateMyProfile, ListUsers, SetUserStatus };
