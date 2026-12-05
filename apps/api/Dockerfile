# syntax=docker/dockerfile:1
# Production image for the API. Build from the REPO ROOT:
#   docker build -f apps/api/Dockerfile -t menusaas-api .
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci --no-audit --no-fund

FROM deps AS build
COPY . .
RUN npx prisma generate --schema apps/api/prisma/schema.prisma \
  && npm run build --workspace apps/api \
  && npm prune --omit=dev

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN addgroup -S app && adduser -S app -G app
COPY --from=build --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/apps/api/dist ./apps/api/dist
COPY --from=build --chown=app:app /app/apps/api/prisma ./apps/api/prisma
COPY --from=build --chown=app:app /app/apps/api/package.json ./apps/api/package.json
COPY --from=build --chown=app:app /app/package.json ./package.json
USER app
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${API_PORT:-3001}/api/v1/health/ready" || exit 1
# Run migrations separately (one-off task), not on every container start:
#   npx prisma migrate deploy --schema apps/api/prisma/schema.prisma
CMD ["node", "apps/api/dist/main.js"]
