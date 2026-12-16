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

CMD ["node", "--input-type=module", "-e", "import fs from 'node:fs/promises'; import path from 'node:path'; const walk = async (d, b = d, o = []) => { for (const e of await fs.readdir(d, { withFileTypes: true })) { const a = path.join(d, e.name); if (e.isDirectory()) await walk(a, b, o); else if (e.isFile()) o.push({ path: path.relative(b, a).split(path.sep).join('/'), data: (await fs.readFile(a)).toString('base64') }); } return o; }; const meta = JSON.parse(await fs.readFile('remote.meta.json', 'utf8')); const files = await walk('dist'); const url = `${(process.env.REGISTRY_URL ?? 'http://dashboard').replace(/\\/+$/, '')}/api/artifacts/publish`; const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...meta, files }) }); if (!r.ok) { console.error(await r.text()); process.exit(1); } console.log('[publish] OK:', meta.name);"]
