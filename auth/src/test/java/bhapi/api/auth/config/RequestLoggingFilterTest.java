package bhapi.api.auth.config;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.concurrent.atomic.AtomicReference;

import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import jakarta.servlet.FilterChain;

/** Trace id per request: diteruskan dari header bila aman, dibuat baru bila tidak; status dicatat. */
class RequestLoggingFilterTest {

    private final RequestLoggingFilter filter = new RequestLoggingFilter();

    private String run(MockHttpServletRequest request, int status, AtomicReference<String> mdcInside) throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        FilterChain chain = (req, res) -> {
            mdcInside.set(MDC.get(RequestLoggingFilter.MDC_KEY));
            ((MockHttpServletResponse) res).setStatus(status);
        };
        filter.doFilter(request, response, chain);
        assertNull(MDC.get(RequestLoggingFilter.MDC_KEY), "MDC dibersihkan setelah request");
        return response.getHeader(RequestLoggingFilter.TRACE_ID_HEADER);
    }

    private static MockHttpServletRequest request(String header, String value) {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/users/me");
        if (header != null) request.addHeader(header, value);
        return request;
    }

    @Test
    void traceIdDariGatewayDipakaiDanTersediaDiMdc() throws Exception {
        AtomicReference<String> inside = new AtomicReference<>();
        assertEquals("trace-abc.1_2", run(request("x-trace-id", "trace-abc.1_2"), 200, inside));
        assertEquals("trace-abc.1_2", inside.get());
    }

    @Test
    void headerLamaXRequestIdMasihDidukung() throws Exception {
        assertEquals("req-123", run(request("x-request-id", "req-123"), 404, new AtomicReference<>()));
    }

    @Test
    void traceIdTidakAmanDigantiUuidBaru() throws Exception {
        for (String unsafe : new String[] { "ada spasi", "<script>", "x".repeat(65) }) {
            String traceId = run(request("x-trace-id", unsafe), 500, new AtomicReference<>());
            assertNotEquals(unsafe, traceId);
            assertEquals(36, traceId.length());
        }
        String generated = run(request(null, null), 201, new AtomicReference<>());
        assertTrue(generated.matches("[0-9a-f-]{36}"));
    }

    @Test
    void queryStringIkutDicatatTanpaError() throws Exception {
        MockHttpServletRequest request = request(null, null);
        request.setQueryString("page=2&q=siti");
        assertEquals(36, run(request, 200, new AtomicReference<>()).length());
    }
}
