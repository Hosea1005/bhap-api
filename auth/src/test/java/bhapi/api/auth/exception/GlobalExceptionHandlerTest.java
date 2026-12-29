package bhapi.api.auth.exception;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.beans.TypeMismatchException;
import org.springframework.core.MethodParameter;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.mock.http.MockHttpInputMessage;
import org.springframework.validation.BeanPropertyBindingResult;
import org.springframework.validation.FieldError;
import org.springframework.validation.ObjectError;
import org.springframework.web.ErrorResponseException;
import org.springframework.web.bind.MethodArgumentNotValidException;

import bhapi.api.auth.config.RequestLoggingFilter;
import bhapi.api.auth.dto.ApiError;

/** Semua error diubah ke format { error: { code, message, details?, traceId? } }. */
class GlobalExceptionHandlerTest {

    private final GlobalExceptionHandler handler = new GlobalExceptionHandler();

    @AfterEach
    void clear() {
        MDC.clear();
    }

    private static ApiError error(ResponseEntity<Map<String, ApiError>> response) {
        return response.getBody().get("error");
    }

    @Test
    void apiExceptionMembawaStatusKodeDanTraceId() {
        MDC.put(RequestLoggingFilter.MDC_KEY, "trace-9");
        ResponseEntity<Map<String, ApiError>> response = handler.handleApiException(ApiException.notFound("Tidak ada."));

        assertEquals(HttpStatus.NOT_FOUND, response.getStatusCode());
        assertEquals(new ApiError("NOT_FOUND", "Tidak ada.", null, "trace-9"), error(response));
        assertNull(response.getHeaders().getFirst("Retry-After"));
    }

