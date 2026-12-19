import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../../config/env.mjs';

export function resolveWorkspaceDir(targetDir) {
  return path.isAbsolute(targetDir)
    ? targetDir
    : path.resolve(env.workspaceRoot, targetDir);
}

export async function collectFiles(dir, base = dir, out = []) {
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await collectFiles(abs, base, out);
    } else if (entry.isFile()) {
      out.push({
        abs,
        path: path.relative(base, abs).split(path.sep).join('/'),
      });
    }
  }
  return out;
}
