package bhapi.api.auth.config;

import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.junit.jupiter.web.SpringJUnitWebConfig;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.WebApplicationContext;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

/** Rantai keamanan: CORS dari konfigurasi, tanpa CSRF/sesi; otorisasi diserahkan ke @CurrentUser. */
@SpringJUnitWebConfig(SecurityConfigTest.Context.class)
@TestPropertySource(properties = "app.cors-origins=https://app.bhap.test,http://localhost:5173")
class SecurityConfigTest {

    @Configuration
    @EnableWebMvc
    @EnableWebSecurity
    @Import({ SecurityConfig.class, Ping.class })
    static class Context {}

    @RestController
    static class Ping {
        @GetMapping("/api/v1/ping")
        String ping() {
            return "pong";
        }

        @PostMapping("/api/v1/ping")
        String post() {
            return "ok";
        }
    }

    @Autowired
    private WebApplicationContext context;

    @Autowired
    private PasswordEncoder passwordEncoder;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
    }

    @Test
    void passwordDisimpanDenganBcrypt() {
        assertInstanceOf(BCryptPasswordEncoder.class, passwordEncoder);
        assertTrue(passwordEncoder.matches("rahasia123", passwordEncoder.encode("rahasia123")));
    }

    @Test
    void semuaRequestDiteruskanTanpaLoginDanTanpaCsrfMaupunSesi() throws Exception {
        mvc.perform(get("/api/v1/ping")).andExpect(status().isOk());
        MvcResult result = mvc.perform(post("/api/v1/ping")).andExpect(status().isOk()).andReturn();
        assertNull(result.getRequest().getSession(false), "STATELESS: tidak ada sesi");
    }

    @Test
    void preflightDariOriginTerdaftarDiizinkanDenganCredential() throws Exception {
        mvc.perform(options("/api/v1/ping")
                .header("Origin", "https://app.bhap.test")
                .header("Access-Control-Request-Method", "PATCH")
                .header("Access-Control-Request-Headers", "authorization,content-type"))
            .andExpect(status().isOk())
            .andExpect(header().string("Access-Control-Allow-Origin", "https://app.bhap.test"))
            .andExpect(header().string("Access-Control-Allow-Credentials", "true"))
            .andExpect(header().string("Access-Control-Max-Age", "3600"));

        mvc.perform(get("/api/v1/ping").header("Origin", "http://localhost:5173"))
            .andExpect(header().string("Access-Control-Expose-Headers", "x-trace-id"));
    }

    @Test
    void originTidakTerdaftarDitolak() throws Exception {
        mvc.perform(options("/api/v1/ping")
                .header("Origin", "https://jahat.example")
                .header("Access-Control-Request-Method", "GET"))
            .andExpect(status().isForbidden());
    }

    @Test
    void webConfigMendaftarkanResolverCurrentUser() {
        var resolver = new bhapi.api.auth.security.CurrentUserResolver(null, null);
        List<org.springframework.web.method.support.HandlerMethodArgumentResolver> resolvers = new java.util.ArrayList<>();
        new WebConfig(resolver).addArgumentResolvers(resolvers);
        assertTrue(resolvers.contains(resolver));
    }
}
