package bhapi.api.auth.model;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.Optional;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import bhapi.api.auth.security.FieldCrypto;
import bhapi.api.auth.security.TestCrypto;

/** Email dinormalisasi, dicari lewat blind index (bukan plaintext), dan status aktif. */
class AppUserTest {

    private FieldCrypto crypto;

    @BeforeEach
    void install() {
        crypto = TestCrypto.install();
    }

    @AfterEach
    void uninstall() {
        TestCrypto.uninstall();
    }

    @Test
    void emailDinormalisasi() {
        assertEquals("andi@example.com", AppUser.normalizeEmail("  Andi@Example.COM "));
        assertNull(AppUser.normalizeEmail(null));
    }

    @Test
    void indexEmailSamaUntukPenulisanBerbeda() {
        assertEquals(crypto.blindIndex("andi@example.com"), AppUser.emailIndex(" ANDI@example.com"));
    }

    @Test
    void emailHashDiperbaruiSebelumSimpan() {
        AppUser user = new AppUser();
        user.setEmail("Andi@Example.com");
        user.refreshEmailHash();
        assertEquals(crypto.blindIndex("andi@example.com"), user.getEmailHash());
    }

    @Test
    void statusAktifHanyaBilaNilainyaSatu() {
        AppUser user = new AppUser();
        assertFalse(user.isActiveUser());
        user.setIsActive(0);
        assertFalse(user.isActiveUser());
        user.setIsActive(1);
        assertTrue(user.isActiveUser());
    }

    @Test
    void repositoryMencariEmailLewatBlindIndex() {
        AppUserRepository repo = mock(AppUserRepository.class);
        AppUser found = new AppUser();
        when(repo.findByEmailHash(anyString())).thenReturn(Optional.of(found));
        when(repo.findByEmail(anyString())).thenCallRealMethod();

        assertSame(found, repo.findByEmail("Andi@Example.com").orElseThrow());
        verify(repo).findByEmailHash(crypto.blindIndex("andi@example.com"));
    }
}
