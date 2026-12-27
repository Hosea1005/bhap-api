package bhapi.api.auth.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;

import bhapi.api.auth.config.JwtProperties;
import bhapi.api.auth.dto.LoginRequest;
import bhapi.api.auth.exception.ApiException;
import bhapi.api.auth.model.AppUser;
import bhapi.api.auth.model.AppUserRepository;

/**
 * F13 (audit testing): akun nonaktif dengan password BENAR -> 403
 * ACCOUNT_INACTIVE. Email tak terdaftar dan password salah tetap 401
 * CREDENTIALS_INVALID, jadi status akun tidak bisa ditebak tanpa password.
 */
class AuthServiceInactiveLoginTest {

    private static final String EMAIL = "analis@example.com";

    private final AppUserRepository users = mock(AppUserRepository.class);
    private final PasswordEncoder passwords = mock(PasswordEncoder.class);
    private final JwtService jwt = mock(JwtService.class);
    private final LoginAttemptLimiter attempts = mock(LoginAttemptLimiter.class);
    private final AuthService service = new AuthService(
        users, mock(RefreshTokenStore.class), passwords, jwt,
        new JwtProperties(null, "bhap", "bhap", 15), attempts, null, null);

    private AppUser user(int active) {
        AppUser user = new AppUser();
        user.setId(9L);
        user.setPasswordHash("hash");
        user.setIsActive(active);
        when(users.findByEmail(EMAIL)).thenReturn(Optional.of(user));
        return user;
    }

    @Test
    void akunNonaktifDenganPasswordBenarMendapat403AccountInactive() {
        user(0);
        when(passwords.matches("benar", "hash")).thenReturn(true);

        ApiException error = assertThrows(ApiException.class, () -> service.login(new LoginRequest(EMAIL, "benar")));

        assertEquals("ACCOUNT_INACTIVE", error.getCode());
        assertEquals(HttpStatus.FORBIDDEN, error.getStatus());
        verify(attempts).reset(EMAIL);
        verify(jwt, never()).generateAccessToken(org.mockito.ArgumentMatchers.any());
    }

    @Test
    void akunNonaktifDenganPasswordSalahTetap401() {
        user(0);
        when(passwords.matches(anyString(), anyString())).thenReturn(false);

        ApiException error = assertThrows(ApiException.class, () -> service.login(new LoginRequest(EMAIL, "salah")));

        assertEquals("CREDENTIALS_INVALID", error.getCode());
        assertEquals(HttpStatus.UNAUTHORIZED, error.getStatus());
    }

    @Test
    void emailTidakTerdaftarTetap401() {
        when(users.findByEmail(EMAIL)).thenReturn(Optional.empty());

        ApiException error = assertThrows(ApiException.class, () -> service.login(new LoginRequest(EMAIL, "apa saja")));

        assertEquals("CREDENTIALS_INVALID", error.getCode());
        assertEquals(HttpStatus.UNAUTHORIZED, error.getStatus());
    }
}
