package bhapi.api.auth.dto;

import org.slf4j.MDC;

import bhapi.api.auth.config.RequestLoggingFilter;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * Bentuk error persis sama dengan presenters/response.js di bhap-api (Node):
 * { "error": { "code", "message", "traceId" } }.
 *
 * traceId diambil otomatis dari MDC (diisi RequestLoggingFilter), jadi klien
 * bisa menampilkannya ("Kode error: ...") dan tim bisa langsung mencarinya
 * di Grafana: {app="bhap-auth"} |= "<traceId>".
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record ApiError(String code, String message, String traceId) {

    public ApiError(String code, String message) {
        this(code, message, MDC.get(RequestLoggingFilter.MDC_KEY));
    }
}
