// Máquina de estados de k-Calc. No calcula: deja en `pending` lo que debe resolver el motor.

import type {
  CalculationError,
  CalculationRequest,
  CalculationResponse,
  CalculationResult,
  CalculationToken,
  Operator,
} from '@test-app/contracts';
import { formatCLP, formatNumber, formatPlain } from '../lib/format';
import { interpretPhrase } from '../voice/parser';
import type { HistoryEntry } from './history';

const MAX_DIGITS = 15;
const MAX_UNDO_STEPS = 60;
/** Decimales con que el motor entrega un valor. */
const VALUE_DECIMALS = 8;

const OPERATOR_SYMBOLS: Record<Operator, string> = { '+': '+', '-': '−', '*': '×', '/': '÷' };

export interface Message {
  text: string;
  tone: 'info' | 'ok' | 'err' | 'voz';
}

/** Lo que deshacer restaura. */
interface Draft {
  tokens: CalculationToken[];
  /** Número en edición, tal como se teclea y con coma decimal. */
  entry: string;
  discount: boolean;
  /** Resultado parcial que entregó el motor para `tokens`. */
  partial: number | null;
  result: CalculationResult | null;
  divisionByZero: boolean;
}

/** Petición en curso. `discount` evalúa la base antes de pedir el porcentaje. */
export interface PendingCalculation {
  intent: 'preview' | 'commit' | 'discount';
  request: CalculationRequest;
  /** Frase que pidió el cálculo, si fue dictado. */
  phrase?: string;
}

type UserAction =
  | { type: 'digit'; digit: string }
  | { type: 'operator'; operator: Operator }
  | { type: 'reuse'; entry: HistoryEntry }
  | { type: 'dictate'; phrase: string }
  | { type: 'copy'; format: 'clp' | 'plain' }
  | {
      type:
        | 'decimal'
        | 'percent'
        | 'discount'
        | 'backspace'
        | 'clear'
        | 'undo'
        | 'equals'
        | 'add-vat'
        | 'remove-vat';
    };

export type CalculatorAction =
  | UserAction
  | { type: 'notify'; message: Message | null }
  /** `response` es null si el motor no está disponible. */
  | { type: 'settled'; pending: PendingCalculation; response: CalculationResponse | null };

export interface CalculatorState {
  draft: Draft;
  past: Draft[];
  message: Message | null;
  pending: PendingCalculation | null;
  /** Acciones recibidas mientras se confirma un cálculo; se aplican en orden al terminar. */
  queue: UserAction[];
  /** Petición que el motor no respondió. Se puede repetir mientras no cambie el borrador. */
  failed: PendingCalculation | null;
  /** Última copia pedida. Cada pedido es un objeto nuevo. */
  copyRequest: { text: string } | null;
}

const EMPTY_DRAFT: Draft = {
  tokens: [],
  entry: '',
  discount: false,
  partial: null,
  result: null,
  divisionByZero: false,
};

export const initialState: CalculatorState = {
  draft: EMPTY_DRAFT,
  past: [],
  message: null,
  pending: null,
  queue: [],
  failed: null,
  copyRequest: null,
};

/** Controles que piden un cálculo, con el nombre que ve la persona. */
const CONTROL_LABELS = {
  equals: '=',
  'add-vat': '+ IVA',
  'remove-vat': '− IVA',
  discount: 'Descuento',
};

// Los códigos sin texto son errores de integración: se tratan como un motor no disponible.
const ERROR_TEXTS: Partial<Record<CalculationError['code'], string>> = {
  DIVISION_BY_ZERO: 'No se puede dividir por cero.',
  ZERO_AMOUNT: 'Ingresa un monto distinto de cero.',
  TOO_MANY_DIGITS: `Máximo ${MAX_DIGITS} dígitos por número.`,
  RESULT_OUT_OF_RANGE: `El resultado supera los ${MAX_DIGITS} dígitos.`,
};

// ---------- lectura del borrador ----------

const parseEntry = (entry: string) => Number(entry.replace(',', '.'));

const allTokens = ({ tokens, entry }: Draft): CalculationToken[] =>
  entry === '' ? tokens : [...tokens, parseEntry(entry)];

/** Operador al que le falta un número. */
function trailingOperator(tokens: CalculationToken[]): Operator | null {
  const last = tokens.at(-1);
  return typeof last === 'string' && last !== '%' ? last : null;
}

const isComplete = (tokens: CalculationToken[]) =>
  tokens.length > 0 && trailingOperator(tokens) === null;

/** Monto sobre el que actúan IVA y Descuento. */
const amountTokens = (draft: Draft) => (draft.result ? [draft.result.value] : allTokens(draft));

