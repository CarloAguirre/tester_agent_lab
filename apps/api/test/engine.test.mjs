import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../dist/calculation/engine.js';

const typed = valor => ({ tipo: 'numero', origen: 'ingresado', valor });
const reused = valor => ({ tipo: 'numero', origen: 'resultado', valor });
const op = operador => ({ tipo: 'operador', operador });
const percent = { tipo: 'porcentaje' };

const evaluate = (...tokens) => calculate({ comando: 'evaluar', tokens });
const addVat = (...tokens) => calculate({ comando: 'agregar_iva', tokens });
const removeVat = (...tokens) => calculate({ comando: 'quitar_iva', tokens });

const basic = (valor, expresion) => ({ ok: true, resultado: { tipo: 'basica', valor, expresion } });
const failure = error => ({ ok: false, error });

function assertBasicValue(response, valor, label) {
  assert.equal(response.ok, true, label);
  assert.deepEqual(
    { tipo: response.resultado.tipo, valor: response.resultado.valor },
    { tipo: 'basica', valor },
    label,
  );
}

test('RN-05: × and ÷ are calculated before + and −', () => {
  assert.deepEqual(evaluate(typed('2'), op('+'), typed('3'), op('*'), typed('4')), basic('14', '2 + 3 × 4'));
  assert.deepEqual(evaluate(typed('20'), op('-'), typed('8'), op('/'), typed('4')), basic('18', '20 − 8 ÷ 4'));
  assert.deepEqual(
    evaluate(typed('2'), op('*'), typed('3'), op('+'), typed('4'), op('*'), typed('5')),
    basic('26', '2 × 3 + 4 × 5'),
  );
});

test('operators of the same precedence are applied from left to right', () => {
  assertBasicValue(evaluate(typed('10'), op('-'), typed('3'), op('-'), typed('2')), '5', '10 - 3 - 2');
  assertBasicValue(evaluate(typed('100'), op('/'), typed('10'), op('/'), typed('5')), '2', '100 / 10 / 5');
  assertBasicValue(evaluate(typed('8'), op('/'), typed('4'), op('*'), typed('2')), '4', '8 / 4 * 2');
});

test('decimal arithmetic is exact', () => {
  assert.deepEqual(evaluate(typed('0.1'), op('+'), typed('0.2')), basic('0.3', '0,1 + 0,2'));
  assertBasicValue(evaluate(typed('1.1'), op('*'), typed('1.1')), '1.21', '1.1 * 1.1');
  assertBasicValue(evaluate(typed('1'), op('/'), typed('3'), op('*'), typed('3')), '1', '1 / 3 * 3');
  assertBasicValue(
    evaluate(typed('999999999999999'), op('*'), typed('999999999999999')),
    '999999999999998000000000000001',
    'largest product of two typed integers',
  );
  assertBasicValue(
    evaluate(reused('999999999999998000000000000001'), op('+'), typed('1')),
    '999999999999998000000000000002',
    'chained result above 15 digits',
  );
});

test('a basic result keeps up to 8 decimals, rounding half towards +infinity', () => {
  assert.deepEqual(
    evaluate(typed('1000000'), op('/'), typed('3')),
    basic('333333.33333333', '1.000.000 ÷ 3'),
  );
  assertBasicValue(evaluate(typed('2'), op('/'), typed('3')), '0.66666667', '2 / 3');
  assertBasicValue(evaluate(typed('0.000000005'), op('*'), typed('1')), '0.00000001', 'positive half');
  assertBasicValue(evaluate(reused('-0.000000015'), op('*'), typed('1')), '-0.00000001', 'negative half');
  assertBasicValue(evaluate(reused('-0.000000005'), op('*'), typed('1')), '0', 'never "-0"');
});

test('negative results and operands keep their sign', () => {
  assertBasicValue(evaluate(typed('3'), op('-'), typed('5')), '-2', '3 - 5');
  assertBasicValue(evaluate(reused('-5'), op('+'), typed('8')), '3', '-5 + 8');
  assertBasicValue(evaluate(reused('-1'), op('/'), typed('3')), '-0.33333333', '-1 / 3');
  assertBasicValue(evaluate(typed('10'), op('/'), reused('-4')), '-2.5', '10 / -4');
});

test('a single number is worth that number', () => {
  assert.deepEqual(evaluate(typed('80000')), basic('80000', '80.000'));
});

test('the expression uses Chilean format, also for four-digit numbers', () => {
  assert.deepEqual(evaluate(typed('1000'), op('-'), typed('100')), basic('900', '1.000 − 100'));
  assert.deepEqual(
    evaluate(reused('333333.33333333'), op('*'), typed('3')),
    basic('999999.99999999', '333.333,33333333 × 3'),
  );
});

