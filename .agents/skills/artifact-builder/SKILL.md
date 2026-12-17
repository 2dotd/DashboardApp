---
name: artifact-builder
description: >-
  Use this skill whenever the user asks to create/scaffold a new Module Federation
  artifact app (from artifact-example), or whenever modifying any artifact app in
  DashboardApp. Automatically builds (via Dagger or local build) and publishes the
  updated artifact to Dashboard immediately after every code change.
---

# Artifact Builder & Auto-Publisher

Skill for creating and updating **artifact apps (Module Federation Remotes)** in `DashboardApp`, based on the standard template [artifact-example](file:///Users/votiendat/WorkSpace/DashboardApp/artifact-example), and **automatically building + publishing to Dashboard immediately after every code change**.

---

## Mandatory Rule: Build & Publish Immediately After Every Edit

Whenever you create or modify any file in an artifact app (`artifact-example/` or a new app):

1. **Prefer building & publishing via Dagger (`dagger_build`)**:
   - If `dagger-engine` is running (`tcp://localhost:1234`), call MCP **`dagger_build`** with `{ "appDir": "<appDir>" }` (shares the `dashboard-npm-cache` volume, skips re-downloading dependencies, and automatically publishes to Dashboard).
2. **Or build locally + publish**:
   ```bash
   cd <appDir> && npm run typecheck && npm run build
   ```
   Then call MCP **`publish_remote`** with `{ "appDir": "<appDir>" }` (or run `node ../mcp/src/cli/publish.mjs .`).
3. **NEVER create a `scripts/` directory** (`publish.mjs` or `selfRegisterPlugin.mjs`) inside a child app — all build/publish logic is centralized in `ci/` and `mcp/`.
4. **Verify**:
   - Call MCP `list_remotes` or `dashboard_status` to confirm the updated artifact is online on Dashboard (`http://localhost:3001`).

> Never finish an artifact editing task without building and publishing to Dashboard!

---

## Creating a New Artifact (from `artifact-example/`)

### Step 1: Copy the Template from `artifact-example/`

Copy `artifact-example/` (excluding `node_modules/` and `dist/`) to `<new-app>/`.

Minimal standard structure of an artifact:

```text
<new-app>/
├── package.json
├── tsconfig.json
├── rsbuild.config.ts
├── module-federation.config.ts
├── remote.meta.json
└── src/
    ├── index.tsx           # Async boundary: import('./bootstrap')
    ├── bootstrap.tsx       # Standalone mount for independent dev/preview
    ├── App.tsx             # Main component exposed via "./App", using @astryxdesign/core
    ├── astryx-themes.ts
    ├── types/
    │   └── assets.d.ts
    └── db/                 # MANDATORY: All data handled via SQLite3 (sql.js)
        └── sqliteClient.ts # sql.js WASM initialization + SQL queries/CRUD helpers
```

### Step 2: Update `remote.meta.json` & `package.json`

- `remote.meta.json`:
  ```json
  {
    "name": "<app_name>",
    "label": "<Display Name>",
    "exposedModule": "./App",
    "description": "<Short description shown on the Dashboard card>",
    "version": "1.0.0",
    "owner": "<Team>",
    "icon": "🧩",
    "color": "#2563eb",
    "tags": ["artifact", "sqlite"]
  }
  ```
- `name` must match the regex `^[A-Za-z_][A-Za-z0-9_]*$` (letters, digits, and `_` only; do **not** use `-`, and do **not** add a `remote_` prefix).
- `src/index.tsx` **must** contain only `import('./bootstrap');` to avoid Module Federation `#RUNTIME-006` (`Invalid loadShareSync`) errors.

### Step 3: Mandatory SQLite3 (`sql.js`) Data Layer

- **Do not** hardcode mock/static data directly in `App.tsx` or manage fake state with arrays/JSON.
- All table schemas (`CREATE TABLE`), initial seed data, filter/aggregation queries (`SELECT`, `COUNT`, `GROUP BY`, etc.), and CRUD operations (`INSERT`, `UPDATE`, `DELETE`) must be executed through SQLite3 in `src/db/sqliteClient.ts`.
- `rsbuild.config.ts` is already configured with the `/\.(wasm|db)$/` rule to bundle `.wasm` and `.db` files into `dist/`.

### Step 4: UI Using `@astryxdesign/core`

- Build all UI elements (layout, cards, buttons, tables, banners, badges, selectors, etc.) using `@astryxdesign/core`.

### Step 5: Build & Publish

- Call MCP `dagger_build` (`{ "appDir": "<new-app>" }`), or run `npm install && npm run typecheck && npm run build` followed by MCP `publish_remote`.
