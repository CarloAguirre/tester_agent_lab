import {
  IVA_PORCENTAJE,
  MAX_DIGITOS,
  SIMBOLOS_OPERADOR,
  type CalculationError,
  type CalculationOperator,
  type CalculationRequest,
  type CalculationResponse,
  type CalculationResult,
  type CalculationToken,
  type DecimalString,
} from '@test-app/contracts';
import { formatAmount, formatExpression, formatNumber, formatPesos, formatPlain, formatTyped, isOperator } from './format';

/*
 * Estado puro de la calculadora (KC.003: CU-01 a CU-05 y CU-11, textos de casos-de-uso.md).
 * Arma la entrada y no calcula: pendingRequest expone la solicitud para el motor (contrato
 * KC.001) y su respuesta vuelve como la acción "response". Una respuesta que ya no corresponde a
 * la solicitud en curso, porque la entrada cambió entre medio, se descarta.
 *
 * Decisiones donde la maqueta no es consistente con CU-11 o con su propio texto:
 * - Deshacer vuelve a la pantalla anterior a la última acción, también tras un resultado (la
 *   maqueta guarda el paso después de limpiar el resultado y lo pierde). C sin nada que limpiar
 *   no agrega un paso.
 * - La indicación de Descuento se deriva del modo descuento: desaparece al salir de él con un
 *   operador, % o Retroceso, en lugar de quedar a la vista sin aplicar.
 * - Retroceso sobre un operador devuelve el número anterior a la entrada en curso, de modo que
 *   el dígito siguiente lo continúa.
 * - Como en la maqueta, un mensaje se mantiene hasta el siguiente mensaje, un resultado, C o
 *   Deshacer, y un parcial con división por cero se muestra como 0.
 *
 * El historial de la sesión (KC.004: CU-07, CU-08, RN-12) envuelve a la calculadora en
 * reduceSession: registra cada resultado nuevo que llega del motor, y Deshacer, que restaura
 * pantallas, no lo toca (RN-18). Decisión: un básico decimal se rotula y se avisa al usarlo con
 * el formato que se muestra (333.333,33), igual que su copia (contrato, discrepancias).
 */

export type Digit = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';

/** Lo que hace la persona. */
export type CalculatorAction =
  | { type: 'digit'; digit: Digit }
  | { type: 'decimal' }
  | { type: 'operator'; operator: CalculationOperator }
  | { type: 'percent' }
  | { type: 'equals' }
  | { type: 'backspace' }
  | { type: 'clear' }
  | { type: 'undo' }
  | { type: 'addIva' }
  | { type: 'removeIva' }
  | { type: 'discount' }
  /** El navegador no dejó copiar (CU-06 A4). */
  | { type: 'copyFailed' };

/** Lo que responde el motor a la solicitud pendiente. */
export interface EngineResponse {
  type: 'response';
  request: CalculationRequest;
  response: CalculationResponse;
}

export type MessageTone = 'info' | 'error' | 'ok';

export interface Message {
  readonly text: string;
  readonly tone: MessageTone;
}

/** Lo que muestra el visor. Deshacer restaura una pantalla anterior completa (RN-18). */
export interface Screen {
  /** Entrada confirmada, con números normalizados: vacía o terminada en operador o %. */
  readonly tokens: readonly CalculationToken[];
  /** Número en curso tal como se teclea, con coma decimal; "" si no hay. */
  readonly current: string;
  /** Descuento marcado (CU-04): tokens = [monto, "-"] y current es el porcentaje. */
  readonly discount: boolean;
  /** Número a la vista sin uno en curso: el último número o el parcial que dio el motor. */
  readonly value: DecimalString;
  /** Resultado de =, IVA o descuento. */
  readonly committed: { readonly request: CalculationRequest; readonly result: CalculationResult } | null;
  /** División por cero (CU-01 A4): la operación sigue a la vista y el error ocupa el resultado. */
  readonly failure: { readonly request: CalculationRequest; readonly error: CalculationError } | null;
}

interface Pending {
  /** preview: parcial del visor. discountBase: monto de Descuento. calculate: =, IVA o descuento. */
  readonly purpose: 'preview' | 'discountBase' | 'calculate';
  readonly request: CalculationRequest;
}

