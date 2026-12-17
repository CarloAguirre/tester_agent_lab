import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import {
  CALCULATOR_CONTEXT,
  basica,
  descuento,
  failure,
  iva,
  keyEvent,
  loadCalculator,
  startWeb,
} from './support/web.mjs';

const web = await startWeb();
after(() => web.close());

const rowsOf = ({ breakdown }) =>
  breakdown.rows.map(({ label, amount, highlighted }) => [label, amount, Boolean(highlighted)]);

test('typing shows the operation and the number in Chilean format', async () => {
  const { initialState, press, viewOf } = await loadCalculator(web);
  assert.equal(viewOf(initialState).display, '0');

  const typed = viewOf(press(initialState, ...'1234.5'));
  assert.equal(typed.display, '1.234,5');

  const operation = viewOf(press(initialState, ...'1200+300'));
  assert.equal(operation.expression, '1.200 + 300');
  assert.equal(operation.display, '300');

  assert.equal(viewOf(press(initialState, ',')).display, '0,');
  assert.equal(viewOf(press(initialState, ...'1,2,3')).display, '1,23');
  assert.equal(viewOf(press(initialState, ...'007')).display, '7');
});

test('equals asks the service with the contract request and shows its answer (CU-01)', async () => {
  const { initialState, press, settle, viewOf } = await loadCalculator(web);
  const asked = press(initialState, ...'2+3*4', 'Enter');
  assert.deepEqual(asked.pending, { operacion: 'evaluar', tokens: [2, '+', 3, '*', 4] });

  const done = settle(asked, basica(14));
  assert.equal(done.pending, null);
  assert.equal(viewOf(done).display, '14');
  assert.equal(viewOf(done).expression, '2 + 3 × 4 =');
  assert.equal(viewOf(done).breakdown, null);

  const thirds = settle(press(initialState, ...'1000000/3='), basica(333333.33333333));
  assert.equal(viewOf(thirds).display, '333.333,33');
});

test('the interface shows the value of the service instead of computing one', async () => {
  const { initialState, press, settle, viewOf } = await loadCalculator(web);
  const done = settle(press(initialState, ...'2+3='), basica(77));
  assert.equal(viewOf(done).display, '77');
});

test('equals without an operation does not ask for a calculation', async () => {
  const { initialState, press, viewOf } = await loadCalculator(web);
  assert.equal(press(initialState, 'Enter').pending, null);

  const number = press(initialState, ...'25=');
  assert.equal(number.pending, null);
  assert.equal(viewOf(number).display, '25');
});

test('a second operator replaces the first (CU-01 A2)', async () => {
  const { initialState, press, viewOf } = await loadCalculator(web);
  const replaced = press(initialState, ...'5+*');
  assert.equal(viewOf(replaced).expression, '5 ×');
  assert.deepEqual(press(replaced, ...'2=').pending, {
    operacion: 'evaluar',
    tokens: [5, '*', 2],
  });
});

test('after a result, a digit starts over and an operator continues from it (CU-01 A6, A7)', async () => {
  const { initialState, press, settle, viewOf } = await loadCalculator(web);
  const done = settle(press(initialState, ...'2+3='), basica(5));

  const restarted = viewOf(press(done, '8'));
  assert.equal(restarted.display, '8');
  assert.equal(restarted.expression, '8');

  assert.deepEqual(press(done, ...'*4=').pending, { operacion: 'evaluar', tokens: [5, '*', 4] });
});

test('incomplete or invalid input explains the problem and keeps the operation', async () => {
  const { initialState, press, settle, viewOf } = await loadCalculator(web);
  const result = settle(press(initialState, ...'2+3='), basica(5));
  const cases = [
    [initialState, ['+'], 'Primero ingresa un número.', '0'],
    [press(initialState, ...'12*'), ['Enter'], 'Falta un número después de ×.', '12'],
    [press(initialState, ...'12-'), ['='], 'Falta un número después de −.', '12'],
    [initialState, ['%'], 'Ingresa el porcentaje antes de %.', '0'],
    [result, ['%'], 'Elige una operación antes de %.', '5'],
    [initialState, ['i'], 'Ingresa un monto antes de usar IVA.', '0'],
    [press(initialState, ...'12+'), ['I'], 'Ingresa un monto antes de usar IVA.', '12'],
    [initialState, ['D'], 'Ingresa el monto y luego Descuento.', '0'],
    [press(initialState, ...'123456789012345'), ['6'], 'Máximo 15 dígitos por número.', '123.456.789.012.345'],
  ];
  for (const [before, keys, text, display] of cases) {
    const state = press(before, ...keys);
    const view = viewOf(state);
    assert.deepEqual(view.message, { text, tone: 'err' });
    assert.equal(view.display, display, text);
    assert.equal(view.expression, viewOf(before).expression, text);
    assert.equal(state.pending, null, text);
  }
});

