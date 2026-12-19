#!/usr/bin/env node
import { env } from './config/env.mjs';
import { createMcpServer } from './mcp/server.mjs';
import { startHttpTransport } from './mcp/transports/http.mjs';
import { startStdioTransport } from './mcp/transports/stdio.mjs';
import { logger } from './shared/logger/logger.mjs';

const useHttp = process.argv.includes('--http') || env.mcpTransport === 'http';

async function main() {
  if (useHttp) {
    await startHttpTransport(() => createMcpServer(), env.mcpHttpPort);
    return;
  }

  const server = createMcpServer();
  await startStdioTransport(server);
}

main().catch((err) => {
  logger.error('Failed to start MCP server', {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
