import {
  IVA_PERCENT,
  MAX_DIGITS_PER_NUMBER,
  type CalculationOperator,
  type CalculationRequest,
  type CalculationResult,
  type CalculationToken,
} from '@test-app/contracts';
import type { NewHistoryRecord } from '../history/store';
import { parsePhrase } from '../voice/parser';
import type { DictationEvent } from '../voice/recognition';
import {
  formatAmount,
  formatClp,
  formatEntryText,
  formatNumber,
  formatOperand,
  formatPlain,
  parseEntryText,
  toEntryText,
} from './format';
import type { CalculationFailureCode, CalculationOutcome } from './port';

export type MessageTone = '' | 'ok' | 'err' | 'voz';

export interface Message {
  text: string;
  tone: MessageTone;
}

/**
 * Operación en curso. `current` es el número que se está escribiendo, con coma
 * decimal; si está vacío, `tokens` está vacío o termina en un operador o en '%'.
 */
interface Typing {
  kind: 'typing';
  tokens: CalculationToken[];
  current: string;
  /** El número en curso es el % de descuento, aunque no se escriba '%'. */
  discount: boolean;
  /** Resultado parcial informado por el servicio para los tokens ya ingresados. */
  partial: number | null;
}

type Entry =
  | Typing
  | { kind: 'result'; request: CalculationRequest; result: CalculationResult }
  | { kind: 'divisionByZero'; typing: Typing };

/** Qué hacer con la respuesta de la solicitud pendiente. */
type Intent = 'result' | 'discountBase' | 'partial';

export interface CalculatorState {
  entry: Entry;
  message: Message;
  /** Entradas anteriores, de la más antigua a la más reciente (RN-18). */
  past: Entry[];
  pending: CalculationRequest | null;
  intent: Intent;
  /** Frase que originó la solicitud pendiente, o null si no fue dictada. */
  voz: string | null;
}

export type InputAction =
  | { type: 'digit'; digit: string }
  | { type: 'decimal' }
  | { type: 'operator'; operator: CalculationOperator }
  | { type: 'percent' }
  | { type: 'equals' }
  | { type: 'addVat' }
  | { type: 'removeVat' }
  | { type: 'discount' }
  | { type: 'backspace' }
  | { type: 'clear' }
  | { type: 'undo' };

/**
 * Avisos de funciones pendientes. Las tres ya están implementadas y la interfaz
 * no los usa; web-state.test.mjs todavía los comprueba.
 */
export type UnavailableFeature = 'copy' | 'dictation' | 'speech';

/** Cálculo terminado, listo para el historial (RN-12). */
export type CompletedCalculation = CalculationResult & { operacion: string };

export type Action =
  | InputAction
  | DictationEvent
  | { type: 'settle'; request: CalculationRequest; outcome: CalculationOutcome }
  | { type: 'reuse'; record: { resultado: number; hora: string } }
  | { type: 'copyFailed' }
  | { type: 'unavailable'; feature: UnavailableFeature };

const MAX_UNDO_STEPS = 60;

const SYMBOLS: Record<CalculationOperator, string> = { '+': '+', '-': '−', '*': '×', '/': '÷' };

const FAILURES: Record<Exclude<CalculationFailureCode, 'division_por_cero'>, string> = {
  entrada_invalida: 'Revisa la operación.',
  monto_cero: 'Ingresa un monto distinto de cero.',
  limite_excedido: `Máximo ${MAX_DIGITS_PER_NUMBER} dígitos por número.`,
  servicio_no_conectado: 'El servicio de cálculo aún no está conectado.',
};

const UNAVAILABLE: Record<UnavailableFeature, string> = {
  copy: 'La copia aún no está disponible.',
  dictation: 'El dictado aún no está disponible.',
  speech: 'La lectura del resultado aún no está disponible.',
};

const NO_MESSAGE: Message = { text: '', tone: '' };

const EMPTY: Typing = { kind: 'typing', tokens: [], current: '', discount: false, partial: null };