function previewFor(draft: Draft): PendingCalculation | null {
  const { tokens, entry, partial, result, divisionByZero } = draft;
  if (entry !== '' || partial !== null || result || divisionByZero) return null;
  const operands = trailingOperator(tokens) ? tokens.length - 1 : tokens.length;
  return operands > 1 ? { intent: 'preview', request: { operation: 'preview', tokens } } : null;
}

// ---------- transiciones ----------

const say = (state: CalculatorState, text: string, tone: Message['tone']): CalculatorState => ({
  ...state,
  message: { text, tone },
});

const reject = (state: CalculatorState, text: string) => say(state, text, 'err');

/** Aplica un cambio que se puede deshacer. */
function push(
  state: CalculatorState,
  draft: Draft,
  message: Message | null = state.message,
): CalculatorState {
  return {
    ...state,
    draft,
    past: [...state.past, state.draft].slice(-MAX_UNDO_STEPS),
    message,
    pending: previewFor(draft),
    queue: [],
    failed: null,
  };
}

/** Un número tras un resultado empieza de nuevo; tras dividir por cero reemplaza al divisor. */
function draftForTyping(draft: Draft): Draft {
  if (draft.result) return EMPTY_DRAFT;
  if (draft.divisionByZero) return { ...draft, entry: '', divisionByZero: false };
  return draft;
}

function typeNumber(state: CalculatorState, key: string): CalculatorState {
  const draft = draftForTyping(state.draft);
  const { entry } = draft;
  if (draft.tokens.at(-1) === '%') return reject(state, 'Después de % elige una operación.');
  if (key === ',') {
    return entry.includes(',') ? state : push(state, { ...draft, entry: `${entry || '0'},` });
  }
  if (entry.replace(/\D/g, '').length >= MAX_DIGITS) {
    return reject(state, `Máximo ${MAX_DIGITS} dígitos por número.`);
  }
  return push(state, { ...draft, entry: entry === '0' ? key : entry + key });
}

function typeOperator(state: CalculatorState, operator: Operator): CalculatorState {
  const { draft } = state;
  // Tras dividir por cero se descarta el divisor: si no, la operación seguiría sin corregir.
  const tokens = draft.divisionByZero ? draft.tokens : amountTokens(draft);
  if (tokens.length === 0) return reject(state, 'Primero ingresa un número.');
  const operands = trailingOperator(tokens) ? tokens.slice(0, -1) : tokens;
  return push(state, { ...EMPTY_DRAFT, tokens: [...operands, operator] });
}

function typePercent(state: CalculatorState): CalculatorState {
  const { draft } = state;
  if (draft.result) return reject(state, 'Elige una operación antes de %.');
  if (draft.entry === '' || draft.divisionByZero) {
    return reject(state, 'Ingresa el porcentaje antes de %.');
  }
  return push(state, { ...EMPTY_DRAFT, tokens: [...allTokens(draft), '%'] });
}

function backspace(state: CalculatorState): CalculatorState {
  const { draft } = state;
  if (draft.result) return push(state, EMPTY_DRAFT, null);
  if (draft.entry !== '') {
    const entry = draft.entry.slice(0, -1);
    return push(state, {
      ...draft,
      entry: entry === '-' ? '' : entry,
      partial: null,
      divisionByZero: false,
    });
  }
  if (draft.tokens.length === 0) return state;
  // Al quitar el operador o el %, el número anterior vuelve a quedar en edición.
  const tokens = draft.tokens.slice(0, -1);
  const last = tokens.at(-1);
  return push(
    state,
    typeof last === 'number'
      ? { ...EMPTY_DRAFT, tokens: tokens.slice(0, -1), entry: formatPlain(last, VALUE_DECIMALS) }
      : { ...EMPTY_DRAFT, tokens },
  );
}

function undo(state: CalculatorState): CalculatorState {
  const draft = state.past.at(-1);
  if (!draft) return say(state, 'No hay nada que deshacer.', 'info');
  return {
    ...state,
    draft,
    past: state.past.slice(0, -1),
    message: { text: 'Se deshizo el último paso.', tone: 'ok' },
    pending: previewFor(draft),
    queue: [],
    failed: null,
  };
}

/** El resultado entra como un número recién tecleado. */
const reuse = (state: CalculatorState, { result, time }: HistoryEntry): CalculatorState =>
  push(
    state,
    { ...EMPTY_DRAFT, entry: formatPlain(result.value) },
    { text: `Usando $ ${formatNumber(result.value)} del historial de las ${time}.`, tone: 'ok' },
  );

