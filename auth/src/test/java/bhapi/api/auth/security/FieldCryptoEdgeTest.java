package bhapi.api.auth.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.util.Base64;

import org.junit.jupiter.api.Test;

/** Kunci tidak sah, ciphertext rusak, dan blind index. */
class FieldCryptoEdgeTest {

    private final FieldCrypto crypto = new FieldCrypto(TestCrypto.KEY);

    @Test
    void kunciHarus32Byte() {
        for (String key : new String[] { null, "", Base64.getEncoder().encodeToString(new byte[16]) }) {
            assertThrows(IllegalStateException.class, () -> new FieldCrypto(key));
        }
        new FieldCrypto("  " + TestCrypto.KEY + "\n");
    }

    @Test
    void ciphertextRusakAtauKunciLainDitolakDenganPesanJelas() {
        String encrypted = crypto.encrypt("Andi");
        FieldCrypto other = new FieldCrypto(Base64.getEncoder().encodeToString(new byte[32]));
        for (String broken : new String[] {
            FieldCrypto.PREFIX + "bukan-base64!!",
            encrypted.substring(0, encrypted.length() - 4) + "AAAA",
        }) {
            assertEquals("Ciphertext kolom rusak atau kunci salah",
                assertThrows(IllegalStateException.class, () -> crypto.decrypt(broken)).getMessage());
        }
        assertThrows(IllegalStateException.class, () -> other.decrypt(encrypted));
    }

    @Test
    void blindIndexDeterministikDanNullAman() {
        assertEquals(crypto.blindIndex("andi@example.com"), crypto.blindIndex("andi@example.com"));
        assertEquals(64, crypto.blindIndex("x").length());
        assertNull(crypto.blindIndex(null));
        assertFalse(FieldCrypto.isEncrypted(null));
        assertNull(crypto.encrypt(null));
    }
}