export const initialState: CalculatorState = {
  entry: EMPTY,
  message: NO_MESSAGE,
  past: [],
  pending: null,
  intent: 'result',
  voz: null,
};

function isOperator(token: CalculationToken | undefined): token is CalculationOperator {
  return typeof token === 'string' && token !== '%';
}

/** Tokens con el número en curso incluido. */
function enteredTokens({ tokens, current }: Typing): CalculationToken[] {
  return current === '' ? tokens : [...tokens, parseEntryText(current)];
}

/** Tokens que se pueden calcular, o null si falta un número. */
function calculableTokens(typing: Typing): CalculationToken[] | null {
  const tokens = enteredTokens(typing);
  if (tokens.length === 0 || isOperator(tokens.at(-1))) return null;
  return typing.discount ? [...tokens, '%'] : tokens;
}

/** Base para seguir escribiendo: tras dividir por cero, se reemplaza el divisor. */
function editableTyping(entry: Entry): Typing {
  switch (entry.kind) {
    case 'typing':
      return entry;
    case 'result':
      return EMPTY;
    case 'divisionByZero':
      return { ...entry.typing, current: '' };
  }
}

function say(state: CalculatorState, text: string, tone: MessageTone = 'err'): CalculatorState {
  return { ...state, message: { text, tone } };
}

/** Cambia la entrada como un paso que se puede deshacer. */
function advance(state: CalculatorState, entry: Entry, message = NO_MESSAGE): CalculatorState {
  return {
    ...state,
    entry,
    message,
    past: [...state.past, state.entry].slice(-MAX_UNDO_STEPS),
    pending: null,
  };
}

function ask(
  state: CalculatorState,
  pending: CalculationRequest,
  intent: Intent,
  voz: string | null = null,
): CalculatorState {
  return { ...state, message: NO_MESSAGE, pending, intent, voz };
}

/** Deja los tokens sin número en curso y pide su resultado parcial (CU-01). */
function advanceTokens(state: CalculatorState, tokens: CalculationToken[]): CalculatorState {
  const next = advance(state, { ...EMPTY, tokens });
  const complete = isOperator(tokens.at(-1)) ? tokens.slice(0, -1) : tokens;
  return complete.length > 1
    ? ask(next, { operacion: 'evaluar', tokens: complete }, 'partial')
    : next;
}

function typeDigit(state: CalculatorState, digit: string): CalculatorState {
  const typing = editableTyping(state.entry);
  if (typing.tokens.at(-1) === '%') return say(state, 'Después de % elige una operación.');
  if (typing.current.replace(/\D/g, '').length >= MAX_DIGITS_PER_NUMBER) {
    return say(state, FAILURES.limite_excedido);
  }
  const current = (typing.current === '0' ? '' : typing.current) + digit;
  return advance(state, { ...typing, current });
}

function typeDecimal(state: CalculatorState): CalculatorState {
  const typing = editableTyping(state.entry);
  if (typing.tokens.at(-1) === '%') return say(state, 'Después de % elige una operación.');
  if (typing.current.includes(',')) return state;
  return advance(state, { ...typing, current: `${typing.current || '0'},` });
}

function typeOperator(state: CalculatorState, operator: CalculationOperator): CalculatorState {
  const { entry } = state;
  const tokens =
    entry.kind === 'result' ? [entry.result.resultado] : enteredTokens(editableTyping(entry));
  if (tokens.length === 0) return say(state, 'Primero ingresa un número.');
  const operands = isOperator(tokens.at(-1)) ? tokens.slice(0, -1) : tokens;
  return advanceTokens(state, [...operands, operator]);
}

function typePercent(state: CalculatorState): CalculatorState {
  if (state.entry.kind === 'result') return say(state, 'Elige una operación antes de %.');
  const typing = editableTyping(state.entry);
  if (typing.current === '') return say(state, 'Ingresa el porcentaje antes de %.');
  return advanceTokens(state, [...enteredTokens(typing), '%']);
}

