package bhapi.api.auth;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mockStatic;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.MockedStatic;
import org.springframework.boot.SpringApplication;

/** main(): di Windows memakai trust store Windows bila belum diatur, lalu menjalankan Spring. */
class AuthApplicationMainTest {

    private String osName;
    private String trustStoreType;

    @BeforeEach
    void save() {
        osName = System.getProperty("os.name");
        trustStoreType = System.getProperty("javax.net.ssl.trustStoreType");
    }

    @AfterEach
    void restore() {
        System.setProperty("os.name", osName);
        if (trustStoreType == null) System.clearProperty("javax.net.ssl.trustStoreType");
        else System.setProperty("javax.net.ssl.trustStoreType", trustStoreType);
    }

    private static void runMain() {
        try (MockedStatic<SpringApplication> spring = mockStatic(SpringApplication.class)) {
            String[] args = { "--server.port=0" };
            AuthApplication.main(args);
            spring.verify(() -> SpringApplication.run(AuthApplication.class, args));
        }
    }

    @Test
    void kelasAplikasiBisaDibuatSpring() {
        org.junit.jupiter.api.Assertions.assertNotNull(new AuthApplication());
    }

    @Test
    void windowsMemakaiTrustStoreWindows() {
        System.setProperty("os.name", "Windows 11");
        System.clearProperty("javax.net.ssl.trustStoreType");
        runMain();
        assertEquals("Windows-ROOT", System.getProperty("javax.net.ssl.trustStoreType"));
    }

    @Test
    void trustStoreYangSudahDiaturTidakDitimpa() {
        System.setProperty("os.name", "Windows 11");
        System.setProperty("javax.net.ssl.trustStoreType", "PKCS12");
        runMain();
        assertEquals("PKCS12", System.getProperty("javax.net.ssl.trustStoreType"));
    }

    @Test
    void selainWindowsTidakMengubahTrustStore() {
        System.setProperty("os.name", "Linux");
        System.clearProperty("javax.net.ssl.trustStoreType");
        runMain();
        assertEquals(null, System.getProperty("javax.net.ssl.trustStoreType"));
    }
}