test('the comma does not count towards the 15 digits (RN-09)', async () => {
  const { initialState, press, viewOf } = await loadCalculator(web);
  const full = press(initialState, ...'1234567890123,45');
  assert.equal(viewOf(full).display, '1.234.567.890.123,45');
  const exceeded = viewOf(press(full, '6'));
  assert.equal(exceeded.display, '1.234.567.890.123,45');
  assert.equal(exceeded.message.text, 'Máximo 15 dígitos por número.');
});

test('a percentage is sent as a token and must be followed by an operator (CU-05)', async () => {
  const { initialState, press, viewOf } = await loadCalculator(web);
  const percentage = press(initialState, ...'15%');
  assert.equal(viewOf(percentage).expression, '15%');

  const digit = viewOf(press(percentage, '8'));
  assert.deepEqual(digit.message, { text: 'Después de % elige una operación.', tone: 'err' });
  assert.equal(digit.expression, '15%');

  assert.deepEqual(press(percentage, ...'*80000=').pending, {
    operacion: 'evaluar',
    tokens: [15, '%', '*', 80000],
  });
});

test('adding IVA shows the total and highlights it in the breakdown (CU-02)', async () => {
  const { initialState, press, settle, viewOf } = await loadCalculator(web);
  const asked = press(initialState, ...'1000000', 'i');
  assert.deepEqual(asked.pending, { operacion: 'agregar_iva', tokens: [1000000] });

  const view = viewOf(settle(asked, iva(1190000, 1000000, 190000, 1190000)));
  assert.equal(view.display, '1.190.000');
  assert.equal(view.expression, '$ 1.000.000 + IVA 19% =');
  assert.equal(view.breakdown.title, 'Agregaste IVA a un monto neto');
  assert.deepEqual(rowsOf(view), [
    ['Neto', '$ 1.000.000', false],
    ['IVA 19%', '$ 190.000', false],
    ['Total', '$ 1.190.000', true],
  ]);
});

test('removing IVA shows the net amount and highlights it in the breakdown (CU-03)', async () => {
  const { initialState, press, settle, viewOf } = await loadCalculator(web);
  const asked = press(initialState, ...'1190000', 'I');
  assert.deepEqual(asked.pending, { operacion: 'quitar_iva', tokens: [1190000] });

  const view = viewOf(settle(asked, iva(1000000, 1000000, 190000, 1190000)));
  assert.equal(view.display, '1.000.000');
  assert.equal(view.expression, '$ 1.190.000 − IVA 19% =');
  assert.equal(view.breakdown.title, 'Quitaste el IVA a un monto total');
  assert.deepEqual(rowsOf(view), [
    ['Neto', '$ 1.000.000', true],
    ['IVA 19%', '$ 190.000', false],
    ['Total', '$ 1.190.000', false],
  ]);
});

test('IVA applies to the operation in progress and to a previous result (CU-02 A3)', async () => {
  const { initialState, press, settle } = await loadCalculator(web);
  assert.deepEqual(press(initialState, ...'800000+200000', 'i').pending, {
    operacion: 'agregar_iva',
    tokens: [800000, '+', 200000],
  });
  const done = settle(press(initialState, ...'2+3='), basica(5));
  assert.deepEqual(press(done, 'i').pending, { operacion: 'agregar_iva', tokens: [5] });
});