export interface CalculatorState {
  readonly screen: Screen;
  readonly message: Message | null;
  /** Pantallas anteriores, la más reciente al final. */
  readonly undo: readonly Screen[];
  readonly pending: Pending | null;
}

const MAX_UNDO = 60;

const TEXT = {
  firstNumber: 'Primero ingresa un número.',
  maxDigits: `Máximo ${MAX_DIGITOS} dígitos por número.`,
  afterPercent: 'Después de % elige una operación.',
  percentWithoutNumber: 'Ingresa el porcentaje antes de %.',
  percentAfterResult: 'Elige una operación antes de %.',
  ivaWithoutAmount: 'Ingresa un monto antes de usar IVA.',
  discountWithoutAmount: 'Ingresa el monto y luego Descuento.',
  reviewOperation: 'Revisa la operación o presiona C para empezar de nuevo.',
  undone: 'Se deshizo el último paso.',
  nothingToUndo: 'No hay nada que deshacer.',
  copyFailed: 'No se pudo copiar. Selecciona el número y usa Ctrl + C.',
} as const;

const missingNumber = (operator: CalculationOperator) => `Falta un número después de ${SIMBOLOS_OPERADOR[operator]}.`;
const discountHint = (base: DecimalString) => `Ingresa el % de descuento sobre ${formatPesos(base)} y presiona =`;

const BLANK: Screen = { tokens: [], current: '', discount: false, value: '0', committed: null, failure: null };

export const initialState: CalculatorState = { screen: BLANK, message: null, undo: [], pending: null };

/** Solicitud que espera respuesta del motor, o null. */
export function pendingRequest(state: CalculatorState): CalculationRequest | null {
  return state.pending?.request ?? null;
}

export function reduce(state: CalculatorState, action: CalculatorAction | EngineResponse): CalculatorState {
  switch (action.type) {
    case 'digit':
      return typeDigit(state, action.digit);
    case 'decimal':
      return typeDecimal(state);
    case 'operator':
      return chooseOperator(state, action.operator);
    case 'percent':
      return applyPercent(state);
    case 'equals':
      return calculate(state);
    case 'backspace':
      return eraseLast(state);
    case 'clear':
      return clearAll(state);
    case 'undo':
      return undoLast(state);
    case 'addIva':
      return requestIva(state, 'agregar_iva');
    case 'removeIva':
      return requestIva(state, 'quitar_iva');
    case 'discount':
      return startDiscount(state);
    case 'copyFailed':
      // Un aviso, no un paso: Deshacer sigue igual.
      return say(state, TEXT.copyFailed, 'error');
    case 'response':
      return receive(state, action.request, action.response);
  }
}

/* ---------- entrada ---------- */

function typeDigit(state: CalculatorState, digit: Digit): CalculatorState {
  // CU-01 A7: tras un resultado, un dígito empieza una operación nueva.
  const screen = state.screen.committed ? BLANK : state.screen;
  if (screen.tokens.at(-1) === '%') return say(state, TEXT.afterPercent, 'error');
  if (countDigits(screen.current) >= MAX_DIGITOS) return say(state, TEXT.maxDigits, 'error');
  const current = screen.current === '0' ? digit : screen.current + digit;
  return advance(state, { ...screen, current, failure: null });
}

function typeDecimal(state: CalculatorState): CalculatorState {
  const screen = state.screen.committed ? BLANK : state.screen;
  if (screen.tokens.at(-1) === '%') return say(state, TEXT.afterPercent, 'error');
  if (screen.current.includes(',')) return state;
  return advance(state, { ...screen, current: `${screen.current || '0'},`, failure: null });
}

function chooseOperator(state: CalculatorState, operator: CalculationOperator): CalculatorState {
  const { screen } = state;
  let tokens: CalculationToken[];
  if (screen.committed) {
    // CU-01 A6: el resultado pasa a ser el primer número.
    tokens = [screen.committed.result.resultado, operator];
  } else if (screen.current !== '') {
    tokens = [...screen.tokens, toDecimal(screen.current), operator];
  } else if (isOperator(screen.tokens.at(-1))) {
    // CU-01 A2: la segunda operación reemplaza a la primera.
    tokens = [...screen.tokens.slice(0, -1), operator];
  } else if (screen.tokens.at(-1) === '%') {
    tokens = [...screen.tokens, operator];
  } else {
    return say(state, TEXT.firstNumber, 'error');
  }
  return advance(state, { ...BLANK, tokens });
}

