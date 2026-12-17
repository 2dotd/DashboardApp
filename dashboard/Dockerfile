# Stage 1: Build Frontend (Rsbuild + Astryx)
FROM node:22-alpine AS fe-builder

WORKDIR /app

COPY package.json package-lock.json* ./
RUN --mount=type=cache,id=npm-cache,target=/root/.npm,sharing=shared \
    npm ci --no-audit --no-fund

COPY . .
RUN npm run build

# Stage 2: Build Rust Core (Axum + SQLite3 bundled)
FROM rust:1.85-alpine AS core-builder

RUN apk add --no-cache musl-dev
WORKDIR /app/core

COPY core/Cargo.toml core/Cargo.lock* ./
COPY core/src ./src
RUN --mount=type=cache,id=cargo-registry,target=/usr/local/cargo/registry,sharing=shared \
    --mount=type=cache,id=cargo-target,target=/app/core/target,sharing=shared \
    cargo build --release && cp target/release/dashboard-core /tmp/dashboard-core

# Stage 3: Minimal runtime (Rust binary + static dist/)
FROM alpine:3.21 AS runner

WORKDIR /app
ENV PORT=80 \
    DIST_DIR=/app/dist \
    REMOTES_DIR=/srv/remotes \
    REGISTRY_TTL_MS=30000

RUN apk add --no-cache libgcc wget

COPY --from=fe-builder /app/dist ./dist
COPY --from=core-builder /tmp/dashboard-core ./dashboard-core

EXPOSE 80

HEALTHCHECK --interval=15s --timeout=3s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/api/artifacts || exit 1

CMD ["/app/dashboard-core"]