function equals(state: CalculatorState): CalculatorState {
  if (state.entry.kind === 'result') return state;
  const typing = editableTyping(state.entry);
  const last = enteredTokens(typing).at(-1);
  if (isOperator(last)) return say(state, `Falta un número después de ${SYMBOLS[last]}.`);
  const tokens = calculableTokens(typing);
  if (!tokens || tokens.length === 1) return state;
  return ask(state, { operacion: 'evaluar', tokens }, 'result');
}

function requestVat(
  state: CalculatorState,
  operacion: 'agregar_iva' | 'quitar_iva',
): CalculatorState {
  const { entry } = state;
  const tokens =
    entry.kind === 'result' ? [entry.result.resultado] : calculableTokens(editableTyping(entry));
  if (!tokens) return say(state, 'Ingresa un monto antes de usar IVA.');
  return ask(state, { operacion, tokens }, 'result');
}

function startDiscount(state: CalculatorState, base: number): CalculatorState {
  return advance(
    state,
    { ...EMPTY, tokens: [base, '-'], discount: true },
    { text: `Ingresa el % de descuento sobre ${formatClp(base)} y presiona =`, tone: '' },
  );
}

function requestDiscount(state: CalculatorState): CalculatorState {
  const { entry } = state;
  if (entry.kind === 'result') return startDiscount(state, entry.result.resultado);
  const tokens = calculableTokens(editableTyping(entry));
  if (!tokens) return say(state, 'Ingresa el monto y luego Descuento.');
  const [base] = tokens;
  return tokens.length === 1 && typeof base === 'number'
    ? startDiscount(state, base)
    : ask(state, { operacion: 'evaluar', tokens }, 'discountBase');
}

function backspace(state: CalculatorState): CalculatorState {
  const { entry } = state;
  if (entry.kind === 'result') return advance(state, EMPTY);
  const typing = entry.kind === 'divisionByZero' ? entry.typing : entry;
  if (typing.current !== '') {
    const current = typing.current.slice(0, -1);
    return advance(state, { ...typing, current: current === '-' ? '' : current });
  }
  if (typing.tokens.length === 0) return { ...state, message: NO_MESSAGE };

  // Al quitar un operador o un '%', el número anterior vuelve a ser editable.
  const tokens = typing.tokens.slice(0, -1);
  const previous = tokens.at(-1);
  return typeof previous === 'number'
    ? advance(state, { ...EMPTY, tokens: tokens.slice(0, -1), current: toEntryText(previous) })
    : advanceTokens(state, tokens);
}

function undo(state: CalculatorState): CalculatorState {
  const previous = state.past.at(-1);
  if (!previous) return say(state, 'No hay nada que deshacer.', '');
  return {
    ...state,
    entry: previous,
    message: { text: 'Se deshizo el último paso.', tone: 'ok' },
    past: state.past.slice(0, -1),
    pending: null,
  };
}

const heard = (phrase: string): Message => ({ text: `Escuché: «${phrase}»`, tone: 'voz' });

/** Una frase entendida reemplaza lo que había en el visor; se puede deshacer (CU-09). */
function hearPhrase(state: CalculatorState, phrase: string): CalculatorState {
  const parsed = parsePhrase(phrase);
  if (!parsed) {
    return say(state, `No entendí «${phrase}». Prueba con «dos millones más IVA».`);
  }
  if (parsed.kind === 'calculation') return ask(state, parsed.request, 'result', phrase);
  const current = toEntryText(parsed.value);
  return current.replace(/\D/g, '').length > MAX_DIGITS_PER_NUMBER
    ? say(state, FAILURES.limite_excedido)
    : advance(state, { ...EMPTY, current }, heard(phrase));
}

/** Operación editable a partir de una solicitud: el último número queda en curso. */
function typingOf(tokens: CalculationToken[]): Typing {
  const last = tokens.at(-1);
  return typeof last === 'number'
    ? { ...EMPTY, tokens: tokens.slice(0, -1), current: toEntryText(last) }
    : { ...EMPTY, tokens };
}

