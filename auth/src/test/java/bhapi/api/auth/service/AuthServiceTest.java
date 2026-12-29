package bhapi.api.auth.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.security.MessageDigest;
import java.util.Base64;
import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;

import bhapi.api.auth.config.JwtProperties;
import bhapi.api.auth.dto.LoginRequest;
import bhapi.api.auth.dto.RegisterRequest;
import bhapi.api.auth.exception.ApiException;
import bhapi.api.auth.model.AppUser;
import bhapi.api.auth.model.AppUserRepository;
import bhapi.api.auth.security.Roles;

/** Alur register, login, refresh (rotasi), dan logout tanpa Spring/Redis. */
class AuthServiceTest {

    private static final String EMAIL = "andi@example.com";

    private final AppUserRepository users = mock(AppUserRepository.class);
    private final RefreshTokenStore refreshTokens = mock(RefreshTokenStore.class);
    private final PasswordEncoder passwords = mock(PasswordEncoder.class);
    private final JwtService jwt = mock(JwtService.class);
    private final LoginAttemptLimiter attempts = mock(LoginAttemptLimiter.class);
    private final UserService userService = mock(UserService.class);
    private final OutboxEvents outbox = mock(OutboxEvents.class);
    private final AuthService service = new AuthService(users, refreshTokens, passwords, jwt,
        new JwtProperties(null, "bhap", "bhap", 15), attempts, userService, outbox);

    private static AppUser user(long id, int active) {
        AppUser user = new AppUser();
        user.setId(id);
        user.setRole(Roles.NASABAH);
        user.setPasswordHash("hash");
        user.setIsActive(active);
        return user;
    }

    private static String sha256(String raw) throws Exception {
        return Base64.getUrlEncoder().withoutPadding()
            .encodeToString(MessageDigest.getInstance("SHA-256").digest(raw.getBytes()));
    }

    // ---- register -------------------------------------------------------------------

    @Test
    void registerMembuatNasabahDanMencatatEventOutbox() {
        AppUser created = user(7, 1);
        when(userService.createAccount("Andi", EMAIL, "rahasia123", "0812345678", Roles.NASABAH)).thenReturn(created);

        AppUser result = service.register(new RegisterRequest(" Andi ", " ANDI@example.com ", "rahasia123", "0812-345-678"));

        assertSame(created, result);
        verify(outbox).userRegistered(created);
    }

    @Test
    void registerEmailSudahTerdaftarDiteruskanTanpaEvent() {
        when(userService.createAccount(anyString(), anyString(), anyString(), any(), anyString()))
            .thenThrow(ApiException.duplicateEmail());

        ApiException error = assertThrows(ApiException.class,
            () -> service.register(new RegisterRequest("Andi", EMAIL, "rahasia123", null)));

        assertEquals("DUPLICATE", error.getCode());
        verifyNoInteractions(outbox);
    }

    @Test
    void registerErrorLainJugaDiteruskan() {
        when(userService.createAccount(anyString(), anyString(), anyString(), any(), anyString()))
            .thenThrow(ApiException.validation("x"));

        assertEquals("VALIDATION_FAILED", assertThrows(ApiException.class,
            () -> service.register(new RegisterRequest("Andi", EMAIL, "rahasia123", null))).getCode());
    }

    // ---- login ----------------------------------------------------------------------

    @Test
    void loginDiblokirSetelahTerlaluBanyakGagal() {
        doThrow(ApiException.loginRateLimited(120)).when(attempts).checkAllowed(EMAIL);

        ApiException error = assertThrows(ApiException.class, () -> service.login(new LoginRequest(EMAIL, "x")));

        assertEquals("RATE_LIMITED", error.getCode());
        assertEquals(120L, error.getRetryAfterSeconds());
        verifyNoInteractions(users);
    }

    @Test
    void loginEmailTidakTerdaftarMenambahHitunganGagal() {
        when(users.findByEmail(EMAIL)).thenReturn(Optional.empty());

        assertEquals("CREDENTIALS_INVALID",
            assertThrows(ApiException.class, () -> service.login(new LoginRequest(EMAIL, "x"))).getCode());
        verify(attempts).recordFailure(EMAIL);
    }

    @Test
    void loginPasswordSalahMenambahHitunganGagal() {
        when(users.findByEmail(EMAIL)).thenReturn(Optional.of(user(7, 1)));
        when(passwords.matches("salah", "hash")).thenReturn(false);

        assertThrows(ApiException.class, () -> service.login(new LoginRequest(EMAIL, "salah")));
        verify(attempts).recordFailure(EMAIL);
        verify(attempts, never()).reset(anyString());
    }

