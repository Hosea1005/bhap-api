package bhapi.api.auth.controller;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Map;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;

import bhapi.api.auth.dto.LoginRequest;
import bhapi.api.auth.dto.RegisterRequest;
import bhapi.api.auth.exception.ApiException;
import bhapi.api.auth.model.AppUser;
import bhapi.api.auth.security.Roles;
import bhapi.api.auth.service.AuthService;
import bhapi.api.auth.service.BranchDirectory;
import jakarta.servlet.http.Cookie;

/** /api/v1/auth: register, login, refresh (cookie atau body), logout. */
class AuthControllerTest extends ControllerTestSupport {

    private final AuthService auth = mock(AuthService.class);
    private final BranchDirectory branches = mock(BranchDirectory.class);
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        AuthController controller = new AuthController(auth, branches);
        ReflectionTestUtils.setField(controller, "cookieSecure", true);
        ReflectionTestUtils.setField(controller, "cookieSameSite", "Strict");
        mvc = mvc(controller);
    }

    private static AppUser account(long id) {
        AppUser user = new AppUser();
        user.setId(id);
        user.setName("Andi Pratama");
        user.setEmail("andi@example.com");
        user.setRole(Roles.NASABAH);
        user.setIsActive(1);
        user.setBranchesId(3L);
        return user;
    }

    private static String json(String body) {
        return body.replace('\'', '"');
    }

    @Test
    void registerBerhasil201DenganDataPengguna() throws Exception {
        when(auth.register(any(RegisterRequest.class))).thenReturn(account(7));
        when(branches.summary(3L)).thenReturn(Map.of("branchesId", 3L, "name", "KC Bekasi"));

        mvc.perform(post("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content(json("{'name':'Andi Pratama','email':'ANDI@example.com','password':'rahasia123'}")))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.data.appUsersId").value(7))
            .andExpect(jsonPath("$.data.nickname").value("Andi"))
            .andExpect(jsonPath("$.data.branch.name").value("KC Bekasi"))
            .andExpect(jsonPath("$.data.isActive").value(true));
        verify(auth).register(new RegisterRequest("Andi Pratama", "andi@example.com", "rahasia123", null));
    }

    @Test
    void registerIsianTidakSahDitolak400DenganDetailField() throws Exception {
        mvc.perform(post("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content(json("{'name':'Andi','email':'bukan-email','password':'pendek'}")))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.error.code").value("VALIDATION_FAILED"))
            .andExpect(jsonPath("$.error.details.length()").value(2));
        verifyNoInteractions(auth);
    }

    @Test
    void loginMengembalikanTokenDanCookieRefreshHttpOnly() throws Exception {
        when(auth.login(new LoginRequest("andi@example.com", "rahasia123")))
            .thenReturn(new AuthService.LoginResult("access", "refresh-raw", 900, account(7)));

        mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content(json("{'email':'andi@example.com','password':'rahasia123'}")))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.accessToken").value("access"))
            .andExpect(jsonPath("$.data.refreshToken").value("refresh-raw"))
            .andExpect(jsonPath("$.data.expiresIn").value(900))
            .andExpect(jsonPath("$.data.user.role").value("NASABAH"))
            .andExpect(cookie().value("refreshToken", "refresh-raw"))
            .andExpect(cookie().httpOnly("refreshToken", true))
            .andExpect(cookie().secure("refreshToken", true))
            .andExpect(cookie().path("refreshToken", "/api/v1/auth"))
            .andExpect(cookie().maxAge("refreshToken", 30 * 24 * 60 * 60))
            .andExpect(cookie().attribute("refreshToken", "SameSite", "Strict"));
    }

    @Test
    void loginGagalMembawaRetryAfterSaatDiblokir() throws Exception {
        when(auth.login(any())).thenThrow(ApiException.loginRateLimited(120));

        mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content(json("{'email':'andi@example.com','password':'x'}")))
            .andExpect(status().isTooManyRequests())
            .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.header().string("Retry-After", "120"))
            .andExpect(jsonPath("$.error.code").value("RATE_LIMITED"));
    }

    @Test
    void refreshMengutamakanCookieDaripadaBody() throws Exception {
        when(auth.refresh("dari-cookie")).thenReturn(new AuthService.LoginResult("a2", "r2", 900, account(7)));

        mvc.perform(post("/api/v1/auth/refresh").cookie(new Cookie("refreshToken", "dari-cookie"))
                .contentType(MediaType.APPLICATION_JSON).content(json("{'refreshToken':'dari-body'}")))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.accessToken").value("a2"))
            .andExpect(jsonPath("$.data.user").doesNotExist())
            .andExpect(cookie().value("refreshToken", "r2"));
    }

    @Test
    void refreshTanpaCookieMemakaiBodyUntukMobile() throws Exception {
        when(auth.refresh("dari-body")).thenReturn(new AuthService.LoginResult("a2", "r2", 900, account(7)));

        mvc.perform(post("/api/v1/auth/refresh").cookie(new Cookie("lain", "x"))
                .contentType(MediaType.APPLICATION_JSON).content(json("{'refreshToken':'dari-body'}")))
            .andExpect(status().isOk());
        verify(auth).refresh("dari-body");
    }

    @Test
    void refreshTanpaCookieMaupunBodyDitolak401() throws Exception {
        when(auth.refresh(isNull())).thenThrow(ApiException.tokenMissing());

        mvc.perform(post("/api/v1/auth/refresh"))
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.error.code").value("TOKEN_MISSING"));
    }

    @Test
    void logoutWajibLoginLaluMenghapusCookie() throws Exception {
        mvc.perform(post("/api/v1/auth/logout"))
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.error.code").value("TOKEN_MISSING"));

        signedIn(7, Roles.NASABAH);
        mvc.perform(post("/api/v1/auth/logout").header("Authorization", bearer(7))
                .cookie(new Cookie("refreshToken", "r-cookie")))
            .andExpect(status().isNoContent())
            .andExpect(cookie().maxAge("refreshToken", 0))
            .andExpect(cookie().value("refreshToken", ""));
        verify(auth).logout(7L, "r-cookie");
    }

    @Test
    void logoutMobileMemakaiRefreshTokenDiBodyAtauTanpaToken() throws Exception {
        signedIn(7, Roles.NASABAH);
        mvc.perform(post("/api/v1/auth/logout").header("Authorization", bearer(7))
                .contentType(MediaType.APPLICATION_JSON).content(json("{'refreshToken':'r-body'}")))
            .andExpect(status().isNoContent());
        verify(auth).logout(7L, "r-body");

        mvc.perform(post("/api/v1/auth/logout").header("Authorization", bearer(7)))
            .andExpect(status().isNoContent());
        verify(auth).logout(eq(7L), isNull());
    }
}