function applyPercent(state: CalculatorState): CalculatorState {
  const { screen } = state;
  if (screen.committed) return say(state, TEXT.percentAfterResult, 'error');
  if (screen.current === '') return say(state, TEXT.percentWithoutNumber, 'error');
  return advance(state, { ...BLANK, tokens: [...screen.tokens, toDecimal(screen.current), '%'] });
}

/* ---------- cálculos ---------- */

function calculate(state: CalculatorState): CalculatorState {
  const { screen } = state;
  if (screen.committed) return state;
  if (screen.discount) {
    if (screen.current === '') return say(state, missingNumber('-'), 'error');
    return ask(state, 'calculate', {
      operacion: 'descuento',
      tokens: screen.tokens.slice(0, -1),
      porcentaje: toDecimal(screen.current),
    });
  }
  const tokens = entryTokens(screen);
  const last = tokens.at(-1);
  if (isOperator(last)) return say(state, missingNumber(last), 'error');
  // Un número solo no es una operación.
  if (tokens.length < 2) return state;
  return ask(state, 'calculate', { operacion: 'evaluar', tokens });
}

function requestIva(state: CalculatorState, operacion: 'agregar_iva' | 'quitar_iva'): CalculatorState {
  const { screen } = state;
  // CU-02 A3: el motor evalúa la operación en curso y aplica el IVA sobre ese resultado.
  const tokens = screen.committed ? [screen.committed.result.resultado] : entryTokens(screen);
  const last = tokens.at(-1);
  if (last === undefined || isOperator(last)) return say(state, TEXT.ivaWithoutAmount, 'error');
  return ask(state, 'calculate', { operacion, tokens });
}

function startDiscount(state: CalculatorState): CalculatorState {
  const { screen } = state;
  if (screen.committed) return advance(state, discountScreen(screen.committed.result.resultado), null);
  const tokens = entryTokens(screen);
  const last = tokens.at(-1);
  if (last === undefined || isOperator(last)) return say(state, TEXT.discountWithoutAmount, 'error');
  if (tokens.length === 1) return advance(state, discountScreen(tokens[0]), null);
  // CU-04 A3: con una operación en curso, el monto es su resultado.
  return ask(state, 'discountBase', { operacion: 'previsualizar', tokens });
}

function discountScreen(base: DecimalString): Screen {
  return { ...BLANK, tokens: [base, '-'], discount: true };
}

/** Deja la solicitud a la espera del motor, sin cambiar la pantalla. */
function ask(state: CalculatorState, purpose: Pending['purpose'], request: CalculationRequest): CalculatorState {
  return { ...state, pending: { purpose, request } };
}

/** Respuesta del motor. Mientras una solicitud espera, la pantalla es la que la originó. */
function receive(state: CalculatorState, request: CalculationRequest, response: CalculationResponse): CalculatorState {
  const { pending, screen } = state;
  if (!pending || pending.request !== request) return state;

  if ('error' in response) {
    const { error } = response;
    if (pending.purpose === 'preview') {
      return error.codigo === 'DIVISION_POR_CERO'
        ? { ...state, screen: { ...screen, value: '0' }, pending: null }
        : { ...state, message: { text: error.mensaje, tone: 'error' }, pending: null };
    }
    if (error.codigo === 'DIVISION_POR_CERO' && request.operacion === 'evaluar') {
      return {
        screen: { ...screen, current: '', value: shownValue(screen), failure: { request, error } },
        message: { text: TEXT.reviewOperation, tone: 'error' },
        undo: remember(state.undo, screen),
        pending: null,
      };
    }
    // Esta solicitud pudo reemplazar un parcial que aún no llegaba: se vuelve a pedir.
    const settled = settle(screen, screen.value);
    return { ...state, screen: settled.screen, message: { text: error.mensaje, tone: 'error' }, pending: settled.pending };
  }

  switch (pending.purpose) {
    case 'preview':
      return { ...state, screen: { ...screen, value: response.resultado }, pending: null };
    case 'discountBase':
      return advance({ ...state, pending: null }, discountScreen(response.resultado), null);
    case 'calculate':
      return {
        screen: { ...BLANK, committed: { request, result: response } },
        message: null,
        undo: remember(state.undo, screen),
        pending: null,
      };
  }
}

