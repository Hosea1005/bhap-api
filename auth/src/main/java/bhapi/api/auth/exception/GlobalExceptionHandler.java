package bhapi.api.auth.exception;

import bhapi.api.auth.dto.ApiError;
import org.springframework.beans.TypeMismatchException;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.ErrorResponse;
import org.springframework.validation.FieldError;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.Map;
import java.util.stream.Collectors;

/** Satu-satunya tempat exception diterjemahkan ke response -- sama prinsipnya dengan errorHandler.js di Node. */
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler(ApiException.class)
    public ResponseEntity<Map<String, ApiError>> handleApiException(ApiException ex) {
        log.warn("api error {} {}: {}", ex.getStatus().value(), ex.getCode(), ex.getMessage());
        ResponseEntity.BodyBuilder response = ResponseEntity.status(ex.getStatus());
        if (ex.getRetryAfterSeconds() != null) {
            response.header("Retry-After", String.valueOf(ex.getRetryAfterSeconds()));
        }
        return response.body(Map.of("error", new ApiError(ex.getCode(), ex.getMessage())));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<Map<String, ApiError>> handleValidation(MethodArgumentNotValidException ex) {
        String message = ex.getBindingResult().getFieldErrors().stream()
            .map(FieldError::getDefaultMessage)
            .collect(Collectors.joining("; "));
        return ResponseEntity.badRequest()
            .body(Map.of("error", new ApiError("VALIDATION_FAILED", message)));
    }

    /**
     * Kesalahan dari sisi klien yang dilempar Spring sendiri: URL tidak ada (404),
     * method salah (405), Content-Type salah (415), parameter wajib hilang (400), dst.
     * Semuanya mengimplementasi ErrorResponse yang sudah membawa status yang benar
     * (dipanggil dari handleUnexpected; @ExceptionHandler tidak menerima interface).
     * Tanpa pengecekan ini, semuanya dibalas 500 + log ERROR
     * dengan stack trace -- padahal server tidak salah apa-apa.
     */
    private ResponseEntity<Map<String, ApiError>> handleSpringClientError(Exception ex, ErrorResponse er) {
        HttpStatusCode status = er.getStatusCode();
        String code = switch (status.value()) {
            case 404 -> "NOT_FOUND";
            case 405 -> "METHOD_NOT_ALLOWED";
            case 406 -> "NOT_ACCEPTABLE";
            case 415 -> "UNSUPPORTED_MEDIA_TYPE";
            default -> status.is4xxClientError() ? "VALIDATION_FAILED" : "INTERNAL_ERROR";
        };
        String message = switch (code) {
            case "NOT_FOUND" -> "Endpoint tidak ada.";
            case "METHOD_NOT_ALLOWED" -> "Method HTTP tidak didukung untuk endpoint ini.";
            case "NOT_ACCEPTABLE" -> "Format response yang diminta tidak didukung.";
            case "UNSUPPORTED_MEDIA_TYPE" -> "Content-Type tidak didukung. Gunakan application/json.";
            case "VALIDATION_FAILED" -> "Request tidak valid.";
            default -> "Terjadi kesalahan di server. Silakan coba lagi.";
        };

        if (status.is5xxServerError()) {
            log.error("unhandled exception", ex);
        } else {
            // Bukan kesalahan server: cukup WARN satu baris, tanpa stack trace.
            log.warn("client error {}: {}", status.value(), ex.getMessage());
        }
        return ResponseEntity.status(status).body(Map.of("error", new ApiError(code, message)));
    }

    /** Body JSON rusak/kosong, atau parameter path/query dengan tipe salah -> 400. */
    @ExceptionHandler({ HttpMessageNotReadableException.class, TypeMismatchException.class })
    public ResponseEntity<Map<String, ApiError>> handleBadRequest(Exception ex) {
        log.warn("client error 400: {}", ex.getMessage());
        String message = ex instanceof HttpMessageNotReadableException
            ? "Body request bukan JSON yang valid."
            : "Parameter request tidak valid.";
        return ResponseEntity.badRequest()
            .body(Map.of("error", new ApiError("VALIDATION_FAILED", message)));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<Map<String, ApiError>> handleUnexpected(Exception ex) {
        if (ex instanceof ErrorResponse er) {
            return handleSpringClientError(ex, er);
        }
        // Detail aslinya cukup masuk log server (lihat utils/logger.js di Node -- prinsip sama:
        // pesan teknis/stack trace tidak pernah sampai ke klien).
        log.error("unhandled exception", ex);
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
            .body(Map.of("error", new ApiError("INTERNAL_ERROR", "Terjadi kesalahan di server. Silakan coba lagi.")));
    }
}
