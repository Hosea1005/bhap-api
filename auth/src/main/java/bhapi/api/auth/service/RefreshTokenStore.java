package bhapi.api.auth.service;

import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.Optional;

/**
 * Refresh token disimpan di Redis, bukan Oracle. Key = hash SHA-256 dari raw
 * token (bukan raw token itu sendiri -- kalau Redis didump/diakses orang
 * lain, key yang bocor tidak otomatis jadi token valid, sama seperti dulu
 * saat disimpan di tabel gry_refresh_tokens).
 *
 * Tidak ada kolom "revoked": TTL Redis menangani kedaluwarsa otomatis, dan
 * rotasi (lihat AuthService) langsung DEL key lama begitu dipakai sekali --
 * jadi secara desain tidak ada baris "mati" yang menumpuk seperti di tabel.
 */
@Service
public class RefreshTokenStore {

    private static final String KEY_PREFIX = "refresh:";
    private static final Duration TTL = Duration.ofDays(30);

    private final StringRedisTemplate redis;

    public RefreshTokenStore(StringRedisTemplate redis) {
        this.redis = redis;
    }

    public void save(String tokenHash, Long userId) {
        redis.opsForValue().set(KEY_PREFIX + tokenHash, String.valueOf(userId), TTL);
    }

    public Optional<Long> findUserId(String tokenHash) {
        String value = redis.opsForValue().get(KEY_PREFIX + tokenHash);
        return Optional.ofNullable(value).map(Long::valueOf);
    }

    public void revoke(String tokenHash) {
        redis.delete(KEY_PREFIX + tokenHash);
    }
}
