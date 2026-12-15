import type { IncomingMessage, ServerResponse } from 'node:http';

export const REMOTES_DIR: string;
export const CORS_HEADERS: Record<string, string>;
export const isRemoteName: (name: unknown) => boolean;
export const entryPathFor: (name: string) => string;
export function ensureStore(): Promise<void>;
export function saveBundle(
  name: string,
  files: Array<{ path: string; data: string }>,
  meta: Record<string, unknown>,
): Promise<string>;
export function removeBundle(name: string): Promise<boolean>;
export function listBundles(): Promise<
  Array<{
    name: string;
    dir: string;
    meta: Record<string, unknown>;
    updatedAt: number;
  }>
>;
export function servePublished(req: IncomingMessage, res: ServerResponse): Promise<boolean>;
export function remotesStaticMiddleware(
  req: IncomingMessage,
  res: ServerResponse,
  next: (err?: unknown) => void,
): void;