test('IVA on zero asks for an amount other than zero (CU-02 A2)', async () => {
  const { initialState, press, settle, viewOf } = await loadCalculator(web);
  const asked = press(initialState, '0', 'i');
  assert.deepEqual(asked.pending, { operacion: 'agregar_iva', tokens: [0] });
  const view = viewOf(settle(asked, failure('monto_cero')));
  assert.deepEqual(view.message, { text: 'Ingresa un monto distinto de cero.', tone: 'err' });
  assert.equal(view.display, '0');
});

test('discount mode asks for the percentage and shows the breakdown (CU-04)', async () => {
  const { initialState, press, settle, viewOf } = await loadCalculator(web);
  const mode = press(initialState, ...'850000', 'D');
  assert.equal(viewOf(mode).discountMode, true);
  assert.equal(
    viewOf(mode).message.text,
    'Ingresa el % de descuento sobre $ 850.000 y presiona =',
  );

  const asked = press(mode, ...'15', 'Enter');
  assert.deepEqual(asked.pending, { operacion: 'evaluar', tokens: [850000, '-', 15, '%'] });

  const view = viewOf(settle(asked, descuento(850000, 15, 127500, 722500)));
  assert.equal(view.discountMode, false);
  assert.equal(view.display, '722.500');
  assert.equal(view.expression, '850.000 − 15% =');
  assert.equal(view.breakdown.title, 'Descuento 15%');
  assert.deepEqual(rowsOf(view), [
    ['Monto base', '$ 850.000', false],
    ['Descuento 15%', '− $ 127.500', false],
    ['Total con descuento', '$ 722.500', true],
  ]);
});

test('the discount instruction stays visible while the percentage is typed, as in the mockup (CU-04)', async () => {
  const { initialState, press, settle, viewOf } = await loadCalculator(web);
  const instruction = {
    text: 'Ingresa el % de descuento sobre $ 850.000 y presiona =',
    tone: '',
  };
  const mode = press(initialState, ...'850000', 'D');
  for (const [keys, display] of [['1', '1'], ['12', '12'], ['12,5', '12,5']]) {
    const view = viewOf(press(mode, ...keys));
    assert.equal(view.display, display);
    assert.equal(view.discountMode, true);
    assert.deepEqual(view.message, instruction, `al escribir ${keys}`);
  }

  const corrected = viewOf(press(mode, ...'12', 'Backspace'));
  assert.equal(corrected.display, '1');
  assert.deepEqual(corrected.message, instruction, 'al corregir el porcentaje');

  const done = settle(press(mode, ...'15='), descuento(850000, 15, 127500, 722500));
  assert.equal(viewOf(done).message.text, '');
  assert.equal(viewOf(press(mode, '1', 'Escape')).message.text, '');
});

test('typing the discount with − and % sends the same request (CU-04 A2)', async () => {
  const { initialState, press } = await loadCalculator(web);
  assert.deepEqual(press(initialState, ...'850000-15%=').pending, {
    operacion: 'evaluar',
    tokens: [850000, '-', 15, '%'],
  });
});

test('a discount on an operation in progress asks for its base first (CU-04 A3)', async () => {
  const { initialState, press, settle, viewOf } = await loadCalculator(web);
  const asked = press(initialState, ...'800000+50000', 'D');
  assert.deepEqual(asked.pending, { operacion: 'evaluar', tokens: [800000, '+', 50000] });

  const mode = settle(asked, basica(850000));
  assert.equal(viewOf(mode).discountMode, true);
  assert.equal(
    viewOf(mode).message.text,
    'Ingresa el % de descuento sobre $ 850.000 y presiona =',
  );
  assert.deepEqual(press(mode, ...'15=').pending, {
    operacion: 'evaluar',
    tokens: [850000, '-', 15, '%'],
  });
});

test('dividing by zero shows the error until the operation is cleared or undone (RN-08)', async () => {
  const { initialState, press, settle, viewOf } = await loadCalculator(web);
  const failed = settle(press(initialState, ...'1/0='), failure('division_por_cero'));
  const view = viewOf(failed);
  assert.equal(view.error, true);
  assert.equal(view.display, 'No se puede dividir por cero.');
  assert.equal(view.expression, '1 ÷ 0');
  assert.deepEqual(view.message, {
    text: 'Revisa la operación o presiona C para empezar de nuevo.',
    tone: 'err',
  });

  const cleared = viewOf(press(failed, 'Escape'));
  assert.equal(cleared.error, false);
  assert.equal(cleared.display, '0');
  assert.equal(cleared.message.text, '');

  const undone = viewOf(press(failed, 'Ctrl+z'));
  assert.equal(undone.error, false);
  assert.equal(undone.expression, '1 ÷ 0');
});