/* ---------- corregir y deshacer (CU-11) ---------- */

function eraseLast(state: CalculatorState): CalculatorState {
  const { screen } = state;
  if (screen.committed) return clearAll(state);
  if (screen.current !== '') {
    const current = screen.current.slice(0, -1);
    return advance(state, { ...screen, current: current === '-' ? '' : current, failure: null });
  }
  if (screen.tokens.length === 0) return state;
  const tokens = screen.tokens.slice(0, -1);
  const exposed = tokens.at(-1);
  // El número que queda al final vuelve a ser el número en curso.
  if (exposed !== undefined && exposed !== '%' && !isOperator(exposed)) {
    return advance(state, { ...BLANK, tokens: tokens.slice(0, -1), current: exposed.replace('.', ',') });
  }
  return advance(state, { ...BLANK, tokens });
}

function clearAll(state: CalculatorState): CalculatorState {
  const { screen } = state;
  const blank = screen.tokens.length === 0 && screen.current === '' && !screen.committed && !screen.failure;
  return {
    screen: BLANK,
    message: null,
    undo: blank ? state.undo : remember(state.undo, screen),
    pending: null,
  };
}

function undoLast(state: CalculatorState): CalculatorState {
  const previous = state.undo.at(-1);
  if (!previous) return say(state, TEXT.nothingToUndo, 'info');
  const settled = settle(previous, previous.value);
  return {
    screen: settled.screen,
    message: { text: TEXT.undone, tone: 'ok' },
    undo: state.undo.slice(0, -1),
    pending: settled.pending,
  };
}

/* ---------- transiciones ---------- */

function say(state: CalculatorState, text: string, tone: MessageTone): CalculatorState {
  return { ...state, message: { text, tone } };
}

function remember(undo: readonly Screen[], screen: Screen): readonly Screen[] {
  return [...undo, screen].slice(-MAX_UNDO);
}

/** Guarda la pantalla actual para Deshacer y pasa a la siguiente. */
function advance(state: CalculatorState, next: Screen, message: Message | null = state.message): CalculatorState {
  const settled = settle(next, shownValue(state.screen));
  return { screen: settled.screen, message, undo: remember(state.undo, state.screen), pending: settled.pending };
}

/**
 * Fija el número a la vista sin uno en curso. Si la entrada tiene más de un número, pide el
 * parcial al motor y mientras tanto conserva el número que ya se veía.
 */
function settle(screen: Screen, shown: DecimalString): { screen: Screen; pending: Pending | null } {
  if (screen.current !== '' || screen.committed || screen.failure) return { screen, pending: null };
  const operands = isOperator(screen.tokens.at(-1)) ? screen.tokens.slice(0, -1) : screen.tokens;
  if (operands.length <= 1) return { screen: { ...screen, value: operands[0] ?? '0' }, pending: null };
  return {
    screen: { ...screen, value: shown },
    pending: { purpose: 'preview', request: { operacion: 'previsualizar', tokens: [...screen.tokens] } },
  };
}

function entryTokens(screen: Screen): CalculationToken[] {
  return screen.current === '' ? [...screen.tokens] : [...screen.tokens, toDecimal(screen.current)];
}

function shownValue(screen: Screen): DecimalString {
  if (screen.committed) return screen.committed.result.resultado;
  return screen.current === '' ? screen.value : toDecimal(screen.current);
}

function countDigits(entry: string): number {
  return entry.replace(/\D/g, '').length;
}

/** Número tecleado ("0,50", "-3") a número normalizado del contrato ("0.5", "-3"). */
function toDecimal(entry: string): DecimalString {
  const negative = entry.startsWith('-');
  const [integer = '', fraction = ''] = entry.replace('-', '').split(',');
  const whole = integer.replace(/^0+(?=\d)/, '') || '0';
  const decimals = fraction.replace(/0+$/, '');
  const number = decimals ? `${whole}.${decimals}` : whole;
  return negative && number !== '0' ? `-${number}` : number;
}

