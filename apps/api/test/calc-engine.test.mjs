import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../dist/calculation/engine.js';

const evaluar = (...tokens) => calculate({ operacion: 'evaluar', tokens });
const agregarIva = (...tokens) => calculate({ operacion: 'agregar_iva', tokens });
const quitarIva = (...tokens) => calculate({ operacion: 'quitar_iva', tokens });

const basica = (resultado) => ({
  ok: true,
  result: { tipo: 'basica', resultado, desglose: null },
});
const iva = (resultado, desglose) => ({
  ok: true,
  result: { tipo: 'iva', resultado, desglose },
});
const descuento = (desglose) => ({
  ok: true,
  result: { tipo: 'dto', resultado: desglose.total, desglose },
});
const error = (code) => ({ ok: false, error: { code } });

const enPantalla = (response) =>
  new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }).format(response.result.resultado);

function assertBasicas(cases) {
  for (const [tokens, resultado] of cases) {
    assert.deepEqual(evaluar(...tokens), basica(resultado), tokens.join(' '));
  }
}

test('multiplies and divides before adding and subtracting, left to right (RN-05)', () => {
  assertBasicas([
    [[2, '+', 3, '*', 4], 14],
    [[10, '-', 6, '/', 3], 8],
    [[10, '-', 4, '-', 3], 3],
    [[100, '/', 10, '*', 5], 50],
    [[5, '-', 8], -3],
  ]);
});

test('calculates decimals without floating point residue', () => {
  assertBasicas([
    [[0.1, '+', 0.2], 0.3],
    [[1.1, '*', 3], 3.3],
    [[0.3, '-', 0.1], 0.2],
    [[1000000, '/', 3, '*', 3], 1000000],
  ]);
});

test('keeps the decimals of a division and shows two of them (CU-09)', () => {
  const response = evaluar(1000000, '/', 3);
  assert.deepEqual(response, basica(333333.33333333));
  assert.equal(enPantalla(response), '333.333,33');
});

test('accepts a long decimal result as the first number of the next operation (CU-01 A6)', () => {
  const previous = evaluar(100000000, '/', 3);
  assert.equal(enPantalla(previous), '33.333.333,33');
  assert.equal(enPantalla(evaluar(previous.result.resultado, '+', 1)), '33.333.334,33');
});

test('applies percentages to the accumulated amount or as a factor (RN-06)', () => {
  assertBasicas([
    [[200, '+', 10, '%'], 220],
    [[100, '+', 100, '+', 10, '%'], 220],
    [[200, '*', 10, '%'], 20],
    [[50, '/', 10, '%'], 500],
    [[15, '%', '*', 80000], 12000],
    [[15, '%'], 0.15],
  ]);
});

test('resolves a long chain of percentages', () => {
  const chain = Array(1500).fill(['+', 0, '%']).flat();
  assert.deepEqual(evaluar(7, ...chain), basica(7));
});

test('adds IVA to a net amount (RN-02)', () => {
  assert.deepEqual(
    agregarIva(1000000),
    iva(1190000, { neto: 1000000, iva: 190000, total: 1190000 }),
  );
});

test('removes IVA from a total amount (RN-03)', () => {
  assert.deepEqual(
    quitarIva(1190000),
    iva(1000000, { neto: 1000000, iva: 190000, total: 1190000 }),
  );
});

test('applies IVA to the result of the operation in progress (CU-02 A3)', () => {
  assert.deepEqual(
    agregarIva(800000, '+', 200000),
    iva(1190000, { neto: 1000000, iva: 190000, total: 1190000 }),
  );
});

test('rounds IVA amounts half up and keeps neto + IVA = total (RN-04)', () => {
  assert.deepEqual(agregarIva(50), iva(60, { neto: 50, iva: 10, total: 60 }));
  assert.deepEqual(agregarIva(350), iva(417, { neto: 350, iva: 67, total: 417 }));
  assert.deepEqual(agregarIva(10.5), iva(12, { neto: 11, iva: 1, total: 12 }));
  assert.deepEqual(quitarIva(50), iva(42, { neto: 42, iva: 8, total: 50 }));
});

test('classifies base − p% as a discount with its breakdown (RN-07)', () => {
  assert.deepEqual(
    evaluar(850000, '-', 15, '%'),
    descuento({ base: 850000, porcentaje: 15, descuento: 127500, total: 722500 }),
  );
  assert.deepEqual(
    evaluar(1000, '-', 12.5, '%'),
    descuento({ base: 1000, porcentaje: 12.5, descuento: 125, total: 875 }),
  );
});

test('rounds the discount total half up and keeps base − discount = total (RN-04)', () => {
  assert.deepEqual(
    evaluar(1990, '-', 15, '%'),
    descuento({ base: 1990, porcentaje: 15, descuento: 298, total: 1692 }),
  );
});

test('keeps a longer operation ending in − p% as basic (RN-07)', () => {
  assertBasicas([[[1000, '+', 200, '-', 10, '%'], 1080]]);
});

test('reports division by zero without a result (RN-08)', () => {
  assert.deepEqual(evaluar(5, '/', 0), error('division_por_cero'));
  assert.deepEqual(evaluar(5, '/', 0, '%'), error('division_por_cero'));
  assert.deepEqual(agregarIva(5, '/', 0), error('division_por_cero'));
});

test('reports a zero amount when adding or removing IVA (CU-02 A2)', () => {
  assert.deepEqual(agregarIva(0), error('monto_cero'));
  assert.deepEqual(quitarIva(0), error('monto_cero'));
  assert.deepEqual(agregarIva(5, '-', 5), error('monto_cero'));
});

test('reports empty, incomplete and malformed expressions', () => {
  for (const tokens of [
    [],
    [2, '*'],
    ['*', 3],
    ['%'],
    [2, 3],
    [2, '+', '*', 3],
    [5, '%', 3],
    [5, '%', '%'],
  ]) {
    assert.deepEqual(evaluar(...tokens), error('entrada_invalida'), JSON.stringify(tokens));
  }
  assert.deepEqual(agregarIva(), error('entrada_invalida'));
  assert.deepEqual(agregarIva(1000, '+'), error('entrada_invalida'));
});

test('accepts 15 digits per number and rejects 16 (RN-09)', () => {
  assertBasicas([
    [[123456789012345, '+', 1], 123456789012346],
    [[1234567.12345678, '+', 1], 1234568.12345678],
  ]);
  assert.deepEqual(evaluar(1234567890123456, '+', 1), error('limite_excedido'));
  assert.deepEqual(evaluar(12345678.12345678, '+', 1), error('limite_excedido'));
  assert.deepEqual(agregarIva(1234567890123456), error('limite_excedido'));
});

test('reports a result too large to be exact instead of approximating it', () => {
  assert.deepEqual(
    evaluar(999999999999999, '*', 999999999999999),
    error('limite_excedido'),
  );
  assert.deepEqual(
    agregarIva(999999999999999, '*', 999999999999999),
    error('limite_excedido'),
  );
});
