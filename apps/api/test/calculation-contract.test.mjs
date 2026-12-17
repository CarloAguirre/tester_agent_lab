import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCalculationRequest } from '@test-app/contracts';

// Se prueba el paquete compilado con cuerpos ya deserializados, como los entrega el límite HTTP.

const accepted = [
  ['operación básica', { operation: 'evaluate', tokens: [120, '*', 45000] }],
  ['las cuatro operaciones encadenadas', { operation: 'evaluate', tokens: [1, '+', 2, '-', 3, '*', 4, '/', 5] }],
  ['porcentaje como primer factor (CU-05)', { operation: 'evaluate', tokens: [15, '%', '*', 80000] }],
  ['porcentaje sobre lo acumulado (CU-05 A1)', { operation: 'evaluate', tokens: [200, '+', 10, '%'] }],
  ['descuento escrito con el teclado (CU-04 A2)', { operation: 'evaluate', tokens: [850000, '-', 15, '%'] }],
  ['división por cero, que se resuelve al calcular', { operation: 'evaluate', tokens: [5, '/', 0] }],
  ['resultado negativo encadenado', { operation: 'evaluate', tokens: [-3, '+', 10] }],
  ['vista previa de un número', { operation: 'preview', tokens: [5] }],
  ['vista previa con operador pendiente', { operation: 'preview', tokens: [5, '+', 3, '*'] }],
  ['agregar IVA a un monto', { operation: 'add-vat', tokens: [1000000] }],
  ['agregar IVA a una operación en curso (CU-02 A3)', { operation: 'add-vat', tokens: [800000, '+', 200000] }],
  ['quitar IVA', { operation: 'remove-vat', tokens: [1190000] }],
  ['descuento', { operation: 'discount', tokens: [850000], percent: 15 }],
  ['descuento sobre una operación en curso (CU-04 A3)', { operation: 'discount', tokens: [800000, '+', 50000], percent: 12.5 }],
  ['15 dígitos enteros', { operation: 'evaluate', tokens: [999999999999999, '+', 1] }],
  ['15 dígitos con decimales', { operation: 'evaluate', tokens: [33333333.3333333, '+', 1] }],
  ['signo que no cuenta como dígito', { operation: 'evaluate', tokens: [-999999999999999, '+', 1] }],
  ['decimal que JavaScript serializa con exponente', { operation: 'evaluate', tokens: [0.0000001, '+', 1] }],
];

for (const [name, request] of accepted) {
  test(`acepta ${name}`, () => {
    assert.deepEqual(parseCalculationRequest(structuredClone(request)), { ok: true, request });
  });
}

const evaluate = (...tokens) => ({ operation: 'evaluate', tokens });

