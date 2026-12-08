package bhapi.api.auth.exception;

import org.springframework.http.HttpStatus;

/** Dilempar service layer; mirip AppError di Node (code + status + message). */
public class ApiException extends RuntimeException {
    private final String code;
    private final HttpStatus status;
    /** Untuk 429: berapa detik lagi klien boleh mencoba (header Retry-After). Null = tidak ada. */
    private final Long retryAfterSeconds;

    public ApiException(String code, HttpStatus status, String message) {
        this(code, status, message, null);
    }

    public ApiException(String code, HttpStatus status, String message, Long retryAfterSeconds) {
        super(message);
        this.code = code;
        this.status = status;
        this.retryAfterSeconds = retryAfterSeconds;
    }

    public String getCode() { return code; }
    public HttpStatus getStatus() { return status; }
    public Long getRetryAfterSeconds() { return retryAfterSeconds; }

    /** Pesan sama persis dengan loginLimiter di bhap-api (rateLimiters.js). */
    public static ApiException loginRateLimited(long retryAfterSeconds) {
        return new ApiException("RATE_LIMITED", HttpStatus.TOO_MANY_REQUESTS,
            "Terlalu banyak percobaan login. Coba lagi dalam 15 menit.", retryAfterSeconds);
    }

    public static ApiException credentialsInvalid() {
        return new ApiException("CREDENTIALS_INVALID", HttpStatus.UNAUTHORIZED, "Email atau password salah.");
    }

    public static ApiException duplicateEmail() {
        return new ApiException("DUPLICATE", HttpStatus.CONFLICT, "Email sudah terdaftar.");
    }

    public static ApiException accountInactive() {
        return new ApiException("ROLE_FORBIDDEN", HttpStatus.FORBIDDEN, "Akun Anda sedang tidak aktif.");
    }

    public static ApiException tokenMissing() {
        return new ApiException("TOKEN_MISSING", HttpStatus.UNAUTHORIZED, "Refresh token tidak ada.");
    }

    public static ApiException tokenInvalid() {
        return new ApiException("TOKEN_INVALID", HttpStatus.UNAUTHORIZED, "Refresh token tidak valid atau sudah kedaluwarsa.");
    }

    // ---- Access token & otorisasi (endpoint /users/**) -- kode & pesan sama dengan bhap-api
    public static ApiException accessTokenMissing() {
        return new ApiException("TOKEN_MISSING", HttpStatus.UNAUTHORIZED, "Header Authorization tidak ada.");
    }

    public static ApiException accessTokenExpired() {
        return new ApiException("TOKEN_EXPIRED", HttpStatus.UNAUTHORIZED, "Sesi Anda sudah berakhir.");
    }

    public static ApiException accessTokenInvalid() {
        return new ApiException("TOKEN_INVALID", HttpStatus.UNAUTHORIZED, "Token tidak valid.");
    }

    public static ApiException userNotFoundForToken() {
        return new ApiException("TOKEN_INVALID", HttpStatus.UNAUTHORIZED, "Pengguna tidak ditemukan.");
    }

    public static ApiException roleForbidden() {
        return new ApiException("ROLE_FORBIDDEN", HttpStatus.FORBIDDEN, "Peran Anda tidak berhak mengakses endpoint ini.");
    }

    // ---- Umum
    public static ApiException notFound(String message) {
        return new ApiException("NOT_FOUND", HttpStatus.NOT_FOUND, message);
    }

    public static ApiException validation(String message) {
        return new ApiException("VALIDATION_FAILED", HttpStatus.BAD_REQUEST, message);
    }

    public static ApiException businessRule(String message) {
        return new ApiException("BUSINESS_RULE_VIOLATED", HttpStatus.UNPROCESSABLE_ENTITY, message);
    }
}
