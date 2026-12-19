import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerCapabilities } from './registry.mjs';

export function createMcpServer(deps = {}) {
  const server = new McpServer({
    name: 'dashboard-app-mcp',
    version: '1.0.0',
  });

  registerCapabilities(server, deps);
  return server;
}