test('RN-06: a percentage after + or − applies to everything accumulated on its left', () => {
  assert.deepEqual(evaluate(typed('200'), op('+'), typed('10'), percent), basic('220', '200 + 10%'));
  assertBasicValue(
    evaluate(typed('100'), op('+'), typed('50'), percent, op('+'), typed('10'), percent),
    '165',
    '100 + 50% + 10%',
  );
  assertBasicValue(
    evaluate(typed('2'), op('*'), typed('3'), op('+'), typed('10'), percent),
    '6.6',
    '2 * 3 + 10%',
  );
});

test('RN-06: a percentage alone or as a factor is worth b/100', () => {
  assert.deepEqual(
    evaluate(typed('15'), percent, op('*'), typed('80000')),
    basic('12000', '15% × 80.000'),
  );
  assertBasicValue(evaluate(typed('80000'), op('*'), typed('15'), percent), '12000', '80000 * 15%');
  assertBasicValue(evaluate(typed('100'), op('/'), typed('50'), percent), '200', '100 / 50%');
  assertBasicValue(evaluate(typed('5'), percent), '0.05', '5%');
  assertBasicValue(
    evaluate(typed('100'), op('+'), typed('10'), percent, op('*'), typed('50')),
    '105',
    '100 + 10% * 50',
  );
  assertBasicValue(
    evaluate(typed('100'), op('+'), typed('10'), percent, op('/'), typed('2')),
    '100.05',
    '100 + 10% / 2',
  );
});

test('the longest chain of percentages is calculated without exponential growth', () => {
  const tokens = [typed('100')];
  for (let i = 0; i < 66; i++) tokens.push(op('+'), typed('0'), percent);
  assertBasicValue(evaluate(...tokens), '100', '100 + 0% (66 times)');
});

test('RN-07: base − p % is a discount with its breakdown', () => {
  assert.deepEqual(evaluate(typed('850000'), op('-'), typed('15'), percent), {
    ok: true,
    resultado: {
      tipo: 'dto',
      valor: '722500',
      expresion: '850.000 − 15%',
      desglose: { base: '850000', porcentaje: '15', descuento: '127500', total: '722500' },
    },
  });
  assert.deepEqual(evaluate(typed('200'), op('-'), typed('10'), percent), {
    ok: true,
    resultado: {
      tipo: 'dto',
      valor: '180',
      expresion: '200 − 10%',
      desglose: { base: '200', porcentaje: '10', descuento: '20', total: '180' },
    },
  });
  assert.deepEqual(evaluate(reused('1000'), op('-'), typed('12.5'), percent), {
    ok: true,
    resultado: {
      tipo: 'dto',
      valor: '875',
      expresion: '1.000 − 12,5%',
      desglose: { base: '1000', porcentaje: '12.5', descuento: '125', total: '875' },
    },
  });
});

test('RN-07: any other operation with a percentage or a subtraction is basic', () => {
  assert.deepEqual(
    evaluate(typed('850000'), op('+'), typed('15'), percent),
    basic('977500', '850.000 + 15%'),
  );
  assert.deepEqual(
    evaluate(typed('1000'), op('-'), typed('100'), op('-'), typed('10'), percent),
    basic('810', '1.000 − 100 − 10%'),
  );
  assert.deepEqual(
    evaluate(typed('850000'), op('-'), typed('15'), percent, op('*'), typed('1')),
    basic('849999.85', '850.000 − 15% × 1'),
  );
  assert.deepEqual(
    evaluate(typed('50'), percent, op('-'), typed('10'), percent),
    basic('0.45', '50% − 10%'),
  );
});

test('RN-04: a discount rounds base and total to the peso and the breakdown adds up', () => {
  const cases = [
    // Exact total 7.5: half rounds up.
    ['15', '50', { base: '15', porcentaje: '50', descuento: '7', total: '8' }],
    // Exact total 5.25. Rounding the discount on its own would give 5 and 11 − 5 ≠ 5.
    ['10.5', '50', { base: '11', porcentaje: '50', descuento: '6', total: '5' }],
  ];
  for (const [base, rate, desglose] of cases) {
    const response = evaluate(typed(base), op('-'), typed(rate), percent);
    assert.equal(response.ok, true, base);
    assert.equal(response.resultado.tipo, 'dto', base);
    assert.equal(response.resultado.valor, desglose.total, base);
    assert.deepEqual(response.resultado.desglose, desglose, base);
  }
});

test('RN-02: adding VAT to a net amount returns net, VAT and total', () => {
  assert.deepEqual(addVat(typed('1000000')), {
    ok: true,
    resultado: {
      tipo: 'iva',
      valor: '1190000',
      expresion: '$ 1.000.000 + IVA 19%',
      desglose: { operacion: 'agregar', neto: '1000000', iva: '190000', total: '1190000' },
    },
  });
});

test('RN-03: removing VAT from a total returns net, VAT and total', () => {
  assert.deepEqual(removeVat(typed('1190000')), {
    ok: true,
    resultado: {
      tipo: 'iva',
      valor: '1000000',
      expresion: '$ 1.190.000 − IVA 19%',
      desglose: { operacion: 'quitar', neto: '1000000', iva: '190000', total: '1190000' },
    },
  });
});

