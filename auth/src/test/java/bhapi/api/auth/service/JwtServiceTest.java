package bhapi.api.auth.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.time.Instant;
import java.util.Base64;
import java.util.Date;
import java.util.Set;

import org.junit.jupiter.api.Test;
import org.springframework.core.io.ByteArrayResource;

import bhapi.api.auth.config.JwtProperties;
import bhapi.api.auth.exception.ApiException;
import bhapi.api.auth.model.AppUser;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;

/** Token akses RS256: tanda tangan, issuer/audience, kedaluwarsa, dan subject. */
class JwtServiceTest {

    private static final KeyPair KEYS = generate();

    private static KeyPair generate() {
        try {
            KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
            generator.initialize(2048);
            return generator.generateKeyPair();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private static ByteArrayResource pem(KeyPair keys) {
        String body = Base64.getMimeEncoder(64, "\n".getBytes()).encodeToString(keys.getPrivate().getEncoded());
        String pem = "-----BEGIN PRIVATE KEY-----\n" + body + "\n-----END PRIVATE KEY-----\n";
        return new ByteArrayResource(pem.getBytes(StandardCharsets.US_ASCII));
    }

    private static JwtService service(long ttlMinutes) throws Exception {
        return new JwtService(new JwtProperties(pem(KEYS), "bhap-auth", "bhap-api", ttlMinutes));
    }

    private static AppUser user(long id) {
        AppUser user = new AppUser();
        user.setId(id);
        user.setRole("STAFF");
        return user;
    }

    private static String signed(String subject, String issuer, String audience, Instant expires) {
        return Jwts.builder()
            .subject(subject)
            .issuer(issuer)
            .audience().add(audience).and()
            .expiration(Date.from(expires))
            .signWith(KEYS.getPrivate(), Jwts.SIG.RS256)
            .compact();
    }

    @Test
    void tokenYangDibuatBisaDiverifikasiDanMemuatPeran() throws Exception {
        JwtService jwt = service(15);
        String token = jwt.generateAccessToken(user(42));

        assertEquals(42L, jwt.verifyAccessToken(token));
        Claims claims = Jwts.parser().verifyWith(KEYS.getPublic()).build().parseSignedClaims(token).getPayload();
        assertEquals("STAFF", claims.get("role"));
        assertEquals("bhap-auth", claims.getIssuer());
        assertEquals(Set.of("bhap-api"), claims.getAudience());
        long ttl = claims.getExpiration().getTime() - claims.getIssuedAt().getTime();
        assertEquals(15 * 60_000L, ttl);
    }

    @Test
    void tokenKedaluwarsaMenghasilkanTokenExpired() throws Exception {
        JwtService jwt = service(-1);
        String token = jwt.generateAccessToken(user(42));

        ApiException error = assertThrows(ApiException.class, () -> jwt.verifyAccessToken(token));
        assertEquals("TOKEN_EXPIRED", error.getCode());
    }

    @Test
    void tokenRusakKosongAtauBerkunciLainDitolak() throws Exception {
        JwtService jwt = service(15);
        JwtService other = new JwtService(new JwtProperties(pem(generate()), "bhap-auth", "bhap-api", 15));
        String foreign = other.generateAccessToken(user(42));

        for (String token : new String[] { "bukan.jwt.sah", "", null, foreign }) {
            assertEquals("TOKEN_INVALID", assertThrows(ApiException.class, () -> jwt.verifyAccessToken(token)).getCode());
        }
    }

    @Test
    void issuerAtauAudienceLainDitolak() throws Exception {
        JwtService jwt = service(15);
        Instant later = Instant.now().plusSeconds(600);
        for (String token : new String[] {
            signed("42", "penerbit-lain", "bhap-api", later),
            signed("42", "bhap-auth", "layanan-lain", later),
        }) {
            assertEquals("TOKEN_INVALID", assertThrows(ApiException.class, () -> jwt.verifyAccessToken(token)).getCode());
        }
    }

    @Test
    void subjectBukanIdPositifDitolak() throws Exception {
        JwtService jwt = service(15);
        Instant later = Instant.now().plusSeconds(600);
        for (String subject : new String[] { "abc", "0", "-5" }) {
            String token = signed(subject, "bhap-auth", "bhap-api", later);
            assertEquals("TOKEN_INVALID", assertThrows(ApiException.class, () -> jwt.verifyAccessToken(token)).getCode());
        }
    }
}
