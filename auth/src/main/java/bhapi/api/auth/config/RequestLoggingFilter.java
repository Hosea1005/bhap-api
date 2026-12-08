package bhapi.api.auth.config;

import java.io.IOException;
import java.util.UUID;
import java.util.regex.Pattern;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

/**
 * Logging per-request + traceId, padanan pino-http di bhap-api (requestLogger.js).
 *
 * traceId:
 * - Diambil dari header x-trace-id (atau x-request-id, nama lama) kalau klien
 *   mengirimnya -- jadi frontend bisa memakai SATU traceId untuk request ke
 *   bhap-api dan auth sekaligus. Kalau tidak ada, dibuat UUID baru.
 * - Dikembalikan lewat header x-trace-id di response.
 * - Dimasukkan ke MDC "traceId", sehingga SEMUA baris log selama request ini
 *   (termasuk stack trace di GlobalExceptionHandler) otomatis membawanya --
 *   lihat pola log di logback-spring.xml dan logging.pattern.correlation
 *   di application.yaml.
 *
 * Cari di Grafana: {app="bhap-auth"} |= "<traceId>"
 *
 * Sengaja TIDAK mencatat body/header: bisa berisi password, token, NIK.
 * Dijalankan paling awal (sebelum Spring Security) supaya request yang
 * ditolak 401/403 juga tercatat.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class RequestLoggingFilter extends OncePerRequestFilter {

    public static final String TRACE_ID_HEADER = "x-trace-id";
    private static final String LEGACY_HEADER = "x-request-id";
    public static final String MDC_KEY = "traceId";

    /** Hanya terima traceId dari klien yang "wajar" -- cegah log injection / baris log raksasa. */
    private static final Pattern SAFE_ID = Pattern.compile("[A-Za-z0-9._-]{1,64}");

    private static final Logger log = LoggerFactory.getLogger(RequestLoggingFilter.class);

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
            FilterChain chain) throws ServletException, IOException {
        String traceId = resolveTraceId(request);
        response.setHeader(TRACE_ID_HEADER, traceId);
        MDC.put(MDC_KEY, traceId);

        long start = System.nanoTime();
        try {
            chain.doFilter(request, response);
        } finally {
            long ms = (System.nanoTime() - start) / 1_000_000;
            int status = response.getStatus();
            String uri = request.getRequestURI();
            String query = request.getQueryString();
            String msg = "{} {} {} ({} ms)";
            Object[] args = { request.getMethod(), query == null ? uri : uri + "?" + query, status, ms };

            if (status >= 500) {
                log.error(msg, args);
            } else if (status >= 400) {
                log.warn(msg, args);
            } else {
                log.info(msg, args);
            }
            MDC.remove(MDC_KEY);
        }
    }

    private static String resolveTraceId(HttpServletRequest request) {
        for (String header : new String[] { TRACE_ID_HEADER, LEGACY_HEADER }) {
            String value = request.getHeader(header);
            if (value != null && SAFE_ID.matcher(value).matches()) {
                return value;
            }
        }
        return UUID.randomUUID().toString();
    }
}
