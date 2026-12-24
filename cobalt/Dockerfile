# MediaVault's private secondary resolver. This runs the upstream Cobalt API
# image without exposing a public route. The backend reaches it through a
# Vercel service binding.
FROM ghcr.io/imputnet/cobalt:11

ENV API_URL=http://127.0.0.1:9000/ \
    API_PORT=9000 \
    API_LISTEN_ADDRESS=0.0.0.0 \
    API_INSTANCE_COUNT=1 \
    PORT=9000

EXPOSE 9000
