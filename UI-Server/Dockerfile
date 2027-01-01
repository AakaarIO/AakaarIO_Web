# AakaarIO web app (a static export: next.config.js output 'export'), baked
# into the gateway, which also routes /api, /crm, /orion and hosted sites.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# The endpoint paths come from .env.example; the browser calls the API on the
# same public URL as the page (no CORS).
ARG PUBLIC_URL=http://localhost:8080
RUN cp .env.example .env.production
ENV NEXT_PUBLIC_API_BASE_URL=$PUBLIC_URL NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM caddy:2.11-alpine
COPY --from=build /app/dist /srv/aakaario
COPY deploy/Caddyfile /etc/caddy/Caddyfile
