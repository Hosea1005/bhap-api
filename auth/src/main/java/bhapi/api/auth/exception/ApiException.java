package bhapi.api.auth.exception;

import org.springframework.http.HttpStatus;

/** Dilempar service layer; mirip AppError di Node (code + status + message). */
public class ApiException extends RuntimeException {
    private final String code;
    private final HttpStatus status;
    /** Untuk 429: berapa detik lagi klien boleh mencoba (header Retry-After). Null = tidak ada. */
    private final Long retryAfterSeconds;
    /** Untuk VALIDATION_FAILED satu isian. Null = tidak ada details. */
    private String field;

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
    public String getField() { return field; }

    /** Pesan sama persis dengan loginLimiter di bhap-api (rateLimiters.js). */
    public static ApiException loginRateLimited(long retryAfterSeconds) {
        return new ApiException("RATE_LIMITED", HttpStatus.TOO_MANY_REQUESTS,
            "Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.", retryAfterSeconds);
    }

    public static ApiException credentialsInvalid() {
        return new ApiException("CREDENTIALS_INVALID", HttpStatus.UNAUTHORIZED, "Email atau kata sandi salah.");
    }

    /**
     * Login dengan password BENAR ke akun nonaktif (F13). Aman dibedakan dari
     * CREDENTIALS_INVALID: hanya pemilik password yang bisa melihat pesan ini,
     * jadi orang luar tetap tidak bisa menebak email mana yang terdaftar.
     */
    public static ApiException loginAccountInactive() {
        return new ApiException("ACCOUNT_INACTIVE", HttpStatus.FORBIDDEN,
            "Akun kamu sudah dinonaktifkan. Hubungi admin untuk mengaktifkannya kembali.");
    }

    public static ApiException duplicateEmail() {
        return new ApiException("DUPLICATE", HttpStatus.CONFLICT, "Email sudah terdaftar.");
    }

    /** Akun nonaktif di access token yang masih berlaku: sesi dianggap berakhir. */
    public static ApiException accountInactive() {
        return new ApiException("TOKEN_INVALID", HttpStatus.UNAUTHORIZED, "Sesi kamu berakhir. Silakan masuk lagi.");
    }

    public static ApiException consentRequired() {
        return new ApiException("CONSENT_REQUIRED", HttpStatus.FORBIDDEN,
            "Berikan persetujuan berbagi data wondr dulu sebelum mengajukan KPR.");
    }

    public static ApiException tokenMissing() {
        return new ApiException("TOKEN_MISSING", HttpStatus.UNAUTHORIZED, "Sesi kamu berakhir. Silakan masuk lagi.");
    }

    public static ApiException tokenInvalid() {
        return new ApiException("TOKEN_INVALID", HttpStatus.UNAUTHORIZED, "Sesi kamu berakhir. Silakan masuk lagi.");
    }

    // ---- Access token & otorisasi (endpoint /users/**) -- kode & pesan sama dengan bhap-api
    public static ApiException accessTokenMissing() {
        return new ApiException("TOKEN_MISSING", HttpStatus.UNAUTHORIZED, "Silakan masuk dulu untuk melanjutkan.");
    }

    public static ApiException accessTokenExpired() {
        return new ApiException("TOKEN_EXPIRED", HttpStatus.UNAUTHORIZED, "Sesi kamu berakhir. Silakan masuk lagi.");
    }

    public static ApiException accessTokenInvalid() {
        return new ApiException("TOKEN_INVALID", HttpStatus.UNAUTHORIZED, "Sesi kamu berakhir. Silakan masuk lagi.");
    }

    public static ApiException userNotFoundForToken() {
        return new ApiException("TOKEN_INVALID", HttpStatus.UNAUTHORIZED, "Sesi kamu berakhir. Silakan masuk lagi.");
    }

    public static ApiException roleForbidden() {
        return new ApiException("ROLE_FORBIDDEN", HttpStatus.FORBIDDEN, "Peranmu tidak berhak melakukan aksi ini.");
    }

    // ---- Umum
    public static ApiException notFound(String message) {
        return new ApiException("NOT_FOUND", HttpStatus.NOT_FOUND, message);
    }

    public static ApiException validation(String message) {
        return new ApiException("VALIDATION_FAILED", HttpStatus.BAD_REQUEST, message);
    }

    /** Validasi satu isian: details[].field diisi supaya klien bisa menandainya. */
    public static ApiException validation(String message, String field) {
        ApiException error = new ApiException("VALIDATION_FAILED", HttpStatus.BAD_REQUEST, message);
        error.field = field;
        return error;
    }

    public static ApiException businessRule(String message) {
        return new ApiException("BUSINESS_RULE_VIOLATED", HttpStatus.UNPROCESSABLE_ENTITY, message);
    }
}
