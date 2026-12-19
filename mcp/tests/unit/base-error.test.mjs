import assert from 'node:assert/strict';
import test from 'node:test';
import { httpClient } from '../../src/infrastructure/http/client.mjs';
import { ToolResult, withToolHandler } from '../../src/mcp/mappers/mcp-response.mapper.mjs';
import { BaseError, HttpError, toBaseError } from '../../src/shared/errors/base-error.mjs';

test('ToolResult.success serializes payload with isError: false', () => {
  const res = ToolResult.success({ ok: true, count: 2 });
  assert.equal(res.isError, false);
  assert.deepEqual(JSON.parse(res.content[0].text), { ok: true, count: 2 });
});

test('ToolResult.error serializes BaseError and HttpError cleanly', () => {
  const err = new HttpError('Artifact not found', {
    statusCode: 404,
    details: { name: 'remote_missing' },
  });
  const res = ToolResult.error(err, 'Thao tác thất bại');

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

test('withToolHandler wraps return values in ToolResult.success and catches thrown errors', async () => {
  const okHandler = withToolHandler(async ({ id }) => ({ id, status: 'ok' }));
  const okRes = await okHandler({ id: 1 });
  assert.equal(okRes.isError, false);
  assert.deepEqual(JSON.parse(okRes.content[0].text), { id: 1, status: 'ok' });

  const failHandler = withToolHandler(async () => {
    throw new HttpError('Service unavailable', { statusCode: 503 });
  }, 'Dagger build thất bại');
  const failRes = await failHandler({});
  assert.equal(failRes.isError, true);
  const parsed = JSON.parse(failRes.content[0].text);
  assert.equal(parsed.error.statusCode, 503);
  assert.equal(parsed.error.message, 'Dagger build thất bại: Service unavailable');
});

test('httpClient.create normalizes baseUrl', () => {
  const clientA = httpClient.create({ baseUrl: 'http://localhost:4000///' });
  const clientB = httpClient.create({ baseUrl: 'http://127.0.0.1:3001/' });

  assert.equal(clientA.baseUrl, 'http://localhost:4000');
  assert.equal(clientB.baseUrl, 'http://127.0.0.1:3001');
});
