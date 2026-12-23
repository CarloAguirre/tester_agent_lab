import { describe, expect, it } from 'vitest';
import {
  parseCalculationRequest,
  parseCalculationResponse,
  type CalculationRequest,
  type CalculationResponse,
} from '@test-app/contracts';
import {
  initialState,
  pendingRequest,
  reduce,
  view,
  type CalculatorAction,
  type CalculatorState,
  type Digit,
} from '../calculator/state';

/*
 * Estado puro de la calculadora (KC.003). El estado arma la entrada y no calcula: expone la
 * solicitud para el motor con pendingRequest y recibe su respuesta como una acción más. Aquí la
 * responde una tabla de valores literales, calculados a mano con las reglas RN-nn del contrato.
 * Los textos esperados son los de casos-de-uso.md y maqueta.html.
 */

const basica = (resultado: string): CalculationResponse => ({ resultado, tipo: 'basica', desglose: null });
const ivaAgregado = (neto: string, iva: string, total: string): CalculationResponse => ({
  resultado: total,
  tipo: 'iva',
  desglose: { operacion: 'agregar', neto, iva, total },
});
const ivaQuitado = (neto: string, iva: string, total: string): CalculationResponse => ({
  resultado: neto,
  tipo: 'iva',
  desglose: { operacion: 'quitar', neto, iva, total },
});
const dto = (porcentaje: string, base: string, descuento: string, total: string): CalculationResponse => ({
  resultado: total,
  tipo: 'dto',
  desglose: { porcentaje, base, descuento, total },
});
const DIVISION_POR_CERO: CalculationResponse = {
  error: { codigo: 'DIVISION_POR_CERO', mensaje: 'No se puede dividir por cero.' },
};
const MONTO_CERO: CalculationResponse = {
  error: { codigo: 'MONTO_CERO', mensaje: 'Ingresa un monto distinto de cero.' },
};

const evaluar = (tokens: string[]): CalculationRequest => ({ operacion: 'evaluar', tokens });
const previsualizar = (tokens: string[]): CalculationRequest => ({ operacion: 'previsualizar', tokens });
const agregarIva = (tokens: string[]): CalculationRequest => ({ operacion: 'agregar_iva', tokens });
const quitarIva = (tokens: string[]): CalculationRequest => ({ operacion: 'quitar_iva', tokens });
const descuento = (tokens: string[], porcentaje: string): CalculationRequest => ({
  operacion: 'descuento',
  tokens,
  porcentaje,
});

const OPERADORES: readonly string[] = ['+', '-', '*', '/'];

/** Teclas de la calculadora: dígitos, "," decimal, + - * /, % y =. */
function t(teclas: string): CalculatorAction[] {
  return [...teclas].map((tecla): CalculatorAction => {
    if (/^\d$/.test(tecla)) return { type: 'digit', digit: tecla as Digit };
    if (tecla === ',') return { type: 'decimal' };
    if (tecla === '%') return { type: 'percent' };
    if (tecla === '=') return { type: 'equals' };
    if (tecla === '+' || tecla === '-' || tecla === '*' || tecla === '/') return { type: 'operator', operator: tecla };
    throw new Error(`La prueba no define la tecla ${tecla}`);
  });
}

const RETROCESO: CalculatorAction = { type: 'backspace' };
const LIMPIAR: CalculatorAction = { type: 'clear' };
const DESHACER: CalculatorAction = { type: 'undo' };
const MAS_IVA: CalculatorAction = { type: 'addIva' };
const MENOS_IVA: CalculatorAction = { type: 'removeIva' };
const DESCUENTO: CalculatorAction = { type: 'discount' };

type Respuestas = ReadonlyArray<readonly [CalculationRequest, CalculationResponse]>;

const clave = (solicitud: CalculationRequest) =>
  JSON.stringify([solicitud.operacion, solicitud.tokens, 'porcentaje' in solicitud ? solicitud.porcentaje : null]);

/**
 * Aplica acciones y responde al momento cada solicitud pendiente, como un puerto que contesta
 * antes de la tecla siguiente. Falla si la solicitud no cumple el contrato o no está en la tabla.
 */
