import assert from 'node:assert/strict';
import test from 'node:test';
import { env } from '../../src/config/env.mjs';
import { createArtifactService } from '../../src/modules/artifact/artifact.service.mjs';

test('getDashboardStatus aggregates artifact count and uses configured dashboardUrl', async () => {
  const mockRepo = {
    listArtifacts: async () => ({
      artifacts: [{ name: 'remote_a' }, { name: 'remote_b' }],
    }),
  };

  const service = createArtifactService(mockRepo);
  const status = await service.getDashboardStatus();

  assert.equal(status.ok, true);
  assert.equal(status.dashboardUrl, env.dashboardUrl);
  assert.equal(status.totalArtifacts, 2);
  assert.equal(status.artifacts.length, 2);
});

test('cleanArtifacts deletes all except kept artifacts', async () => {
  const deletedNames = [];
  let current = [{ name: 'remote_a' }, { name: 'remote_b' }, { name: 'remote_c' }];

  const mockRepo = {
    listArtifacts: async () => ({ artifacts: current }),
    deleteArtifact: async (name) => {
      deletedNames.push(name);
      current = current.filter((item) => item.name !== name);
      return { ok: true };
    },
  };

  const service = createArtifactService(mockRepo);
  const res = await service.cleanArtifacts({ keep: ['remote_b'] });

  assert.equal(res.ok, true);
  assert.deepEqual(deletedNames, ['remote_a', 'remote_c']);
  assert.deepEqual(res.remaining, ['remote_b']);
});
