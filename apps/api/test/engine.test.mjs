import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../dist/calculation/engine.js';

// El motor recibe una solicitud ya validada por parseCalculationRequest (el límite HTTP) y
// devuelve un CalculationResponse: un resultado o { error }. MAXIMO_DIGITOS y
// OPERACION_INCOMPLETA nacen en ese límite y se prueban en calculate-api.test.mjs.
// Cada valor esperado es literal y está calculado a mano desde las reglas RN-nn del contrato.

const basica = resultado => ({ resultado, tipo: 'basica', desglose: null });
const ivaAgregado = (neto, iva, total) => ({
  resultado: total,
  tipo: 'iva',
  desglose: { operacion: 'agregar', neto, iva, total },
});
const ivaQuitado = (neto, iva, total) => ({
  resultado: neto,
  tipo: 'iva',
  desglose: { operacion: 'quitar', neto, iva, total },
});
const dto = (porcentaje, base, descuento, total) => ({
  resultado: total,
  tipo: 'dto',
  desglose: { porcentaje, base, descuento, total },
});

const DIVISION_POR_CERO = { error: { codigo: 'DIVISION_POR_CERO', mensaje: 'No se puede dividir por cero.' } };
const MONTO_CERO = { error: { codigo: 'MONTO_CERO', mensaje: 'Ingresa un monto distinto de cero.' } };
const FUERA_DE_LIMITE = {
  error: { codigo: 'RESULTADO_FUERA_DE_LIMITE', mensaje: 'El resultado supera los 15 dígitos.' },
};

const evaluar = tokens => ({ operacion: 'evaluar', tokens });
const previsualizar = tokens => ({ operacion: 'previsualizar', tokens });
const agregarIva = tokens => ({ operacion: 'agregar_iva', tokens });
const quitarIva = tokens => ({ operacion: 'quitar_iva', tokens });
const descuento = (tokens, porcentaje) => ({ operacion: 'descuento', tokens, porcentaje });

function check(request, expected) {
  assert.deepEqual(calculate(request), expected, JSON.stringify(request));
}

test('evaluates × and ÷ before + and −, left to right (RN-05)', () => {
  check(evaluar(['2', '+', '3', '*', '4']), basica('14'));
  check(evaluar(['10', '-', '2', '*', '3', '/', '4']), basica('8.5'));
  check(evaluar(['2', '*', '3', '-', '8', '/', '2', '/', '2']), basica('4'));
  check(evaluar(['7', '-', '10']), basica('-3'));
});

test('calculates decimals exactly and returns normalized numbers', () => {
  check(evaluar(['0.1', '+', '0.2']), basica('0.3'));
  check(evaluar(['0.3', '-', '0.1']), basica('0.2'));
  check(evaluar(['1.1', '*', '1.1']), basica('1.21'));
  check(evaluar(['1.5', '*', '2']), basica('3'));
  // Sin "-0": el contrato no lo admite.
  check(evaluar(['-1', '*', '0']), basica('0'));
  check(evaluar(['0', '-', '0.000000001']), basica('0'));
  // La API devuelve el número exacto; 333.333,33 es su presentación chilena (RN-10) en la web.
  check(evaluar(['1000000', '/', '3']), basica('333333.33333333'));
});

test('keeps up to 8 decimals within 15 digits, rounding 0.5 toward +infinity', () => {
  check(evaluar(['2', '/', '3']), basica('0.66666667'));
  check(evaluar(['0', '-', '2', '/', '3']), basica('-0.66666667'));
  check(evaluar(['1', '/', '-3']), basica('-0.33333333'));
  // 8 dígitos enteros dejan espacio para 7 decimales.
  check(evaluar(['100000000', '/', '3']), basica('33333333.3333333'));
  // Medio en el noveno decimal: hacia +infinito, como Math.round en la maqueta.
  check(evaluar(['0.000000005']), basica('0.00000001'));
  check(evaluar(['0', '-', '0.000000005']), basica('0'));
  check(evaluar(['999999999999999', '+', '0.4']), basica('999999999999999'));
});

test('answers RESULTADO_FUERA_DE_LIMITE when the result does not fit in 15 digits', () => {
  check(evaluar(['999999999999999', '*', '10']), FUERA_DE_LIMITE);
  check(evaluar(['-999999999999999', '-', '1']), FUERA_DE_LIMITE);
  // Al redondear a entero, la parte entera pasa a 16 dígitos.
  check(evaluar(['999999999999999', '+', '0.6']), FUERA_DE_LIMITE);
});

test('applies percentages as RN-06 states', () => {
  check(evaluar(['200', '+', '10', '%']), basica('220'));
  // Mismo valor por RN-06; por ser exactamente base − p%, RN-07 lo clasifica como descuento.
  check(evaluar(['200', '-', '10', '%']), dto('10', '200', '20', '180'));
  check(evaluar(['15', '%', '*', '80000']), basica('12000'));
  check(evaluar(['10', '%']), basica('0.1'));
  check(evaluar(['200', '*', '10', '%']), basica('20'));
  check(evaluar(['100', '/', '50', '%']), basica('200'));
  // "a" es todo lo acumulado a la izquierda, incluido el último término cerrado.
  check(evaluar(['2', '*', '3', '+', '10', '%']), basica('6.6'));
  check(evaluar(['10', '-', '5', '+', '10', '%']), basica('5.5'));
  check(evaluar(['200', '+', '10', '%', '+', '10', '%']), basica('242'));
  // Primer factor de un producto vale b/100 (la maqueta da 3.100; prevalece RN-06).
  check(evaluar(['100', '+', '15', '%', '*', '200']), basica('130'));
});