function sesion(respuestas: Respuestas = []) {
  for (const [, respuesta] of respuestas) {
    if (!parseCalculationResponse(respuesta).ok) {
      throw new Error(`Respuesta de prueba fuera del contrato: ${JSON.stringify(respuesta)}`);
    }
  }
  let estado: CalculatorState = initialState;
  const solicitudes: CalculationRequest[] = [];

  function responder(solicitud: CalculationRequest): CalculationResponse {
    const conocida = respuestas.find(([prevista]) => clave(prevista) === clave(solicitud));
    if (conocida) return conocida[1];
    // Un número solo, con o sin operador final, se previsualiza como sí mismo. Responderlo aquí
    // deja a la app libre de consultar o no al motor en ese caso.
    const [numero, operador, ...resto] = solicitud.tokens;
    if (
      solicitud.operacion === 'previsualizar' &&
      numero !== undefined &&
      resto.length === 0 &&
      (operador === undefined || OPERADORES.includes(operador))
    ) {
      return basica(numero);
    }
    throw new Error(`Solicitud no prevista en la prueba: ${JSON.stringify(solicitud)}`);
  }

  return {
    enviar(...acciones: CalculatorAction[]) {
      for (const accion of acciones) {
        estado = reduce(estado, accion);
        for (let vuelta = 0; ; vuelta++) {
          const solicitud = pendingRequest(estado);
          if (!solicitud) break;
          if (vuelta === 5) throw new Error(`La solicitud sigue pendiente: ${JSON.stringify(solicitud)}`);
          const validada = parseCalculationRequest(solicitud);
          if (!validada.ok) {
            throw new Error(`Solicitud fuera del contrato: ${JSON.stringify(solicitud)} (${validada.error.mensaje})`);
          }
          solicitudes.push(solicitud);
          estado = reduce(estado, { type: 'response', request: solicitud, response: responder(solicitud) });
        }
      }
    },
    vista: () => view(estado),
    /** Solicitudes que calculan; las previsualizaciones quedan fuera. */
    calculos: () => solicitudes.filter(solicitud => solicitud.operacion !== 'previsualizar'),
  };
}

describe('entrada de números', () => {
  it('parte en 0, sin operación ni mensaje', () => {
    expect(view(initialState)).toMatchObject({
      expression: '',
      display: '0',
      displayIsError: false,
      message: null,
      discountActive: false,
    });
  });

  it('muestra el número con separador de miles y los decimales tal como se teclearon', () => {
    const miles = sesion();
    miles.enviar(...t('1234567,25'));
    expect(miles.vista()).toMatchObject({ expression: '1.234.567,25', display: '1.234.567,25' });

    const ceros = sesion();
    ceros.enviar(...t('007'));
    expect(ceros.vista()).toMatchObject({ expression: '7', display: '7' });

    const decimal = sesion();
    decimal.enviar(...t('0,50'));
    expect(decimal.vista()).toMatchObject({ expression: '0,5', display: '0,50' });
    decimal.enviar(...t(','));
    expect(decimal.vista()).toMatchObject({ display: '0,50' });
  });

  it('envía al motor números normalizados con punto decimal', () => {
    const s = sesion([[evaluar(['12.5', '+', '3']), basica('15.5')]]);
    s.enviar(...t('12,50+3,='));
    expect(s.calculos()).toEqual([evaluar(['12.5', '+', '3'])]);
    expect(s.vista()).toMatchObject({ expression: '12,5 + 3 =', display: '15,5' });
  });

  it('no agrega el dígito 16 y avisa el límite, contando el cero inicial (RN-09, CU-01 A5)', () => {
    const s = sesion([[evaluar(['123456789012345', '+', '1']), basica('123456789012346')]]);
    s.enviar(...t('1234567890123456'));
    expect(s.vista()).toMatchObject({
      display: '123.456.789.012.345',
      message: { text: 'Máximo 15 dígitos por número.', tone: 'error' },
    });
    s.enviar(...t('+1='));
    expect(s.calculos()).toEqual([evaluar(['123456789012345', '+', '1'])]);

    const decimal = sesion();
    decimal.enviar(...t(`0,${'1'.repeat(15)}`));
    expect(decimal.vista()).toMatchObject({
      display: `0,${'1'.repeat(14)}`,
      message: { text: 'Máximo 15 dígitos por número.', tone: 'error' },
    });
  });
});

