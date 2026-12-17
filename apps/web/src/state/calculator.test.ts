import { describe, expect, it } from 'vitest';
import type { CalculationResponse } from '@test-app/contracts';
import {
  initialState,
  selectView,
  transition,
  type CalculatorAction,
  type CalculatorState,
} from './calculator';

const CONTROLS: Record<string, CalculatorAction> = {
  ',': { type: 'decimal' },
  '+': { type: 'operator', operator: '+' },
  '-': { type: 'operator', operator: '-' },
  '*': { type: 'operator', operator: '*' },
  '/': { type: 'operator', operator: '/' },
  '%': { type: 'percent' },
  back: { type: 'backspace' },
  C: { type: 'clear' },
  undo: { type: 'undo' },
  discount: { type: 'discount' },
  '=': { type: 'equals' },
};

const pressFrom = (state: CalculatorState, ...keys: string[]) =>
  keys.reduce(
    (current, key) => transition(current, CONTROLS[key] ?? { type: 'digit', digit: key }),
    state,
  );

/** Lo que ve la persona. */
function seen(state: CalculatorState) {
  const view = selectView(state);
  return {
    display: view.display,
    // El espacio que sigue a un operador pendiente no es visible.
    expression: view.expression.trimEnd(),
    message: view.message?.text ?? '',
  };
}

/** Aplica las pulsaciones desde el estado inicial y devuelve lo que ve la persona. */
const press = (...keys: string[]) => seen(pressFrom(initialState, ...keys));

/** Entrega la respuesta del cálculo en curso; null si el motor no respondió. */
function settle(state: CalculatorState, response: CalculationResponse | null) {
  if (!state.pending) throw new Error('No hay un cálculo en curso');
  return transition(state, { type: 'settled', pending: state.pending, response });
}

const DIVISION_BY_ZERO: CalculationResponse = { ok: false, error: { code: 'DIVISION_BY_ZERO' } };

describe('ingreso de números', () => {
  it.each([
    ['sin pulsaciones', '', '0'],
    ['separa los miles', '1234567', '1.234.567'],
    ['no acumula ceros iniciales', '00', '0'],
    ['reemplaza el cero inicial', '05', '5'],
    ['completa el cero antes de la coma', ',', '0,'],
    ['conserva los ceros decimales', '12345,50', '12.345,50'],
    ['ignora una segunda coma', '1,5,2', '1,52'],
  ])('%s', (_case, keys, display) => {
    expect(press(...keys).display).toBe(display);
  });

  it('acepta 15 dígitos, sin contar la coma, y rechaza el siguiente', () => {
    expect(press(...'1234567890123,45')).toMatchObject({
      display: '1.234.567.890.123,45',
      message: '',
    });
    expect(press(...'1234567890123,456')).toMatchObject({
      display: '1.234.567.890.123,45',
      message: 'Máximo 15 dígitos por número.',
    });
  });

  it('el límite de dígitos es por número', () => {
    expect(press(...'123456789012345+6')).toMatchObject({
      display: '6',
      expression: '123.456.789.012.345 + 6',
      message: '',
    });
  });
});

describe('operadores y porcentaje', () => {
  it('muestra la operación con los símbolos de la maqueta y el número en edición', () => {
    expect(press(...'8-6*4/2')).toEqual({
      display: '2',
      expression: '8 − 6 × 4 ÷ 2',
      message: '',
    });
  });

  it('el segundo operador seguido reemplaza al primero', () => {
    expect(press(...'7+*').expression).toBe('7 ×');
  });

  it('pide un número antes del primer operador', () => {
    expect(press('+')).toEqual({
      display: '0',
      expression: '',
      message: 'Primero ingresa un número.',
    });
  });

  it('escribe el % junto a su número y exige una operación después', () => {
    expect(press(...'200+10%')).toMatchObject({ expression: '200 + 10%', message: '' });
    expect(press(...'200+10%5')).toMatchObject({
      expression: '200 + 10%',
      message: 'Después de % elige una operación.',
    });
  });

  it.each([
    ['sin números', '%', ''],
    ['después de un operador', '9+%', '9 +'],
  ])('pide el porcentaje %s', (_case, keys, expression) => {
    expect(press(...keys)).toMatchObject({
      expression,
      message: 'Ingresa el porcentaje antes de %.',
    });
  });

  it('pide el monto antes de Descuento', () => {
    expect(press('discount').message).toBe('Ingresa el monto y luego Descuento.');
  });
});

