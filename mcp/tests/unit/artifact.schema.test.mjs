import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import {
  ARTIFACT_NAME_REGEX,
  registerArtifactSchema,
} from '../../src/modules/artifact/artifact.schema.mjs';

test('ARTIFACT_NAME_REGEX accepts valid Module Federation names and rejects hyphens', () => {
  assert.equal(ARTIFACT_NAME_REGEX.test('remote_job_list'), true);
  assert.equal(ARTIFACT_NAME_REGEX.test('_private_app_1'), true);
  assert.equal(ARTIFACT_NAME_REGEX.test('remote-job-list'), false);
  assert.equal(ARTIFACT_NAME_REGEX.test('123app'), false);
});

test('registerArtifactSchema validates required fields and applies defaults', () => {
  const schema = z.object(registerArtifactSchema);
  const parsed = schema.parse({
    name: 'remote_demo',
    entry: 'http://localhost:3004/mf-manifest.json',
  });

  assert.equal(parsed.exposedModule, './App');
  assert.equal(parsed.version, '1.0.0');
  assert.equal(parsed.icon, '🧩');
  assert.deepEqual(parsed.tags, []);
});