    @Test
    void apiExceptionDenganFieldDanRetryAfter() {
        ResponseEntity<Map<String, ApiError>> withField =
            handler.handleApiException(ApiException.validation("Cabang wajib.", "branchesId"));
        assertEquals(List.of(Map.of("field", "branchesId", "issue", "invalid", "message", "Cabang wajib.")),
            error(withField).details());

        ResponseEntity<Map<String, ApiError>> limited = handler.handleApiException(ApiException.loginRateLimited(60));
        assertEquals("60", limited.getHeaders().getFirst("Retry-After"));
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, limited.getStatusCode());
    }

    @SuppressWarnings("unused")
    private void endpoint(Object body) {}

    private MethodArgumentNotValidException invalid(BeanPropertyBindingResult result) throws Exception {
        MethodParameter parameter = new MethodParameter(getClass().getDeclaredMethod("endpoint", Object.class), 0);
        return new MethodArgumentNotValidException(parameter, result);
    }

    @Test
    void validasiBeanMengumpulkanSemuaFieldDanErrorGlobal() throws Exception {
        BeanPropertyBindingResult result = new BeanPropertyBindingResult(new Object(), "req");
        result.addError(new FieldError("req", "email", null, false, new String[] { "Email" }, null, "Format email belum sesuai."));
        result.addError(new FieldError("req", "anyFieldPresent", "Tidak ada isian yang diubah."));
        result.addError(new ObjectError("req", new String[] { "PasswordMatch" }, null, "Kata sandi tidak sama."));
        result.addError(new ObjectError("req", "Global tanpa kode."));

        ApiError body = error(handler.handleValidation(invalid(result)));

        assertEquals("VALIDATION_FAILED", body.code());
        assertEquals("Format email belum sesuai.", body.message());
        assertEquals(List.of(
            Map.of("field", "email", "issue", "Email", "message", "Format email belum sesuai."),
            Map.of("field", "", "issue", "invalid", "message", "Tidak ada isian yang diubah."),
            Map.of("field", "", "issue", "PasswordMatch", "message", "Kata sandi tidak sama."),
            Map.of("field", "", "issue", "invalid", "message", "Global tanpa kode.")), body.details());
    }

    @Test
    void validasiTanpaDetailMemakaiPesanUmum() throws Exception {
        ApiError body = error(handler.handleValidation(invalid(new BeanPropertyBindingResult(new Object(), "req"))));
        assertEquals("Ada isian yang belum sesuai. Periksa lagi lalu coba kirim.", body.message());
    }

    @Test
    void bodyTidakTerbacaAtauParameterSalahTipe400() {
        ApiError unreadable = error(handler.handleBadRequest(
            new HttpMessageNotReadableException("JSON parse error", new MockHttpInputMessage(new byte[0]))));
        assertEquals("Isian tidak terbaca. Periksa lagi lalu coba kirim.", unreadable.message());

        ResponseEntity<Map<String, ApiError>> mismatch = handler.handleBadRequest(new TypeMismatchException("abc", Long.class));
        assertEquals(HttpStatus.BAD_REQUEST, mismatch.getStatusCode());
        assertEquals("Parameter request tidak valid.", error(mismatch).message());
    }

    @Test
    void errorSpringDipetakanKeKodeYangDikenalFrontend() {
        Object[][] cases = {
            { HttpStatus.NOT_FOUND, "NOT_FOUND", "Endpoint tidak ada." },
            { HttpStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "Method HTTP tidak didukung untuk endpoint ini." },
            { HttpStatus.NOT_ACCEPTABLE, "NOT_ACCEPTABLE", "Format response yang diminta tidak didukung." },
            { HttpStatus.UNSUPPORTED_MEDIA_TYPE, "UNSUPPORTED_MEDIA_TYPE", "Content-Type tidak didukung. Gunakan application/json." },
            { HttpStatus.CONFLICT, "VALIDATION_FAILED", "Request tidak valid." },
            { HttpStatus.SERVICE_UNAVAILABLE, "INTERNAL_ERROR", "Terjadi kesalahan di server. Coba lagi beberapa saat lagi." },
        };
        for (Object[] c : cases) {
            ResponseEntity<Map<String, ApiError>> response = handler.handleUnexpected(new ErrorResponseException((HttpStatus) c[0]));
            assertEquals(c[0], response.getStatusCode());
            assertEquals(c[1], error(response).code());
            assertEquals(c[2], error(response).message());
        }
    }

    @Test
    void errorTakTerdugaMenjadi500TanpaDetailInternal() {
        ResponseEntity<Map<String, ApiError>> response = handler.handleUnexpected(new IllegalStateException("ORA-00942 rahasia"));
        assertEquals(HttpStatus.INTERNAL_SERVER_ERROR, response.getStatusCode());
        assertEquals("INTERNAL_ERROR", error(response).code());
        assertEquals("Terjadi kesalahan di server. Coba lagi beberapa saat lagi.", error(response).message());
    }

    @Test
    void semuaFactoryApiExceptionPunyaKodeDanStatus() {
        Object[][] cases = {
            { ApiException.credentialsInvalid(), "CREDENTIALS_INVALID", HttpStatus.UNAUTHORIZED },
            { ApiException.loginAccountInactive(), "ACCOUNT_INACTIVE", HttpStatus.FORBIDDEN },
            { ApiException.duplicateEmail(), "DUPLICATE", HttpStatus.CONFLICT },
            { ApiException.accountInactive(), "TOKEN_INVALID", HttpStatus.UNAUTHORIZED },
            { ApiException.consentRequired(), "CONSENT_REQUIRED", HttpStatus.FORBIDDEN },
            { ApiException.tokenMissing(), "TOKEN_MISSING", HttpStatus.UNAUTHORIZED },
            { ApiException.tokenInvalid(), "TOKEN_INVALID", HttpStatus.UNAUTHORIZED },
            { ApiException.accessTokenMissing(), "TOKEN_MISSING", HttpStatus.UNAUTHORIZED },
            { ApiException.accessTokenExpired(), "TOKEN_EXPIRED", HttpStatus.UNAUTHORIZED },
            { ApiException.accessTokenInvalid(), "TOKEN_INVALID", HttpStatus.UNAUTHORIZED },
            { ApiException.userNotFoundForToken(), "TOKEN_INVALID", HttpStatus.UNAUTHORIZED },
            { ApiException.roleForbidden(), "ROLE_FORBIDDEN", HttpStatus.FORBIDDEN },
            { ApiException.validation("x"), "VALIDATION_FAILED", HttpStatus.BAD_REQUEST },
            { ApiException.businessRule("x"), "BUSINESS_RULE_VIOLATED", HttpStatus.UNPROCESSABLE_ENTITY },
        };
        for (Object[] c : cases) {
            ApiException e = (ApiException) c[0];
            assertEquals(c[1], e.getCode());
            assertEquals(c[2], e.getStatus());
            assertNull(e.getRetryAfterSeconds());
            assertNull(e.getField());
        }
    }
}
