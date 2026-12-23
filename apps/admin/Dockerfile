# Builds the admin panel and serves it with Caddy, which also gives HTTPS for the API.
# Build from the repository root (deploy/docker-compose.yml does this).
FROM node:24-slim AS build
WORKDIR /repo
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json turbo.json .npmrc* ./
COPY packages ./packages
COPY apps/admin ./apps/admin
RUN pnpm install --frozen-lockfile --filter "@maatusanthai/admin..."
ARG VITE_API_URL
ENV VITE_API_URL=$VITE_API_URL
RUN pnpm --filter @maatusanthai/shared build && pnpm --filter @maatusanthai/admin build

FROM caddy:2-alpine
COPY --from=build /repo/apps/admin/dist /srv/admin
COPY deploy/Caddyfile /etc/caddy/Caddyfile
