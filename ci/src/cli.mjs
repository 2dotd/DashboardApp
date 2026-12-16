#!/usr/bin/env node
import { buildAndPublishWithDagger } from './build-artifact.mjs';

const appDir = process.argv[2] ?? 'agent-app';
const publish = !process.argv.includes('--no-publish');

buildAndPublishWithDagger({ appDir, publish })
  .then((res) => {
    console.log(JSON.stringify(res, null, 2));
  })
  .catch((err) => {
    console.error(`[dagger-ci] Failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
