#!/usr/bin/env node
import path from 'node:path';
import { artifactService } from '../modules/artifact/artifact.service.mjs';

const appDir = path.resolve(process.argv[2] ?? '.');

artifactService
  .publishArtifact({ appDir })
  .then((res) => {
    console.log(`[publish] OK: ${res.entry ?? 'published'} (${res.files ?? 0} files)`);
  })
  .catch((err) => {
    console.error(`[publish] Failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
