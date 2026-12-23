# The built app behind Caddy. Settings: docs/self-hosting.md.
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY vendor ./vendor
RUN npm ci --no-audit --no-fund
COPY . .
# Where this exact version's source is, for the About screen (AGPL section 13).
ARG APP_SOURCE_URL
RUN APP_SOURCE_URL="$APP_SOURCE_URL" npm run build

FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv/app
COPY LICENSE COPYRIGHT /srv/
# The packaged binary may bind low ports, which a container that drops capabilities can't start.
RUN setcap -r /usr/bin/caddy || true
USER 1000:1000
ENV PORT=8080
EXPOSE 8080
HEALTHCHECK CMD wget -qO /dev/null "http://127.0.0.1:$PORT/config.json"