test('backspace removes the last digit or operator and clears a result (CU-11)', async () => {
  const { initialState, press, settle, viewOf } = await loadCalculator(web);
  assert.equal(viewOf(press(initialState, ...'123', 'Backspace')).display, '12');
  assert.equal(viewOf(press(initialState, ...'5+', 'Backspace')).expression, '5');
  assert.equal(
    viewOf(press(initialState, ...'850000', 'D', 'Backspace')).discountMode,
    false,
  );

  const done = settle(press(initialState, ...'2+3='), basica(5));
  const cleared = viewOf(press(done, 'Backspace'));
  assert.equal(cleared.display, '0');
  assert.equal(cleared.expression, '');
});

test('undo restores the state before the last action, including an IVA calculation (RN-18)', async () => {
  const { initialState, press, settle, viewOf } = await loadCalculator(web);
  const done = settle(
    press(initialState, ...'1000000', 'i'),
    iva(1190000, 1000000, 190000, 1190000),
  );
  const undone = press(done, 'Ctrl+z');
  assert.equal(undone.pending, null);
  assert.equal(viewOf(undone).display, '1.000.000');
  assert.equal(viewOf(undone).breakdown, null);
  assert.deepEqual(viewOf(undone).message, { text: 'Se deshizo el último paso.', tone: 'ok' });

  assert.equal(viewOf(press(undone, 'Ctrl+z')).display, '100.000');
  assert.equal(viewOf(press(initialState, ...'42', 'Escape', 'Ctrl+z')).display, '42');
  assert.equal(
    viewOf(press(initialState, 'Ctrl+z')).message.text,
    'No hay nada que deshacer.',
  );
});

test('undo keeps the last 60 steps (RN-18)', async () => {
  const { initialState, press, viewOf } = await loadCalculator(web);
  const operators = Array.from({ length: 60 }, (_, index) => (index % 2 ? '-' : '+'));
  const after61Steps = press(initialState, '1', ...operators);

  const after60Undos = press(after61Steps, ...Array(60).fill('Ctrl+z'));
  assert.equal(viewOf(after60Undos).expression, '1');
  assert.equal(viewOf(after60Undos).message.text, 'Se deshizo el último paso.');

  const exhausted = viewOf(press(after60Undos, 'Ctrl+z'));
  assert.equal(exhausted.expression, '1');
  assert.equal(exhausted.message.text, 'No hay nada que deshacer.');
});

test('a late answer does not replace what the user did afterwards', async () => {
  const { initialState, press, settle, viewOf } = await loadCalculator(web);
  const asked = press(initialState, ...'2+3=');
  const moved = press(asked, 'Escape', '9');
  const late = settle(moved, basica(5), asked.pending);
  assert.equal(viewOf(late).display, '9');
});

test('an unavailable service keeps the input and the same request can be retried', async () => {
  const { initialState, press, settle, viewOf } = await loadCalculator(web);
  const failed = settle(press(initialState, ...'1000', 'i'), failure('servicio_no_disponible'));
  const view = viewOf(failed);
  assert.equal(view.message.tone, 'err');
  assert.match(view.message.text, /de nuevo|otra vez|reint/i);
  assert.equal(view.display, '1.000');
  assert.equal(view.breakdown, null);
  assert.equal(failed.pending, null);
  assert.deepEqual(press(failed, 'i').pending, { operacion: 'agregar_iva', tokens: [1000] });
});

test('an operator shows the partial result of the service (CU-01)', async () => {
  const { initialState, press, settle, viewOf } = await loadCalculator(web);
  const asked = press(initialState, ...'2+3*');
  assert.deepEqual(asked.pending, { operacion: 'evaluar', tokens: [2, '+', 3] });
  assert.equal(viewOf(asked).display, '3');

  const partial = settle(asked, basica(77));
  assert.equal(viewOf(partial).display, '77');
  assert.equal(viewOf(partial).expression, '2 + 3 ×');
  assert.deepEqual(press(partial, ...'4=').pending, {
    operacion: 'evaluar',
    tokens: [2, '+', 3, '*', 4],
  });
  assert.equal(viewOf(press(partial, 'Ctrl+z')).expression, '2 + 3');
});

