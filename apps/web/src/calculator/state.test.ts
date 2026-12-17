import type { CalculationOutcome, CalculationToken, Operator } from '@test-app/contracts';
import { describe, expect, it } from 'vitest';
import { initialState, reducer, type CalculatorAction, type CalculatorState } from './state';

/** Una letra por acción. `<` es Retroceso y `Z` es Deshacer; el resto sigue el teclado físico. */
const ACTIONS: Readonly<Record<string, CalculatorAction>> = {
  ',': { type: 'comma' },
  '+': { type: 'operator', operator: '+' },
  '-': { type: 'operator', operator: '-' },
  '*': { type: 'operator', operator: '*' },
  '/': { type: 'operator', operator: '/' },
  '%': { type: 'percent' },
  '=': { type: 'equals' },
  i: { type: 'vat', command: 'agregar_iva' },
  I: { type: 'vat', command: 'quitar_iva' },
  D: { type: 'discount' },
  '<': { type: 'backspace' },
  C: { type: 'clear' },
  Z: { type: 'undo' },
};

const press = (keys: string, from: CalculatorState = initialState): CalculatorState =>
  [...keys].reduce(
    (state, key) => reducer(state, ACTIONS[key] ?? { type: 'digit', digit: key }),
    from,
  );

function pendingId(state: CalculatorState): number {
  if (!state.calculation) throw new Error('No hay un cálculo pendiente');
  return state.calculation.id;
}

const answer = (state: CalculatorState, outcome: CalculationOutcome): CalculatorState =>
  reducer(state, { type: 'resolved', id: pendingId(state), outcome });

const basic = (valor: string, expresion: string): CalculationOutcome => ({
  ok: true,
  resultado: { tipo: 'basica', valor, expresion },
});

const typed = (valor: string): CalculationToken => ({ tipo: 'numero', origen: 'ingresado', valor });
const reused = (valor: string): CalculationToken => ({ tipo: 'numero', origen: 'resultado', valor });
const operator = (operador: Operator): CalculationToken => ({ tipo: 'operador', operador });
const percent: CalculationToken = { tipo: 'porcentaje' };

const five = () => answer(press('2+3='), basic('5', '2 + 3'));

const vatAdded: CalculationOutcome = {
  ok: true,
  resultado: {
    tipo: 'iva',
    valor: '1190000',
    expresion: '$ 1.000.000 + IVA 19%',
    desglose: { operacion: 'agregar', neto: '1000000', iva: '190000', total: '1190000' },
  },
};

describe('ingreso de números', () => {
  it('agrupa los miles y conserva los decimales tal como se escriben', () => {
    expect(press('1234567,50')).toMatchObject({
      display: '1.234.567,50',
      expression: '1.234.567,5',
    });
  });

  it.each([
    [',', '0,'],
    [',5', '0,5'],
    ['1,2,3', '1,23'],
    ['007', '7'],
    ['00', '0'],
  ])('al escribir %s muestra %s', (keys, display) => {
    expect(press(keys).display).toBe(display);
  });

  it('rechaza el dígito 16 y conserva el número', () => {
    expect(press('1234567890123456')).toMatchObject({
      display: '123.456.789.012.345',
      message: { tone: 'error', text: 'Máximo 15 dígitos por número.' },
    });
  });

  it('cuenta los decimales y el cero inicial en los 15 dígitos', () => {
    expect(press('0,123456789012345')).toMatchObject({
      display: '0,12345678901234',
      message: { tone: 'error', text: 'Máximo 15 dígitos por número.' },
    });
  });
});

describe('operaciones', () => {
  it('pide un número antes de la primera operación', () => {
    expect(press('+')).toMatchObject({
      display: '0',
      expression: '',
      message: { tone: 'error', text: 'Primero ingresa un número.' },
    });
  });

  it('reemplaza una operación por la siguiente', () => {
    expect(press('8+*')).toMatchObject({ display: '8', expression: '8 × ' });
  });

  it('pide el número que falta y no calcula', () => {
    expect(press('8*=')).toMatchObject({
      expression: '8 × ',
      calculation: null,
      message: { tone: 'error', text: 'Falta un número después de ×.' },
    });
  });

  it('con un solo número, = no calcula ni avisa', () => {
    expect(press('5=')).toMatchObject({ display: '5', calculation: null, message: null });
  });

  it('envía la operación en texto decimal y muestra el resultado recibido', () => {
    const waiting = press('1,50+3=');
    expect(waiting.calculation?.request).toEqual({
      comando: 'evaluar',
      tokens: [typed('1.5'), operator('+'), typed('3')],
    });
    expect(answer(waiting, basic('4.5', '1,5 + 3'))).toMatchObject({
      display: '4,5',
      expression: '1,5 + 3 =',
      calculation: null,
    });
  });

  it('encadena el resultado en la operación siguiente', () => {
    const next = press('*4=', five());
    expect(next.expression).toBe('5 × 4');
    expect(next.calculation?.request.tokens).toEqual([reused('5'), operator('*'), typed('4')]);
  });

  it('un dígito después del resultado comienza una operación nueva', () => {
    expect(press('7', five())).toMatchObject({ display: '7', expression: '7' });
  });

  it('muestra el resultado parcial después de una segunda operación', () => {
    const waiting = press('2+3+');
    expect(waiting.calculation?.request).toEqual({
      comando: 'evaluar',
      tokens: [typed('2'), operator('+'), typed('3')],
    });
    expect(answer(waiting, basic('5', '2 + 3'))).toMatchObject({
      display: '5',
      expression: '2 + 3 + ',
    });
  });

  it('ignora un parcial que llega después de seguir escribiendo', () => {
    const waiting = press('2+3+');
    const late = reducer(press('4', waiting), {
      type: 'resolved',
      id: pendingId(waiting),
      outcome: basic('5', '2 + 3'),
    });
    expect(late).toMatchObject({ display: '4', expression: '2 + 3 + 4' });
  });
});