const rejected = [
  ['cuerpo null', null, { code: 'MALFORMED_REQUEST' }],
  ['cuerpo undefined', undefined, { code: 'MALFORMED_REQUEST' }],
  ['cuerpo de texto', 'evaluate', { code: 'MALFORMED_REQUEST' }],
  ['cuerpo arreglo', [], { code: 'MALFORMED_REQUEST' }],
  ['cuerpo sin operación', { tokens: [5] }, { code: 'MALFORMED_REQUEST' }],
  ['operación desconocida', { operation: 'sqrt', tokens: [5] }, { code: 'MALFORMED_REQUEST' }],
  ['operación heredada de Object', { operation: 'toString', tokens: [5] }, { code: 'MALFORMED_REQUEST' }],
  ['cuerpo sin tokens', { operation: 'evaluate' }, { code: 'MALFORMED_REQUEST' }],
  ['tokens que no son un arreglo', { operation: 'evaluate', tokens: '5+3' }, { code: 'MALFORMED_REQUEST' }],
  ['tasa de IVA enviada por el cliente (RN-01)', { operation: 'add-vat', tokens: [1000], rate: 0.1 }, { code: 'MALFORMED_REQUEST' }],
  ['percent fuera de un descuento', { operation: 'add-vat', tokens: [1000], percent: 10 }, { code: 'MALFORMED_REQUEST' }],
  ['descuento sin percent', { operation: 'discount', tokens: [1000] }, { code: 'MALFORMED_REQUEST' }],
  ['descuento con percent de texto', { operation: 'discount', tokens: [1000], percent: '15' }, { code: 'MALFORMED_REQUEST' }],

  ['operador desconocido', evaluate(2, '^', 3), { code: 'UNKNOWN_TOKEN' }],
  ['token heredado de Object', evaluate(2, 'constructor', 3), { code: 'UNKNOWN_TOKEN' }],
  ['número enviado como texto', evaluate('2', '+', 3), { code: 'UNKNOWN_TOKEN' }],
  ['token null', evaluate(null, '+', 3), { code: 'UNKNOWN_TOKEN' }],
  ['token objeto', evaluate({ value: 2 }, '+', 3), { code: 'UNKNOWN_TOKEN' }],

  ['NaN', evaluate(NaN, '+', 1), { code: 'INVALID_NUMBER' }],
  ['Infinity', evaluate(1, '+', Infinity), { code: 'INVALID_NUMBER' }],
  ['número JSON que desborda', JSON.parse('{"operation":"evaluate","tokens":[1e999,"+",1]}'), { code: 'INVALID_NUMBER' }],
  ['percent no finito', { operation: 'discount', tokens: [1000], percent: Infinity }, { code: 'INVALID_NUMBER' }],

  ['16 dígitos enteros (RN-09)', evaluate(1000000000000000, '+', 1), { code: 'TOO_MANY_DIGITS' }],
  ['16 dígitos negativos', evaluate(-1000000000000000, '+', 1), { code: 'TOO_MANY_DIGITS' }],
  ['16 dígitos con decimales', evaluate(33333333.33333333, '+', 1), { code: 'TOO_MANY_DIGITS' }],
  ['número grande que se serializa con exponente', evaluate(1e21, '+', 1), { code: 'TOO_MANY_DIGITS' }],
  ['percent de 16 dígitos', { operation: 'discount', tokens: [1000], percent: 1000000000000000 }, { code: 'TOO_MANY_DIGITS' }],

  ['evaluar sin tokens', evaluate(), { code: 'INCOMPLETE_SEQUENCE' }],
  ['vista previa sin tokens', { operation: 'preview', tokens: [] }, { code: 'INCOMPLETE_SEQUENCE' }],
  ['IVA sin monto (CU-02 A1)', { operation: 'add-vat', tokens: [] }, { code: 'INCOMPLETE_SEQUENCE' }],
  ['descuento sin monto (CU-04 A1)', { operation: 'discount', tokens: [], percent: 15 }, { code: 'INCOMPLETE_SEQUENCE' }],
  ['operador sin número previo', evaluate('*', 3), { code: 'INCOMPLETE_SEQUENCE' }],
  ['vista previa con solo un operador', { operation: 'preview', tokens: ['+'] }, { code: 'INCOMPLETE_SEQUENCE' }],
  ['% sin número previo', evaluate('%'), { code: 'INCOMPLETE_SEQUENCE' }],
  // El operador pendiente permite mostrar "Falta un número después de ×." (CU-01 A3).
  ['operador final al evaluar', evaluate(5, '*'), { code: 'INCOMPLETE_SEQUENCE', operator: '*' }],
  ['operador final al agregar IVA', { operation: 'add-vat', tokens: [5, '+'] }, { code: 'INCOMPLETE_SEQUENCE', operator: '+' }],
  ['operador final al quitar IVA', { operation: 'remove-vat', tokens: [5, '/'] }, { code: 'INCOMPLETE_SEQUENCE', operator: '/' }],
  ['operador final en un descuento', { operation: 'discount', tokens: [5, '-'], percent: 15 }, { code: 'INCOMPLETE_SEQUENCE', operator: '-' }],
  ['dos operadores seguidos', evaluate(5, '+', '*', 3), { code: 'INCOMPLETE_SEQUENCE', operator: '+' }],
  ['% después de un operador', evaluate(5, '+', '%'), { code: 'INCOMPLETE_SEQUENCE', operator: '+' }],

  ['dos números seguidos', evaluate(5, 3), { code: 'INVALID_SEQUENCE' }],
  ['número justo después de % (CU-05 A4)', evaluate(5, '%', 3), { code: 'INVALID_SEQUENCE' }],
  ['% repetido', evaluate(5, '%', '%'), { code: 'INVALID_SEQUENCE' }],
];

for (const [name, body, error] of rejected) {
  test(`rechaza ${name} con ${error.code}`, () => {
    assert.deepEqual(parseCalculationRequest(body), { ok: false, error });
  });
}
