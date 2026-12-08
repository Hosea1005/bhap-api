package bhapi.api.auth.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.core.io.Resource;

@ConfigurationProperties(prefix = "app.jwt")
public record JwtProperties(
    Resource privateKeyPath,
    String issuer,
    String audience,
    long accessTokenTtlMinutes
) {}