describe('porcentaje', () => {
  it('pide el porcentaje cuando no hay número', () => {
    expect(press('%').message).toEqual({ tone: 'error', text: 'Ingresa el porcentaje antes de %.' });
  });

  it('pide una operación cuando se presiona sobre un resultado', () => {
    expect(press('%', five())).toMatchObject({
      display: '5',
      message: { tone: 'error', text: 'Elige una operación antes de %.' },
    });
  });

  it('no acepta un dígito justo después de %', () => {
    expect(press('15%3')).toMatchObject({
      expression: '15%',
      message: { tone: 'error', text: 'Después de % elige una operación.' },
    });
  });

  it('envía el porcentaje como un token propio', () => {
    expect(press('15%*80000=').calculation?.request).toEqual({
      comando: 'evaluar',
      tokens: [typed('15'), percent, operator('*'), typed('80000')],
    });
  });
});

describe('IVA', () => {
  it.each([
    ['i', 'agregar_iva'],
    ['I', 'quitar_iva'],
  ])('%s envía el comando %s con el monto', (key, comando) => {
    expect(press(`1000000${key}`).calculation?.request).toEqual({
      comando,
      tokens: [typed('1000000')],
    });
  });

  it('muestra el total y entrega el desglose recibido', () => {
    expect(answer(press('1000000i'), vatAdded)).toMatchObject({
      display: '1.190.000',
      expression: '$ 1.000.000 + IVA 19% =',
      result: {
        tipo: 'iva',
        desglose: { operacion: 'agregar', neto: '1000000', iva: '190000', total: '1190000' },
      },
    });
  });

  it('se aplica sobre la operación en curso', () => {
    expect(press('800000+200000i').calculation?.request).toEqual({
      comando: 'agregar_iva',
      tokens: [typed('800000'), operator('+'), typed('200000')],
    });
  });

  it.each(['i', 'I', '5+i'])('sin un monto completo (%s) avisa y no calcula', keys => {
    expect(press(keys)).toMatchObject({
      calculation: null,
      message: { tone: 'error', text: 'Ingresa un monto antes de usar IVA.' },
    });
  });

  it('con monto cero muestra el aviso y conserva la entrada', () => {
    const state = answer(press('0i'), { ok: false, error: { codigo: 'monto_cero' } });
    expect(state).toMatchObject({
      display: '0',
      expression: '0',
      message: { tone: 'error', text: 'Ingresa un monto distinto de cero.' },
    });
  });
});

describe('descuento', () => {
  it('pide el monto cuando no hay ninguno', () => {
    expect(press('D')).toMatchObject({
      discountMode: false,
      message: { tone: 'error', text: 'Ingresa el monto y luego Descuento.' },
    });
  });

  it('pide el porcentaje y envía base − p %', () => {
    const asking = press('850000D');
    expect(asking).toMatchObject({
      discountMode: true,
      message: { tone: 'info', text: 'Ingresa el % de descuento sobre $ 850.000 y presiona =' },
    });
    expect(press('15=', asking).calculation?.request).toEqual({
      comando: 'evaluar',
      tokens: [typed('850000'), operator('-'), typed('15'), percent],
    });
  });

  it('avisa si falta el porcentaje', () => {
    expect(press('850000D=')).toMatchObject({
      calculation: null,
      message: { tone: 'error', text: 'Falta un número después de −.' },
    });
  });

  it('evalúa primero la operación en curso y descuenta sobre ese resultado', () => {
    const waiting = press('800000+50000D');
    expect(waiting.calculation?.request).toEqual({
      comando: 'evaluar',
      tokens: [typed('800000'), operator('+'), typed('50000')],
    });
    const asking = answer(waiting, basic('850000', '800.000 + 50.000'));
    expect(asking).toMatchObject({
      discountMode: true,
      message: { tone: 'info', text: 'Ingresa el % de descuento sobre $ 850.000 y presiona =' },
    });
    expect(press('15=', asking).calculation?.request.tokens).toEqual([
      reused('850000'),
      operator('-'),
      typed('15'),
      percent,
    ]);
  });

  it('elegir otra operación sale del modo descuento', () => {
    expect(press('850000D+')).toMatchObject({ discountMode: false, expression: '850.000 + ' });
  });
});

