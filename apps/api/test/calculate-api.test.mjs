import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../dist/app.js';

// Flujo HTTP real: createApp en un puerto efímero y fetch contra POST /api/calculate.
// Códigos HTTP del endpoint:
// - 200: resultado del cálculo.
// - 400: JSON mal formado o solicitud fuera del contrato (parseCalculationRequest).
// - 405 con Allow: POST: otro método sobre /api/calculate.
// - 413: cuerpo excesivo, con o sin Content-Length.
// - 422: solicitud válida cuyo cálculo no tiene resultado (DIVISION_POR_CERO, MONTO_CERO,
//   RESULTADO_FUERA_DE_LIMITE).
// Los errores 400, 405, 413 y 422 usan la forma { error: { codigo, mensaje } } del contrato; los de
// transporte usan ENTRADA_INVALIDA con su texto general: nunca repiten la entrada ni detalles
// internos. Un fallo interno respondería 500 genérico; no se puede provocar desde HTTP.
// /api/health y el 404 { error: 'Not found' } de rutas desconocidas no cambian.

const JSON_TYPE = 'application/json; charset=utf-8';
const ENTRADA_INVALIDA = { error: { codigo: 'ENTRADA_INVALIDA', mensaje: 'La operación no es válida.' } };

const basica = resultado => ({ resultado, tipo: 'basica', desglose: null });

async function start(t) {
  const server = createApp();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    return new Promise(resolve => server.close(resolve));
  });
  return 'http://127.0.0.1:' + server.address().port;
}

async function send(url, init) {
  const response = await fetch(url, init);
  const text = await response.text();
  return {
    status: response.status,
    contentType: response.headers.get('content-type'),
    allow: response.headers.get('allow'),
    body: JSON.parse(text),
  };
}

function postRaw(origin, text) {
  return send(origin + '/api/calculate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: text,
  });
}

const post = (origin, request) => postRaw(origin, JSON.stringify(request));

function assertJson(response, status, body, label) {
  assert.equal(response.status, status, label);
  assert.equal(response.contentType, JSON_TYPE, label);
  assert.deepEqual(response.body, body, label);
}

test('POST /api/calculate answers the calculation with 200', async t => {
  const origin = await start(t);
  const agregado = {
    resultado: '1190000',
    tipo: 'iva',
    desglose: { operacion: 'agregar', neto: '1000000', iva: '190000', total: '1190000' },
  };

  for (const [request, expected] of [
    [{ operacion: 'evaluar', tokens: ['2', '+', '3', '*', '4'] }, basica('14')],
    [{ operacion: 'evaluar', tokens: ['1000000', '/', '3'] }, basica('333333.33333333')],
    [{ operacion: 'evaluar', tokens: ['200', '+', '10', '%'] }, basica('220')],
    [{ operacion: 'previsualizar', tokens: ['2', '+', '3', '*'] }, basica('5')],
    [{ operacion: 'agregar_iva', tokens: ['800000', '+', '200000'] }, agregado],
    // RN-01: la tasa es fija; un campo ajeno al contrato no la cambia.
    [{ operacion: 'agregar_iva', tokens: ['1000000'], tasa: '10' }, agregado],
    [
      { operacion: 'quitar_iva', tokens: ['1190000'] },
      {
        resultado: '1000000',
        tipo: 'iva',
        desglose: { operacion: 'quitar', neto: '1000000', iva: '190000', total: '1190000' },
      },
    ],
    [
      { operacion: 'descuento', tokens: ['850000'], porcentaje: '15' },
      {
        resultado: '722500',
        tipo: 'dto',
        desglose: { porcentaje: '15', base: '850000', descuento: '127500', total: '722500' },
      },
    ],
  ]) assertJson(await post(origin, request), 200, expected, JSON.stringify(request));
});

