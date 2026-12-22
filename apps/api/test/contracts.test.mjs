import test from 'node:test';
import assert from 'node:assert/strict';
// Importación de espacio de nombres: si falta un validador falla su prueba, no la carga del archivo.
import * as contracts from '@test-app/contracts';

const evaluar = tokens => ({ operacion: 'evaluar', tokens });

function assertAccepted(parse, input) {
  assert.deepEqual(parse(input), { ok: true, value: input }, JSON.stringify(input));
}

function assertRequestError(input, codigo, mensaje) {
  const parsed = contracts.parseCalculationRequest(input);
  const label = JSON.stringify(input);
  assert.equal(parsed.ok, false, label);
  assert.equal(parsed.error.codigo, codigo, label);
  if (mensaje !== undefined) assert.equal(parsed.error.mensaje, mensaje, label);
}

function assertResponseRejected(input) {
  assert.equal(contracts.parseCalculationResponse(input).ok, false, JSON.stringify(input));
}

test('request: accepts every calculation of the approved rules', () => {
  for (const request of [
    evaluar(['200', '+', '10', '%']),
    evaluar(['15', '%', '*', '80000']),
    evaluar(['850000', '-', '15', '%']),
    evaluar(['2', '+', '3', '*', '4', '/', '5']),
    evaluar(['100', '+', '15', '%', '*', '200']),
    { operacion: 'previsualizar', tokens: ['2', '+', '3'] },
    { operacion: 'agregar_iva', tokens: ['1000000'] },
    { operacion: 'agregar_iva', tokens: ['800000', '+', '200000'] },
    { operacion: 'quitar_iva', tokens: ['1190000'] },
    { operacion: 'descuento', tokens: ['850000'], porcentaje: '15' },
    { operacion: 'descuento', tokens: ['800000', '+', '50000'], porcentaje: '12.5' },
  ]) assertAccepted(contracts.parseCalculationRequest, request);
});

test('request: accepts normalized decimals, including negative results being chained', () => {
  for (const number of ['0', '0.5', '1.05', '-5', '-0.5', '33333333.3333333']) {
    assertAccepted(contracts.parseCalculationRequest, evaluar([number, '+', '1']));
  }
});

test('request: rejects malformed or non-normalized numbers', () => {
  for (const number of ['', ' 1', '1 ', '+1', '1,5', '1.', '.5', '007', '1.50', '1e5', '-0', '--5', '1.2.3', 'NaN', 'Infinity', 5, null]) {
    assertRequestError(evaluar([number, '+', '1']), 'ENTRADA_INVALIDA');
  }
  assertRequestError({ operacion: 'descuento', tokens: ['850000'], porcentaje: '15,5' }, 'ENTRADA_INVALIDA');
});

test('request: limits each number to 15 digits without counting sign or decimal point', () => {
  for (const number of ['123456789012345', '-123456789012345', '1234567890123.45', '0.12345678901234']) {
    assertAccepted(contracts.parseCalculationRequest, evaluar(['1', '+', number]));
  }
  for (const number of ['1234567890123456', '-1234567890123456', '12345678901234.56', '0.123456789012345']) {
    assertRequestError(evaluar(['1', '+', number]), 'MAXIMO_DIGITOS', 'Máximo 15 dígitos por número.');
  }
  assertRequestError(
    { operacion: 'descuento', tokens: ['850000'], porcentaje: '1234567890123456' },
    'MAXIMO_DIGITOS',
    'Máximo 15 dígitos por número.',
  );
});

test('request: rejects unknown tokens and invalid token order', () => {
  for (const tokens of [
    ['2', '^', '3'],
    ['2', '×', '3'],
    ['2', 'iva', '3'],
    ['2', '3'],
    ['2', '+', '*', '3'],
  ]) assertRequestError(evaluar(tokens), 'ENTRADA_INVALIDA');
  assertRequestError(evaluar(['15', '%', '3']), 'ENTRADA_INVALIDA', 'Después de % elige una operación.');
});

test('request: rejects incomplete or unknown structures', () => {
  for (const request of [
    undefined,
    null,
    'evaluar',
    [],
    {},
    { tokens: ['1', '+', '2'] },
    { operacion: 'evaluar' },
    { operacion: 'evaluar', tokens: '1+2' },
    { operacion: 'potencia', tokens: ['1', '+', '2'] },
    { operacion: 'descuento', tokens: ['850000'] },
    { operacion: 'descuento', tokens: ['850000'], porcentaje: 15 },
  ]) assertRequestError(request, 'ENTRADA_INVALIDA');
});

test('request: explains incomplete operations with the approved text', () => {
  for (const [operator, mensaje] of [
    ['+', 'Falta un número después de +.'],
    ['-', 'Falta un número después de −.'],
    ['*', 'Falta un número después de ×.'],
    ['/', 'Falta un número después de ÷.'],
  ]) assertRequestError(evaluar(['2', operator]), 'OPERACION_INCOMPLETA', mensaje);

  for (const tokens of [[], ['+', '2']]) {
    assertRequestError(evaluar(tokens), 'OPERACION_INCOMPLETA', 'Primero ingresa un número.');
  }
  for (const tokens of [['%'], ['2', '+', '%'], ['15', '%', '%']]) {
    assertRequestError(evaluar(tokens), 'OPERACION_INCOMPLETA', 'Ingresa el porcentaje antes de %.');
  }
  for (const tokens of [[], ['1000', '+']]) {
    for (const operacion of ['agregar_iva', 'quitar_iva']) {
      assertRequestError({ operacion, tokens }, 'OPERACION_INCOMPLETA', 'Ingresa un monto antes de usar IVA.');
    }
    assertRequestError(
      { operacion: 'descuento', tokens, porcentaje: '15' },
      'OPERACION_INCOMPLETA',
      'Ingresa el monto y luego Descuento.',
    );
  }
});

