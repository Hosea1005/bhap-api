package bhapi.api.auth.config;

import java.util.List;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

/**
 * Semua endpoint di service ini memang untuk autentikasi -- jadi semuanya
 * publik (tidak perlu token masuk DULU untuk login/register/refresh). Tidak
 * ada sesi server (stateless): otorisasi sepenuhnya lewat JWT yang
 * diverifikasi di Business service (Node), bukan di sini.
 */
@Configuration
public class SecurityConfig {

    private static final Logger log = LoggerFactory.getLogger(SecurityConfig.class);

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
        http
            .cors(cors -> {}) // pakai bean corsConfigurationSource di bawah
            .csrf(AbstractHttpConfigurer::disable)
            .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .authorizeHttpRequests(auth -> auth.anyRequest().permitAll());
        return http.build();
    }

    /**
     * CORS untuk klien web yang memanggil service ini langsung dari browser
     * (tanpa lewat API Gateway/Nginx yang satu origin). Disamakan dengan
     * bhap-api (app.js): origin dari konfigurasi, credentials true (cookie
     * refreshToken), dan header x-trace-id di-expose supaya frontend bisa
     * membacanya. Aplikasi mobile tidak terkena CORS -- itu aturan browser.
     */
    @Bean
    public CorsConfigurationSource corsConfigurationSource(
        @Value("${app.cors-origins:http://localhost:5173}") List<String> allowedOrigins
    ) {
        // Origin yang ditolak dicatat DefaultCorsProcessor (level debug di application.yaml).
        log.info("Origin CORS yang diizinkan: {}", allowedOrigins);
        CorsConfiguration config = new CorsConfiguration();
        config.setAllowedOrigins(allowedOrigins);
        config.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        config.setAllowedHeaders(List.of("*"));
        config.setExposedHeaders(List.of(RequestLoggingFilter.TRACE_ID_HEADER));
        config.setAllowCredentials(true);
        config.setMaxAge(3600L);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", config);
        return source;
    }
}