describe('fallas del cálculo', () => {
  const divided = () =>
    answer(press('1/0='), { ok: false, error: { codigo: 'division_por_cero' } });

  it('la división por cero reemplaza el resultado y explica cómo seguir', () => {
    expect(divided()).toMatchObject({
      display: 'No se puede dividir por cero.',
      expression: '1 ÷ 0',
      failed: true,
      message: {
        tone: 'error',
        text: 'Revisa la operación o presiona C para empezar de nuevo.',
      },
    });
  });

  it.each([
    ['C', '0', ''],
    ['Z', '0', '1 ÷ 0'],
  ])('%s sale del error', (key, display, expression) => {
    expect(press(key, divided())).toMatchObject({ display, expression, failed: false });
  });

  it('sin comunicación conserva la entrada, también en modo descuento', () => {
    const failed = answer(press('850000D15='), {
      ok: false,
      error: { codigo: 'falla_comunicacion' },
    });
    expect(failed).toMatchObject({
      display: '15',
      expression: '850.000 − 15',
      discountMode: true,
      failed: false,
      message: {
        tone: 'error',
        text: 'No se pudo calcular. Revisa tu conexión e inténtalo de nuevo.',
      },
    });
    expect(press('=', failed).calculation?.request.tokens).toEqual([
      typed('850000'),
      operator('-'),
      typed('15'),
      percent,
    ]);
  });
});

describe('espera del cálculo', () => {
  it('aplica al llegar el resultado las teclas presionadas durante la espera', () => {
    expect(answer(press('2+3=*4'), basic('5', '2 + 3'))).toMatchObject({
      display: '4',
      expression: '5 × 4',
    });
  });

  it('C cancela la espera y descarta la respuesta tardía', () => {
    const waiting = press('2+3=');
    const cleared = press('C', waiting);
    expect(cleared).toMatchObject({ display: '0', expression: '', calculation: null });
    const late = reducer(press('9', cleared), {
      type: 'resolved',
      id: pendingId(waiting),
      outcome: basic('5', '2 + 3'),
    });
    expect(late).toMatchObject({ display: '9', expression: '9' });
  });
});

describe('borrar y limpiar', () => {
  it.each([
    ['12<', '1', '1'],
    ['1,5<', '1,', '1'],
    ['1<', '0', ''],
    ['1+<', '1', '1'],
    ['1+<<', '0', ''],
    ['1+<2', '12', '12'],
    ['15%<', '15', '15'],
  ])('%s deja %s en el visor', (keys, display, expression) => {
    expect(press(keys)).toMatchObject({ display, expression });
  });

  it('retroceso sobre un resultado limpia todo', () => {
    expect(press('<', five())).toMatchObject({ display: '0', expression: '', result: null });
  });

  it('retroceso sobre el descuento sale del modo', () => {
    expect(press('850000D<')).toMatchObject({ discountMode: false, expression: '850.000' });
  });

  it('C borra la entrada y el mensaje', () => {
    expect(press('8*=C')).toMatchObject({ display: '0', expression: '', message: null });
  });
});

describe('deshacer', () => {
  const undone = { tone: 'success', text: 'Se deshizo el último paso.' };

  it('vuelve al estado anterior a la última tecla', () => {
    expect(press('12Z')).toMatchObject({ display: '1', expression: '1', message: undone });
  });

  it('recupera lo borrado con C', () => {
    expect(press('12CZ')).toMatchObject({ display: '12', expression: '12', message: undone });
  });

  it('revierte un cálculo con IVA', () => {
    const total = answer(press('1000000i'), vatAdded);
    expect(press('Z', total)).toMatchObject({
      display: '1.000.000',
      expression: '1.000.000',
      result: null,
      message: undone,
    });
  });

  it('recupera el resultado después de encadenar una operación', () => {
    expect(press('*Z', five())).toMatchObject({ display: '5', expression: '2 + 3 =' });
  });

  it('vuelve a pedir el resultado parcial que no alcanzó a llegar', () => {
    const restored = press('2+3+4Z');
    expect(restored.expression).toBe('2 + 3 + ');
    expect(answer(restored, basic('5', '2 + 3')).display).toBe('5');
  });

  it('una tecla rechazada no cuenta como paso', () => {
    expect(press('12%3Z').expression).toBe('12');
  });

  it('avisa cuando no hay pasos', () => {
    expect(press('Z')).toMatchObject({
      display: '0',
      message: { tone: 'info', text: 'No hay nada que deshacer.' },
    });
  });

  it('guarda los últimos 60 pasos', () => {
    const after61Steps = press(`${'1+'.repeat(30)}1`);
    const after60Undos = press('Z'.repeat(60), after61Steps);
    expect(after60Undos).toMatchObject({ display: '1', expression: '1', message: undone });
    expect(press('Z', after60Undos)).toMatchObject({
      display: '1',
      expression: '1',
      message: { tone: 'info', text: 'No hay nada que deshacer.' },
    });
  });
});
