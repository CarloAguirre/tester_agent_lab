import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../dist/app.js';

async function startApp(t) {
  const server = createApp();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

test('GET /api/status reports the lab as ready', async t => {
  const origin = await startApp(t);
  const status = await fetch(origin + '/api/status');
  assert.equal(status.status, 200);
  assert.match(status.headers.get('content-type'), /^application\/json\b/);
  assert.deepEqual(await status.json(), { service: 'agent-lab', status: 'ready' });
});

test('unknown routes keep the JSON 404 response', async t => {
  const origin = await startApp(t);
  const missing = await fetch(origin + '/missing');
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { error: 'Not found' });
});
