package bhapi.api.auth.security;

import org.springframework.core.MethodParameter;
import org.springframework.stereotype.Component;
import org.springframework.web.bind.support.WebDataBinderFactory;
import org.springframework.web.context.request.NativeWebRequest;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.method.support.ModelAndViewContainer;

import bhapi.api.auth.exception.ApiException;
import bhapi.api.auth.model.AppUser;
import bhapi.api.auth.model.AppUserRepository;
import bhapi.api.auth.service.JwtService;

/**
 * Padanan middleware authenticate di bhap-api (middlewares/auth.js):
 *
 * 1. Ambil token dari header Authorization: Bearer.
 * 2. Verifikasi (RS256, issuer, audience, kedaluwarsa).
 * 3. Baca ULANG user dari database -- tidak percaya isi token. Peran bisa
 *    berubah dan akun bisa dinonaktifkan setelah token terbit; dengan
 *    membaca database, perubahan itu berlaku di request berikutnya.
 *
 * role dan id HANYA berasal dari token + database, tidak pernah dari body,
 * query, atau header lain.
 */
@Component
public class CurrentUserResolver implements HandlerMethodArgumentResolver {

    private final JwtService jwtService;
    private final AppUserRepository users;

    public CurrentUserResolver(JwtService jwtService, AppUserRepository users) {
        this.jwtService = jwtService;
        this.users = users;
    }

    @Override
    public boolean supportsParameter(MethodParameter parameter) {
        return parameter.hasParameterAnnotation(CurrentUser.class)
            && AppUser.class.isAssignableFrom(parameter.getParameterType());
    }

    @Override
    public AppUser resolveArgument(MethodParameter parameter, ModelAndViewContainer mavContainer,
            NativeWebRequest webRequest, WebDataBinderFactory binderFactory) {
        String header = webRequest.getHeader("Authorization");
        if (header == null || !header.regionMatches(true, 0, "Bearer ", 0, 7) || header.length() <= 7) {
            throw ApiException.accessTokenMissing();
        }

        long userId = jwtService.verifyAccessToken(header.substring(7).trim());

        AppUser user = users.findById(userId).orElseThrow(ApiException::userNotFoundForToken);
        if (!user.isActiveUser()) {
            throw ApiException.accountInactive();
        }

        CurrentUser annotation = parameter.getParameterAnnotation(CurrentUser.class);
        if (annotation != null && annotation.roles().length > 0) {
            Roles.require(user, annotation.roles());
        }
        return user;
    }
}
