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

# Stage 2: Nginx phục vụ bundle + tự đăng ký vào Dashboard khi container khởi động
FROM nginx:1.27-alpine AS runner

ENV REGISTRY_URL="" \
    PUBLIC_URL="" \
    HEARTBEAT_INTERVAL=10

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY remote.meta.json /etc/mf/remote.meta.json
COPY docker/40-self-register.sh /docker-entrypoint.d/40-self-register.sh
RUN chmod +x /docker-entrypoint.d/40-self-register.sh
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
