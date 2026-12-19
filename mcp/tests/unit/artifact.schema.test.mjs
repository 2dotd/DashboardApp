import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import {
  REMOTE_NAME_REGEX,
  registerRemoteSchema,
} from '../../src/modules/artifact/artifact.schema.mjs';

test('REMOTE_NAME_REGEX accepts valid Module Federation names and rejects hyphens', () => {
  assert.equal(REMOTE_NAME_REGEX.test('remote_job_list'), true);
  assert.equal(REMOTE_NAME_REGEX.test('_private_app_1'), true);
  assert.equal(REMOTE_NAME_REGEX.test('remote-job-list'), false);
  assert.equal(REMOTE_NAME_REGEX.test('123app'), false);
});

test('registerRemoteSchema validates required fields and applies defaults', () => {
  const schema = z.object(registerRemoteSchema);
  const parsed = schema.parse({
    name: 'remote_demo',
    entry: 'http://localhost:3004/mf-manifest.json',
  });

  assert.equal(parsed.exposedModule, './App');
  assert.equal(parsed.version, '1.0.0');
  assert.equal(parsed.icon, '🧩');
  assert.deepEqual(parsed.tags, []);
});
