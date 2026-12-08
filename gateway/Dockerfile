FROM nginx:1.27.5-alpine
# Hanya variabel ini yang disubstitusi; variabel Nginx ($host, ...) dibiarkan.
ENV NGINX_ENVSUBST_FILTER="^(AUTH_UPSTREAM|API_UPSTREAM|GATEWAY_CORS_ORIGINS_REGEX)$"
COPY templates /etc/nginx/templates
EXPOSE 80