describe('lo tecleado mientras se calcula', () => {
  // Sin resultado, aplicar esas teclas cambiaría la operación que se debe reintentar.
  it.each([
    ['otra operación', [...'*4=']],
    ['un dígito', ['4']],
    ['deshacer', ['undo']],
  ])('si el motor no responde, %s no altera la operación', (_case, keys) => {
    const failed = settle(pressFrom(initialState, ...'2+3=', ...keys), null);
    expect(seen(failed)).toMatchObject({
      display: '3',
      expression: '2 + 3',
      message: expect.stringMatching(/no está disponible/i),
    });
    expect(failed.pending).toBeNull();
    expect(pressFrom(failed, '=').pending?.request).toEqual({
      operation: 'evaluate',
      tokens: [2, '+', 3],
    });
  });

  it('tras dividir por cero, un número reemplaza al divisor', () => {
    const state = settle(pressFrom(initialState, ...'1/0=5'), DIVISION_BY_ZERO);
    expect(seen(state)).toMatchObject({ display: '5', expression: '1 ÷ 5' });
    expect(selectView(state).hasError).toBe(false);
  });
});

describe('corregir una división por cero', () => {
  const divided = () => settle(pressFrom(initialState, ...'1/0='), DIVISION_BY_ZERO);

  it('un operador descarta el divisor, como en la maqueta', () => {
    const state = pressFrom(divided(), '*');
    expect(seen(state)).toMatchObject({ display: '1', expression: '1 ×' });
    expect(selectView(state).hasError).toBe(false);
  });

  it('% no la corrige', () => {
    const state = pressFrom(divided(), '%');
    expect(seen(state)).toMatchObject({
      display: 'No se puede dividir por cero.',
      message: 'Ingresa el porcentaje antes de %.',
    });
    expect(selectView(state).hasError).toBe(true);
  });
});

describe('corregir y deshacer', () => {
  it('retroceso borra un dígito, luego el operador y luego el número anterior', () => {
    expect(press(...'12+34', 'back')).toMatchObject({ display: '3', expression: '12 + 3' });
    expect(press(...'12+', 'back')).toMatchObject({ display: '12', expression: '12' });
    expect(press(...'12+', 'back', 'back')).toMatchObject({ display: '1', expression: '1' });
  });

  it('tras borrar el operador se sigue escribiendo el mismo número', () => {
    expect(press(...'12+', 'back', '3')).toMatchObject({ display: '123', expression: '123' });
  });

  it('C deja el visor en 0 y borra el mensaje', () => {
    expect(press(...'9%5').message).toBe('Después de % elige una operación.');
    expect(press(...'9%5', 'C')).toEqual({ display: '0', expression: '', message: '' });
  });

  it('deshacer recupera lo que borró C', () => {
    expect(press(...'12+34', 'C', 'undo')).toEqual({
      display: '34',
      expression: '12 + 34',
      message: 'Se deshizo el último paso.',
    });
  });

  it('un dígito rechazado no ocupa un paso', () => {
    expect(press(...'1234567890123456', 'undo').display).toBe('12.345.678.901.234');
  });

  it('avisa cuando no hay pasos', () => {
    expect(press('undo')).toEqual({
      display: '0',
      expression: '',
      message: 'No hay nada que deshacer.',
    });
  });

  it('conserva exactamente 60 pasos', () => {
    // 61 pasos válidos: un dígito y 60 cambios de operador.
    const steps = ['1', ...Array.from({ length: 60 }, (_, i) => (i % 2 === 0 ? '+' : '-'))];
    const undo = (times: number) => Array.from({ length: times }, () => 'undo');

    expect(press(...steps).expression).toBe('1 −');
    expect(press(...steps, ...undo(60))).toEqual({
      display: '1',
      expression: '1',
      message: 'Se deshizo el último paso.',
    });
    expect(press(...steps, ...undo(61))).toEqual({
      display: '1',
      expression: '1',
      message: 'No hay nada que deshacer.',
    });
  });
});
