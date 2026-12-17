# Stage 1: Build Go Core Lifecycle Manager
FROM golang:1.26-alpine AS builder

WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download

COPY . .
RUN CGO_ENABLED=0 go build -o /out/lifecycle-manager .

# Stage 2: Runtime with Go + Node.js so uploaded Go/Node apps can build & run
FROM golang:1.26-alpine AS runner

RUN apk add --no-cache nodejs npm wget

WORKDIR /app
ENV LIFECYCLE_ADDR=":4000" \
    LIFECYCLE_DATA_DIR="/srv/lifecycle-data" \
    LIFECYCLE_EXAMPLES_DIR="/app/examples" \
    LIFECYCLE_HOT_ARTIFACTS="5"

RUN mkdir -p /srv/lifecycle-data

COPY --from=builder /out/lifecycle-manager /usr/local/bin/lifecycle-manager

EXPOSE 4000

HEALTHCHECK --interval=15s --timeout=3s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:4000/api/stats || exit 1

CMD ["lifecycle-manager"]
