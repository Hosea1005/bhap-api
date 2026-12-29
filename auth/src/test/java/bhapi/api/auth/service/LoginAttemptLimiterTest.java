package bhapi.api.auth.service;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.HexFormat;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

import bhapi.api.auth.exception.ApiException;

/** Batas 5 kali gagal per 15 menit, per email (kunci Redis = hash email). */
@SuppressWarnings("unchecked")
class LoginAttemptLimiterTest {

    private final StringRedisTemplate redis = mock(StringRedisTemplate.class);
    private final ValueOperations<String, String> values = mock(ValueOperations.class);
    private final LoginAttemptLimiter limiter = new LoginAttemptLimiter(redis);

    @BeforeEach
    void wire() {
        when(redis.opsForValue()).thenReturn(values);
    }

    private static String key(String email) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(email.getBytes(StandardCharsets.UTF_8));
        return "login-fail:" + HexFormat.of().formatHex(digest);
    }

    @Test
    void kunciMemakaiHashEmailYangDinormalisasiBukanEmailMentah() throws Exception {
        limiter.reset("  Andi@Example.COM ");
        verify(redis).delete(key("andi@example.com"));
        limiter.reset(null);
        verify(redis).delete(key(""));
    }

    @Test
    void belumAdaGagalAtauMasihDiBawahBatasDiizinkan() throws Exception {
        assertDoesNotThrow(() -> limiter.checkAllowed("andi@example.com"));
        when(values.get(key("andi@example.com"))).thenReturn("4");
        assertDoesNotThrow(() -> limiter.checkAllowed("andi@example.com"));
    }

    @Test
    void limaKaliGagalDiblokirDenganRetryAfterDariTtl() throws Exception {
        String key = key("andi@example.com");
        when(values.get(key)).thenReturn("5");
        when(redis.getExpire(key)).thenReturn(300L);

        ApiException error = assertThrows(ApiException.class, () -> limiter.checkAllowed("andi@example.com"));
        assertEquals("RATE_LIMITED", error.getCode());
        assertEquals(300L, error.getRetryAfterSeconds());
    }

    @Test
    void ttlTidakDiketahuiMemakaiJendela15Menit() throws Exception {
        String key = key("andi@example.com");
        when(values.get(key)).thenReturn("9");
        for (Long ttl : new Long[] { null, -1L, 0L }) {
            when(redis.getExpire(key)).thenReturn(ttl);
            assertEquals(900L, assertThrows(ApiException.class,
                () -> limiter.checkAllowed("andi@example.com")).getRetryAfterSeconds());
        }
    }

    @Test
    void gagalPertamaMemasangJendelaGagalBerikutnyaTidak() throws Exception {
        String key = key("andi@example.com");
        when(values.increment(key)).thenReturn(1L);
        assertEquals(1, limiter.recordFailure("andi@example.com"));
        verify(redis).expire(key, Duration.ofMinutes(15));

        when(values.increment(key)).thenReturn(2L);
        assertEquals(2, limiter.recordFailure("andi@example.com"));
        verify(redis).expire(key, Duration.ofMinutes(15));
    }

    @Test
    void incrementNullDianggapNol() {
        when(values.increment(anyString())).thenReturn(null);
        assertEquals(0, limiter.recordFailure("andi@example.com"));
        verify(redis, never()).expire(anyString(), org.mockito.ArgumentMatchers.any(Duration.class));
    }
}
