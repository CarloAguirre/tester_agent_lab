import test from 'node:test';
import assert from 'node:assert/strict';
import * as contracts from '@test-app/contracts';

const typed = valor => ({ tipo: 'numero', origen: 'ingresado', valor });
const reused = valor => ({ tipo: 'numero', origen: 'resultado', valor });
const op = operador => ({ tipo: 'operador', operador });
const percent = { tipo: 'porcentaje' };

const parseTokens = (tokens, comando = 'evaluar') =>
  contracts.parseCalculationRequest({ comando, tokens });

const INVALID_REQUEST = { ok: false, error: { codigo: 'peticion_invalida' } };
const COMMUNICATION_FAILURE = { ok: false, error: { codigo: 'falla_comunicacion' } };

test('request parser: accepts the three commands and keeps tokens in order', () => {
  assert.deepEqual(
    contracts.parseCalculationRequest({
      comando: 'evaluar',
      tokens: [
        { tipo: 'numero', origen: 'ingresado', valor: '850000' },
        { tipo: 'operador', operador: '-' },
        { tipo: 'numero', origen: 'ingresado', valor: '15' },
        { tipo: 'porcentaje' },
      ],
    }),
    {
      ok: true,
      peticion: {
        comando: 'evaluar',
        tokens: [
          { tipo: 'numero', origen: 'ingresado', valor: '850000' },
          { tipo: 'operador', operador: '-' },
          { tipo: 'numero', origen: 'ingresado', valor: '15' },
          { tipo: 'porcentaje' },
        ],
      },
    },
  );
  for (const comando of ['agregar_iva', 'quitar_iva']) {
    assert.deepEqual(
      contracts.parseCalculationRequest({
        comando,
        tokens: [{ tipo: 'numero', origen: 'resultado', valor: '1190000' }],
      }),
      {
        ok: true,
        peticion: { comando, tokens: [{ tipo: 'numero', origen: 'resultado', valor: '1190000' }] },
      },
      comando,
    );
  }
});

test('request parser: accepts every operator and a percentage as a later factor', () => {
  const sequences = [
    [typed('800000'), op('+'), typed('200000')],
    [typed('100'), op('+'), typed('10'), percent, op('*'), typed('50')],
    [typed('15'), percent, op('*'), typed('80000')],
    [typed('1000000'), op('/'), typed('3')],
    [typed('8'), op('/'), typed('0')],
  ];
  for (const tokens of sequences) {
    assert.deepEqual(
      parseTokens(tokens),
      { ok: true, peticion: { comando: 'evaluar', tokens } },
      JSON.stringify(tokens),
    );
  }
});

test('request parser: rejects malformed envelopes, commands and tokens', () => {
  const invalid = [
    null,
    'evaluar',
    [],
    {},
    { comando: 'evaluar' },
    { comando: 'evaluar', tokens: '8' },
    { comando: 'raiz', tokens: [typed('8')] },
    { tokens: [typed('8')] },
    { comando: 'evaluar', tokens: [null] },
    { comando: 'evaluar', tokens: [8] },
    { comando: 'evaluar', tokens: [{ tipo: 'texto', valor: '8' }] },
    { comando: 'evaluar', tokens: [{ tipo: 'numero', valor: '8' }] },
    { comando: 'evaluar', tokens: [{ tipo: 'numero', origen: 'voz', valor: '8' }] },
    { comando: 'evaluar', tokens: [typed('8'), op('^'), typed('2')] },
  ];
  for (const value of invalid) {
    assert.deepEqual(
      contracts.parseCalculationRequest(value),
      INVALID_REQUEST,
      JSON.stringify(value),
    );
  }
});

test('request parser: accepts only canonical decimal text', () => {
  for (const valor of ['0', '7', '0.5', '333333.33']) {
    assert.deepEqual(
      parseTokens([typed(valor), op('+'), typed('1')]),
      { ok: true, peticion: { comando: 'evaluar', tokens: [typed(valor), op('+'), typed('1')] } },
      valor,
    );
  }
  const malformed = [
    '', ' 1', '1 ', '1\n', '1e3', '01', '1.0', '1,5', '1.000.000',
    '+1', '.5', '5.', '-0', '--1', 'NaN', 'Infinity', 1, null,
  ];
  for (const valor of malformed) {
    for (const number of [typed(valor), reused(valor)]) {
      assert.deepEqual(
        parseTokens([number, op('+'), typed('1')]),
        INVALID_REQUEST,
        JSON.stringify(number),
      );
    }
  }
});

test('request parser: only a chained or reused result can be negative', () => {
  const chained = [reused('-5'), op('+'), typed('8')];
  assert.deepEqual(parseTokens(chained), {
    ok: true,
    peticion: { comando: 'evaluar', tokens: chained },
  });
  assert.deepEqual(parseTokens([typed('-5'), op('+'), typed('8')]), INVALID_REQUEST);
});

