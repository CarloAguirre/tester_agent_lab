import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../dist/app.js';

// Servidor real en un puerto efímero. El detalle aritmético se prueba en calculation-engine.test.mjs.
// 400: petición inválida. 413: cuerpo excesivo. 422: petición válida sin resultado.

let server;
let origin;

before(async () => {
  server = createApp();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise(resolve => server.close(resolve)));

async function post(body) {
  const response = await fetch(`${origin}/api/calculate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
  const text = await response.text();
  return {
    status: response.status,
    contentType: response.headers.get('content-type'),
    body: JSON.parse(text),
  };
}

const contentType = 'application/json; charset=utf-8';

const successes = [
  ['una operación básica', { operation: 'evaluate', tokens: [2, '+', 3, '*', 4] },
    { kind: 'basica', expression: '2 + 3 × 4', value: 14 }],
  ['una vista previa', { operation: 'preview', tokens: [0.1, '+', 0.2, '*'] },
    { kind: 'basica', expression: '0,1 + 0,2 ×', value: 0.3 }],
  ['agregar IVA', { operation: 'add-vat', tokens: [1000000] },
    { kind: 'iva', expression: '$ 1.000.000 + IVA 19%', value: 1190000,
      breakdown: { direction: 'add', net: 1000000, vat: 190000, total: 1190000 } }],
  ['quitar IVA', { operation: 'remove-vat', tokens: [1190000] },
    { kind: 'iva', expression: '$ 1.190.000 − IVA 19%', value: 1000000,
      breakdown: { direction: 'remove', net: 1000000, vat: 190000, total: 1190000 } }],
  ['un descuento', { operation: 'discount', tokens: [850000], percent: 15 },
    { kind: 'dto', expression: '850.000 − 15%', value: 722500,
      breakdown: { base: 850000, percent: 15, discount: 127500, total: 722500 } }],
];

for (const [name, request, result] of successes) {
  test(`POST /api/calculate responde 200 a ${name}`, async () => {
    assert.deepEqual(await post(JSON.stringify(request)), {
      status: 200,
      contentType,
      body: { ok: true, result },
    });
  });
}

const failures = [
  ['JSON ilegible', '{"operation":', 400, { code: 'MALFORMED_REQUEST' }],
  ['cuerpo vacío', '', 400, { code: 'MALFORMED_REQUEST' }],
  ['cuerpo null', 'null', 400, { code: 'MALFORMED_REQUEST' }],
  ['tasa de IVA enviada por el cliente', '{"operation":"add-vat","tokens":[1000],"rate":0.1}', 400, { code: 'MALFORMED_REQUEST' }],
  ['token desconocido', '{"operation":"evaluate","tokens":[2,"^",3]}', 400, { code: 'UNKNOWN_TOKEN' }],
  ['número que desborda', '{"operation":"evaluate","tokens":[1e999]}', 400, { code: 'INVALID_NUMBER' }],
  ['número de 16 dígitos', '{"operation":"evaluate","tokens":[1000000000000000,"+",1]}', 400, { code: 'TOO_MANY_DIGITS' }],
  ['operación incompleta', '{"operation":"evaluate","tokens":[5,"*"]}', 400, { code: 'INCOMPLETE_SEQUENCE', operator: '*' }],
  ['números seguidos', '{"operation":"evaluate","tokens":[5,3]}', 400, { code: 'INVALID_SEQUENCE' }],
  ['división por cero', '{"operation":"evaluate","tokens":[5,"/",0]}', 422, { code: 'DIVISION_BY_ZERO' }],
  ['IVA de un monto cero', '{"operation":"add-vat","tokens":[0]}', 422, { code: 'ZERO_AMOUNT' }],
  ['resultado fuera de límites', '{"operation":"evaluate","tokens":[999999999999999,"*",999999999999999]}', 422, { code: 'RESULT_OUT_OF_RANGE' }],
];

for (const [name, body, status, error] of failures) {
  test(`POST /api/calculate responde ${status} a ${name}`, async () => {
    assert.deepEqual(await post(body), { status, contentType, body: { ok: false, error } });
  });
}

test('POST /api/calculate rechaza con 413 un cuerpo excesivo y sigue atendiendo', async () => {
  // Más de 1 MB de una suma bien formada: solo el tamaño justifica el rechazo.
  const tokens = [1];
  for (let i = 0; i < 200_000; i += 1) tokens.push('+', 1);

  assert.deepEqual(await post(JSON.stringify({ operation: 'evaluate', tokens })), {
    status: 413,
    contentType,
    body: { ok: false, error: { code: 'MALFORMED_REQUEST' } },
  });

  const next = await post('{"operation":"evaluate","tokens":[2,"+",2]}');
  assert.equal(next.status, 200);
  assert.equal(next.body.result.value, 4);
});

test('las peticiones simultáneas reciben cada una su propio resultado', async () => {
  const responses = await Promise.all(
    [1, 2, 3, 4, 5].map(n => post(JSON.stringify({ operation: 'evaluate', tokens: [n, '*', 10] }))),
  );
  assert.deepEqual(responses.map(response => response.body.result?.value), [10, 20, 30, 40, 50]);
});

test('GET /api/health y el 404 conservan su respuesta', async () => {
  const health = await fetch(`${origin}/api/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok' });

  for (const [method, path] of [['GET', '/missing'], ['POST', '/missing'], ['GET', '/api/calculate']]) {
    const missing = await fetch(origin + path, { method });
    assert.equal(missing.status, 404, `${method} ${path}`);
    assert.deepEqual(await missing.json(), { error: 'Not found' });
  }
});
