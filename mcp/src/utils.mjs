import fs from 'node:fs/promises';
import path from 'node:path';

export const REMOTE_NAME_REGEX = /^[A-Za-z_][A-Za-z0-9_]*$/;

export const textResult = (obj) => ({
  content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) }],
});

export const errorResult = (msg) => ({
  isError: true,
  content: [{ type: 'text', text: msg }],
});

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
