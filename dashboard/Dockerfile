# Stage 1: Build the Module Federation Host App
FROM node:22-alpine AS builder

WORKDIR /app

# Cache npm dùng chung giữa các app (BuildKit cache mount):
# - Không phải tải lại tarball mỗi lần build
# - id=npm-cache + sharing=shared => app-avm, app-cic, dashboard dùng chung 1 cache
COPY package.json package-lock.json* ./
RUN --mount=type=cache,id=npm-cache,target=/root/.npm,sharing=shared \
    npm ci --no-audit --no-fund

COPY . .
RUN npm run build

# Stage 2: Node server (static bundle + Registry API cho app con tự đăng ký)
FROM node:22-alpine AS runner

WORKDIR /app
ENV NODE_ENV=production \
    PORT=80 \
    REGISTRY_TTL_MS=30000 \
    REMOTES_DIR=/srv/remotes

# Nơi lưu bundle app con đã publish (được mount bằng docker volume)
RUN mkdir -p /srv/remotes

COPY --from=builder /app/dist ./dist
COPY server ./server

EXPOSE 80

HEALTHCHECK --interval=15s --timeout=3s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/api/remotes || exit 1

CMD ["node", "server/index.mjs"]
