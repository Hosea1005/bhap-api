package bhapi.api.auth.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.SetOperations;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

/** Penyimpanan refresh token di Redis: kunci per token + set per pengguna, TTL 30 hari. */
@SuppressWarnings("unchecked")
class RefreshTokenStoreTest {

    private final StringRedisTemplate redis = mock(StringRedisTemplate.class);
    private final ValueOperations<String, String> values = mock(ValueOperations.class);
    private final SetOperations<String, String> sets = mock(SetOperations.class);
    private final RefreshTokenStore store = new RefreshTokenStore(redis);

    @BeforeEach
    void wire() {
        when(redis.opsForValue()).thenReturn(values);
        when(redis.opsForSet()).thenReturn(sets);
    }

    @Test
    void saveMenyimpanTokenDanMendaftarkannyaKePengguna() {
        store.save("hash-1", 7L);
        verify(values).set("refresh:hash-1", "7", Duration.ofDays(30));
        verify(sets).add("refresh-user:7", "hash-1");
        verify(redis).expire("refresh-user:7", Duration.ofDays(30));
    }

    @Test
    void findUserIdMembacaTanpaMenghapus() {
        when(values.get("refresh:hash-1")).thenReturn("7");
        assertEquals(Optional.of(7L), store.findUserId("hash-1"));
        assertEquals(Optional.empty(), store.findUserId("hash-lain"));
    }

    @Test
    void consumeSekaliPakai() {
        when(values.getAndDelete("refresh:hash-1")).thenReturn("7");
        assertEquals(Optional.of(7L), store.consume("hash-1"));
        verify(sets).remove("refresh-user:7", "hash-1");

        assertTrue(store.consume("hash-2").isEmpty());
    }

    @Test
    void revokeMenghapusTokenBilaAda() {
        when(values.getAndDelete("refresh:hash-1")).thenReturn("7");
        store.revoke("hash-1");
        verify(sets).remove("refresh-user:7", "hash-1");

        store.revoke("hash-tidak-ada");
        verify(sets, never()).remove("refresh-user:null", "hash-tidak-ada");
    }

    @Test
    void revokeAllMenghapusSemuaTokenPengguna() {
        when(sets.members("refresh-user:7")).thenReturn(Set.of("a"));
        store.revokeAll(7L);
        verify(redis).delete(List.of("refresh:a"));
        verify(redis).delete("refresh-user:7");
    }

    @Test
    void revokeAllTanpaTokenHanyaMenghapusSetPengguna() {
        when(sets.members("refresh-user:7")).thenReturn(Set.of());
        store.revokeAll(7L);
        when(sets.members("refresh-user:8")).thenReturn(null);
        store.revokeAll(8L);
        verify(redis, never()).delete(anyCollection());
        verify(redis).delete("refresh-user:7");
        verify(redis).delete("refresh-user:8");
    }
}