test('POST /api/calculate rejects requests outside the contract with 400', async t => {
  const origin = await start(t);
  const maximo = { codigo: 'MAXIMO_DIGITOS', mensaje: 'Máximo 15 dígitos por número.' };

  for (const [request, error] of [
    [{ operacion: 'evaluar', tokens: ['2', '*'] }, { codigo: 'OPERACION_INCOMPLETA', mensaje: 'Falta un número después de ×.' }],
    [{ operacion: 'agregar_iva', tokens: [] }, { codigo: 'OPERACION_INCOMPLETA', mensaje: 'Ingresa un monto antes de usar IVA.' }],
    [{ operacion: 'evaluar', tokens: ['1234567890123456', '+', '1'] }, maximo],
    [{ operacion: 'descuento', tokens: ['850000'], porcentaje: '1234567890123456' }, maximo],
    [{ operacion: 'evaluar', tokens: ['1,5', '+', '1'] }, ENTRADA_INVALIDA.error],
    [{ operacion: 'potencia', tokens: ['2'] }, ENTRADA_INVALIDA.error],
    [[], ENTRADA_INVALIDA.error],
    [null, ENTRADA_INVALIDA.error],
  ]) assertJson(await post(origin, request), 400, { error }, JSON.stringify(request));
});

test('POST /api/calculate answers malformed JSON with 400 without echoing it', async t => {
  const origin = await start(t);
  for (const text of ['', '{', 'secreto', '{"operacion":"evaluar","tokens":["1","+",secreto']) {
    assertJson(await postRaw(origin, text), 400, ENTRADA_INVALIDA, JSON.stringify(text));
  }
});

test('POST /api/calculate answers calculations without result with 422, never NaN or Infinity', async t => {
  const origin = await start(t);
  const fueraDeLimite = { codigo: 'RESULTADO_FUERA_DE_LIMITE', mensaje: 'El resultado supera los 15 dígitos.' };

  for (const [request, error] of [
    [{ operacion: 'evaluar', tokens: ['5', '/', '0'] }, { codigo: 'DIVISION_POR_CERO', mensaje: 'No se puede dividir por cero.' }],
    [{ operacion: 'agregar_iva', tokens: ['0'] }, { codigo: 'MONTO_CERO', mensaje: 'Ingresa un monto distinto de cero.' }],
    [{ operacion: 'evaluar', tokens: ['999999999999999', '*', '10'] }, fueraDeLimite],
    [{ operacion: 'agregar_iva', tokens: ['999999999999999'] }, fueraDeLimite],
  ]) assertJson(await post(origin, request), 422, { error }, JSON.stringify(request));
});

test('/api/calculate rejects other methods with 405 and Allow: POST', async t => {
  const origin = await start(t);
  for (const method of ['GET', 'PUT', 'PATCH', 'DELETE']) {
    const response = await send(origin + '/api/calculate', { method });
    assertJson(response, 405, ENTRADA_INVALIDA, method);
    assert.equal(response.allow, 'POST', method);
  }
});

test('POST /api/calculate rejects an excessive body with 413 and keeps serving', async t => {
  const origin = await start(t);
  // Sin límite sería una solicitud válida de ~1,2 MB: 150.001 unos sumados.
  const tokens = ['1'];
  for (let i = 0; i < 150_000; i++) tokens.push('+', '1');
  assertJson(await post(origin, { operacion: 'evaluar', tokens }), 413, ENTRADA_INVALIDA, 'Content-Length');

  assertJson(await send(origin + '/api/health'), 200, { status: 'ok' }, 'health after 413');
  assertJson(
    await post(origin, { operacion: 'evaluar', tokens: ['2', '+', '3', '*', '4'] }),
    200,
    basica('14'),
    'calculate after 413',
  );
});

test('POST /api/calculate rejects an excessive streamed body without Content-Length', async t => {
  const origin = await start(t);
  const encoder = new TextEncoder();
  const padding = encoder.encode(' '.repeat(64 * 1024));
  let sent = 0;
  // JSON válido seguido de 2 MiB de espacios: sin límite respondería 200 con resultado "1".
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(JSON.stringify({ operacion: 'evaluar', tokens: ['1'] })));
    },
    pull(controller) {
      if (sent === 32) return controller.close();
      sent += 1;
      controller.enqueue(padding);
    },
  });

  const response = await send(origin + '/api/calculate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
    duplex: 'half',
  });
  assertJson(response, 413, ENTRADA_INVALIDA, 'chunked');
});

test('/api/health and the 404 of unknown routes keep their behavior', async t => {
  const origin = await start(t);
  assertJson(await send(origin + '/api/health'), 200, { status: 'ok' }, 'GET /api/health');
  assertJson(await send(origin + '/missing'), 404, { error: 'Not found' }, 'GET /missing');
  for (const path of ['/api/calculator', '/api/calculate/extra']) {
    assertJson(await send(origin + path, { method: 'POST', body: '{}' }), 404, { error: 'Not found' }, 'POST ' + path);
  }
});
