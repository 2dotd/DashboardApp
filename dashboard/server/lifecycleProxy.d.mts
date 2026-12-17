import type { IncomingMessage, ServerResponse } from 'node:http';

export function handleLifecycleProxy(req: IncomingMessage, res: ServerResponse): Promise<boolean>;
export function lifecycleProxyMiddleware(req: IncomingMessage, res: ServerResponse, next: () => void): void;
