package bhapi.api.auth.security;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Kunci enkripsi kolom: app.field-encryption-key di secrets.yaml (atau env
 * APP_FIELDENCRYPTIONKEY di Docker). HARUS sama dengan FIELD_ENCRYPTION_KEY
 * di bhap-api. Tanpa kunci, auth gagal start -- lebih baik daripada diam-diam
 * menyimpan HP nasabah tanpa enkripsi.
 */
@Configuration
public class PiiCryptoConfig {

    @Bean
    FieldCrypto fieldCrypto(@Value("${app.field-encryption-key:}") String key) {
        FieldCrypto crypto = new FieldCrypto(key);
        EncryptedStringConverter.use(crypto);
        return crypto;
    }
}
