package bhapi.api.auth.service;

import java.time.Duration;
import java.util.Optional;
import java.util.Set;

import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

/**
 * Refresh token disimpan di Redis, bukan Oracle. Key = hash SHA-256 dari raw
 * token, jadi isi Redis yang bocor tidak otomatis menjadi token yang sah.
 *
 * Tiga jenis key:
 *   refresh:{hash}         -> userId, TTL 30 hari
 *   refresh-user:{userId}  -> set hash milik user, untuk mencabut SEMUA sesi
 *                             saat kata sandi diganti atau akun dinonaktifkan
 *
 * Tidak ada kolom "revoked": TTL menangani kedaluwarsa, dan rotasi memakai
 * GETDEL sehingga satu token hanya bisa ditukar sekali walaupun dua request
 * datang bersamaan.
 */
@Service
public class RefreshTokenStore {

    private static final String KEY_PREFIX = "refresh:";
    private static final String USER_PREFIX = "refresh-user:";
    private static final Duration TTL = Duration.ofDays(30);

    private final StringRedisTemplate redis;

    public RefreshTokenStore(StringRedisTemplate redis) {
        this.redis = redis;
    }

    public void save(String tokenHash, Long userId) {
        redis.opsForValue().set(KEY_PREFIX + tokenHash, String.valueOf(userId), TTL);
        String userKey = USER_PREFIX + userId;
        redis.opsForSet().add(userKey, tokenHash);
        // Indeks ikut kedaluwarsa bersama token terbaru.
        redis.expire(userKey, TTL);
    }

    public Optional<Long> findUserId(String tokenHash) {
        String value = redis.opsForValue().get(KEY_PREFIX + tokenHash);
        return Optional.ofNullable(value).map(Long::valueOf);
    }

    /**
     * Ambil dan hapus dalam satu perintah (GETDEL). Dari dua request yang
     * memakai token sama bersamaan, hanya satu yang mendapat userId.
     */
    public Optional<Long> consume(String tokenHash) {
        String value = redis.opsForValue().getAndDelete(KEY_PREFIX + tokenHash);
        if (value == null) return Optional.empty();
        redis.opsForSet().remove(USER_PREFIX + value, tokenHash);
        return Optional.of(Long.valueOf(value));
    }

    public void revoke(String tokenHash) {
        String value = redis.opsForValue().getAndDelete(KEY_PREFIX + tokenHash);
        if (value != null) redis.opsForSet().remove(USER_PREFIX + value, tokenHash);
    }

    /** Mencabut seluruh sesi user. */
    public void revokeAll(Long userId) {
        String userKey = USER_PREFIX + userId;
        Set<String> hashes = redis.opsForSet().members(userKey);
        if (hashes != null && !hashes.isEmpty()) {
            redis.delete(hashes.stream().map(hash -> KEY_PREFIX + hash).toList());
        }
        redis.delete(userKey);
    }
}