function copy(state: CalculatorState, format: 'clp' | 'plain'): CalculatorState {
  const { hasError, copyText, copyPlainText } = selectView(state);
  if (hasError) return state;
  return { ...state, copyRequest: { text: format === 'plain' ? copyPlainText : copyText } };
}

const request = (
  state: CalculatorState,
  intent: PendingCalculation['intent'],
  calculation: CalculationRequest,
): CalculatorState => ({ ...state, pending: { intent, request: calculation } });

function startDiscount(state: CalculatorState, base: number): CalculatorState {
  return push(
    state,
    { ...EMPTY_DRAFT, tokens: [base, '-'], discount: true },
    {
      text: `Ingresa el % de descuento sobre ${formatCLP(base)} y presiona =`,
      tone: 'info',
    },
  );
}

function discount(state: CalculatorState): CalculatorState {
  const tokens = amountTokens(state.draft);
  if (!isComplete(tokens)) return reject(state, 'Ingresa el monto y luego Descuento.');
  const [base] = tokens;
  return tokens.length === 1 && typeof base === 'number'
    ? startDiscount(state, base)
    : request(state, 'discount', { operation: 'preview', tokens });
}

function equals(state: CalculatorState): CalculatorState {
  const { draft } = state;
  if (draft.result || draft.divisionByZero) return state;
  const tokens = allTokens(draft);
  const operator = trailingOperator(tokens);
  if (operator) {
    return reject(state, `Falta un número después de ${OPERATOR_SYMBOLS[operator]}.`);
  }
  if (tokens.length < 2) return state;
  return request(
    state,
    'commit',
    draft.discount
      ? {
          operation: 'discount',
          tokens: draft.tokens.slice(0, -1),
          percent: parseEntry(draft.entry),
        }
      : { operation: 'evaluate', tokens },
  );
}

function vat(state: CalculatorState, operation: 'add-vat' | 'remove-vat'): CalculatorState {
  const tokens = amountTokens(state.draft);
  if (!isComplete(tokens)) return reject(state, 'Ingresa un monto antes de usar IVA.');
  return request(state, 'commit', { operation, tokens });
}

// ---------- dictado ----------

const heard = (phrase: string): Message => ({ text: `Escuché: «${phrase}»`, tone: 'voz' });

/** Deja la frase como si se hubiera tecleado, en un solo paso de deshacer, y pide calcularla. */
function dictate(state: CalculatorState, phrase: string): CalculatorState {
  const interpretation = interpretPhrase(phrase);
  if (interpretation.kind === 'unrecognized') {
    return reject(state, `No entendí «${phrase}». Prueba con «dos millones más IVA».`);
  }
  if (interpretation.kind === 'number') {
    const entry = formatPlain(interpretation.value, VALUE_DECIMALS);
    return entry.replace(/\D/g, '').length > MAX_DIGITS
      ? reject(state, `Máximo ${MAX_DIGITS} dígitos por número.`)
      : push(state, { ...EMPTY_DRAFT, entry }, heard(phrase));
  }

  const { request: calculation } = interpretation;
  const tokens: CalculationToken[] =
    calculation.operation === 'discount'
      ? [...calculation.tokens, '-', calculation.percent, '%']
      : calculation.tokens;
  const last = tokens.at(-1);
  const draft =
    typeof last === 'number'
      ? { ...EMPTY_DRAFT, tokens: tokens.slice(0, -1), entry: formatPlain(last, VALUE_DECIMALS) }
      : { ...EMPTY_DRAFT, tokens };
  return {
    ...push(state, draft, heard(phrase)),
    pending: { intent: 'commit', request: calculation, phrase },
  };
}

// ---------- respuesta del motor ----------

/** Control que vuelve a pedir el cálculo. La vista previa no tiene uno propio. */
function controlOf({ intent, request: { operation } }: PendingCalculation) {
  if (intent === 'preview') return null;
  if (intent === 'discount') return 'discount';
  return operation === 'add-vat' || operation === 'remove-vat' ? operation : 'equals';
}

function fail(state: CalculatorState, failed: PendingCalculation): CalculatorState {
  const control = controlOf(failed);
  const retry = control
    ? `Presiona ${CONTROL_LABELS[control]} para reintentar.`
    : 'Sigue con la operación para reintentar.';
  return { ...reject(state, `El cálculo no está disponible. ${retry}`), failed };
}

