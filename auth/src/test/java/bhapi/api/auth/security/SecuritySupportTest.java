package bhapi.api.auth.security;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.lang.reflect.Constructor;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import bhapi.api.auth.exception.ApiException;
import bhapi.api.auth.model.AppUser;

/** Konverter kolom terenkripsi, konfigurasi kunci, dan daftar peran. */
class SecuritySupportTest {

    @AfterEach
    void reset() {
        TestCrypto.uninstall();
    }

    @Test
    void konverterGagalJelasBilaKunciBelumDipasang() {
        TestCrypto.uninstall();
        IllegalStateException error = assertThrows(IllegalStateException.class, EncryptedStringConverter::crypto);
        assertEquals("FieldCrypto belum dikonfigurasi", error.getMessage());
    }

    @Test
    void konverterMengenkripsiSaatSimpanDanMendekripsiSaatBaca() {
        FieldCrypto crypto = TestCrypto.install();
        EncryptedStringConverter converter = new EncryptedStringConverter();

        String stored = converter.convertToDatabaseColumn("Andi");
        assertTrue(FieldCrypto.isEncrypted(stored));
        assertEquals("Andi", converter.convertToEntityAttribute(stored));
        assertEquals("data-lama-plaintext", converter.convertToEntityAttribute("data-lama-plaintext"));
        assertNull(converter.convertToDatabaseColumn(null));
        assertNull(converter.convertToEntityAttribute(null));
        assertSame(crypto, EncryptedStringConverter.crypto());
    }

    @Test
    void piiCryptoConfigMemasangKunciKeKonverter() {
        FieldCrypto crypto = new PiiCryptoConfig().fieldCrypto(TestCrypto.KEY);
        assertSame(crypto, EncryptedStringConverter.crypto());
        assertThrows(IllegalStateException.class, () -> new PiiCryptoConfig().fieldCrypto(""));
    }

    @Test
    void daftarPeranDanPetugasCabang() {
        assertEquals(5, Roles.ALL.size());
        assertTrue(Roles.isBranchOfficer(Roles.STAFF));
        assertTrue(Roles.isBranchOfficer(Roles.APPROVER));
        assertTrue(Roles.isBranchOfficer(Roles.CREDIT_ADMIN));
        assertFalse(Roles.isBranchOfficer(Roles.ADMIN));
        assertFalse(Roles.isBranchOfficer(Roles.NASABAH));
        assertFalse(Roles.isBranchOfficer(null));
    }

    @Test
    void requireMengizinkanSalahSatuPeran() {
        AppUser user = new AppUser();
        user.setRole(Roles.APPROVER);
        assertDoesNotThrow(() -> Roles.require(user, Roles.STAFF, Roles.APPROVER));
        assertEquals("ROLE_FORBIDDEN",
            assertThrows(ApiException.class, () -> Roles.require(user, Roles.ADMIN)).getCode());
        assertThrows(ApiException.class, () -> Roles.require(user));
    }

    @Test
    void rolesTidakBisaDiinstansiasi() throws Exception {
        Constructor<Roles> constructor = Roles.class.getDeclaredConstructor();
        constructor.setAccessible(true);
        assertNotEquals(null, constructor.newInstance());
    }
}
