package bhapi.api.auth.config;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import org.junit.jupiter.api.Test;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.LoggerContext;
import ch.qos.logback.classic.spi.LoggingEvent;

/** Converter logback memask pesan log yang sudah diformat (argumen {} ikut dimask). */
class PiiMaskingConverterEventTest {

    @Test
    void pesanLogDimaskSetelahArgumenDiisi() {
        LoggerContext context = new LoggerContext();
        LoggingEvent event = new LoggingEvent(getClass().getName(), context.getLogger("test"), Level.INFO,
            "login email={} hp={}", null, new Object[] { "andi@example.com", "081234567890" });

        assertEquals("login email=a***@example.com hp=0812*****890", new PiiMaskingConverter().convert(event));
    }

    @Test
    void pesanKosongAtauNullDibiarkan() {
        assertNull(PiiMaskingConverter.mask(null));
        assertEquals("", PiiMaskingConverter.mask(""));
    }
}
