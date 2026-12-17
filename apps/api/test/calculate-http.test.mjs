import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { connect } from 'node:net';
import { parseCalculationResponse } from '@test-app/contracts';
import { createApp } from '../dist/app.js';

const typed = valor => ({ tipo: 'numero', origen: 'ingresado', valor });
const reused = valor => ({ tipo: 'numero', origen: 'resultado', valor });
const op = operador => ({ tipo: 'operador', operador });
const percent = { tipo: 'porcentaje' };

const INVALID_REQUEST = { ok: false, error: { codigo: 'peticion_invalida' } };

async function startApp(t) {
  const server = createApp();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  return 'http://127.0.0.1:' + server.address().port;
}

const postRaw = (origin, body) =>
  fetch(origin + '/api/calculate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
const post = (origin, comando, tokens) => postRaw(origin, JSON.stringify({ comando, tokens }));

async function assertJson(response, status, body, label) {
  assert.equal(response.status, status, label);
  assert.match(response.headers.get('content-type') ?? '', /^application\/json/, label);
  assert.deepEqual(await response.json(), body, label);
}

const VAT_RESPONSE = {
  ok: true,
  resultado: {
    tipo: 'iva',
    valor: '1190000',
    expresion: '$ 1.000.000 + IVA 19%',
    desglose: { operacion: 'agregar', neto: '1000000', iva: '190000', total: '1190000' },
  },
};

test('POST /api/calculate: answers each kind of result in a body the web contract accepts', async t => {
  const origin = await startApp(t);
  const cases = [
    ['evaluar', [typed('1000000'), op('/'), typed('3')], {
      ok: true,
      resultado: { tipo: 'basica', valor: '333333.33333333', expresion: '1.000.000 ÷ 3' },
    }],
    ['evaluar', [typed('850000'), op('-'), typed('15'), percent], {
      ok: true,
      resultado: {
        tipo: 'dto',
        valor: '722500',
        expresion: '850.000 − 15%',
        desglose: { base: '850000', porcentaje: '15', descuento: '127500', total: '722500' },
      },
    }],
    ['agregar_iva', [typed('800000'), op('+'), typed('200000')], VAT_RESPONSE],
    ['quitar_iva', [typed('1190000')], {
      ok: true,
      resultado: {
        tipo: 'iva',
        valor: '1000000',
        expresion: '$ 1.190.000 − IVA 19%',
        desglose: { operacion: 'quitar', neto: '1000000', iva: '190000', total: '1190000' },
      },
    }],
  ];
  for (const [comando, tokens, expected] of cases) {
    const response = await post(origin, comando, tokens);
    assert.equal(response.status, 200, expected.resultado.expresion);
    assert.match(response.headers.get('content-type') ?? '', /^application\/json/);
    const body = await response.json();
    assert.deepEqual(body, expected);
    assert.deepEqual(parseCalculationResponse(body), expected);
  }
});

test('POST /api/calculate: an understood request that cannot be calculated answers 422 with its code', async t => {
  const origin = await startApp(t);
  const longOperation = [typed('1')];
  for (let i = 0; i < 150; i++) longOperation.push(op('+'), typed('1'));
  const cases = [
    ['evaluar', [typed('8'), op('/'), typed('0')], { codigo: 'division_por_cero' }],
    ['agregar_iva', [typed('8'), op('/'), typed('0')], { codigo: 'division_por_cero' }],
    ['agregar_iva', [typed('0')], { codigo: 'monto_cero' }],
    ['evaluar', [], { codigo: 'operacion_incompleta', motivo: 'sin_numero' }],
    ['evaluar', [typed('8'), op('*')], { codigo: 'operacion_incompleta', motivo: 'falta_numero', operador: '*' }],
    ['quitar_iva', [typed('8'), op('+')], { codigo: 'operacion_incompleta', motivo: 'sin_monto' }],
    ['evaluar', [typed('1234567890123456')], { codigo: 'limite_excedido', limite: 'digitos_ingresados' }],
    ['evaluar', [reused('9'.repeat(60)), op('+'), typed('1')], { codigo: 'limite_excedido', limite: 'digitos_resultado' }],
    ['evaluar', longOperation, { codigo: 'limite_excedido', limite: 'tokens' }],
  ];
  for (const [comando, tokens, error] of cases) {
    await assertJson(
      await post(origin, comando, tokens),
      422,
      { ok: false, error },
      comando + ' ' + JSON.stringify(error),
    );
  }
});

test('POST /api/calculate: invalid JSON or an invalid request answers 400', async t => {
  const origin = await startApp(t);
  const bodies = [
    '',
    '{',
    'evaluar',
    'null',
    '[]',
    JSON.stringify({ comando: 'raiz', tokens: [typed('8')] }),
    JSON.stringify({ comando: 'evaluar', tokens: [{ tipo: 'numero', origen: 'ingresado', valor: 8 }] }),
    JSON.stringify({ comando: 'evaluar', tokens: [typed('5'), typed('3')] }),
  ];
  for (const body of bodies) {
    await assertJson(await postRaw(origin, body), 400, INVALID_REQUEST, JSON.stringify(body));
  }
});

test('POST /api/calculate: accepts a near-maximum operation and answers 413 to an excessive body', async t => {
  const origin = await startApp(t);

  // 199 tokens with 58-digit numbers: a valid request close to the contract limits.
  const tokens = [reused('1' + '0'.repeat(57))];
  for (let i = 1; i < 100; i++) tokens.push(op('+'), reused('1' + '0'.repeat(57)));
  const large = await post(origin, 'evaluar', tokens);
  assert.equal(large.status, 200);
  assert.equal((await large.json()).resultado.valor, '1' + '0'.repeat(59));

  // Valid JSON, so only its size can be the reason to reject it.
  const excessive = JSON.stringify({ comando: 'evaluar', tokens: [typed('8')] }) + ' '.repeat(1024 * 1024);
  await assertJson(await postRaw(origin, excessive), 413, INVALID_REQUEST, 'with Content-Length');

  const chunked = await fetch(origin + '/api/calculate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: new Blob([excessive]).stream(),
    duplex: 'half',
  });
  await assertJson(chunked, 413, INVALID_REQUEST, 'without Content-Length');

  await assertJson(await post(origin, 'agregar_iva', [typed('1000000')]), 200, VAT_RESPONSE, 'still serving');
});

