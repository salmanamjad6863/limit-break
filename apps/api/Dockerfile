# LIMITBREAK API — production image. Build from the repo root:
#   docker build -f apps/api/Dockerfile -t limitbreak-api .
# Runs migrations separately (pnpm db:migrate:deploy in CI / a release step), never on boot.

FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN corepack enable
COPY . .
# only the API and the workspace packages it uses (no Expo / React Native)
RUN pnpm install --frozen-lockfile --filter "@lb/api..." \
 && pnpm --filter @lb/db generate \
 && pnpm --filter @lb/api build \
 && pnpm install --frozen-lockfile --prod --filter "@lb/api..." --config.confirmModulesPurge=false

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production PORT=8787
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/apps/api/dist ./apps/api/dist
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/api/dist/server.js"]
