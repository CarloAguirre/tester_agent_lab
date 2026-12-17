import test from 'node:test';
import assert from 'node:assert/strict';
import * as contracts from '@test-app/contracts';

const ivaResponse = () => ({
  ok: true,
  result: {
    tipo: 'iva',
    resultado: 1190000,
    desglose: { neto: 1000000, iva: 190000, total: 1190000 },
  },
});

const descuentoResponse = () => ({
  ok: true,
  result: {
    tipo: 'dto',
    resultado: 722500,
    desglose: { base: 850000, porcentaje: 15, descuento: 127500, total: 722500 },
  },
});

const basicaResponse = () => ({
  ok: true,
  result: { tipo: 'basica', resultado: 333333.33333333, desglose: null },
});

const withResult = (response, changes) => ({
  ...response,
  result: { ...response.result, ...changes },
});

const withDesglose = (response, changes) =>
  withResult(response, { desglose: { ...response.result.desglose, ...changes } });

function assertRejected(cases) {
  for (const [name, response] of cases) {
    assert.equal(contracts.parseCalculationResponse(response), null, name);
  }
}

test('accepts the response for adding IVA to a net amount (CU-02)', () => {
  assert.deepEqual(contracts.parseCalculationResponse(ivaResponse()), {
    ok: true,
    result: {
      tipo: 'iva',
      resultado: 1190000,
      desglose: { neto: 1000000, iva: 190000, total: 1190000 },
    },
  });
});

test('accepts the response for removing IVA, whose result is the net amount (CU-03)', () => {
  const response = withResult(ivaResponse(), { resultado: 1000000 });
  assert.deepEqual(contracts.parseCalculationResponse(response), {
    ok: true,
    result: {
      tipo: 'iva',
      resultado: 1000000,
      desglose: { neto: 1000000, iva: 190000, total: 1190000 },
    },
  });
});

test('accepts discount and basic responses (CU-04, CU-01)', () => {
  assert.deepEqual(contracts.parseCalculationResponse(descuentoResponse()), {
    ok: true,
    result: {
      tipo: 'dto',
      resultado: 722500,
      desglose: { base: 850000, porcentaje: 15, descuento: 127500, total: 722500 },
    },
  });
  assert.deepEqual(contracts.parseCalculationResponse(basicaResponse()), {
    ok: true,
    result: { tipo: 'basica', resultado: 333333.33333333, desglose: null },
  });
});

test('keeps the four calculation errors distinguishable and rejects unknown ones', () => {
  for (const code of [
    'entrada_invalida',
    'division_por_cero',
    'monto_cero',
    'limite_excedido',
  ]) {
    assert.deepEqual(
      contracts.parseCalculationResponse({ ok: false, error: { code } }),
      { ok: false, error: { code } },
    );
  }
  assertRejected([
    ['unknown code', { ok: false, error: { code: 'otro' } }],
    ['missing code', { ok: false, error: {} }],
    ['missing error', { ok: false }],
  ]);
});

test('rejects incomplete responses', () => {
  assertRejected([
    ['null body', null],
    ['text body', 'ok'],
    ['empty object', {}],
    ['missing result', { ok: true }],
    ['missing tipo', withResult(ivaResponse(), { tipo: undefined })],
    ['missing resultado', withResult(ivaResponse(), { resultado: undefined })],
    ['IVA without breakdown', withResult(ivaResponse(), { desglose: null })],
    ['IVA breakdown without iva', withDesglose(ivaResponse(), { iva: undefined })],
    ['discount without percentage', withDesglose(descuentoResponse(), { porcentaje: undefined })],
  ]);
});

test('rejects responses with wrong types', () => {
  assertRejected([
    ['ok as text', { ...ivaResponse(), ok: 'true' }],
    ['unknown tipo', withResult(ivaResponse(), { tipo: 'uf' })],
    ['resultado as text', withResult(ivaResponse(), { resultado: '1190000' })],
    ['non-finite resultado', withResult(basicaResponse(), { resultado: Infinity })],
    ['neto as text', withDesglose(ivaResponse(), { neto: '1000000' })],
    ['IVA breakdown on a discount', withResult(descuentoResponse(), {
      desglose: { neto: 1000000, iva: 190000, total: 1190000 },
    })],
  ]);
});

test('rejects breakdowns that do not add up or do not match the result (RN-04)', () => {
  assertRejected([
    ['IVA off by one peso', withDesglose(ivaResponse(), { iva: 190001 })],
    ['discount off by one peso', withDesglose(descuentoResponse(), { descuento: 127501 })],
    ['discount not rounded to the peso', withDesglose(descuentoResponse(), {
      base: 850000.5,
      descuento: 127500.5,
    })],
    ['IVA result outside the breakdown', withResult(ivaResponse(), { resultado: 190000 })],
    ['discount result different from total', withResult(descuentoResponse(), { resultado: 850000 })],
  ]);
});
