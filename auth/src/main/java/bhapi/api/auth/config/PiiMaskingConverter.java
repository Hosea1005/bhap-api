package bhapi.api.auth.config;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

import ch.qos.logback.classic.pattern.MessageConverter;
import ch.qos.logback.classic.spi.ILoggingEvent;

/**
 * Pengganti %m / %msg di logback: me-mask data nasabah yang ikut tertulis di
 * pesan log, untuk console maupun Loki (pihak ketiga).
 *
 *   email   budi@example.com   -> b***@example.com
 *   NIK     3201234567890001   -> 3201********0001
 *   HP      081234567890       -> 0812*****890
 *
 * Ini jaring pengaman, bukan izin: kode tetap tidak boleh menulis data
 * pribadi ke log (auth hanya me-log userId).
 */
public class PiiMaskingConverter extends MessageConverter {

    private static final Pattern EMAIL = Pattern.compile("\\b([A-Za-z0-9])[A-Za-z0-9._%+-]*(@[A-Za-z0-9.-]+\\.[A-Za-z]{2,})");
    private static final Pattern NIK = Pattern.compile("(?<!\\d)(\\d{4})\\d{8}(\\d{4})(?!\\d)");
    private static final Pattern PHONE = Pattern.compile("(?<![\\d+])((?:\\+?62|0)8\\d{2})(\\d{3,8})(\\d{3})(?!\\d)");

    @Override
    public String convert(ILoggingEvent event) {
        return mask(super.convert(event));
    }

    static String mask(String message) {
        if (message == null || message.isEmpty()) return message;
        String masked = EMAIL.matcher(message).replaceAll("$1***$2");
        masked = NIK.matcher(masked).replaceAll("$1********$2");
        Matcher phone = PHONE.matcher(masked);
        StringBuilder out = new StringBuilder();
        while (phone.find()) {
            String middle = "*".repeat(phone.group(2).length());
            phone.appendReplacement(out, Matcher.quoteReplacement(phone.group(1) + middle + phone.group(3)));
        }
        phone.appendTail(out);
        return out.toString();
    }
}
