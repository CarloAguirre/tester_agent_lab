import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../dist/app.js';

test('repeated status requests stay stable and leave health and 404 intact', async t => {
  const server = createApp();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const status = await fetch(origin + '/api/status');
    assert.equal(status.status, 200, `status request ${attempt}`);
    assert.deepEqual(await status.json(), { service: 'agent-lab', status: 'ready' }, `status body ${attempt}`);
  }

  const health = await fetch(origin + '/api/health');
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok' });

  const missing = await fetch(origin + '/missing');
  await missing.body?.cancel();
  assert.equal(missing.status, 404);
});
