FROM node:20-alpine AS base

WORKDIR /app

# Install dependencies first (cache layer)
COPY package.json package-lock.json* ./
RUN npm ci --only=production && npm cache clean --force

# ─── Build stage ─────────────────────────────────────────────────────────────
FROM base AS build
RUN npm ci
COPY . .

# ─── Production stage ─────────────────────────────────────────────────────────
FROM node:20-alpine AS production

# Non-root user
RUN addgroup -S appgroup && adduser -S appuser -G appgroup

WORKDIR /app

COPY --from=base --chown=appuser:appgroup /app/node_modules ./node_modules
COPY --chown=appuser:appgroup src ./src
COPY --chown=appuser:appgroup package.json ./

# Keys and certs mounted as volumes — not baked in
RUN mkdir -p keys certs

USER appuser

EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:3000/auth/health || exit 1

CMD ["node", "src/index.js"]
