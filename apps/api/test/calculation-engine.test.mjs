import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../dist/calculation/engine.js';

// `calculate` recibe una petición ya validada por el parser y devuelve un CalculationResponse.
// Los valores esperados son literales de los casos de uso (CU), las reglas (RN) o un cálculo manual.

const evaluate = (...tokens) => ({ operation: 'evaluate', tokens });
const preview = (...tokens) => ({ operation: 'preview', tokens });
const addVat = (...tokens) => ({ operation: 'add-vat', tokens });
const removeVat = (...tokens) => ({ operation: 'remove-vat', tokens });
const discount = (percent, ...tokens) => ({ operation: 'discount', tokens, percent });

const basic = [
  ['precedencia de × sobre +', [2, '+', 3, '*', 4], 14, '2 + 3 × 4'],
  ['precedencia de ÷ sobre −', [2, '-', 6, '/', 4], 0.5, '2 − 6 ÷ 4'],
  ['restas de izquierda a derecha', [10, '-', 2, '-', 3], 5, '10 − 2 − 3'],
  ['× y ÷ de izquierda a derecha', [12, '/', 3, '*', 2], 8, '12 ÷ 3 × 2'],
  ['decimales sin error binario', [0.1, '+', 0.2], 0.3, '0,1 + 0,2'],
  ['cifras en formato chileno', [1234567.5, '+', 0.25], 1234567.75, '1.234.567,5 + 0,25'],
  ['horas por tarifa', [120, '*', 45000], 5400000, '120 × 45.000'],
  ['una división inexacta que se revierte', [1, '/', 3, '*', 3], 1, '1 ÷ 3 × 3'],

  ['suma de un porcentaje (CU-05 A1)', [200, '+', 10, '%'], 220, '200 + 10%'],
  ['resta de un porcentaje de todo lo acumulado', [100, '+', 50, '-', 10, '%'], 135, '100 + 50 − 10%'],
  ['porcentaje sobre un producto acumulado', [2, '*', 100, '+', 10, '%'], 220, '2 × 100 + 10%'],
  ['porcentaje como primer factor (CU-05)', [15, '%', '*', 80000], 12000, '15% × 80.000'],
  ['porcentaje como primer factor después de + (RN-06)', [200, '+', 10, '%', '*', 50], 205, '200 + 10% × 50'],
  ['porcentaje como segundo factor', [200, '*', 10, '%'], 20, '200 × 10%'],
  ['porcentaje como divisor', [200, '/', 10, '%'], 2000, '200 ÷ 10%'],
  ['porcentaje solo', [10, '%'], 0.1, '10%'],
  ['descuento seguido de otra operación, que ya no es dto', [850000, '-', 15, '%', '+', 1], 722501, '850.000 − 15% + 1'],
];

for (const [name, tokens, value, expression] of basic) {
  test(`evalúa ${name}`, () => {
    assert.deepEqual(calculate(evaluate(...tokens)), {
      ok: true,
      result: { kind: 'basica', expression, value },
    });
  });
}

const values = [
  ['1.000.000 ÷ 3 con 8 decimales', evaluate(1000000, '/', 3), 333333.33333333],
  ['2 ÷ 3 redondeado en el octavo decimal', evaluate(2, '/', 3), 0.66666667],
  ['100.000.000 ÷ 3 con 15 dígitos en total (RN-09)', evaluate(100000000, '/', 3), 33333333.3333333],
  ['un número negativo encadenado', evaluate(-3, '+', 10), 7],
  ['un resultado negativo', evaluate(3, '-', 10), -7],
  ['cero sin signo', evaluate(0, '*', -5), 0],
  ['el mayor resultado de 15 dígitos', evaluate(999999999999998, '+', 1), 999999999999999],
  ['un paso intermedio sobre 15 dígitos', evaluate(999999999999999, '*', 1000, '/', 1000), 999999999999999],
  // Si cada porcentaje duplicara el tamaño de la fracción, esta operación no terminaría.
  ['una cadena larga de porcentajes', evaluate(1000, ...Array(500).fill(['+', 0, '%']).flat()), 1000],
  ['la vista previa de un número', preview(5), 5],
  ['la vista previa de un descuento, ya redondeada', preview(10, '-', 25, '%'), 8],
];

