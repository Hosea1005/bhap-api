package bhapi.api.auth.service;

import bhapi.api.auth.config.JwtProperties;
import bhapi.api.auth.model.AppUser;
import bhapi.api.auth.exception.ApiException;
import bhapi.api.auth.model.AppUserRepository;
import bhapi.api.auth.dto.LoginRequest;
import bhapi.api.auth.dto.RegisterRequest;
import bhapi.api.auth.security.Roles;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;

/**
 * Refresh token: nilai MENTAH (raw) cuma pernah ada di cookie klien dan di
 * memori sesaat di sini -- yang disimpan ke Redis selalu hash SHA-256-nya
 * (lihat RefreshTokenStore). Begitu Redis bocor/didump, isinya tidak
 * langsung bisa dipakai login.
 *
 * Logging: setiap kejadian auth dicatat dengan userId saja -- TIDAK PERNAH
 * email, nama, password, atau token (UU PDP; log dikirim ke pihak ketiga,
 * Grafana Cloud). traceId ikut otomatis lewat MDC (RequestLoggingFilter).
 * Cari di Grafana mis.: {app="bhap-auth"} |= "event=login_failed"
 */
@Service
public class AuthService {

    private static final Logger log = LoggerFactory.getLogger(AuthService.class);

    private final AppUserRepository users;
    private final RefreshTokenStore refreshTokens;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final LoginAttemptLimiter loginAttempts;
    private final UserService userService;
    private final OutboxEvents outboxEvents;
    private final long accessTokenTtlSeconds;
    private final SecureRandom secureRandom = new SecureRandom();

    public AuthService(
        AppUserRepository users,
        RefreshTokenStore refreshTokens,
        PasswordEncoder passwordEncoder,
        JwtService jwtService,
        JwtProperties jwtProperties,
        LoginAttemptLimiter loginAttempts,
        UserService userService,
        OutboxEvents outboxEvents
    ) {
        this.loginAttempts = loginAttempts;
        this.userService = userService;
        this.outboxEvents = outboxEvents;
        this.accessTokenTtlSeconds = jwtProperties.accessTokenTtlMinutes() * 60;
        this.users = users;
        this.refreshTokens = refreshTokens;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
    }

    /**
     * Pendaftaran mandiri: role tidak pernah diambil dari input, selalu NASABAH.
     * Event user.registered (email selamat datang) dicatat di transaksi yang
     * sama: register gagal -> tidak ada email; register berhasil -> email pasti
     * dikirim begitu relay dan notification-service berjalan.
     */
    @Transactional
    public AppUser register(RegisterRequest request) {
        try {
            AppUser user = userService.createAccount(
                request.name(), request.email(), request.password(), request.phone(), Roles.NASABAH);
            outboxEvents.userRegistered(user);
            log.info("event=register_success userId={}", user.getId());
            return user;
        } catch (ApiException e) {
            if ("DUPLICATE".equals(e.getCode())) {
                log.warn("event=register_failed reason=email_already_registered");
            }
            throw e;
        }
    }

    /**
     * expiresIn = umur access token dalam detik (sama seperti response login
     * lama di bhap-api), supaya klien bisa refresh sebelum kedaluwarsa.
     */
    public record LoginResult(String accessToken, String rawRefreshToken, long expiresIn, AppUser user) {}