test('POST /api/calculate: keeps serving after a client aborts halfway through the body', async t => {
  const origin = await startApp(t);
  const socket = connect(Number(new URL(origin).port), '127.0.0.1');
  socket.write(
    'POST /api/calculate HTTP/1.1\r\nHost: localhost\r\nContent-Length: 100\r\nExpect: 100-continue\r\n\r\n{',
  );
  // "100 Continue" proves that the server is already handling the request.
  const [interim] = await once(socket, 'data');
  assert.match(String(interim), /^HTTP\/1\.1 100 /);
  socket.destroy();
  await once(socket, 'close');

  await assertJson(await post(origin, 'agregar_iva', [typed('1000000')]), 200, VAT_RESPONSE, 'after abort');
});

test('/api/calculate: any other method answers 405 and says which one is allowed', async t => {
  const origin = await startApp(t);
  for (const method of ['GET', 'PUT', 'DELETE']) {
    const response = await fetch(origin + '/api/calculate', { method });
    assert.equal(response.headers.get('allow'), 'POST', method);
    await assertJson(response, 405, INVALID_REQUEST, method);
  }
});

test('health and unknown routes do not change', async t => {
  const origin = await startApp(t);
  await assertJson(await fetch(origin + '/api/health'), 200, { status: 'ok' }, 'health');
  await assertJson(await fetch(origin + '/missing'), 404, { error: 'Not found' }, 'missing');
  await assertJson(
    await fetch(origin + '/api/calculate/other', { method: 'POST', body: '{}' }),
    404,
    { error: 'Not found' },
    'below calculate',
  );
});