for (const [name, request, value] of values) {
  test(`entrega ${name}`, () => {
    const response = calculate(request);
    assert.equal(response.ok, true);
    assert.equal(response.result.value, value);
  });
}

test('la vista previa ignora el operador pendiente al calcular y lo conserva en la expresión', () => {
  assert.deepEqual(calculate(preview(5, '+', 3, '*')), {
    ok: true,
    result: { kind: 'basica', expression: '5 + 3 ×', value: 8 },
  });
});

const vat = [
  ['agrega IVA a 1.000.000 (CU-02)', addVat(1000000), '$ 1.000.000 + IVA 19%', 1190000,
    { direction: 'add', net: 1000000, vat: 190000, total: 1190000 }],
  ['agrega IVA a una operación en curso (CU-02 A3)', addVat(800000, '+', 200000), '$ 1.000.000 + IVA 19%', 1190000,
    { direction: 'add', net: 1000000, vat: 190000, total: 1190000 }],
  ['quita IVA a 1.190.000 (CU-03)', removeVat(1190000), '$ 1.190.000 − IVA 19%', 1000000,
    { direction: 'remove', net: 1000000, vat: 190000, total: 1190000 }],
  ['quita IVA a una operación en curso', removeVat(1000000, '+', 190000), '$ 1.190.000 − IVA 19%', 1000000,
    { direction: 'remove', net: 1000000, vat: 190000, total: 1190000 }],
  // 100 ÷ 1,19 = 84,03…
  ['quita IVA a un monto que no divide exacto', removeVat(100), '$ 100 − IVA 19%', 84,
    { direction: 'remove', net: 84, vat: 16, total: 100 }],
  // 50 × 1,19 = 59,5
  ['redondea medio peso hacia arriba', addVat(50), '$ 50 + IVA 19%', 60,
    { direction: 'add', net: 50, vat: 10, total: 60 }],
  // Neto 0,5 → 1 y total 0,595 → 1: el IVA sale de la resta, no de redondear 0,095.
  ['obtiene el IVA de las cifras redondeadas', addVat(0.5), '$ 1 + IVA 19%', 1,
    { direction: 'add', net: 1, vat: 0, total: 1 }],
  // 1,005 × 100 = 100,5 exacto; en coma flotante da 100,49999999999999 y se redondearía a 100.
  ['no pierde un medio peso por error binario', addVat(1.005, '*', 100), '$ 101 + IVA 19%', 120,
    { direction: 'add', net: 101, vat: 19, total: 120 }],
];

for (const [name, request, expression, value, breakdown] of vat) {
  test(name, () => {
    assert.deepEqual(calculate(request), {
      ok: true,
      result: { kind: 'iva', expression, value, breakdown },
    });
  });
}

test('redondea medios pesos negativos hacia +∞ (RN-04)', () => {
  const response = calculate(addVat(-50));
  assert.equal(response.ok, true);
  assert.equal(response.result.value, -59);
  assert.deepEqual(response.result.breakdown, { direction: 'add', net: -50, vat: -9, total: -59 });
});

