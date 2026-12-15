import type { IncomingMessage, ServerResponse } from 'node:http';

export function handleRegistryRequest(req: IncomingMessage, res: ServerResponse): Promise<boolean>;
export function registryMiddleware(
  req: IncomingMessage,
  res: ServerResponse,
  next: (err?: unknown) => void,
): void;
