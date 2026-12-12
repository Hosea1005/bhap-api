package bhapi.api.auth.config;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.api.Test;

class PiiMaskingConverterTest {

    @Test
    void masksEmailNikAndPhone() {
        assertEquals(
            "user b***@example.com nik 3201********0001 hp 0812*****890",
            PiiMaskingConverter.mask("user budi.santoso@example.com nik 3201234567890001 hp 081234567890"));
    }

    @Test
    void leavesIdsAndTimesAlone() {
        String line = "event=register_success userId=121 traceId=069d6ad9613611e0";
        assertEquals(line, PiiMaskingConverter.mask(line));
    }
}
