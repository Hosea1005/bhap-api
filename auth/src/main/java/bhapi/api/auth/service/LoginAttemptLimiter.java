package bhapi.api.auth.service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.HexFormat;
import java.util.Locale;

import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import bhapi.api.auth.exception.ApiException;

/**
 * Pembatas percobaan login per email -- padanan loginLimiter di bhap-api
 * (rateLimiters.js): maksimal 5 percobaan GAGAL per 15 menit per email.
 *
 * Kenapa per email, bukan per IP: pembatasan per IP mudah dilewati (ganti
 * IP/proxy) dan ikut memblokir pengguna lain di jaringan yang sama (kantor,
 * kampus, NAT operator seluler).
 *
 * Bedanya dengan Node: yang dihitung hanya percobaan GAGAL, dan hitungan
 * dihapus saat login berhasil -- pengguna sah yang sering login tidak ikut
 * terblokir, sementara penebak password tetap berhenti di percobaan ke-5.
 *
 * Disimpan di Redis (bukan memori) supaya tetap berlaku kalau service ini
 * dijalankan lebih dari satu instance, dan tidak reset saat restart.
 * Key = hash SHA-256 email (bukan email mentah) -- isi Redis tidak memuat
 * data pribadi (UU PDP).
 */
@Service
public class LoginAttemptLimiter {

    static final int MAX_FAILED_ATTEMPTS = 5;
    static final Duration WINDOW = Duration.ofMinutes(15);
    private static final String KEY_PREFIX = "login-fail:";

    private final StringRedisTemplate redis;

    public LoginAttemptLimiter(StringRedisTemplate redis) {
        this.redis = redis;
    }

    /** Dipanggil SEBELUM password dicek: tolak kalau email ini sudah mencapai batas. */
    public void checkAllowed(String email) {
        String key = key(email);
        String value = redis.opsForValue().get(key);
        if (value != null && Integer.parseInt(value) >= MAX_FAILED_ATTEMPTS) {
            Long ttlSeconds = redis.getExpire(key);
            long retryAfter = (ttlSeconds != null && ttlSeconds > 0) ? ttlSeconds : WINDOW.toSeconds();
            throw ApiException.loginRateLimited(retryAfter);
        }
    }

    /** Catat satu percobaan gagal. Jendela 15 menit dimulai dari kegagalan pertama. */
    public int recordFailure(String email) {
        String key = key(email);
        Long count = redis.opsForValue().increment(key);
        if (count != null && count == 1L) {
            redis.expire(key, WINDOW);
        }
        return count == null ? 0 : count.intValue();
    }

    /** Login berhasil: hapus hitungan gagal. */
    public void reset(String email) {
        redis.delete(key(email));
    }

    private static String key(String email) {
        String normalized = email == null ? "" : email.trim().toLowerCase(Locale.ROOT);
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(normalized.getBytes(StandardCharsets.UTF_8));
            return KEY_PREFIX + HexFormat.of().formatHex(digest);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
