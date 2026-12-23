# Builds the public website: ready-made text pages plus a small Node server for the live animals.
# Build from the repository root (deploy/docker-compose.yml does this).
FROM node:24-slim AS build
WORKDIR /repo
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json turbo.json .npmrc* ./
COPY packages ./packages
COPY apps/web ./apps/web
RUN pnpm install --frozen-lockfile --filter "@maatusanthai/web..."
ARG SITE_URL
ARG WEB_ALLOW_INDEXING=false
ENV SITE_URL=$SITE_URL WEB_ALLOW_INDEXING=$WEB_ALLOW_INDEXING
RUN pnpm --filter @maatusanthai/shared build && pnpm --filter @maatusanthai/web build

FROM node:24-slim
WORKDIR /srv/site
COPY --from=build /repo/apps/web/dist ./dist
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4321
USER node
EXPOSE 4321
CMD ["node", "dist/server/entry.mjs"]