function settle(
  state: CalculatorState,
  request: CalculationRequest,
  outcome: CalculationOutcome,
): CalculatorState {
  // Una respuesta tardía no reemplaza lo que la persona hizo después.
  if (request !== state.pending) return state;
  const { entry, intent, voz } = state;
  const settled: CalculatorState = { ...state, pending: null };

  if (intent === 'partial') {
    // El parcial es informativo: si falla, sigue visible el último número.
    return outcome.ok && entry.kind === 'typing'
      ? { ...settled, entry: { ...entry, partial: outcome.result.resultado } }
      : settled;
  }
  if (outcome.ok) {
    return intent === 'discountBase'
      ? startDiscount(settled, outcome.result.resultado)
      : advance(
          settled,
          { kind: 'result', request, result: outcome.result },
          voz === null ? NO_MESSAGE : heard(voz),
        );
  }
  const { code } = outcome.error;
  if (code !== 'division_por_cero') return say(settled, FAILURES[code]);
  // Los tokens son los de la solicitud: si fue dictada, el visor aún tiene lo anterior.
  return advance(
    settled,
    { kind: 'divisionByZero', typing: typingOf(request.tokens) },
    { text: 'Revisa la operación o presiona C para empezar de nuevo.', tone: 'err' },
  );
}

/** Lo que esta respuesta agrega al historial, o null si no termina un cálculo. */
export function completedCalculation(
  state: CalculatorState,
  request: CalculationRequest,
  outcome: CalculationOutcome,
): CompletedCalculation | null {
  if (request !== state.pending || state.intent !== 'result' || !outcome.ok) return null;
  return { ...outcome.result, operacion: operationOf(request, outcome.result) };
}

/** El cálculo terminado con la frase que lo originó, si fue dictado (RN-12). */
export function historyRecordOf(
  state: CalculatorState,
  request: CalculationRequest,
  outcome: CalculationOutcome,
): NewHistoryRecord | null {
  const completed = completedCalculation(state, request, outcome);
  return completed && { ...completed, voz: state.voz };
}

export function reduce(state: CalculatorState, action: Action): CalculatorState {
  switch (action.type) {
    case 'digit':
      return typeDigit(state, action.digit);
    case 'decimal':
      return typeDecimal(state);
    case 'operator':
      return typeOperator(state, action.operator);
    case 'percent':
      return typePercent(state);
    case 'equals':
      return equals(state);
    case 'addVat':
      return requestVat(state, 'agregar_iva');
    case 'removeVat':
      return requestVat(state, 'quitar_iva');
    case 'discount':
      return requestDiscount(state);
    case 'backspace':
      return backspace(state);
    case 'clear':
      return advance(state, EMPTY);
    case 'undo':
      return undo(state);
    case 'settle':
      return settle(state, action.request, action.outcome);
    case 'reuse': {
      const { resultado, hora } = action.record;
      return advance(
        state,
        { ...EMPTY, current: toEntryText(resultado) },
        { text: `Usando ${formatAmount(resultado)} del historial de las ${hora}.`, tone: 'ok' },
      );
    }
    case 'listening':
      return say(state, 'Escuchando… di, por ejemplo, «dos millones más IVA».', 'voz');
    case 'partial':
      return say(state, `Escuchando: «${action.phrase}»`, 'voz');
    case 'phrase':
      return hearPhrase(state, action.phrase);
    case 'stopped':
      // Solo retira el aviso de escucha; otro mensaje sigue vigente.
      return state.message.text.startsWith('Escuchando')
        ? { ...state, message: NO_MESSAGE }
        : state;
    case 'denied':
      return say(state, 'Sin permiso de micrófono. Puedes seguir con el teclado.');
    case 'unsupported':
      return say(
        state,
        'El dictado no está disponible en este navegador. Usa Chrome o Edge, o escribe con el teclado.',
      );
    case 'copyFailed':
      return say(state, 'No se pudo copiar. Selecciona el número y usa Ctrl + C.');
    case 'unavailable':
      return say(state, UNAVAILABLE[action.feature]);
  }
}

