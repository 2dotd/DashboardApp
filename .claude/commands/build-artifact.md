---
description: Build, publish, and verify a DashboardApp Module Federation artifact end-to-end (SQLite3 + Astryx + Dagger).
argument-hint: <app_name> <feature description>
---

# Build & Publish Dashboard Artifact

Target request / arguments: `$ARGUMENTS`

Follow `.agents/skills/artifact-builder/SKILL.md` strictly through all 4 phases:

## Phase 1: Scaffold & Configuration
1. Read `.agents/skills/artifact-builder/SKILL.md` and inspect `artifact-example/`.
2. If creating a new artifact, copy `artifact-example/` (excluding `node_modules/` and `dist/`) to `<app_dir>/`.
3. Update `remote.meta.json`, `package.json`, and `rsbuild.config.ts`:
   - `remote.meta.json` `name` must match `^[A-Za-z_][A-Za-z0-9_]*$` (letters, digits, `_` only; no `-`, and **no** `remote_` prefix).
   - Set a unique `server.port` and `html.title` in `rsbuild.config.ts`.
   - Keep `src/index.tsx` as `import('./bootstrap');` only.
   - **Never** create a `scripts/` directory inside the child app.

## Phase 2: Implement SQLite3 Data Layer & Astryx UI
1. **`src/db/sqliteClient.ts`**:
   - Use `sql.js` (SQLite3 WASM) with `localStorage` persistence for all schemas (`CREATE TABLE`), seed data, filter/aggregation queries (`SELECT`, `COUNT`, `GROUP BY`, etc.), and CRUD operations.
   - Do not hardcode mock data arrays or fake JSON state in `App.tsx`.
2. **`src/App.tsx`**:
   - Build the UI using `@astryxdesign/core` components (`Card`, `Heading`, `VStack`, `HStack`, `Text`, `TextInput`, `NumberInput`, `Selector`, `Button`, `Badge`, `Banner`, `ProgressBar`, etc.).
   - Match exact Astryx prop types (e.g., `Stack` uses `justify="between"` / `align="end"` or `hAlign`/`vAlign`; `Card` does not accept `flex` or `minWidth`).

## Phase 3: Typecheck, Build & Publish
1. Run `dagger_build` MCP tool with `{ "appDir": "<app_dir>" }` (runs `npm run typecheck` + `npm run build` in Dagger and publishes to Dashboard).
   - Fallback if Dagger is not running: run `cd <app_dir> && npm install && npm run typecheck && npm run build`, then call `publish_remote` MCP tool (`{ "appDir": "<app_dir>" }`).
2. Verify registration and `online` status using `dashboard_status` or `list_remotes` MCP tool.

## Phase 4: Browser Verification
1. Open `http://localhost:3001/app/<app_name>` (using `chrome-devtools` MCP if available) and test core interactions.
2. Confirm zero runtime/console errors. If anything fails, fix it and re-run Phase 3 before finishing.