    @Transactional
    public LoginResult login(LoginRequest request) {
        String email = AppUser.normalizeEmail(request.email());
        // Alasan gagal dibedakan di log (untuk investigasi brute force), tapi
        // email tak terdaftar dan password salah dijawab sama "Email atau kata
        // sandi salah." supaya tidak bisa dipakai menebak email mana yang terdaftar.
        //
        // Batas percobaan dicek PALING AWAL, sebelum menyentuh database atau
        // bcrypt: selain menghentikan penebakan password, ini juga mencegah
        // bcrypt (sengaja lambat) dipakai untuk membebani CPU server.
        try {
            loginAttempts.checkAllowed(email);
        } catch (ApiException blocked) {
            log.warn("event=login_blocked reason=too_many_failed_attempts");
            throw blocked;
        }

        AppUser user = users.findByEmail(email).orElseThrow(() -> {
            // Email tak terdaftar juga dihitung -- kalau tidak, respons 429
            // vs 401 bisa dipakai menebak email mana yang terdaftar.
            int attempts = loginAttempts.recordFailure(email);
            log.warn("event=login_failed reason=user_not_found attempts={}", attempts);
            return ApiException.credentialsInvalid();
        });

        if (!passwordEncoder.matches(request.password(), user.getPasswordHash())) {
            int attempts = loginAttempts.recordFailure(email);
            log.warn("event=login_failed reason=wrong_password userId={} attempts={}", user.getId(), attempts);
            throw ApiException.credentialsInvalid();
        }
        // Password benar: hitungan gagal dihapus, walaupun akun ternyata nonaktif
        // (itu bukan penebakan password).
        loginAttempts.reset(email);
        // Akun nonaktif: 403 ACCOUNT_INACTIVE (F13). Diperiksa SESUDAH password
        // terbukti benar, jadi pesan ini hanya sampai ke pemilik password; email
        // tak terdaftar dan password salah tetap 401 CREDENTIALS_INVALID.
        if (!user.isActiveUser()) {
            log.warn("event=login_failed reason=account_inactive userId={}", user.getId());
            throw ApiException.loginAccountInactive();
        }

        // Entity terkelola: tersimpan saat transaksi selesai.
        user.setLastLoginAt(java.time.Instant.now());
        String accessToken = jwtService.generateAccessToken(user);
        String rawRefreshToken = issueRefreshToken(user.getId());
        log.info("event=login_success userId={} role={}", user.getId(), user.getRole());
        return new LoginResult(accessToken, rawRefreshToken, accessTokenTtlSeconds, user);
    }

    @Transactional
    public LoginResult refresh(String rawRefreshToken) {
        if (rawRefreshToken == null || rawRefreshToken.isBlank()) {
            log.warn("event=refresh_failed reason=token_missing");
            throw ApiException.tokenMissing();
        }

        String hash = hash(rawRefreshToken);
        // Rotasi atomik (GETDEL): token lama terhapus pada saat yang sama
        // dengan dibaca, jadi dua request bersamaan dengan token yang sama
        // tidak bisa sama-sama berhasil. Token tidak dikenal = kedaluwarsa,
        // sudah logout, ATAU dipakai ulang setelah rotasi (indikasi dicuri).
        Long userId = refreshTokens.consume(hash).orElseThrow(() -> {
            log.warn("event=refresh_failed reason=token_invalid_or_reused");
            return ApiException.tokenInvalid();
        });

        AppUser user = users.findById(userId).orElseThrow(() -> {
            log.warn("event=refresh_failed reason=user_not_found userId={}", userId);
            return ApiException.tokenInvalid();
        });
        if (!user.isActiveUser()) {
            log.warn("event=refresh_failed reason=account_inactive userId={}", userId);
            throw ApiException.tokenInvalid();
        }

        String accessToken = jwtService.generateAccessToken(user);
        String newRawRefreshToken = issueRefreshToken(user.getId());
        log.info("event=refresh_success userId={}", userId);
        return new LoginResult(accessToken, newRawRefreshToken, accessTokenTtlSeconds, user);
    }

    @Transactional
    /**
     * A4. Pemanggil sudah terautentikasi lewat access token. Refresh token
     * hanya dicabut bila milik pengguna yang sama, supaya satu akun tidak bisa
     * mencabut sesi akun lain. Tanpa refresh token: cukup (cookie dihapus).
     */
    public void logout(Long userId, String rawRefreshToken) {
        if (rawRefreshToken == null || rawRefreshToken.isBlank()) {
            log.info("event=logout userId={} reason=no_refresh_token", userId);
            return;
        }
        String hash = hash(rawRefreshToken);
        Long owner = refreshTokens.findUserId(hash).orElse(null);
        if (owner != null && owner.equals(userId)) {
            refreshTokens.revoke(hash);
            log.info("event=logout userId={}", userId);
        } else {
            log.info("event=logout userId={} reason=refresh_token_not_owned", userId);
        }
    }

    private String issueRefreshToken(Long userId) {
        byte[] randomBytes = new byte[48];
        secureRandom.nextBytes(randomBytes);
        String raw = Base64.getUrlEncoder().withoutPadding().encodeToString(randomBytes);

        refreshTokens.save(hash(raw), userId);

        return raw;
    }

    private String hash(String value) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            // URL-safe tanpa padding -- supaya key Redis-nya bersih dari
            // karakter / + = yang merepotkan kalau dicek manual lewat
            // redis-cli atau dipakai di URL.
            return Base64.getUrlEncoder().withoutPadding().encodeToString(digest.digest(value.getBytes()));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
