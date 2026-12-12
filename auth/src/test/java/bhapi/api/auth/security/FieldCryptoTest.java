package bhapi.api.auth.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

/** Tanpa Spring dan database. */
class FieldCryptoTest {

    // Kunci uji: byte 1..32. Bukan kunci sungguhan.
    private static final String KEY = "AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA=";
    private final FieldCrypto crypto = new FieldCrypto(KEY);

    @Test
    void encryptThenDecryptReturnsOriginal() {
        String cipher = crypto.encrypt("081234567890");
        assertTrue(cipher.startsWith(FieldCrypto.PREFIX));
        assertEquals("081234567890", crypto.decrypt(cipher));
    }

    @Test
    void sameValueEncryptsDifferentlyEachTime() {
        assertNotEquals(crypto.encrypt("081234567890"), crypto.encrypt("081234567890"));
    }

    @Test
    void blindIndexMatchesBhapApi() {
        // FieldCipher.blindIndex("andi@example.com") dengan kunci uji yang sama.
        assertEquals("bc479c030c92981c654ecb0023d8bb7d08f8a49c6cf8780ad832aa3e6e2e862b",
            crypto.blindIndex("andi@example.com"));
    }

    @Test
    void readsCiphertextWrittenByBhapApi() {
        // Dibuat oleh bhap-api/src/security/FieldCipher.js dengan kunci yang sama.
        String fromNode = "enc:v1:64WdZygMJSKiSDMi3RRlpvgZh8YgifKSTv5FfCbGD/zkDq3PWBWbBA==";
        assertEquals("081234567890", crypto.decrypt(fromNode));
    }

    @Test
    void plaintextAndNullPassThrough() {
        assertEquals("081234567890", crypto.decrypt("081234567890"));
        assertNull(crypto.decrypt(null));
        assertNull(crypto.encrypt(null));
    }

    @Test
    void wrongKeyIsRejected() {
        String cipher = crypto.encrypt("081234567890");
        FieldCrypto other = new FieldCrypto("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=");
        assertThrows(IllegalStateException.class, () -> other.decrypt(cipher));
        assertThrows(IllegalStateException.class, () -> new FieldCrypto("pendek"));
    }
}
