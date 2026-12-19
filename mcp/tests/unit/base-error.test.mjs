import assert from 'node:assert/strict';
import test from 'node:test';
import { httpClient } from '../../src/infrastructure/http/client.mjs';
import { BaseError, HttpError, toBaseError } from '../../src/shared/errors/base-error.mjs';
import { errorResult } from '../../src/shared/utils/mcp-response.mjs';

test('errorResult serializes BaseError and HttpError cleanly', () => {
  const err = new HttpError('Artifact not found', {
    statusCode: 404,
    details: { name: 'remote_missing' },
  });
  const res = errorResult(err, 'Thao tác thất bại');

  assert.equal(res.isError, true);
  const parsed = JSON.parse(res.content[0].text);
  assert.equal(parsed.ok, false);
  assert.equal(parsed.error.code, 'HTTP_ERROR');
  assert.equal(parsed.error.statusCode, 404);
  assert.equal(parsed.error.message, 'Thao tác thất bại: Artifact not found');
  assert.deepEqual(parsed.error.details, { name: 'remote_missing' });
});

test('toBaseError wraps plain Error into BaseError', () => {
  const wrapped = toBaseError(new Error('boom'));
  assert.ok(wrapped instanceof BaseError);
  assert.equal(wrapped.code, 'INTERNAL_ERROR');
  assert.equal(wrapped.statusCode, 500);
  assert.equal(wrapped.message, 'boom');
});

test('httpClient.create normalizes baseUrl', () => {
  const clientA = httpClient.create({ baseUrl: 'http://localhost:4000///' });
  const clientB = httpClient.create({ baseUrl: 'http://127.0.0.1:3001/' });

  assert.equal(clientA.baseUrl, 'http://localhost:4000');
  assert.equal(clientB.baseUrl, 'http://127.0.0.1:3001');
});
