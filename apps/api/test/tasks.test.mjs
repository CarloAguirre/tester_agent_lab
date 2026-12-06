import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../dist/app.js';

async function start(t) {
  const server = createApp();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  }));
  const origin = 'http://127.0.0.1:' + server.address().port;
  return (path, method = 'GET', body) => fetch(origin + path, {
    method,
    ...(body === undefined ? {} : {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
}

async function create(request, title) {
  const response = await request('/api/tasks', 'POST', { title });
  assert.equal(response.status, 201);
  const task = await response.json();
  assert.equal(typeof task.id, 'string');
  assert.ok(task.id.length > 0);
  assert.equal(task.title, title.trim());
  assert.equal(task.completed, false);
  return task;
}

test('lists an empty collection and persists created tasks with unique IDs', async t => {
  const request = await start(t);
  const empty = await request('/api/tasks');
  assert.equal(empty.status, 200);
  assert.deepEqual(await empty.json(), []);
  const first = await create(request, '  First task  ');
  const second = await create(request, 'First task');
  assert.notEqual(first.id, second.id);
  const listed = await request('/api/tasks');
  assert.equal(listed.status, 200);
  assert.deepEqual(await listed.json(), [first, second]);
});

test('updates completion in both directions and preserves the task identity', async t => {
  const request = await start(t);
  const task = await create(request, 'Complete me');
  for (const completed of [true, false]) {
    const response = await request('/api/tasks/' + task.id, 'PATCH', { completed });
    assert.equal(response.status, 200);
    const expected = { ...task, completed };
    assert.deepEqual(await response.json(), expected);
    const listed = await request('/api/tasks');
    assert.equal(listed.status, 200);
    assert.deepEqual(await listed.json(), [expected]);
  }
});

test('rejects invalid titles and completion values without changing stored tasks', async t => {
  const request = await start(t);
  const task = await create(request, 'Keep me');
  for (const body of [{}, null, { title: '' }, { title: '   ' }, { title: 42 }, { title: 'x'.repeat(121) }]) {
    const response = await request('/api/tasks', 'POST', body);
    assert.equal(response.status, 400);
    await response.json();
  }
  for (const body of [{}, null, { completed: 'true' }, { completed: 1 }, { completed: null }]) {
    const response = await request('/api/tasks/' + task.id, 'PATCH', body);
    assert.equal(response.status, 400);
    await response.json();
  }
  const listed = await request('/api/tasks');
  assert.equal(listed.status, 200);
  assert.deepEqual(await listed.json(), [task]);
});

test('returns 404 for an unknown task and preserves the health endpoint', async t => {
  const request = await start(t);
  const task = await create(request, 'Existing task');
  const missing = await request('/api/tasks/missing-id', 'PATCH', { completed: true });
  assert.equal(missing.status, 404);
  await missing.json();
  const listed = await request('/api/tasks');
  assert.equal(listed.status, 200);
  assert.deepEqual(await listed.json(), [task]);
  const health = await request('/api/health');
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok' });
});