test('request: a trailing operator can be previewed but not evaluated', () => {
  const tokens = ['2', '+', '3', '*'];
  assertAccepted(contracts.parseCalculationRequest, { operacion: 'previsualizar', tokens });
  assertRequestError({ operacion: 'evaluar', tokens }, 'OPERACION_INCOMPLETA', 'Falta un número después de ×.');
});

test('errors found while calculating keep their code and approved text', () => {
  assert.deepEqual(contracts.createCalculationError('DIVISION_POR_CERO'), {
    codigo: 'DIVISION_POR_CERO',
    mensaje: 'No se puede dividir por cero.',
  });
  assert.deepEqual(contracts.createCalculationError('MONTO_CERO'), {
    codigo: 'MONTO_CERO',
    mensaje: 'Ingresa un monto distinto de cero.',
  });
});

const ivaAgregado = {
  resultado: '1190000',
  tipo: 'iva',
  desglose: { operacion: 'agregar', neto: '1000000', iva: '190000', total: '1190000' },
};
const ivaQuitado = {
  resultado: '1000000',
  tipo: 'iva',
  desglose: { operacion: 'quitar', neto: '1000000', iva: '190000', total: '1190000' },
};
const descuento = {
  resultado: '722500',
  tipo: 'dto',
  desglose: { porcentaje: '15', base: '850000', descuento: '127500', total: '722500' },
};

test('response: accepts basic, IVA and discount results', () => {
  for (const response of [
    { resultado: '220', tipo: 'basica', desglose: null },
    { resultado: '12000', tipo: 'basica', desglose: null },
    { resultado: '-5', tipo: 'basica', desglose: null },
    { resultado: '333333.33333333', tipo: 'basica', desglose: null },
    ivaAgregado,
    ivaQuitado,
    descuento,
    // RN-04: 1001 − 50% = 500,5 → 501; el descuento se obtiene por diferencia.
    { resultado: '501', tipo: 'dto', desglose: { porcentaje: '50', base: '1001', descuento: '500', total: '501' } },
  ]) assertAccepted(contracts.parseCalculationResponse, response);
});

test('response: rejects breakdowns that do not add up or contradict the result', () => {
  for (const response of [
    { ...ivaAgregado, resultado: '1190001', desglose: { ...ivaAgregado.desglose, total: '1190001' } },
    { ...ivaAgregado, resultado: '1000000' },
    { ...ivaQuitado, resultado: '1190000' },
    { ...descuento, resultado: '850000' },
    // Redondear cada fila por separado, como la maqueta, no suma.
    { resultado: '501', tipo: 'dto', desglose: { porcentaje: '50', base: '1001', descuento: '501', total: '501' } },
  ]) assertResponseRejected(response);
});

test('response: rejects decimals in monetary breakdowns', () => {
  assertResponseRejected({
    resultado: '1.19',
    tipo: 'iva',
    desglose: { operacion: 'agregar', neto: '1', iva: '0.19', total: '1.19' },
  });
  assertResponseRejected({
    resultado: '500.5',
    tipo: 'dto',
    desglose: { porcentaje: '50', base: '1001', descuento: '500.5', total: '500.5' },
  });
});

test('response: rejects malformed results and incomplete structures', () => {
  for (const response of [
    null,
    {},
    { resultado: '220', desglose: null },
    { tipo: 'basica', desglose: null },
    { resultado: 220, tipo: 'basica', desglose: null },
    { resultado: '220,5', tipo: 'basica', desglose: null },
    { resultado: '33333333.33333333', tipo: 'basica', desglose: null },
    { resultado: '220', tipo: 'otro', desglose: null },
    { resultado: '220', tipo: 'basica', desglose: ivaAgregado.desglose },
    { ...ivaAgregado, desglose: null },
    { ...ivaAgregado, desglose: descuento.desglose },
    { ...ivaAgregado, desglose: { operacion: 'agregar', neto: '1000000', total: '1190000' } },
    { ...descuento, desglose: { base: '850000', descuento: '127500', total: '722500' } },
  ]) assertResponseRejected(response);
});

test('response: accepts errors with a stable code and rejects unknown ones', () => {
  for (const codigo of [
    'ENTRADA_INVALIDA',
    'OPERACION_INCOMPLETA',
    'DIVISION_POR_CERO',
    'MONTO_CERO',
    'MAXIMO_DIGITOS',
    'RESULTADO_FUERA_DE_LIMITE',
  ]) assertAccepted(contracts.parseCalculationResponse, { error: { codigo, mensaje: 'Texto para la persona.' } });

  assertResponseRejected({ error: { codigo: 'OTRO', mensaje: 'Texto para la persona.' } });
  assertResponseRejected({ error: { codigo: 'MONTO_CERO' } });
  assertResponseRejected({ error: null });
});
