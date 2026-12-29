package bhapi.api.auth.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mockStatic;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

import javax.crypto.Cipher;
import javax.crypto.Mac;

import org.junit.jupiter.api.Test;
import org.mockito.MockedStatic;

import bhapi.api.auth.config.JwtProperties;
import bhapi.api.auth.service.AuthService;
import bhapi.api.auth.service.LoginAttemptLimiter;

/**
 * Bila JVM tidak menyediakan algoritma kripto (konfigurasi JDK rusak), kode gagal
 * dengan IllegalStateException yang jelas, bukan diam-diam melanjutkan.
 */
class CryptoUnavailableTest {

    private static final NoSuchAlgorithmException MISSING = new NoSuchAlgorithmException("tidak tersedia");

    @Test
    void hmacTidakTersedia() {
        try (MockedStatic<Mac> mac = mockStatic(Mac.class)) {
            mac.when(() -> Mac.getInstance(anyString())).thenThrow(MISSING);
            IllegalStateException error = assertThrows(IllegalStateException.class, () -> new FieldCrypto(TestCrypto.KEY));
            assertEquals("HMAC tidak tersedia", error.getMessage());
        }
    }

    @Test
    void aesGcmTidakTersedia() {
        FieldCrypto crypto = new FieldCrypto(TestCrypto.KEY);
        try (MockedStatic<Cipher> cipher = mockStatic(Cipher.class)) {
            cipher.when(() -> Cipher.getInstance(anyString())).thenThrow(MISSING);
            assertEquals("Gagal mengenkripsi kolom",
                assertThrows(IllegalStateException.class, () -> crypto.encrypt("Andi")).getMessage());
        }
    }

    @Test
    void sha256TidakTersediaUntukTokenDanBatasLogin() {
        AuthService auth = new AuthService(null, null, null, null, new JwtProperties(null, "i", "a", 15), null, null, null);
        LoginAttemptLimiter limiter = new LoginAttemptLimiter(null);
        try (MockedStatic<MessageDigest> digest = mockStatic(MessageDigest.class)) {
            digest.when(() -> MessageDigest.getInstance(anyString())).thenThrow(MISSING);
            assertInstanceOf(NoSuchAlgorithmException.class,
                assertThrows(IllegalStateException.class, () -> auth.refresh("tok")).getCause());
            assertInstanceOf(NoSuchAlgorithmException.class,
                assertThrows(IllegalStateException.class, () -> limiter.reset("a@b.c")).getCause());
        }
    }

}