function applyResponse(
  state: CalculatorState,
  pending: PendingCalculation,
  response: CalculationResponse | null,
): CalculatorState {
  const { intent, phrase } = pending;
  const { operation } = pending.request;
  if (!response) return fail(state, pending);
  if (response.ok) {
    const { result } = response;
    if (intent === 'preview') return { ...state, draft: { ...state.draft, partial: result.value } };
    if (intent === 'discount') return startDiscount(state, result.value);
    return push(state, { ...EMPTY_DRAFT, result }, phrase === undefined ? null : heard(phrase));
  }
  const { code } = response.error;
  if (code === 'DIVISION_BY_ZERO') {
    if (intent === 'preview') return { ...state, draft: { ...state.draft, partial: 0 } };
    if (operation === 'evaluate') {
      return push(
        state,
        { ...state.draft, divisionByZero: true },
        { text: 'Revisa la operación o presiona C para empezar de nuevo.', tone: 'err' },
      );
    }
  }
  const text = ERROR_TEXTS[code];
  return text ? reject(state, text) : fail(state, pending);
}

export function transition(state: CalculatorState, action: CalculatorAction): CalculatorState {
  if (action.type === 'notify') return { ...state, message: action.message };
  if (action.type === 'settled') {
    // Una respuesta que ya no se espera se descarta.
    if (action.pending !== state.pending) return state;
    const settled = applyResponse(
      { ...state, pending: null, queue: [] },
      action.pending,
      action.response,
    );
    // Sin respuesta, lo que seguía al cálculo cambiaría la operación que se debe reintentar.
    if (settled.failed) return settled;
    // Con un error no hay resultado que copiar.
    const queue = action.response?.ok
      ? state.queue
      : state.queue.filter(({ type }) => type !== 'copy');
    return queue.reduce<CalculatorState>(transition, settled);
  }
  // Limpiar no espera: descarta el cálculo en curso.
  if (state.pending && state.pending.intent !== 'preview' && action.type !== 'clear') {
    return { ...state, queue: [...state.queue, action] };
  }
  // Reintentar repite la misma petición, con su origen de voz.
  if (state.failed && controlOf(state.failed) === action.type) {
    return { ...state, pending: { ...state.failed }, failed: null };
  }
  switch (action.type) {
    case 'clear':
      return push(state, EMPTY_DRAFT, null);
    case 'digit':
      return typeNumber(state, action.digit);
    case 'decimal':
      return typeNumber(state, ',');
    case 'operator':
      return typeOperator(state, action.operator);
    case 'percent':
      return typePercent(state);
    case 'discount':
      return discount(state);
    case 'backspace':
      return backspace(state);
    case 'undo':
      return undo(state);
    case 'equals':
      return equals(state);
    case 'add-vat':
    case 'remove-vat':
      return vat(state, action.type);
    case 'reuse':
      return reuse(state, action.entry);
    case 'dictate':
      return dictate(state, action.phrase);
    case 'copy':
      return copy(state, action.format);
  }
}

// ---------- vista ----------

export interface CalculatorView {
  expression: string;
  display: string;
  hasError: boolean;
  message: Message | null;
  discountSelected: boolean;
  result: CalculationResult | null;
  /** Cifra del visor, lista para copiar. */
  copyText: string;
  copyPlainText: string;
}

const expressionText = (tokens: CalculationToken[]) =>
  tokens
    .map((token) => {
      if (typeof token === 'number') return formatNumber(token, VALUE_DECIMALS);
      return token === '%' ? '%' : ` ${OPERATOR_SYMBOLS[token]} `;
    })
    .join('');

/** Agrupa los miles y conserva la coma y los ceros decimales tecleados. */
function entryText(entry: string): string {
  const [integer, decimals] = entry.split(',');
  const sign = integer.startsWith('-') ? '-' : '';
  const grouped = sign + formatNumber(Math.abs(Number(integer)), 0);
  return decimals === undefined ? grouped : `${grouped},${decimals}`;
}

/** Sin resultado parcial se muestra el último número ingresado. */
function shownValue({ result, entry, partial, tokens }: Draft): number {
  if (result) return result.value;
  if (entry !== '') return parseEntry(entry);
  return partial ?? tokens.filter((token) => typeof token === 'number').at(-1) ?? 0;
}

export function selectView({ draft, message }: CalculatorState): CalculatorView {
  const { result, entry, divisionByZero } = draft;
  const value = shownValue(draft);
  const isMoney = (result !== null && result.kind !== 'basica') || Number.isInteger(value);

  let display = formatNumber(value);
  if (divisionByZero) display = 'No se puede dividir por cero.';
  else if (!result && entry !== '') display = entryText(entry);

  return {
    expression: result ? `${result.expression} =` : expressionText(allTokens(draft)),
    display,
    hasError: divisionByZero,
    message,
    discountSelected: draft.discount,
    result,
    copyText: isMoney ? formatCLP(value) : formatNumber(value),
    copyPlainText: formatPlain(value),
  };
}
