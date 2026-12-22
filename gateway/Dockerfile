FROM nginx:1.27.5-alpine
# Hanya variabel ini yang disubstitusi; variabel Nginx ($host, ...) dibiarkan.
ENV NGINX_ENVSUBST_FILTER="^(AUTH_UPSTREAM|API_UPSTREAM|GATEWAY_CORS_ORIGINS_REGEX|GATEWAY_TRUSTED_PROXY)$"
# Variabel yang tidak diset tidak disubstitusi (tetap "${...}" dan Nginx gagal start), jadi diberi default.
ENV GATEWAY_TRUSTED_PROXY=127.0.0.1/32
COPY templates /etc/nginx/templates
EXPOSE 80
