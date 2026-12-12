package bhapi.api.auth.security;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Base64;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Enkripsi per kolom untuk data nasabah yang rahasia (di auth: nomor HP).
 *
 * Format SAMA PERSIS dengan bhap-api/src/security/FieldCipher.js, karena
 * gry_app_users.phone ditulis auth dan dibaca bhap-api:
 *
 *   enc:v1:base64( iv[12] || ciphertext || tag[16] )   -- AES-256-GCM
 *
 * Nilai tanpa prefix dikembalikan apa adanya (data lama yang belum dienkripsi,
 * lihat {@link PiiBackfill}).
 */
public final class FieldCrypto {

    public static final String PREFIX = "enc:v1:";
    private static final int IV_BYTES = 12;
    private static final int TAG_BITS = 128;
    private static final SecureRandom RANDOM = new SecureRandom();

    /** Kunci blind index diturunkan dari kunci enkripsi, sama dengan FieldCipher.js. */
    private static final String INDEX_CONTEXT = "bhap:blind-index:v1";

    private final SecretKeySpec key;
    private final SecretKeySpec indexKey;

    /** @param keyBase64 32 byte acak dalam base64 (openssl rand -base64 32) */
    public FieldCrypto(String keyBase64) {
        byte[] raw = keyBase64 == null ? new byte[0] : Base64.getDecoder().decode(keyBase64.trim());
        if (raw.length != 32) {
            throw new IllegalStateException(
                "app.field-encryption-key harus 32 byte dalam base64 (openssl rand -base64 32)");
        }
        this.key = new SecretKeySpec(raw, "AES");
        this.indexKey = new SecretKeySpec(hmac(raw, INDEX_CONTEXT), "HmacSHA256");
    }

    /**
     * Blind index: HMAC-SHA256 (hex huruf kecil) dari nilai yang sudah
     * dinormalkan. Selalu sama untuk input yang sama, jadi bisa dicari
     * (WHERE email_hash = ?) dan dijaga UNIQUE tanpa menyimpan nilainya.
     */
    public String blindIndex(String value) {
        if (value == null) return null;
        return java.util.HexFormat.of().formatHex(hmac(indexKey.getEncoded(), value));
    }

    private static byte[] hmac(byte[] keyBytes, String message) {
        try {
            javax.crypto.Mac mac = javax.crypto.Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(keyBytes, "HmacSHA256"));
            return mac.doFinal(message.getBytes(StandardCharsets.UTF_8));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("HMAC tidak tersedia", e);
        }
    }

    public static boolean isEncrypted(String value) {
        return value != null && value.startsWith(PREFIX);
    }

    public String encrypt(String plain) {
        if (plain == null) return null;
        try {
            byte[] iv = new byte[IV_BYTES];
            RANDOM.nextBytes(iv);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, iv));
            // Java menaruh tag di akhir ciphertext: iv || ciphertext || tag.
            byte[] body = cipher.doFinal(plain.getBytes(StandardCharsets.UTF_8));
            return PREFIX + Base64.getEncoder().encodeToString(
                ByteBuffer.allocate(iv.length + body.length).put(iv).put(body).array());
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("Gagal mengenkripsi kolom", e);
        }
    }

    public String decrypt(String value) {
        if (!isEncrypted(value)) return value;
        try {
            byte[] raw = Base64.getDecoder().decode(value.substring(PREFIX.length()));
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, raw, 0, IV_BYTES));
            return new String(cipher.doFinal(raw, IV_BYTES, raw.length - IV_BYTES), StandardCharsets.UTF_8);
        } catch (GeneralSecurityException | IllegalArgumentException e) {
            throw new IllegalStateException("Ciphertext kolom rusak atau kunci salah", e);
        }
    }
}