test('RN-09: a typed number has at most 15 digits, decimals and leading zero included', () => {
  for (const valor of ['123456789012345', '1234567890123.45', '0.12345678901234']) {
    const tokens = [typed(valor), op('+'), typed('1')];
    assert.deepEqual(
      parseTokens(tokens),
      { ok: true, peticion: { comando: 'evaluar', tokens } },
      valor,
    );
  }
  for (const valor of ['1234567890123456', '12345678901234.56', '0.123456789012345']) {
    assert.deepEqual(
      parseTokens([typed(valor), op('+'), typed('1')]),
      { ok: false, error: { codigo: 'limite_excedido', limite: 'digitos_ingresados' } },
      valor,
    );
  }
});

test('a chained result exceeds 15 digits without losing precision, up to its own limit', () => {
  // 999999999999999 × 999999999999999: the largest product of two typed integers.
  const tokens = [reused('999999999999998000000000000001'), op('+'), typed('1')];
  assert.deepEqual(parseTokens(tokens), {
    ok: true,
    peticion: { comando: 'evaluar', tokens },
  });
  for (const valor of ['9'.repeat(60), '-' + '9'.repeat(52) + '.12345678']) {
    assert.deepEqual(
      parseTokens([reused(valor)], 'agregar_iva'),
      { ok: true, peticion: { comando: 'agregar_iva', tokens: [reused(valor)] } },
      valor,
    );
  }
  for (const valor of ['9'.repeat(61), '-' + '9'.repeat(53) + '.12345678']) {
    assert.deepEqual(
      parseTokens([reused(valor)], 'agregar_iva'),
      { ok: false, error: { codigo: 'limite_excedido', limite: 'digitos_resultado' } },
      valor,
    );
  }
});

test('request parser: limits the length of the operation', () => {
  const tokens = [typed('1')];
  for (let i = 0; i < 10_000; i++) tokens.push(op('+'), typed('1'));
  assert.deepEqual(parseTokens(tokens), {
    ok: false,
    error: { codigo: 'limite_excedido', limite: 'tokens' },
  });
});

test('request parser: an incomplete operation says what is missing for each command', () => {
  assert.deepEqual(parseTokens([]), {
    ok: false,
    error: { codigo: 'operacion_incompleta', motivo: 'sin_numero' },
  });
  for (const operador of ['+', '-', '*', '/']) {
    assert.deepEqual(
      parseTokens([typed('8'), op(operador)]),
      { ok: false, error: { codigo: 'operacion_incompleta', motivo: 'falta_numero', operador } },
      operador,
    );
  }
  for (const comando of ['agregar_iva', 'quitar_iva']) {
    for (const tokens of [[], [typed('8'), op('*')]]) {
      assert.deepEqual(
        parseTokens(tokens, comando),
        { ok: false, error: { codigo: 'operacion_incompleta', motivo: 'sin_monto' } },
        comando + ' ' + JSON.stringify(tokens),
      );
    }
  }
});

test('request parser: rejects token sequences the calculator cannot produce', () => {
  const sequences = [
    [op('*'), typed('8')],
    [percent],
    [typed('5'), typed('3')],
    [typed('5'), op('+'), op('*'), typed('3')],
    [typed('5'), op('+'), percent],
    [typed('5'), percent, percent],
    [typed('5'), percent, typed('3')],
  ];
  for (const tokens of sequences) {
    assert.deepEqual(parseTokens(tokens), INVALID_REQUEST, JSON.stringify(tokens));
  }
});

const basic = {
  ok: true,
  resultado: { tipo: 'basica', valor: '333333.33333333', expresion: '1.000.000 ÷ 3' },
};
const addedVat = {
  ok: true,
  resultado: {
    tipo: 'iva',
    valor: '1190000',
    expresion: '$ 1.000.000 + IVA 19%',
    desglose: { operacion: 'agregar', neto: '1000000', iva: '190000', total: '1190000' },
  },
};
const removedVat = {
  ok: true,
  resultado: {
    tipo: 'iva',
    valor: '1000000',
    expresion: '$ 1.190.000 − IVA 19%',
    desglose: { operacion: 'quitar', neto: '1000000', iva: '190000', total: '1190000' },
  },
};
const discount = {
  ok: true,
  resultado: {
    tipo: 'dto',
    valor: '722500',
    expresion: '850.000 − 15%',
    desglose: { base: '850000', porcentaje: '15', descuento: '127500', total: '722500' },
  },
};

const withResult = (response, changes) => ({
  ok: true,
  resultado: { ...response.resultado, ...changes },
});
const withBreakdown = (response, changes) =>
  withResult(response, { desglose: { ...response.resultado.desglose, ...changes } });

