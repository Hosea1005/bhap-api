package bhapi.api.auth.dto;

import java.util.List;
import java.util.Map;

import org.slf4j.MDC;

import bhapi.api.auth.config.RequestLoggingFilter;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * Bentuk error sama dengan presenters/response.js di bhap-api (Node):
 * { "error": { "code", "message", "details"?, "traceId" } }.
 *
 * details hanya untuk VALIDATION_FAILED: [{ field, issue, message }] dengan
 * field camelCase, supaya klien bisa menandai isian yang salah (handoff §6).
 * traceId diambil otomatis dari MDC (diisi RequestLoggingFilter).
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record ApiError(String code, String message, List<Map<String, String>> details, String traceId) {

    public ApiError(String code, String message) {
        this(code, message, null, MDC.get(RequestLoggingFilter.MDC_KEY));
    }

    public ApiError(String code, String message, List<Map<String, String>> details) {
        this(code, message, details, MDC.get(RequestLoggingFilter.MDC_KEY));
    }
}