/* ---------- vista ---------- */

export interface BreakdownRow {
  readonly label: string;
  readonly amount: string;
  /** Lo que copia su ícono: el monto en pesos, sin el signo que muestra (CU-06 A2, maqueta). */
  readonly copy: string;
  readonly highlight: boolean;
}

export interface BreakdownView {
  readonly title: string;
  readonly rows: readonly BreakdownRow[];
}

export interface CalculatorView {
  readonly expression: string;
  readonly display: string;
  readonly displayIsError: boolean;
  readonly message: Message | null;
  readonly discountActive: boolean;
  /** Valores de los botones de copia; deshabilitados con un error en el resultado (RN-08). */
  readonly copy: { readonly formatted: string; readonly plain: string; readonly enabled: boolean };
  readonly breakdown: BreakdownView | null;
  readonly result: CalculationResult | null;
}

export function view(state: CalculatorState): CalculatorView {
  const { screen } = state;
  const value = shownValue(screen);
  const result = screen.committed?.result ?? null;
  return {
    expression: expressionOf(screen),
    display: displayOf(screen),
    displayIsError: screen.failure !== null,
    message: state.message ?? (screen.discount ? { text: discountHint(screen.tokens[0]), tone: 'info' } : null),
    discountActive: screen.discount,
    copy: {
      formatted: formatAmount(value, result?.tipo ?? 'basica'),
      plain: formatPlain(value),
      enabled: screen.failure === null,
    },
    breakdown: result ? breakdownOf(result) : null,
    result,
  };
}

function expressionOf(screen: Screen): string {
  if (screen.failure) return formatExpression(screen.failure.request.tokens);
  if (!screen.committed) return formatExpression(entryTokens(screen));
  return `${committedExpression(screen.committed)} =`;
}

type Committed = NonNullable<Screen['committed']>;

/** La operación de un resultado, sin " =": la del display y la del historial. */
function committedExpression({ request, result }: Committed): string {
  if (result.tipo === 'iva') {
    const { operacion, neto, total } = result.desglose;
    return operacion === 'agregar'
      ? `${formatPesos(neto)} ${SIMBOLOS_OPERADOR['+']} IVA ${IVA_PORCENTAJE}%`
      : `${formatPesos(total)} ${SIMBOLOS_OPERADOR['-']} IVA ${IVA_PORCENTAJE}%`;
  }
  const tokens = request.operacion === 'descuento' ? [...request.tokens, '-', request.porcentaje, '%'] : request.tokens;
  return formatExpression(tokens);
}

function displayOf(screen: Screen): string {
  if (screen.failure) return screen.failure.error.mensaje;
  if (screen.committed) return formatNumber(screen.committed.result.resultado);
  return screen.current === '' ? formatNumber(screen.value) : formatTyped(screen.current);
}

function breakdownOf(result: CalculationResult): BreakdownView | null {
  if (result.tipo === 'iva') {
    const { operacion, neto, iva, total } = result.desglose;
    const agregar = operacion === 'agregar';
    return {
      title: agregar ? 'Agregaste IVA a un monto neto' : 'Quitaste el IVA a un monto total',
      rows: [
        row('Neto', neto, !agregar),
        row(`IVA ${IVA_PORCENTAJE}%`, iva, false),
        row('Total', total, agregar),
      ],
    };
  }
  if (result.tipo === 'dto') {
    const { porcentaje, base, descuento, total } = result.desglose;
    const label = `Descuento ${formatNumber(porcentaje)}%`;
    return {
      title: label,
      rows: [
        row('Monto base', base, false),
        row(label, negate(descuento), false),
        row('Total con descuento', total, true),
      ],
    };
  }
  return null;
}

function row(label: string, value: DecimalString, highlight: boolean): BreakdownRow {
  return { label, amount: signedPesos(value), copy: formatPesos(unsigned(value)), highlight };
}

/** Monto del desglose; un negativo lleva "− " delante del símbolo, como en la maqueta. */
function signedPesos(value: DecimalString): string {
  return value.startsWith('-') ? `${SIMBOLOS_OPERADOR['-']} ${formatPesos(unsigned(value))}` : formatPesos(value);
}