describe('operaciones (CU-01)', () => {
  it('pide un número antes de la primera operación (A1)', () => {
    const s = sesion();
    s.enviar(...t('+'));
    expect(s.vista()).toMatchObject({
      expression: '',
      display: '0',
      message: { text: 'Primero ingresa un número.', tone: 'error' },
    });
    expect(s.calculos()).toEqual([]);
  });

  it('reemplaza el operador cuando se presionan dos seguidos (A2)', () => {
    const s = sesion([[evaluar(['7', '+', '2']), basica('9')]]);
    s.enviar(...t('7*+2='));
    expect(s.calculos()).toEqual([evaluar(['7', '+', '2'])]);
    expect(s.vista()).toMatchObject({ expression: '7 + 2 =', display: '9', message: null });
  });

  it('muestra el resultado parcial que da el motor al elegir una operación', () => {
    const s = sesion([[previsualizar(['2', '+', '3', '*']), basica('5')]]);
    s.enviar(...t('2+3*'));
    expect(s.vista()).toMatchObject({ display: '5' });
  });

  it('avisa el número que falta después del operador en lugar de calcular (A3)', () => {
    const por = sesion();
    por.enviar(...t('9*='));
    expect(por.vista()).toMatchObject({
      display: '9',
      message: { text: 'Falta un número después de ×.', tone: 'error' },
    });

    const menos = sesion();
    menos.enviar(...t('9-='));
    expect(menos.vista()).toMatchObject({ message: { text: 'Falta un número después de −.', tone: 'error' } });
    expect([...por.calculos(), ...menos.calculos()]).toEqual([]);
  });

  it('tras un resultado, un operador lo encadena y un dígito empieza de nuevo (A6, A7)', () => {
    const s = sesion([
      [evaluar(['2', '+', '3']), basica('5')],
      [evaluar(['5', '*', '4']), basica('20')],
    ]);
    s.enviar(...t('2+3=*4='));
    expect(s.calculos()).toEqual([evaluar(['2', '+', '3']), evaluar(['5', '*', '4'])]);
    expect(s.vista()).toMatchObject({ expression: '5 × 4 =', display: '20' });
    s.enviar(...t('7'));
    expect(s.vista()).toMatchObject({ expression: '7', display: '7' });
  });

  it('descarta la respuesta de una solicitud que ya no corresponde', () => {
    const aplicar = (estado: CalculatorState, acciones: CalculatorAction[]) => acciones.reduce(reduce, estado);

    let parcial = aplicar(initialState, t('2+3*'));
    const previa = pendingRequest(parcial);
    expect(previa).toEqual(previsualizar(['2', '+', '3', '*']));
    parcial = aplicar(parcial, t('4'));
    parcial = reduce(parcial, { type: 'response', request: previa!, response: basica('5') });
    expect(view(parcial)).toMatchObject({ expression: '2 + 3 × 4', display: '4' });

    let calculo = aplicar(initialState, t('2+3='));
    const pedida = pendingRequest(calculo);
    expect(pedida).toEqual(evaluar(['2', '+', '3']));
    calculo = reduce(calculo, LIMPIAR);
    calculo = reduce(calculo, { type: 'response', request: pedida!, response: basica('5') });
    expect(view(calculo)).toMatchObject({ expression: '', display: '0' });
  });
});