test('RN-04: VAT rounds net and total to the peso and the breakdown adds up', () => {
  const cases = [
    // Exact total 416.5: half rounds up.
    [addVat(typed('350')), '417', { operacion: 'agregar', neto: '350', iva: '67', total: '417' }],
    // Exact total 12.495: calculated from 10.5, not from the rounded net.
    [addVat(typed('10.5')), '12', { operacion: 'agregar', neto: '11', iva: '1', total: '12' }],
    // Exact net 840.33…
    [removeVat(typed('1000')), '840', { operacion: 'quitar', neto: '840', iva: '160', total: '1000' }],
    // Exact net 1000.42…
    [removeVat(typed('1190.5')), '1000', { operacion: 'quitar', neto: '1000', iva: '191', total: '1191' }],
    // Exact total −59.5: half rounds towards +infinity.
    [addVat(reused('-50')), '-59', { operacion: 'agregar', neto: '-50', iva: '-9', total: '-59' }],
  ];
  for (const [response, valor, desglose] of cases) {
    const label = JSON.stringify(desglose);
    assert.equal(response.ok, true, label);
    assert.equal(response.resultado.tipo, 'iva', label);
    assert.equal(response.resultado.valor, valor, label);
    assert.deepEqual(response.resultado.desglose, desglose, label);
  }
});

test('the VAT expression shows the base rounded to the peso', () => {
  const response = addVat(typed('1000.5'));
  assert.equal(response.ok, true);
  assert.equal(response.resultado.expresion, '$ 1.001 + IVA 19%');
});

test('VAT evaluates the operation in progress first', () => {
  assert.deepEqual(addVat(typed('800000'), op('+'), typed('200000')), {
    ok: true,
    resultado: {
      tipo: 'iva',
      valor: '1190000',
      expresion: '$ 1.000.000 + IVA 19%',
      desglose: { operacion: 'agregar', neto: '1000000', iva: '190000', total: '1190000' },
    },
  });
  assert.deepEqual(addVat(typed('1000'), op('-'), typed('10'), percent), {
    ok: true,
    resultado: {
      tipo: 'iva',
      valor: '1071',
      expresion: '$ 900 + IVA 19%',
      desglose: { operacion: 'agregar', neto: '900', iva: '171', total: '1071' },
    },
  });
});

test('VAT on an exact zero is an error, but not on an amount that rounds to zero', () => {
  const zero = failure({ codigo: 'monto_cero' });
  assert.deepEqual(addVat(typed('0')), zero);
  assert.deepEqual(removeVat(typed('0')), zero);
  assert.deepEqual(addVat(typed('5'), op('-'), typed('5')), zero);
  assert.deepEqual(addVat(typed('0.4')), {
    ok: true,
    resultado: {
      tipo: 'iva',
      valor: '0',
      expresion: '$ 0 + IVA 19%',
      desglose: { operacion: 'agregar', neto: '0', iva: '0', total: '0' },
    },
  });
});

test('RN-08: dividing by zero returns its error for every command', () => {
  const divisionByZero = failure({ codigo: 'division_por_cero' });
  assert.deepEqual(evaluate(typed('8'), op('/'), typed('0')), divisionByZero);
  assert.deepEqual(evaluate(typed('0'), op('/'), typed('0')), divisionByZero);
  assert.deepEqual(evaluate(typed('8'), op('/'), typed('0'), percent), divisionByZero);
  assert.deepEqual(evaluate(typed('1'), op('+'), typed('8'), op('/'), typed('0'), op('*'), typed('0')), divisionByZero);
  assert.deepEqual(addVat(typed('8'), op('/'), typed('0')), divisionByZero);
  assert.deepEqual(removeVat(typed('8'), op('/'), typed('0')), divisionByZero);
  assertBasicValue(evaluate(typed('0'), op('/'), typed('8')), '0', '0 / 8');
});

test('every figure of the response has at most 60 digits', () => {
  const sixtyNines = '9'.repeat(60);
  const tooLarge = failure({ codigo: 'limite_excedido', limite: 'digitos_resultado' });

  assertBasicValue(evaluate(reused(sixtyNines), op('+'), typed('0')), sixtyNines, '60 digits');
  assert.deepEqual(evaluate(reused(sixtyNines), op('+'), typed('1')), tooLarge);
  assert.deepEqual(addVat(reused(sixtyNines)), tooLarge);
  // 55 integer digits plus 8 decimals.
  assert.deepEqual(evaluate(reused('1' + '0'.repeat(54)), op('/'), typed('3')), tooLarge);
  // The total has 60 digits, but the discount of the breakdown has 61.
  assert.deepEqual(evaluate(reused('6' + '0'.repeat(59)), op('-'), typed('200'), percent), tooLarge);
});

test('the 60-digit limit does not apply to intermediate values', () => {
  const sixtyNines = '9'.repeat(60);
  assertBasicValue(
    evaluate(reused(sixtyNines), op('*'), typed('10'), op('/'), typed('10')),
    sixtyNines,
    'x * 10 / 10',
  );
});