test('resolves a long chain of percentages exactly', () => {
  // 1 duplicado 40 veces. Una aritmética racional sin simplificar no terminaría.
  const tokens = ['1'];
  for (let i = 0; i < 40; i++) tokens.push('+', '100', '%');
  check(evaluar(tokens), basica('1099511627776'));
});

test('classifies as discount only an evaluated base − p% (RN-07, CU-04 A2)', () => {
  check(evaluar(['850000', '-', '15', '%']), dto('15', '850000', '127500', '722500'));
  check(evaluar(['1001', '-', '50', '%']), dto('50', '1001', '500', '501'));

  check(evaluar(['850000', '+', '15', '%']), basica('977500'));
  check(evaluar(['800000', '+', '50000', '-', '15', '%']), basica('722500'));
  check(evaluar(['850000', '-', '15', '%', '*', '2']), basica('849999.7'));
  check(previsualizar(['850000', '-', '15', '%']), basica('722500'));
});

test('previews the operation in progress, ignoring a trailing operator', () => {
  check(previsualizar(['2', '+', '3']), basica('5'));
  check(previsualizar(['2', '+', '3', '*']), basica('5'));
  check(previsualizar(['200', '+', '10', '%', '-']), basica('220'));
  check(previsualizar(['5', '/', '0']), DIVISION_POR_CERO);
});

test('adds and removes 19% IVA with a breakdown in whole pesos (RN-01, RN-02, RN-03)', () => {
  check(agregarIva(['1000000']), ivaAgregado('1000000', '190000', '1190000'));
  check(agregarIva(['2000000']), ivaAgregado('2000000', '380000', '2380000'));
  check(quitarIva(['1190000']), ivaQuitado('1000000', '190000', '1190000'));
});

test('applies a percentage discount with its breakdown (RN-07)', () => {
  check(descuento(['850000'], '15'), dto('15', '850000', '127500', '722500'));
  check(descuento(['850000'], '12.5'), dto('12.5', '850000', '106250', '743750'));
});

test('evaluates the operation in progress before IVA or discount (CU-02 A3, CU-04 A3)', () => {
  check(agregarIva(['800000', '+', '200000']), ivaAgregado('1000000', '190000', '1190000'));
  check(quitarIva(['1000000', '+', '190000']), ivaQuitado('1000000', '190000', '1190000'));
  check(agregarIva(['200', '+', '10', '%']), ivaAgregado('220', '42', '262'));
  check(descuento(['800000', '+', '50000'], '15'), dto('15', '850000', '127500', '722500'));
});

test('rounds IVA and discounts to the peso, 0.5 upward, and the breakdown always adds up (RN-04)', () => {
  // Medio peso en el total: 50 × 1,19 = 59,5.
  check(agregarIva(['50']), ivaAgregado('50', '10', '60'));
  check(quitarIva(['59.5']), ivaQuitado('50', '10', '60'));
  // Medio peso en el neto: 100,5 → 101; total 119,595 → 120.
  check(agregarIva(['100.5']), ivaAgregado('101', '19', '120'));
  // Neto y total se redondean desde el valor exacto ("el cálculo interno usa decimales"):
  // 10,5 → 11 y 12,495 → 12; el IVA es la diferencia.
  check(agregarIva(['10.5']), ivaAgregado('11', '1', '12'));
  // 1.001 − 50% = 500,5 → 501; el descuento es la diferencia.
  check(descuento(['1001'], '50'), dto('50', '1001', '500', '501'));
  // Base 1.000,5 → 1.001; total 900,45 → 900.
  check(descuento(['1000.5'], '10'), dto('10', '1001', '101', '900'));
  // Con negativos, 0,5 va hacia +infinito: −500,5 → −500.
  check(descuento(['-1001'], '50'), dto('50', '-1001', '-501', '-500'));
});

test('answers MONTO_CERO when IVA applies to zero (CU-02 A2)', () => {
  check(agregarIva(['0']), MONTO_CERO);
  check(quitarIva(['5', '-', '5']), MONTO_CERO);
});

test('answers DIVISION_POR_CERO instead of a result (RN-08)', () => {
  check(evaluar(['5', '/', '0']), DIVISION_POR_CERO);
  check(evaluar(['0', '/', '0']), DIVISION_POR_CERO);
  check(evaluar(['1', '+', '5', '/', '0', '%']), DIVISION_POR_CERO);
  check(agregarIva(['5', '/', '0']), DIVISION_POR_CERO);
  check(quitarIva(['5', '/', '0']), DIVISION_POR_CERO);
  check(descuento(['5', '/', '0'], '10'), DIVISION_POR_CERO);
});

test('limits every figure of the breakdown to 15 digits', () => {
  // 840.336.134.453.781 × 1,19 = 999.999.999.999.999,39: el total cabe justo.
  check(agregarIva(['840336134453781']), ivaAgregado('840336134453781', '159663865546218', '999999999999999'));
  check(quitarIva(['999999999999999']), ivaQuitado('840336134453781', '159663865546218', '999999999999999'));
  // Un peso más de neto lleva el total a 16 dígitos.
  check(agregarIva(['840336134453782']), FUERA_DE_LIMITE);
  check(agregarIva(['999999999999999']), FUERA_DE_LIMITE);
  // El total (−999.999.999.999.999) cabe, pero el descuento tiene 16 dígitos.
  check(descuento(['999999999999999'], '200'), FUERA_DE_LIMITE);
});