test('a failed partial result does not interrupt the operation', async () => {
  const { initialState, press, settle, viewOf } = await loadCalculator(web);
  const view = viewOf(settle(press(initialState, ...'1/0+'), failure('division_por_cero')));
  assert.equal(view.error, false);
  assert.equal(view.display, '0');
  assert.equal(view.expression, '1 ÷ 0 +');
  assert.equal(view.message.text, '');
});

test('after dividing by zero, a digit replaces the divisor', async () => {
  const { initialState, press, settle, viewOf } = await loadCalculator(web);
  const failed = settle(press(initialState, ...'8/0='), failure('division_por_cero'));
  const corrected = press(failed, '2');
  assert.equal(viewOf(corrected).error, false);
  assert.equal(viewOf(corrected).expression, '8 ÷ 2');
  assert.deepEqual(press(corrected, '=').pending, {
    operacion: 'evaluar',
    tokens: [8, '/', 2],
  });
});

test('after removing an operator, the previous number can be edited (CU-11)', async () => {
  const { initialState, press, viewOf } = await loadCalculator(web);
  const edited = press(initialState, ...'1,5+', 'Backspace', '7');
  assert.equal(viewOf(edited).display, '1,57');
  assert.equal(viewOf(edited).expression, '1,57');
});

test('the copy buttons show the value in Chilean and plain format (RN-10)', async () => {
  const { initialState, press, settle, viewOf } = await loadCalculator(web);
  const integer = settle(press(initialState, ...'1000000+190000='), basica(1190000));
  assert.deepEqual(viewOf(integer).copy, { clp: '$ 1.190.000', plain: '1190000' });

  const decimal = settle(press(initialState, ...'1000000/3='), basica(333333.33333333));
  assert.deepEqual(viewOf(decimal).copy, { clp: '333.333,33', plain: '333333,33' });
});

test('physical keys follow RN-19', async () => {
  const { commandForKey } = await web.load('/src/calculator/keyboard.ts');
  const command = (name, context) =>
    commandForKey(keyEvent(name), { ...CALCULATOR_CONTEXT, ...context });

  const expected = [
    ['0', { type: 'digit', digit: '0' }],
    ['9', { type: 'digit', digit: '9' }],
    [',', { type: 'decimal' }],
    ['.', { type: 'decimal' }],
    ['+', { type: 'operator', operator: '+' }],
    ['-', { type: 'operator', operator: '-' }],
    ['*', { type: 'operator', operator: '*' }],
    ['x', { type: 'operator', operator: '*' }],
    ['/', { type: 'operator', operator: '/' }],
    ['%', { type: 'percent' }],
    ['Enter', { type: 'equals' }],
    ['=', { type: 'equals' }],
    ['Backspace', { type: 'backspace' }],
    ['Escape', { type: 'clear' }],
    ['Delete', { type: 'clear' }],
    ['i', { type: 'addVat' }],
    ['I', { type: 'removeVat' }],
    ['D', { type: 'discount' }],
    ['d', { type: 'dictate' }],
    ['l', { type: 'toggleSpeech' }],
    ['Ctrl+z', { type: 'undo' }],
    ['Ctrl+c', { type: 'copy', format: 'clp' }],
    ['Ctrl+C', { type: 'copy', format: 'plain' }],
    ['?', { type: 'openShortcuts' }],
  ];
  for (const [name, action] of expected) {
    assert.deepEqual(command(name), action, name);
    assert.equal(command(name, { dialogOpen: true }), null, `${name} con un diálogo abierto`);
  }

  assert.equal(command('Enter', { onButton: true }), null);
  assert.deepEqual(command('=', { onButton: true }), { type: 'equals' });
  assert.equal(command('Ctrl+c', { hasSelection: true }), null);
  assert.equal(command('Ctrl+i'), null);
  assert.equal(command('q'), null);
});
