#!/usr/bin/env node
import path from 'node:path';
import { publishArtifact } from '../services/publish-artifact.mjs';

const appDir = path.resolve(process.argv[2] ?? '.');
const dashboardUrl = process.env.REGISTRY_URL ?? process.env.DASHBOARD_URL;

publishArtifact({ appDir, dashboardUrl })
  .then((res) => {
    console.log(`[publish] OK: ${res.entry ?? 'published'} (${res.files ?? 0} files)`);
  })
  .catch((err) => {
    console.error(`[publish] Failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