function unsigned(value: DecimalString): DecimalString {
  return value.startsWith('-') ? value.slice(1) : value;
}

function negate(value: DecimalString): DecimalString {
  if (value === '0') return value;
  return value.startsWith('-') ? value.slice(1) : `-${value}`;
}

/* ---------- historial de la sesión (KC.004) ---------- */

/** Máximo de cálculos del historial; el siguiente descarta el más antiguo (RN-11). */
export const MAX_HISTORY = 50;

/** Cálculo registrado (RN-12): el resultado del motor con su id, hora, operación y origen. */
export type HistoryEntry = CalculationResult & {
  readonly id: string;
  /** HH:MM en 24 h. */
  readonly hora: string;
  /** La operación como se leyó en el display, sin " =". */
  readonly operacion: string;
  readonly voz: boolean;
  /** La frase dictada; "" si no fue por voz. */
  readonly frase: string;
};

/** Id y hora que tendrá el resultado de una respuesta si se registra. */
export interface EntryStamp {
  readonly id: string;
  readonly hora: string;
}

export interface Session {
  readonly calculator: CalculatorState;
  /** El más reciente primero. */
  readonly history: readonly HistoryEntry[];
  /** Id de la fila recién registrada, que entra con animación; null al abrir o tras borrar. */
  readonly fresh: string | null;
}

export type SessionAction =
  | CalculatorAction
  | (EngineResponse & { stamp: EntryStamp })
  | { type: 'use'; id: string }
  | { type: 'clearHistory' };

export function startSession(history: readonly HistoryEntry[]): Session {
  return { calculator: initialState, history, fresh: null };
}

export function reduceSession(session: Session, action: SessionAction): Session {
  switch (action.type) {
    case 'use': {
      const entry = session.history.find(({ id }) => id === action.id);
      return entry ? { ...session, calculator: reuse(session.calculator, entry) } : session;
    }
    case 'clearHistory':
      // RN-18: el borrado no es un paso de Deshacer.
      return { ...session, history: [], fresh: null };
    default: {
      const calculator = reduce(session.calculator, action);
      if (calculator === session.calculator) return session;
      const committed = calculator.screen.committed;
      // Solo una respuesta aceptada crea un resultado; Deshacer restaura uno ya registrado.
      if (action.type !== 'response' || !committed || committed === session.calculator.screen.committed) {
        return { ...session, calculator };
      }
      const entry: HistoryEntry = {
        ...committed.result,
        id: action.stamp.id,
        hora: action.stamp.hora,
        operacion: committedExpression(committed),
        voz: false,
        frase: '',
      };
      return { calculator, history: [entry, ...session.history].slice(0, MAX_HISTORY), fresh: entry.id };
    }
  }
}

/** CU-07: el resultado pasa a ser el número en curso, completo y editable. */
function reuse(state: CalculatorState, entry: HistoryEntry): CalculatorState {
  const text = `Usando ${formatAmount(entry.resultado, entry.tipo)} del historial de las ${entry.hora}.`;
  return advance(state, { ...BLANK, current: entry.resultado.replace('.', ',') }, { text, tone: 'ok' });
}

const KIND_LABEL: Record<CalculationResult['tipo'], string> = { basica: 'Básica', iva: 'IVA', dto: 'Descuento' };

export interface HistoryRow {
  readonly id: string;
  readonly kind: CalculationResult['tipo'];
  readonly label: string;
  readonly voice: boolean;
  readonly time: string;
  /** En IVA agrega " · IVA $ X" (CU-07). */
  readonly operation: string;
  /** El resultado como se muestra, se copia y se nombra en Usar. */
  readonly amount: string;
}

export function historyRow(entry: HistoryEntry): HistoryRow {
  return {
    id: entry.id,
    kind: entry.tipo,
    label: KIND_LABEL[entry.tipo],
    voice: entry.voz,
    time: entry.hora,
    operation: entry.tipo === 'iva' ? `${entry.operacion} · IVA ${formatPesos(entry.desglose.iva)}` : entry.operacion,
    amount: formatAmount(entry.resultado, entry.tipo),
  };
}
