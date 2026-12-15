# Stage 1: Build the Module Federation Remote App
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

# Stage 2: Push bundle (dist/) sang Dashboard rồi thoát, không cần mở port riêng
FROM node:22-alpine AS publisher

WORKDIR /app
ENV REGISTRY_URL="http://dashboard"

COPY --from=builder /app/dist ./dist
COPY remote.meta.json ./remote.meta.json
COPY scripts/publish.mjs ./scripts/publish.mjs

CMD ["node", "scripts/publish.mjs"]