export interface BreakdownRow {
  label: string;
  amount: string;
  /** Cifra que se copia, sin el signo del descuento. */
  copy: string;
  highlighted: boolean;
}

export interface BreakdownView {
  title: string;
  rows: BreakdownRow[];
}

export interface CalculatorView {
  expression: string;
  display: string;
  error: boolean;
  message: Message;
  breakdown: BreakdownView | null;
  discountMode: boolean;
  /** Valor que muestran los botones de copia. */
  copy: { clp: string; plain: string };
}

function formatTokens(tokens: CalculationToken[]): string {
  return tokens
    .map((token) => {
      if (typeof token === 'number') return formatOperand(token);
      return token === '%' ? token : ` ${SYMBOLS[token]} `;
    })
    .join('')
    .trim();
}

function operationOf(request: CalculationRequest, result: CalculationResult): string {
  if (result.tipo !== 'iva') return formatTokens(request.tokens);
  return request.operacion === 'quitar_iva'
    ? `${formatClp(result.desglose.total)} − IVA ${IVA_PERCENT}%`
    : `${formatClp(result.desglose.neto)} + IVA ${IVA_PERCENT}%`;
}

function expressionOf(entry: Entry): string {
  if (entry.kind === 'result') return `${operationOf(entry.request, entry.result)} =`;
  return formatTokens(enteredTokens(entry.kind === 'typing' ? entry : entry.typing));
}

function typedValue({ tokens, current, partial }: Typing): number {
  if (current !== '') return parseEntryText(current);
  return partial ?? tokens.filter((token) => typeof token === 'number').at(-1) ?? 0;
}

function breakdownOf(entry: Entry): BreakdownView | null {
  if (entry.kind !== 'result') return null;
  const { request, result } = entry;
  const row = (label: string, value: number, highlighted = false): BreakdownRow => {
    const copy = formatClp(Math.abs(value));
    return { label, amount: `${value < 0 ? '− ' : ''}${copy}`, copy, highlighted };
  };

  switch (result.tipo) {
    case 'basica':
      return null;
    case 'iva': {
      const { neto, iva, total } = result.desglose;
      const removes = request.operacion === 'quitar_iva';
      return {
        title: removes ? 'Quitaste el IVA a un monto total' : 'Agregaste IVA a un monto neto',
        rows: [
          row('Neto', neto, removes),
          row(`IVA ${IVA_PERCENT}%`, iva),
          row('Total', total, !removes),
        ],
      };
    }
    case 'dto': {
      const { base, porcentaje, descuento, total } = result.desglose;
      const title = `Descuento ${formatNumber(porcentaje)}%`;
      return {
        title,
        rows: [
          row('Monto base', base),
          row(title, -descuento),
          row('Total con descuento', total, true),
        ],
      };
    }
  }
}

function displayOf(entry: Entry): { display: string; value: number } {
  switch (entry.kind) {
    case 'typing': {
      const value = typedValue(entry);
      const display = entry.current === '' ? formatNumber(value) : formatEntryText(entry.current);
      return { display, value };
    }
    case 'result':
      return { display: formatNumber(entry.result.resultado), value: entry.result.resultado };
    case 'divisionByZero':
      return { display: 'No se puede dividir por cero.', value: typedValue(entry.typing) };
  }
}

export function viewOf({ entry, message }: CalculatorState): CalculatorView {
  const { display, value } = displayOf(entry);
  return {
    expression: expressionOf(entry),
    display,
    error: entry.kind === 'divisionByZero',
    message,
    breakdown: breakdownOf(entry),
    discountMode: entry.kind === 'typing' && entry.discount,
    copy: { clp: formatAmount(value), plain: formatPlain(value) },
  };
}

/** Texto que copia el atajo de teclado; null si hay un error en el visor (CU-06 A5). */
export function copyValueOf(
  state: CalculatorState,
  format: keyof CalculatorView['copy'],
): string | null {
  const { error, copy } = viewOf(state);
  return error ? null : copy[format];
}
