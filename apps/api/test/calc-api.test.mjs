import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { connect } from 'node:net';
import { parseCalculationResponse } from '@test-app/contracts';
import { createApp } from '../dist/app.js';

async function startApi(t) {
  const server = createApp();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const origin = 'http://127.0.0.1:' + server.address().port;

  const request = async (path, init) => {
    const response = await fetch(origin + path, { signal: AbortSignal.timeout(5000), ...init });
    assert.match(response.headers.get('content-type') ?? '', /^application\/json/);
    return { status: response.status, headers: response.headers, body: await response.json() };
  };
  const post = (body, init) =>
    request('/api/calculations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      ...init,
    });
  const calculate = (operacion, tokens) => post(JSON.stringify({ operacion, tokens }));
  const assertStillCalculates = async () => {
    const { status, body } = await calculate('evaluar', [2, '+', 3, '*', 4]);
    assert.equal(status, 200);
    assert.deepEqual(body, {
      ok: true,
      result: { tipo: 'basica', resultado: 14, desglose: null },
    });
  };
  return { origin, request, post, calculate, assertStillCalculates };
}

const entradaInvalida = { ok: false, error: { code: 'entrada_invalida' } };

const oversizedBody = () =>
  JSON.stringify({ operacion: 'evaluar', tokens: [1, ...Array(25000).fill(['+', 1]).flat()] });

test('POST /api/calculations returns each kind of result', async (t) => {
  const { calculate } = await startApi(t);
  const cases = [
    ['evaluar', [15, '%', '*', 80000], { tipo: 'basica', resultado: 12000, desglose: null }],
    ['evaluar', [850000, '-', 15, '%'], {
      tipo: 'dto',
      resultado: 722500,
      desglose: { base: 850000, porcentaje: 15, descuento: 127500, total: 722500 },
    }],
    ['agregar_iva', [1000000], {
      tipo: 'iva',
      resultado: 1190000,
      desglose: { neto: 1000000, iva: 190000, total: 1190000 },
    }],
    ['quitar_iva', [1190000], {
      tipo: 'iva',
      resultado: 1000000,
      desglose: { neto: 1000000, iva: 190000, total: 1190000 },
    }],
  ];
  for (const [operacion, tokens, result] of cases) {
    const { status, body } = await calculate(operacion, tokens);
    assert.equal(status, 200);
    assert.deepEqual(body, { ok: true, result });
    assert.deepEqual(parseCalculationResponse(body), { ok: true, result });
  }
});

test('translates calculation errors to 422 and keeps responding', async (t) => {
  const { calculate, assertStillCalculates } = await startApi(t);
  for (const [operacion, tokens, code] of [
    ['evaluar', [5, '/', 0], 'division_por_cero'],
    ['agregar_iva', [0], 'monto_cero'],
    ['evaluar', [2, '*'], 'entrada_invalida'],
    ['evaluar', [1234567890123456, '+', 1], 'limite_excedido'],
  ]) {
    const { status, body } = await calculate(operacion, tokens);
    assert.equal(status, 422, code);
    assert.deepEqual(body, { ok: false, error: { code } });
    await assertStillCalculates();
  }
});

test('rejects invalid JSON and malformed requests with 400 and keeps responding', async (t) => {
  const { post, assertStillCalculates } = await startApi(t);
  for (const body of [
    '',
    '{"operacion":',
    'null',
    '[]',
    '{"operacion":"evaluar"}',
    '{"tokens":[1]}',
    '{"operacion":"raiz","tokens":[1]}',
    '{"operacion":"evaluar","tokens":"2+3"}',
    '{"operacion":"evaluar","tokens":[2,"^",3]}',
    '{"operacion":"evaluar","tokens":["2","+",3]}',
    '{"operacion":"evaluar","tokens":[2,"+",null]}',
  ]) {
    const response = await post(body);
    assert.equal(response.status, 400, body);
    assert.deepEqual(response.body, entradaInvalida, body);
  }
  await assertStillCalculates();
});

test('rejects an oversized body with 413 and keeps responding', async (t) => {
  const { post, assertStillCalculates } = await startApi(t);

  const declared = await post(oversizedBody());
  assert.equal(declared.status, 413);
  assert.deepEqual(declared.body, entradaInvalida);
  await assertStillCalculates();

  const chunked = await post(new Blob([oversizedBody()]).stream(), { duplex: 'half' });
  assert.equal(chunked.status, 413);
  assert.deepEqual(chunked.body, entradaInvalida);
  await assertStillCalculates();
});

test('keeps responding after a client disconnects halfway through the body', async (t) => {
  const { origin, assertStillCalculates } = await startApi(t);
  const { hostname, port } = new URL(origin);
  const socket = connect(Number(port), hostname);
  socket.write(
    'POST /api/calculations HTTP/1.1\r\nHost: localhost\r\n' +
      'Content-Length: 100\r\nExpect: 100-continue\r\n\r\n',
  );
  const [reply] = await once(socket, 'data');
  assert.match(reply.toString(), /^HTTP\/1\.1 100 /);
  socket.destroy();
  await once(socket, 'close');
  await assertStillCalculates();
});

test('rejects other methods with 405 and keeps responding', async (t) => {
  const { request, assertStillCalculates } = await startApi(t);
  for (const method of ['GET', 'PUT', 'DELETE']) {
    const response = await request('/api/calculations', { method });
    assert.equal(response.status, 405, method);
    assert.equal(response.headers.get('allow'), 'POST');
    assert.deepEqual(response.body, { error: 'Method not allowed' });
  }
  await assertStillCalculates();
});

test('keeps health and unknown routes working after a rejected calculation', async (t) => {
  const { request, post } = await startApi(t);
  assert.equal((await post('{')).status, 400);

  const health = await request('/api/health');
  assert.equal(health.status, 200);
  assert.deepEqual(health.body, { status: 'ok' });

  const missing = await request('/api/calculations/otra', { method: 'POST', body: '{}' });
  assert.equal(missing.status, 404);
  assert.deepEqual(missing.body, { error: 'Not found' });
});
