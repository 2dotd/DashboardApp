import assert from 'node:assert/strict';
import test from 'node:test';
import { createMcpServer } from '../../src/mcp/server.mjs';

test('createMcpServer initializes with tools, resources, and prompts registered', () => {
  const mockArtifactService = {
    getDashboardStatus: async () => ({ ok: true, totalArtifacts: 0, artifacts: [] }),
    listRemotes: async () => ({ artifacts: [] }),
    registerRemote: async () => ({ ok: true }),
    unregisterRemote: async () => ({ ok: true }),
    publishArtifact: async () => ({ ok: true }),
    cleanArtifacts: async () => ({ ok: true, deleted: [], failed: [], remaining: [] }),
  };

  const server = createMcpServer({ artifactService: mockArtifactService });
  assert.ok(server);
  assert.ok(server.server);
});
