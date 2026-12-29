package bhapi.api.auth.security;

import java.util.Base64;

/** Kunci enkripsi khusus test (bukan kunci asli), dipasang ke konverter JPA. */
public final class TestCrypto {

    public static final String KEY = Base64.getEncoder().encodeToString(
        "kunci-test-32-byte-bukan-asli!!!".getBytes(java.nio.charset.StandardCharsets.UTF_8));

    private TestCrypto() {
    }

    public static FieldCrypto install() {
        FieldCrypto crypto = new FieldCrypto(KEY);
        EncryptedStringConverter.use(crypto);
        return crypto;
    }

    public static void uninstall() {
        EncryptedStringConverter.use(null);
    }
}
