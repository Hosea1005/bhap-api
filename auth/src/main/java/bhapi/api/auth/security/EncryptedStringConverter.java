package bhapi.api.auth.security;

import jakarta.persistence.AttributeConverter;
import jakarta.persistence.Converter;

/**
 * Kolom JPA yang disimpan terenkripsi: entity memegang nilai asli, database
 * hanya melihat ciphertext. Pakai dengan @Convert(converter = EncryptedStringConverter.class).
 *
 * Hibernate membuat instance converter sendiri, jadi FieldCrypto dipasang
 * lewat {@link #use} oleh {@link PiiCryptoConfig} saat aplikasi start.
 */
@Converter
public class EncryptedStringConverter implements AttributeConverter<String, String> {

    private static volatile FieldCrypto crypto;

    static void use(FieldCrypto fieldCrypto) {
        crypto = fieldCrypto;
    }

    /** FieldCrypto yang aktif (juga untuk blind index email di AppUser). */
    public static FieldCrypto crypto() {
        FieldCrypto current = crypto;
        if (current == null) throw new IllegalStateException("FieldCrypto belum dikonfigurasi");
        return current;
    }

    @Override
    public String convertToDatabaseColumn(String attribute) {
        return attribute == null ? null : crypto().encrypt(attribute);
    }

    @Override
    public String convertToEntityAttribute(String dbData) {
        return dbData == null ? null : crypto().decrypt(dbData);
    }
}
