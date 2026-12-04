import { ok, created, noContent } from '../presenters/response.js';

/**
 * Controller hanya menerjemahkan HTTP ke panggilan service dan sebaliknya.
 *
 * Tidak ada SQL, tidak ada aturan bisnis, tidak ada percabangan selain
 * membaca request. Kalau ada logika yang muncul di sini, tempatnya di use
 * case -- itu batas yang membuat alur bisnis bisa diuji tanpa Express.
 */
/**
 * @param {{
 *   authService: import('../services/authService.js').default
 * }} services
 */
function createAuthController({ authService }) {
  return {
    async register(req, res) {
      const user = await authService.registerUser(req.body);
      return created(res, user);
    },

    async login(req, res) {
      const result = await authService.loginUser(req.body);

      // Refresh token juga dikirim sebagai cookie httpOnly untuk web: di
      // browser, menyimpannya di localStorage membuatnya terbaca skrip mana
      // pun yang berhasil disuntikkan ke halaman. Mobile memakai nilai dari
      // body dan menyimpannya di secure storage.
      res.cookie?.('refreshToken', result.refreshToken, {
        httpOnly: true,
        sameSite: 'lax',
        secure: req.secure,
        maxAge: 30 * 24 * 60 * 60 * 1000,
      });

      return ok(res, result);
    },

    async refresh(req, res) {
      // Cookie didahulukan untuk web; body dipakai mobile yang tidak punya
      // cookie jar.
      const refreshToken = req.cookies?.refreshToken ?? req.body.refreshToken;
      const result = await authService.refreshAccessToken({ refreshToken });
      return ok(res, result);
    },

    async logout(req, res) {
      res.clearCookie?.('refreshToken');
      // Di sisi server hanya cookie yang dihapus. Pencabutan sejati butuh
      // tabel daftar token yang sengaja di luar lingkup; penghapusan token di
      // sisi klien yang menjadi efek sebenarnya.
      return noContent(res);
    },
  };
}

export { createAuthController };
