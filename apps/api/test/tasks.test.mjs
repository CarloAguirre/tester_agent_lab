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
  return (path, options) => fetch(origin + path, options);
}

function json(method, body) {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

async function expectJson(response, status) {
  assert.equal(response.status, status);
  assert.match(response.headers.get('content-type') ?? '', /^application\/json/);
  return response.json();
}

async function create(request, title) {
  const task = await expectJson(await request('/api/tasks', json('POST', { title })), 201);
  assert.equal(typeof task.id, 'string');
  assert.ok(task.id.length > 0);
  assert.equal(task.completed, false);
  return task;
}

test('lists empty tasks, creates distinct tasks and returns persisted records', async t => {
  const request = await start(t);
  assert.deepEqual(await expectJson(await request('/api/tasks'), 200), []);
  const first = await create(request, '  Primera tarea  ');
  assert.equal(first.title, 'Primera tarea');
  const second = await create(request, 'x'.repeat(120));
  assert.equal(second.title, 'x'.repeat(120));
  assert.notEqual(first.id, second.id);
  assert.deepEqual(await expectJson(await request('/api/tasks'), 200), [first, second]);
});

test('rejects invalid creation bodies without adding tasks', async t => {
  const request = await start(t);
  for (const body of [{}, null, { title: '' }, { title: '   ' }, { title: 42 }, { title: 'x'.repeat(121) }]) {
    const error = await expectJson(await request('/api/tasks', json('POST', body)), 400);
    assert.equal(typeof error.error, 'string');
  }
  const malformed = await request('/api/tasks', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{'
  });
  await expectJson(malformed, 400);
  assert.deepEqual(await expectJson(await request('/api/tasks'), 200), []);
});

test('updates completion both ways and preserves the other task', async t => {
  const request = await start(t);
  const first = await create(request, 'Primera');
  const second = await create(request, 'Segunda');
  const path = '/api/tasks/' + first.id;
  const completed = { ...first, completed: true };
  assert.deepEqual(await expectJson(await request(path, json('PATCH', { completed: true })), 200), completed);
  assert.deepEqual(await expectJson(await request('/api/tasks'), 200), [completed, second]);
  assert.deepEqual(await expectJson(await request(path, json('PATCH', { completed: false })), 200), first);
  assert.deepEqual(await expectJson(await request('/api/tasks'), 200), [first, second]);
});

test('rejects invalid completion and unknown task IDs without altering records', async t => {
  const request = await start(t);
  const task = await create(request, 'Sin cambios');
  const path = '/api/tasks/' + task.id;
  for (const body of [{}, null, { completed: 'true' }, { completed: 1 }, { completed: null }]) {
    const error = await expectJson(await request(path, json('PATCH', body)), 400);
    assert.equal(typeof error.error, 'string');
  }
  await expectJson(await request(path, { method: 'PATCH', body: '{' }), 400);
  await expectJson(await request('/api/tasks/nonexistent', json('PATCH', { completed: true })), 404);
  assert.deepEqual(await expectJson(await request('/api/tasks'), 200), [task]);
});

test('health and unknown route behavior remain unchanged after task operations', async t => {
  const request = await start(t);
  await create(request, 'Health regression');
  assert.deepEqual(await expectJson(await request('/api/health'), 200), { status: 'ok' });
  await expectJson(await request('/missing'), 404);
});
