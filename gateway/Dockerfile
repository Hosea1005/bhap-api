FROM nginx:1.27.5-alpine
# Hanya variabel ini yang disubstitusi; variabel Nginx ($host, ...) dibiarkan.
ENV NGINX_ENVSUBST_FILTER="^(AUTH_UPSTREAM|API_UPSTREAM|GATEWAY_CORS_ORIGINS_REGEX|GATEWAY_TRUSTED_PROXY)$"
# Variabel yang tidak diset tidak disubstitusi (tetap "${...}" dan Nginx gagal start), jadi diberi default.
ENV GATEWAY_TRUSTED_PROXY=127.0.0.1/32
COPY templates /etc/nginx/templates
# Regex CORS dari GATEWAY_CORS_ORIGINS; harus bisa dieksekusi, kalau tidak entrypoint melewatinya.
COPY docker-entrypoint.d/15-cors-origins.envsh /docker-entrypoint.d/
RUN chmod 755 /docker-entrypoint.d/15-cors-origins.envsh
EXPOSE 80
