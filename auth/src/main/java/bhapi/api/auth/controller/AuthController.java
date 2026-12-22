package bhapi.api.auth.controller;

import bhapi.api.auth.service.AuthService;
import bhapi.api.auth.dto.LoginRequest;
import bhapi.api.auth.dto.RegisterRequest;
import bhapi.api.auth.dto.RefreshRequest;
import bhapi.api.auth.dto.UserResponse;
import bhapi.api.auth.service.BranchDirectory;
import bhapi.api.auth.model.AppUser;
import bhapi.api.auth.security.CurrentUser;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/**
 * Prefix /api/v1/auth/** -- inilah yang nanti dirutekan API Gateway (Nginx)
 * ke service ini, sisanya (/api/v1/**) ke Business service (Node).
 */
@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    private static final String REFRESH_COOKIE_NAME = "refreshToken";
    private static final int REFRESH_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 hari

    private final AuthService authService;
    private final BranchDirectory branches;

    @Value("${app.cookie-secure:true}")
    private boolean cookieSecure;

    // Lax (default): cookie hanya terkirim bila web dan API satu situs. None:
    // web di origin lain (mis. localhost:5173 ke API publik HTTPS) tetap bisa
    // refresh lewat cookie; browser mensyaratkan Secure (app.cookie-secure=true).
    @Value("${app.cookie-same-site:Lax}")
    private String cookieSameSite;

    public AuthController(AuthService authService, BranchDirectory branches) {
        this.authService = authService;
        this.branches = branches;
    }

    @PostMapping("/register")
    public ResponseEntity<Map<String, Object>> register(@Valid @RequestBody RegisterRequest request) {
        // Sama dengan register lama di bhap-api: 201 + data user yang baru dibuat.
        return ResponseEntity.status(201).body(Map.of("data", UserResponse.from(authService.register(request), branches::summary)));
    }

    @PostMapping("/login")
    public ResponseEntity<Map<String, Object>> login(
        @Valid @RequestBody LoginRequest request,
        HttpServletResponse response
    ) {
        AuthService.LoginResult result = authService.login(request);
        setRefreshCookie(response, result.rawRefreshToken());
        // refreshToken sengaja juga dikirim di body: cookie httpOnly dipakai
        // klien web (browser), body dipakai klien mobile yang tidak punya
        // cookie jar otomatis -- sama seperti pola di Node (lihat
        // authController.js: 'Cookie didahulukan untuk web; body dipakai
        // mobile yang tidak punya cookie jar.').
        // Bentuk sama dengan login lama di bhap-api: user disertakan supaya klien
        // tidak perlu memanggil /users/me segera setelah login.
        return ResponseEntity.ok(Map.of("data", Map.of(
            "accessToken", result.accessToken(),
            "refreshToken", result.rawRefreshToken(),
            "expiresIn", result.expiresIn(),
            "user", UserResponse.from(result.user(), branches::summary)
        )));
    }

    @PostMapping("/refresh")
    public ResponseEntity<Map<String, Object>> refresh(
        HttpServletRequest request,
        HttpServletResponse response,
        @RequestBody(required = false) RefreshRequest body
    ) {
        // Cookie didahulukan untuk web; body dipakai mobile yang tidak punya
        // cookie jar (sama seperti pola di Node).
        String rawRefreshToken = readCookie(request, REFRESH_COOKIE_NAME);
        if (rawRefreshToken == null && body != null) {
            rawRefreshToken = body.refreshToken();
        }
        AuthService.LoginResult result = authService.refresh(rawRefreshToken);
        setRefreshCookie(response, result.rawRefreshToken());
        return ResponseEntity.ok(Map.of("data", Map.of(
            "accessToken", result.accessToken(),
            "refreshToken", result.rawRefreshToken(),
            "expiresIn", result.expiresIn()
        )));
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout(
        // A4: access token wajib (401 TOKEN_MISSING / TOKEN_EXPIRED / TOKEN_INVALID).
        @CurrentUser AppUser me,
        HttpServletRequest request,
        HttpServletResponse response,
        @RequestBody(required = false) RefreshRequest body
    ) {
        String rawRefreshToken = readCookie(request, REFRESH_COOKIE_NAME);
        if (rawRefreshToken == null && body != null) {
            rawRefreshToken = body.refreshToken();
        }
        authService.logout(me.getId(), rawRefreshToken);
        clearRefreshCookie(response);
        // A4: 204 tanpa body.
        return ResponseEntity.noContent().build();
    }

    private void setRefreshCookie(HttpServletResponse response, String rawRefreshToken) {
        Cookie cookie = new Cookie(REFRESH_COOKIE_NAME, rawRefreshToken);
        cookie.setHttpOnly(true);
        cookie.setSecure(cookieSecure); // true di production (HTTPS); set app.cookie-secure=false di application.yaml untuk dev lokal lewat HTTP
        cookie.setPath("/api/v1/auth");
        cookie.setMaxAge(REFRESH_COOKIE_MAX_AGE_SECONDS);
        cookie.setAttribute("SameSite", cookieSameSite);
        response.addCookie(cookie);
    }

    private void clearRefreshCookie(HttpServletResponse response) {
        Cookie cookie = new Cookie(REFRESH_COOKIE_NAME, "");
        cookie.setHttpOnly(true);
        // Atribut sama dengan saat dipasang: dengan SameSite=None, browser
        // menolak Set-Cookie lintas situs yang tidak Secure/None.
        cookie.setSecure(cookieSecure);
        cookie.setPath("/api/v1/auth");
        cookie.setMaxAge(0);
        cookie.setAttribute("SameSite", cookieSameSite);
        response.addCookie(cookie);
    }

    private String readCookie(HttpServletRequest request, String name) {
        if (request.getCookies() == null) return null;
        for (Cookie cookie : request.getCookies()) {
            if (cookie.getName().equals(name)) return cookie.getValue();
        }
        return null;
    }
}