    @Test
    void loginBerhasilMengembalikanTokenDanMenyimpanRefreshTokenTerhash() throws Exception {
        AppUser user = user(7, 1);
        when(users.findByEmail(EMAIL)).thenReturn(Optional.of(user));
        when(passwords.matches("benar", "hash")).thenReturn(true);
        when(jwt.generateAccessToken(user)).thenReturn("access-token");

        AuthService.LoginResult result = service.login(new LoginRequest(" Andi@Example.com ", "benar"));

        assertEquals("access-token", result.accessToken());
        assertEquals(15 * 60, result.expiresIn());
        assertSame(user, result.user());
        assertNotNull(user.getLastLoginAt());
        verify(attempts).reset(EMAIL);
        // Redis hanya menyimpan hash SHA-256, bukan token mentah.
        verify(refreshTokens).save(sha256(result.rawRefreshToken()), 7L);
        assertEquals(64, result.rawRefreshToken().length());
    }

    // ---- refresh --------------------------------------------------------------------

    @Test
    void refreshTanpaTokenDitolak() {
        assertEquals("TOKEN_MISSING", assertThrows(ApiException.class, () -> service.refresh(null)).getCode());
        assertEquals("TOKEN_MISSING", assertThrows(ApiException.class, () -> service.refresh("  ")).getCode());
        verifyNoInteractions(refreshTokens);
    }

    @Test
    void refreshTokenTidakDikenalAtauSudahDipakaiDitolak() throws Exception {
        when(refreshTokens.consume(sha256("lama"))).thenReturn(Optional.empty());

        ApiException error = assertThrows(ApiException.class, () -> service.refresh("lama"));
        assertEquals("TOKEN_INVALID", error.getCode());
        assertEquals(HttpStatus.UNAUTHORIZED, error.getStatus());
    }

    @Test
    void refreshPenggunaSudahDihapusDitolak() {
        when(refreshTokens.consume(anyString())).thenReturn(Optional.of(7L));
        when(users.findById(7L)).thenReturn(Optional.empty());

        assertEquals("TOKEN_INVALID", assertThrows(ApiException.class, () -> service.refresh("tok")).getCode());
    }

    @Test
    void refreshAkunNonaktifDitolak() {
        when(refreshTokens.consume(anyString())).thenReturn(Optional.of(7L));
        when(users.findById(7L)).thenReturn(Optional.of(user(7, 0)));

        assertEquals("TOKEN_INVALID", assertThrows(ApiException.class, () -> service.refresh("tok")).getCode());
        verify(jwt, never()).generateAccessToken(any());
    }

    @Test
    void refreshBerhasilMemutarTokenBaru() throws Exception {
        AppUser user = user(7, 1);
        when(refreshTokens.consume(sha256("tok-lama"))).thenReturn(Optional.of(7L));
        when(users.findById(7L)).thenReturn(Optional.of(user));
        when(jwt.generateAccessToken(user)).thenReturn("access-baru");

        AuthService.LoginResult result = service.refresh("tok-lama");

        assertEquals("access-baru", result.accessToken());
        assertNotEquals("tok-lama", result.rawRefreshToken());
        ArgumentCaptor<String> saved = ArgumentCaptor.forClass(String.class);
        verify(refreshTokens).save(saved.capture(), eq(7L));
        assertEquals(sha256(result.rawRefreshToken()), saved.getValue());
    }

    // ---- logout ---------------------------------------------------------------------

    @Test
    void logoutTanpaRefreshTokenTidakMenyentuhRedis() {
        service.logout(7L, null);
        service.logout(7L, " ");
        verifyNoInteractions(refreshTokens);
    }

    @Test
    void logoutMencabutTokenMilikSendiri() throws Exception {
        when(refreshTokens.findUserId(sha256("tok"))).thenReturn(Optional.of(7L));
        service.logout(7L, "tok");
        verify(refreshTokens).revoke(sha256("tok"));
    }

    @Test
    void logoutTidakMencabutTokenMilikOrangLainAtauYangTidakAda() {
        when(refreshTokens.findUserId(anyString())).thenReturn(Optional.of(99L));
        service.logout(7L, "tok-orang-lain");
        when(refreshTokens.findUserId(anyString())).thenReturn(Optional.empty());
        service.logout(7L, "tok-hilang");
        verify(refreshTokens, never()).revoke(anyString());
    }
}