test('response parser: accepts basic, VAT and discount results', () => {
  for (const response of [basic, addedVat, removedVat, discount]) {
    assert.deepEqual(
      contracts.parseCalculationResponse(structuredClone(response)),
      response,
      response.resultado.expresion,
    );
  }
});

test('RN-04: response parser rejects breakdowns that do not add up or are not whole pesos', () => {
  const invalid = [
    withResult(withBreakdown(addedVat, { total: '1190001' }), { valor: '1190001' }),
    withBreakdown(addedVat, { iva: '190001' }),
    withBreakdown(addedVat, { neto: '999999.5', iva: '190000.5' }),
    withBreakdown(discount, { descuento: '127499' }),
    withResult(withBreakdown(discount, { descuento: '127499.5', total: '722500.5' }), {
      valor: '722500.5',
    }),
  ];
  for (const response of invalid) {
    assert.deepEqual(
      contracts.parseCalculationResponse(response),
      COMMUNICATION_FAILURE,
      JSON.stringify(response),
    );
  }
});

test('response parser: the value must be the highlighted figure of the breakdown', () => {
  const invalid = [
    withResult(addedVat, { valor: '1000000' }),
    withResult(removedVat, { valor: '1190000' }),
    withResult(discount, { valor: '850000' }),
  ];
  for (const response of invalid) {
    assert.deepEqual(
      contracts.parseCalculationResponse(response),
      COMMUNICATION_FAILURE,
      JSON.stringify(response),
    );
  }
});

test('response parser: malformed or contradictory responses are a communication failure', () => {
  const invalid = [
    null,
    '<html>502</html>',
    {},
    { ok: true },
    { ok: false },
    { ok: 'true', resultado: basic.resultado },
    { ...basic, error: { codigo: 'division_por_cero' } },
    withResult(basic, { tipo: 'otro' }),
    withResult(basic, { valor: 333333.33 }),
    withResult(basic, { valor: '1e21' }),
    withResult(basic, { expresion: undefined }),
    withResult(basic, { desglose: addedVat.resultado.desglose }),
    withResult(addedVat, { desglose: undefined }),
    withResult(addedVat, { desglose: discount.resultado.desglose }),
    { ok: false, error: { codigo: 'desconocido' } },
    { ok: false, error: { codigo: 'limite_excedido' } },
    { ok: false, error: { codigo: 'operacion_incompleta', motivo: 'falta_numero' } },
  ];
  for (const response of invalid) {
    assert.deepEqual(
      contracts.parseCalculationResponse(response),
      COMMUNICATION_FAILURE,
      JSON.stringify(response),
    );
  }
});

test('documented errors cross the response boundary and use the exact text of casos-de-uso.md', () => {
  const cases = [
    [{ codigo: 'division_por_cero' }, 'No se puede dividir por cero.'],
    [{ codigo: 'monto_cero' }, 'Ingresa un monto distinto de cero.'],
    [{ codigo: 'limite_excedido', limite: 'digitos_ingresados' }, 'Máximo 15 dígitos por número.'],
    [{ codigo: 'operacion_incompleta', motivo: 'sin_numero' }, 'Primero ingresa un número.'],
    [{ codigo: 'operacion_incompleta', motivo: 'sin_monto' }, 'Ingresa un monto antes de usar IVA.'],
    [{ codigo: 'operacion_incompleta', motivo: 'falta_numero', operador: '+' }, 'Falta un número después de +.'],
    [{ codigo: 'operacion_incompleta', motivo: 'falta_numero', operador: '-' }, 'Falta un número después de −.'],
    [{ codigo: 'operacion_incompleta', motivo: 'falta_numero', operador: '*' }, 'Falta un número después de ×.'],
    [{ codigo: 'operacion_incompleta', motivo: 'falta_numero', operador: '/' }, 'Falta un número después de ÷.'],
  ];
  for (const [error, message] of cases) {
    const response = contracts.parseCalculationResponse({ ok: false, error: { ...error } });
    assert.deepEqual(response, { ok: false, error });
    assert.equal(contracts.calculationErrorMessage(response.error), message);
  }
});

test('errors without a documented text have their own message, not the 15-digit one', () => {
  const errors = [
    { codigo: 'peticion_invalida' },
    { codigo: 'falla_comunicacion' },
    { codigo: 'limite_excedido', limite: 'digitos_resultado' },
    { codigo: 'limite_excedido', limite: 'tokens' },
  ];
  for (const error of errors) {
    const message = contracts.calculationErrorMessage(error);
    assert.match(message, /\S/, JSON.stringify(error));
    assert.notEqual(message, 'Máximo 15 dígitos por número.', JSON.stringify(error));
  }
});