describe('porcentaje (CU-05)', () => {
  it('15 % × 80.000 = 12.000 y un dígito justo después de % no se agrega (A4)', () => {
    const s = sesion([
      [previsualizar(['15', '%']), basica('0.15')],
      [previsualizar(['15', '%', '*']), basica('0.15')],
      [evaluar(['15', '%', '*', '80000']), basica('12000')],
    ]);
    s.enviar(...t('15%'));
    expect(s.vista()).toMatchObject({ expression: '15%', display: '0,15' });
    s.enviar(...t('3'));
    expect(s.vista()).toMatchObject({
      expression: '15%',
      display: '0,15',
      message: { text: 'Después de % elige una operación.', tone: 'error' },
    });
    s.enviar(...t('*80000='));
    expect(s.calculos()).toEqual([evaluar(['15', '%', '*', '80000'])]);
    expect(s.vista()).toMatchObject({ expression: '15% × 80.000 =', display: '12.000' });
  });

  it('200 + 10 % = 220: el porcentaje se aplica sobre lo acumulado (A1)', () => {
    const s = sesion([
      [previsualizar(['200', '+', '10', '%']), basica('220')],
      [evaluar(['200', '+', '10', '%']), basica('220')],
    ]);
    s.enviar(...t('200+10%'));
    expect(s.vista()).toMatchObject({ expression: '200 + 10%', display: '220' });
    s.enviar(...t('='));
    expect(s.calculos()).toEqual([evaluar(['200', '+', '10', '%'])]);
    expect(s.vista()).toMatchObject({ expression: '200 + 10% =', display: '220' });
  });

  it('pide el número antes de % y una operación después de un resultado (A2, A3)', () => {
    const sinNumero = sesion();
    sinNumero.enviar(...t('%'));
    expect(sinNumero.vista()).toMatchObject({
      display: '0',
      message: { text: 'Ingresa el porcentaje antes de %.', tone: 'error' },
    });

    const trasResultado = sesion([[evaluar(['2', '+', '3']), basica('5')]]);
    trasResultado.enviar(...t('2+3=%'));
    expect(trasResultado.vista()).toMatchObject({
      expression: '2 + 3 =',
      display: '5',
      message: { text: 'Elige una operación antes de %.', tone: 'error' },
    });
  });
});

describe('IVA (CU-02, CU-03)', () => {
  it('pide un monto antes de usar IVA, también si la operación termina en un operador (CU-02 A1)', () => {
    const sinMonto = sesion();
    sinMonto.enviar(MAS_IVA);
    expect(sinMonto.vista()).toMatchObject({
      display: '0',
      message: { text: 'Ingresa un monto antes de usar IVA.', tone: 'error' },
    });

    const conOperador = sesion();
    conOperador.enviar(...t('5+'), MENOS_IVA);
    expect(conOperador.vista()).toMatchObject({
      message: { text: 'Ingresa un monto antes de usar IVA.', tone: 'error' },
    });
    expect([...sinMonto.calculos(), ...conOperador.calculos()]).toEqual([]);
  });

  it('evalúa la operación en curso y agrega el IVA sobre ese resultado (CU-02 A3)', () => {
    const s = sesion([[agregarIva(['800000', '+', '200000']), ivaAgregado('1000000', '190000', '1190000')]]);
    s.enviar(...t('800000+200000'), MAS_IVA);
    expect(s.calculos()).toEqual([agregarIva(['800000', '+', '200000'])]);
    expect(s.vista()).toMatchObject({
      expression: '$ 1.000.000 + IVA 19% =',
      display: '1.190.000',
      message: null,
    });
  });

  it('quita el IVA a un monto total (CU-03)', () => {
    const s = sesion([[quitarIva(['1190000']), ivaQuitado('1000000', '190000', '1190000')]]);
    s.enviar(...t('1190000'), MENOS_IVA);
    expect(s.calculos()).toEqual([quitarIva(['1190000'])]);
    expect(s.vista()).toMatchObject({ expression: '$ 1.190.000 − IVA 19% =', display: '1.000.000' });
  });

  it('muestra el aviso del motor cuando el monto es cero (CU-02 A2)', () => {
    const s = sesion([[agregarIva(['0']), MONTO_CERO]]);
    s.enviar(...t('0'), MAS_IVA);
    expect(s.vista()).toMatchObject({
      display: '0',
      displayIsError: false,
      message: { text: 'Ingresa un monto distinto de cero.', tone: 'error' },
    });
  });
});

describe('descuento (CU-04)', () => {
  it('pide el monto antes de Descuento (A1)', () => {
    const s = sesion();
    s.enviar(DESCUENTO);
    expect(s.vista()).toMatchObject({
      discountActive: false,
      message: { text: 'Ingresa el monto y luego Descuento.', tone: 'error' },
    });
  });

  it('marca Descuento con su indicación y = aplica el porcentaje sobre el monto', () => {
    const s = sesion([[descuento(['850000'], '15'), dto('15', '850000', '127500', '722500')]]);
    s.enviar(...t('850000'), DESCUENTO);
    expect(s.vista()).toMatchObject({
      display: '850.000',
      discountActive: true,
      message: { text: 'Ingresa el % de descuento sobre $ 850.000 y presiona =', tone: 'info' },
    });
    s.enviar(...t('15='));
    expect(s.calculos()).toEqual([descuento(['850000'], '15')]);
    expect(s.vista()).toMatchObject({
      expression: '850.000 − 15% =',
      display: '722.500',
      discountActive: false,
      message: null,
    });
  });
});

