import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../dist/app.js';

test('base API responds to health check and rejects unknown routes', async t => {
  const server = createApp();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const health = await fetch(origin + '/api/health');
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok' });
  const missing = await fetch(origin + '/missing');
  assert.equal(missing.status, 404);
});
