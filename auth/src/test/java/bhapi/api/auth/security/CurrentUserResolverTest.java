package bhapi.api.auth.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.lang.reflect.Method;
import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.springframework.core.MethodParameter;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.ServletWebRequest;

import bhapi.api.auth.exception.ApiException;
import bhapi.api.auth.model.AppUser;
import bhapi.api.auth.model.AppUserRepository;
import bhapi.api.auth.service.JwtService;

/** @CurrentUser: header Bearer, verifikasi token, akun aktif, dan pembatasan peran. */
class CurrentUserResolverTest {

    @SuppressWarnings("unused")
    static class Endpoints {
        void anyRole(@CurrentUser AppUser me) {}
        void adminOnly(@CurrentUser(roles = Roles.ADMIN) AppUser me) {}
        void noAnnotation(AppUser me) {}
        void wrongType(@CurrentUser String me) {}
    }

    private final JwtService jwt = mock(JwtService.class);
    private final AppUserRepository users = mock(AppUserRepository.class);
    private final CurrentUserResolver resolver = new CurrentUserResolver(jwt, users);

    private static MethodParameter param(String method, Class<?> type) throws Exception {
        Method m = Endpoints.class.getDeclaredMethod(method, type);
        return new MethodParameter(m, 0);
    }

    private static ServletWebRequest request(String authorization) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        if (authorization != null) request.addHeader("Authorization", authorization);
        return new ServletWebRequest(request);
    }

    private AppUser user(long id, String role, int active) {
        AppUser user = new AppUser();
        user.setId(id);
        user.setRole(role);
        user.setIsActive(active);
        when(users.findById(id)).thenReturn(Optional.of(user));
        return user;
    }

    @Test
    void hanyaParameterAppUserBeranotasiYangDidukung() throws Exception {
        assertTrue(resolver.supportsParameter(param("anyRole", AppUser.class)));
        assertTrue(resolver.supportsParameter(param("adminOnly", AppUser.class)));
        assertFalse(resolver.supportsParameter(param("noAnnotation", AppUser.class)));
        assertFalse(resolver.supportsParameter(param("wrongType", String.class)));
    }

    @Test
    void headerTidakAdaAtauBukanBearerDitolak() throws Exception {
        MethodParameter p = param("anyRole", AppUser.class);
        for (String header : new String[] { null, "Basic abc", "Bearer ", "Bear" }) {
            ApiException error = assertThrows(ApiException.class, () -> resolver.resolveArgument(p, null, request(header), null));
            assertEquals("TOKEN_MISSING", error.getCode(), String.valueOf(header));
        }
        verifyNoInteractions(jwt);
    }

    @Test
    void tokenSahMengembalikanPenggunaHurufBearerBebas() throws Exception {
        AppUser me = user(7, Roles.NASABAH, 1);
        when(jwt.verifyAccessToken("tok")).thenReturn(7L);

        assertSame(me, resolver.resolveArgument(param("anyRole", AppUser.class), null, request("bearer  tok "), null));
        verify(jwt).verifyAccessToken("tok");
    }

    @Test
    void penggunaTidakAdaAtauNonaktifDitolak() throws Exception {
        MethodParameter p = param("anyRole", AppUser.class);
        when(jwt.verifyAccessToken(anyString())).thenReturn(404L);
        when(users.findById(404L)).thenReturn(Optional.empty());
        assertEquals("TOKEN_INVALID", assertThrows(ApiException.class,
            () -> resolver.resolveArgument(p, null, request("Bearer x"), null)).getCode());

        user(8, Roles.STAFF, 0);
        when(jwt.verifyAccessToken(anyString())).thenReturn(8L);
        assertEquals("TOKEN_INVALID", assertThrows(ApiException.class,
            () -> resolver.resolveArgument(p, null, request("Bearer x"), null)).getCode());
    }

    @Test
    void peranTidakSesuaiDitolak403() throws Exception {
        user(7, Roles.NASABAH, 1);
        AppUser admin = user(1, Roles.ADMIN, 1);
        MethodParameter p = param("adminOnly", AppUser.class);

        when(jwt.verifyAccessToken("nasabah")).thenReturn(7L);
        assertEquals("ROLE_FORBIDDEN", assertThrows(ApiException.class,
            () -> resolver.resolveArgument(p, null, request("Bearer nasabah"), null)).getCode());

        when(jwt.verifyAccessToken("admin")).thenReturn(1L);
        assertSame(admin, resolver.resolveArgument(p, null, request("Bearer admin"), null));
    }

    @Test
    void parameterTanpaAnotasiTidakMembatasiPeran() throws Exception {
        AppUser me = user(7, Roles.NASABAH, 1);
        when(jwt.verifyAccessToken("tok")).thenReturn(7L);
        assertSame(me, resolver.resolveArgument(param("noAnnotation", AppUser.class), null, request("Bearer tok"), null));
    }
}