const discounts = [
  ['aplica 15% sobre 850.000 (CU-04)', discount(15, 850000), '850.000 − 15%', 722500,
    { base: 850000, percent: 15, discount: 127500, total: 722500 }],
  ['clasifica como descuento base − p % tecleado (CU-04 A2)', evaluate(850000, '-', 15, '%'), '850.000 − 15%', 722500,
    { base: 850000, percent: 15, discount: 127500, total: 722500 }],
  ['evalúa primero la operación en curso (CU-04 A3)', discount(15, 800000, '+', 50000), '850.000 − 15%', 722500,
    { base: 850000, percent: 15, discount: 127500, total: 722500 }],
  ['descuenta 10% de 200', evaluate(200, '-', 10, '%'), '200 − 10%', 180,
    { base: 200, percent: 10, discount: 20, total: 180 }],
  // Total 7,5 → 8; el descuento es 10 − 8, no 2,5 redondeado a 3.
  ['suma exacto con medio peso', discount(25, 10), '10 − 25%', 8,
    { base: 10, percent: 25, discount: 2, total: 8 }],
  // Base 10,5 → 11 y total 5,25 → 5.
  ['suma exacto con una base decimal', discount(50, 10.5), '10,5 − 50%', 5,
    { base: 11, percent: 50, discount: 6, total: 5 }],
  // 999 × 0,6667 = 666,03…
  ['suma exacto con un porcentaje decimal', discount(33.33, 999), '999 − 33,33%', 666,
    { base: 999, percent: 33.33, discount: 333, total: 666 }],
  ['descuenta el 100%', discount(100, 850000), '850.000 − 100%', 0,
    { base: 850000, percent: 100, discount: 850000, total: 0 }],
];

for (const [name, request, expression, value, breakdown] of discounts) {
  test(`descuento: ${name}`, () => {
    assert.deepEqual(calculate(request), {
      ok: true,
      result: { kind: 'dto', expression, value, breakdown },
    });
  });
}

test('descuento: conserva la base exacta de una división inexacta', () => {
  const response = calculate(discount(10, 1000000, '/', 3));
  assert.equal(response.ok, true);
  assert.equal(response.result.value, 300000);
  assert.deepEqual(response.result.breakdown, { base: 333333, percent: 10, discount: 33333, total: 300000 });
});

const errors = [
  ['dividir por cero (RN-08)', evaluate(5, '/', 0), 'DIVISION_BY_ZERO'],
  ['cero dividido por cero', evaluate(0, '/', 0), 'DIVISION_BY_ZERO'],
  ['dividir por 0%', evaluate(5, '/', 0, '%'), 'DIVISION_BY_ZERO'],
  ['dividir por cero en la vista previa', preview(5, '/', 0, '+'), 'DIVISION_BY_ZERO'],
  ['dividir por cero antes del IVA', addVat(5, '/', 0), 'DIVISION_BY_ZERO'],
  ['dividir por cero en la base de un descuento', discount(15, 5, '/', 0), 'DIVISION_BY_ZERO'],

  ['agregar IVA a cero (CU-02 A2)', addVat(0), 'ZERO_AMOUNT'],
  ['quitar IVA a cero', removeVat(0), 'ZERO_AMOUNT'],
  // En coma flotante 0,3 − 0,1 − 0,2 no da cero.
  ['agregar IVA a una operación que da cero', addVat(0.3, '-', 0.1, '-', 0.2), 'ZERO_AMOUNT'],

  ['un resultado de 16 dígitos', evaluate(999999999999999, '+', 1), 'RESULT_OUT_OF_RANGE'],
  ['un resultado negativo de 16 dígitos', evaluate(-999999999999999, '-', 1), 'RESULT_OUT_OF_RANGE'],
  ['un resultado que llega a 16 dígitos al redondear', evaluate(999999999999999, '+', 0.6), 'RESULT_OUT_OF_RANGE'],
  ['un producto muy grande', evaluate(999999999999999, '*', 999999999999999), 'RESULT_OUT_OF_RANGE'],
  ['un total con IVA de 16 dígitos', addVat(999999999999999), 'RESULT_OUT_OF_RANGE'],
  ['una base de descuento de 16 dígitos', discount(50, 999999999999999, '+', 1), 'RESULT_OUT_OF_RANGE'],
];

for (const [name, request, code] of errors) {
  test(`devuelve ${code}: ${name}`, () => {
    assert.deepEqual(calculate(request), { ok: false, error: { code } });
  });
}
