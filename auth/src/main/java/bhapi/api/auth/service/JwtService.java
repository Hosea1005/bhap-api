package bhapi.api.auth.service;

import bhapi.api.auth.config.JwtProperties;
import bhapi.api.auth.exception.ApiException;
import bhapi.api.auth.model.AppUser;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.ExpiredJwtException;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import org.springframework.stereotype.Component;

import java.security.KeyFactory;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.interfaces.RSAPrivateCrtKey;
import java.security.spec.RSAPublicKeySpec;
import java.security.spec.PKCS8EncodedKeySpec;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.Date;

/**
 * Sign access token RS256. Private key TIDAK PERNAH keluar dari service ini
 * -- Business service (Node) hanya pegang public key untuk verifikasi.
 */
@Component
public class JwtService {

    private final PrivateKey privateKey;
    /** Diturunkan dari private key -- tidak perlu berkas/konfigurasi tambahan. */
    private final PublicKey publicKey;
    private final JwtProperties properties;

    public JwtService(JwtProperties properties) throws Exception {
        this.properties = properties;
        String pem = new String(properties.privateKeyPath().getInputStream().readAllBytes())
            .replaceAll("-----(BEGIN|END) PRIVATE KEY-----", "")
            .replaceAll("\\s", "");
        byte[] decoded = Base64.getDecoder().decode(pem);
        KeyFactory rsa = KeyFactory.getInstance("RSA");
        this.privateKey = rsa.generatePrivate(new PKCS8EncodedKeySpec(decoded));
        RSAPrivateCrtKey crt = (RSAPrivateCrtKey) this.privateKey;
        this.publicKey = rsa.generatePublic(new RSAPublicKeySpec(crt.getModulus(), crt.getPublicExponent()));
    }

    public String generateAccessToken(AppUser user) {
        Instant now = Instant.now();
        return Jwts.builder()
            .subject(String.valueOf(user.getId()))
            .claim("role", user.getRole())
            .issuer(properties.issuer())
            .audience().add(properties.audience()).and()
            .issuedAt(Date.from(now))
            .expiration(Date.from(now.plus(properties.accessTokenTtlMinutes(), ChronoUnit.MINUTES)))
            .signWith(privateKey, Jwts.SIG.RS256)
            .compact();
    }

    /**
     * Verifikasi access token untuk endpoint /api/v1/users/** di service ini.
     * Aturannya sama dengan JwtTokenService.js di bhap-api: algoritma dikunci
     * RS256, issuer & audience wajib cocok, kedaluwarsa dibedakan dari rusak
     * (klien me-refresh untuk yang pertama, logout untuk yang kedua).
     *
     * @return id user (claim sub)
     */
    public long verifyAccessToken(String token) {
        Claims claims;
        try {
            claims = Jwts.parser()
                .verifyWith(publicKey)
                .requireIssuer(properties.issuer())
                .requireAudience(properties.audience())
                .build()
                .parseSignedClaims(token)
                .getPayload();
        } catch (ExpiredJwtException e) {
            throw ApiException.accessTokenExpired();
        } catch (JwtException | IllegalArgumentException e) {
            throw ApiException.accessTokenInvalid();
        }
        try {
            long sub = Long.parseLong(claims.getSubject());
            if (sub <= 0) throw ApiException.accessTokenInvalid();
            return sub;
        } catch (NumberFormatException e) {
            throw ApiException.accessTokenInvalid();
        }
    }
}
