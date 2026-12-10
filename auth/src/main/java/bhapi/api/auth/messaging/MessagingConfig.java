package bhapi.api.auth.messaging;

import org.springframework.amqp.core.TopicExchange;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

/**
 * Publisher RabbitMQ milik auth. Aktif kecuali app.messaging.enabled=false.
 *
 * Exchange dideklarasikan ulang (durable, topic) oleh RabbitAdmin saat koneksi
 * pertama terbentuk -- definisinya sama dengan bhap-api dan notification, jadi
 * service mana pun yang start duluan tidak masalah. Koneksi dibuat malas:
 * RabbitMQ yang mati tidak membuat auth gagal start, event hanya tertahan di
 * outbox sampai broker kembali.
 */
@Configuration
@EnableScheduling
@ConditionalOnProperty(prefix = "app.messaging", name = "enabled", havingValue = "true", matchIfMissing = true)
public class MessagingConfig {

    @Bean
    TopicExchange bhapEventsExchange(@Value("${app.messaging.exchange}") String exchange) {
        return new TopicExchange(exchange, true, false);
    }
}
