# AakaarIO web app: a static export (next.config.js output: 'export'),
# baked into the gateway image, which also routes /api, /crm and /orion.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Same-origin deployment: the browser calls the API on the public URL.
ARG PUBLIC_URL=http://localhost:8080
ENV NEXT_PUBLIC_API_BASE_URL=$PUBLIC_URL NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM caddy:2.10-alpine
COPY --from=build /app/dist /srv/aakaario
COPY deploy/Caddyfile /etc/caddy/Caddyfile