describe('división por cero (CU-01 A4)', () => {
  it('muestra el error en el resultado; Deshacer vuelve a la operación y C lo limpia', () => {
    const s = sesion([[evaluar(['5', '/', '0']), DIVISION_POR_CERO]]);
    s.enviar(...t('5/0='));
    expect(s.vista()).toMatchObject({
      expression: '5 ÷ 0',
      display: 'No se puede dividir por cero.',
      displayIsError: true,
      message: { text: 'Revisa la operación o presiona C para empezar de nuevo.', tone: 'error' },
    });

    s.enviar(DESHACER);
    expect(s.vista()).toMatchObject({
      expression: '5 ÷ 0',
      display: '0',
      displayIsError: false,
      message: { text: 'Se deshizo el último paso.', tone: 'ok' },
    });

    s.enviar(...t('='), LIMPIAR);
    expect(s.vista()).toMatchObject({ expression: '', display: '0', displayIsError: false, message: null });
  });
});

describe('corregir y deshacer (CU-11)', () => {
  it('Retroceso borra el último dígito u operador y sobre un resultado equivale a C', () => {
    const s = sesion([[evaluar(['12', '+', '3']), basica('15')]]);
    s.enviar(...t('123'), RETROCESO);
    expect(s.vista()).toMatchObject({ expression: '12', display: '12' });
    s.enviar(...t('+'), RETROCESO);
    expect(s.vista()).toMatchObject({ expression: '12', display: '12' });
    s.enviar(...t('+3='));
    expect(s.calculos()).toEqual([evaluar(['12', '+', '3'])]);
    expect(s.vista()).toMatchObject({ display: '15' });
    s.enviar(RETROCESO);
    expect(s.vista()).toMatchObject({ expression: '', display: '0', message: null });
  });

  it('C deja el visor en 0 y borra el mensaje', () => {
    const s = sesion();
    s.enviar(...t('7+='));
    expect(s.vista()).toMatchObject({ message: { text: 'Falta un número después de +.', tone: 'error' } });
    s.enviar(LIMPIAR);
    expect(s.vista()).toMatchObject({ expression: '', display: '0', message: null });
  });

  it('Deshacer vuelve al estado anterior a un IVA y avisa cuando no hay pasos', () => {
    const s = sesion([[agregarIva(['1000000']), ivaAgregado('1000000', '190000', '1190000')]]);
    s.enviar(DESHACER);
    expect(s.vista()).toMatchObject({
      display: '0',
      message: { text: 'No hay nada que deshacer.', tone: 'info' },
    });
    s.enviar(...t('1000000'), MAS_IVA);
    expect(s.vista()).toMatchObject({ display: '1.190.000' });
    s.enviar(DESHACER);
    expect(s.vista()).toMatchObject({
      expression: '1.000.000',
      display: '1.000.000',
      message: { text: 'Se deshizo el último paso.', tone: 'ok' },
    });
  });

  it('guarda hasta 60 pasos (RN-18)', () => {
    const s = sesion();
    const ida = t('1'.repeat(14));
    const vuelta = ida.map(() => RETROCESO);
    // 61 pasos: "9", dos ciclos de 14 dígitos y 14 retrocesos, y cuatro dígitos más.
    s.enviar(...t('9'), ...ida, ...vuelta, ...ida, ...vuelta, ...t('1111'));
    expect(s.vista()).toMatchObject({ display: '91.111' });

    s.enviar(...Array.from({ length: 60 }, () => DESHACER));
    expect(s.vista()).toMatchObject({
      display: '9',
      message: { text: 'Se deshizo el último paso.', tone: 'ok' },
    });
    s.enviar(DESHACER);
    expect(s.vista()).toMatchObject({
      display: '9',
      message: { text: 'No hay nada que deshacer.', tone: 'info' },
    });
  });
});
