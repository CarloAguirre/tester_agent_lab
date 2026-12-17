import {
  MAX_TYPED_DIGITS,
  OPERATOR_SYMBOLS,
  calculationErrorMessage,
  type CalculationCommand,
  type CalculationOutcome,
  type CalculationRequest,
  type CalculationResult,
  type CalculationToken,
  type DecimalText,
  type NumberToken,
  type Operator,
} from '@test-app/contracts';
import type { PhraseCommand } from '../voice/parsePhrase';
import { formatDecimal, formatPesos, formatPlain, formatResult } from './format';

/** RN-18 */
const MAX_UNDO_STEPS = 60;

export type VatCommand = Exclude<CalculationCommand, 'evaluar'>;

/** `chileno`: "$ 1.190.000". `plano`: "1190000". */
export type CopyFormat = 'chileno' | 'plano';

export type UserAction =
  | { type: 'digit'; digit: string }
  | { type: 'comma' }
  | { type: 'operator'; operator: Operator }
  | { type: 'percent' }
  | { type: 'equals' }
  | { type: 'vat'; command: VatCommand }
  | { type: 'discount' }
  | { type: 'backspace' }
  | { type: 'clear' }
  | { type: 'undo' }
  /** Copia la cifra del visor. Si hay un cálculo en espera, copia su resultado. */
  | { type: 'copy'; format: CopyFormat }
  /** Lleva al visor un resultado del historial. `hora` es la de su registro: "17:26". */
  | { type: 'reuse'; valor: DecimalText; hora: string }
  /** Reemplaza la entrada por lo que pide una frase dictada. */
  | { type: 'phrase'; phrase: string; command: PhraseCommand };

type ResolvedAction = { type: 'resolved'; id: number; outcome: CalculationOutcome };

export type CalculatorAction =
  | UserAction
  | ResolvedAction
  | { type: 'copyFailed' }
  | { type: 'notify'; message: Message }
  /** La escucha terminó sin una frase: se retira su aviso, pero no uno posterior. */
  | { type: 'listeningEnded' };

export type Message = { tone: 'error' | 'info' | 'success' | 'voice'; text: string };

/** Número en edición, con coma decimal y tal como se escribió: "1,50". */
type Draft = { text: string; origen: NumberToken['origen'] };

/** Lo que Deshacer recupera. */
type Entry = {
  /** Termina en operador o en %. El número final siempre está en `draft`. */
  tokens: CalculationToken[];
  draft: Draft | null;
  /** Cifra del visor, sin redondear. Es la que se copia. */
  value: DecimalText;
  display: string;
  expression: string;
  result: CalculationResult | null;
  discountMode: boolean;
  /** División por cero: el visor muestra el error y no se puede copiar. */
  failed: boolean;
};

type PendingCalculation = {
  id: number;
  /**
   * `parcial` solo actualiza el visor y se descarta si se sigue escribiendo, salvo que
   * una copia lo espere: entonces también retiene lo que sigue.
   * `resultado` y `descuento` retienen las teclas en `queue` hasta la respuesta.
   */
  purpose: 'parcial' | 'resultado' | 'descuento';
  request: CalculationRequest;
  /** Frase dictada que originó el cálculo; `null` si se ingresó a mano. */
  phrase: string | null;
};

export type CalculatorState = Entry & {
  message: Message | null;
  /** Aviso de la última falla de cálculo. Si sigue visible, la próxima respuesta lo retira. */
  calculationError: Message | null;
  calculation: PendingCalculation | null;
  queue: UserAction[];
  /** Última copia pedida con el teclado. Cada objeto nuevo se copia una vez. */
  copyRequest: { text: string } | null;
  past: Entry[];
  nextId: number;
};

const EMPTY_ENTRY: Entry = {
  tokens: [],
  draft: null,
  value: '0',
  display: '0',
  expression: '',
  result: null,
  discountMode: false,
  failed: false,
};

export const initialState: CalculatorState = {
  ...EMPTY_ENTRY,
  message: null,
  calculationError: null,
  calculation: null,
  queue: [],
  copyRequest: null,
  past: [],
  nextId: 1,
};

export function reducer(state: CalculatorState, action: CalculatorAction): CalculatorState {
  if (action.type === 'resolved') return resolve(state, action);
  if (action.type === 'copyFailed') {
    return reject(state, 'No se pudo copiar. Selecciona el número y usa Ctrl + C.');
  }
  if (action.type === 'notify') return { ...state, message: action.message };
  if (action.type === 'listeningEnded') {
    return state.message?.tone === 'voice' ? { ...state, message: null } : state;
  }
  if (action.type !== 'clear' && mustWait(state, action)) {
    return { ...state, queue: [...state.queue, action] };
  }
  switch (action.type) {
    case 'digit':
      return typeDigit(state, action.digit);
    case 'comma':
      return typeComma(state);
    case 'operator':
      return chooseOperator(state, action.operator);
    case 'percent':
      return addPercent(state);
    case 'equals':
      return calculateResult(state);
    case 'vat':
      return calculateVat(state, action.command);
    case 'discount':
      return startDiscount(state);
    case 'backspace':
      return backspace(state);
    case 'clear':
      return clear(state);
    case 'undo':
      return undo(state);
    case 'copy':
      return copy(state, action.format);
    case 'reuse':
      return reuse(state, action.valor, action.hora);
    case 'phrase':
      return enterPhrase(state, action.phrase, action.command);
  }
}

function mustWait({ calculation, queue }: CalculatorState, action: UserAction): boolean {
  if (!calculation) return false;
  return calculation.purpose !== 'parcial' || action.type === 'copy' || queue.length > 0;
}

// --- Entrada ---

function typeDigit(state: CalculatorState, digit: string): CalculatorState {
  if (state.tokens.at(-1)?.tipo === 'porcentaje') return rejectAfterPercent(state);
  const text = state.draft?.text ?? '';
  if (text.replace(/\D/g, '').length >= MAX_TYPED_DIGITS) {
    return reject(
      state,
      calculationErrorMessage({ codigo: 'limite_excedido', limite: 'digitos_ingresados' }),
    );
  }
  if (text === '0' && digit === '0') return state;
  return editDraft(state, text === '0' ? digit : text + digit);
}

function typeComma(state: CalculatorState): CalculatorState {
  if (state.tokens.at(-1)?.tipo === 'porcentaje') return rejectAfterPercent(state);
  const text = state.draft?.text ?? '0';
  return text.includes(',') ? state : editDraft(state, `${text},`);
}

const rejectAfterPercent = (state: CalculatorState) =>
  reject(state, 'Después de % elige una operación.');

function chooseOperator(state: CalculatorState, operador: Operator): CalculatorState {
  const tokens = currentTokens(state);
  const last = tokens.at(-1);
  if (!last) {
    return reject(
      state,
      calculationErrorMessage({ codigo: 'operacion_incompleta', motivo: 'sin_numero' }),
    );
  }
  const operands = last.tipo === 'operador' ? tokens.slice(0, -1) : tokens;
  return edit(state, { tokens: [...operands, { tipo: 'operador', operador }] });
}

function addPercent(state: CalculatorState): CalculatorState {
  if (state.result) return reject(state, 'Elige una operación antes de %.');
  if (!state.draft) return reject(state, 'Ingresa el porcentaje antes de %.');
  return edit(state, { tokens: [...currentTokens(state), { tipo: 'porcentaje' }] });
}

function backspace(state: CalculatorState): CalculatorState {
  if (state.result) return clear(state);
  if (state.draft) return editDraft(state, state.draft.text.slice(0, -1));
  if (state.tokens.length === 0) return state;

  const tokens = state.tokens.slice(0, -1);
  const last = tokens.at(-1);
  if (last?.tipo !== 'numero') return edit(state, { tokens });
  return edit(state, {
    tokens: tokens.slice(0, -1),
    draft: { text: last.valor.replace('.', ','), origen: last.origen },
  });
}

function clear(state: CalculatorState): CalculatorState {
  const idle: CalculatorState = { ...state, message: null, calculation: null, queue: [] };
  return currentTokens(state).length === 0 ? idle : commit(idle, EMPTY_ENTRY);
}

function undo(state: CalculatorState): CalculatorState {
  const previous = state.past.at(-1);
  if (!previous) return { ...state, message: { tone: 'info', text: 'No hay nada que deshacer.' } };
  const restored: CalculatorState = {
    ...state,
    ...previous,
    past: state.past.slice(0, -1),
    calculation: null,
    message: { tone: 'success', text: 'Se deshizo el último paso.' },
  };
  // Al guardar el paso, su resultado parcial pudo no haber llegado. Con un número en edición no hay.
  return previous.result || previous.failed || previous.draft ? restored : refresh(restored);
}

function copy(state: CalculatorState, format: CopyFormat): CalculatorState {
  if (state.failed) return state;
  const text = format === 'plano' ? formatPlain(state.value) : formatResult(state.value);
  return { ...state, copyRequest: { text } };
}

/** La cifra queda como número en edición, con todos sus decimales aunque el visor muestre dos. */
function reuse(state: CalculatorState, valor: DecimalText, hora: string): CalculatorState {
  return {
    ...commit(state, {
      ...EMPTY_ENTRY,
      draft: { text: valor.replace('.', ','), origen: 'resultado' },
      value: valor,
      display: formatDecimal(valor),
    }),
    message: {
      tone: 'success',
      text: `Usando ${formatResult(valor)} del historial de las ${hora}.`,
    },
  };
}

function enterPhrase(
  state: CalculatorState,
  phrase: string,
  command: PhraseCommand,
): CalculatorState {
  const tokens: CalculationToken[] =
    command.tipo === 'entrada'
      ? [{ tipo: 'numero', origen: 'ingresado', valor: command.valor }]
      : command.peticion.tokens;
  const exceedsLimit = tokens.some(
    token => token.tipo === 'numero' && token.valor.replace(/\D/g, '').length > MAX_TYPED_DIGITS,
  );
  if (exceedsLimit) {
    return reject(
      state,
      calculationErrorMessage({ codigo: 'limite_excedido', limite: 'digitos_ingresados' }),
    );
  }

  const last = tokens.at(-1);
  const entered =
    last?.tipo === 'numero'
      ? edit(state, {
          tokens: tokens.slice(0, -1),
          draft: { text: last.valor.replace('.', ','), origen: last.origen },
        })
      : edit(state, { tokens });
  return command.tipo === 'entrada'
    ? { ...entered, message: heard(phrase) }
    : request(entered, 'resultado', command.peticion.comando, tokens, phrase);
}

const heard = (phrase: string): Message => ({ tone: 'voice', text: `Escuché: «${phrase}»` });

// --- Cálculo ---

function calculateResult(state: CalculatorState): CalculatorState {
  if (state.result) return state;
  const tokens = currentTokens(state);
  if (state.discountMode && state.draft) tokens.push({ tipo: 'porcentaje' });
  const last = tokens.at(-1);
  if (last?.tipo === 'operador') {
    return reject(
      state,
      calculationErrorMessage({
        codigo: 'operacion_incompleta',
        motivo: 'falta_numero',
        operador: last.operador,
      }),
    );
  }
  return tokens.length < 2 ? state : request(state, 'resultado', 'evaluar', tokens);
}

function calculateVat(state: CalculatorState, command: VatCommand): CalculatorState {
  const tokens = currentTokens(state);
  return isComplete(tokens)
    ? request(state, 'resultado', command, tokens)
    : reject(
        state,
        calculationErrorMessage({ codigo: 'operacion_incompleta', motivo: 'sin_monto' }),
      );
}

function startDiscount(state: CalculatorState): CalculatorState {
  const tokens = currentTokens(state);
  if (!isComplete(tokens)) return reject(state, 'Ingresa el monto y luego Descuento.');
  const [first] = tokens;
  return tokens.length === 1 && first.tipo === 'numero'
    ? askDiscountRate(state, first)
    : request(state, 'descuento', 'evaluar', tokens);
}

function askDiscountRate(state: CalculatorState, base: NumberToken): CalculatorState {
  return {
    ...edit(state, { tokens: [base, { tipo: 'operador', operador: '-' }], discountMode: true }),
    message: {
      tone: 'info',
      text: `Ingresa el % de descuento sobre ${formatPesos(base.valor)} y presiona =`,
    },
  };
}

function resolve(state: CalculatorState, { id, outcome }: ResolvedAction): CalculatorState {
  if (state.calculation?.id !== id) return state;
  const settled = settle(
    { ...state, calculation: null, queue: [] },
    state.calculation,
    outcome,
  );
  return retainedActions(state.queue, state.calculation, outcome).reduce<CalculatorState>(
    reducer,
    settled,
  );
}

/**
 * Las teclas de la espera que aún corresponde aplicar. Son todas, salvo que falle la comunicación:
 * entonces se descarta lo que contaba con la cifra que no llegó. "2 + 3 = × 4" no debe
 * convertirse en "2 + 3 × 4", ni copiarse la cifra anterior.
 */
function retainedActions(
  queue: UserAction[],
  { purpose }: PendingCalculation,
  outcome: CalculationOutcome,
): UserAction[] {
  if (outcome.ok || outcome.error.codigo !== 'falla_comunicacion') return queue;
  return purpose === 'parcial' ? queue.filter(action => action.type !== 'copy') : [];
}

/** Aplica la respuesta al estado, ya sin el cálculo pendiente. */
function settle(
  state: CalculatorState,
  { purpose, phrase }: PendingCalculation,
  outcome: CalculationOutcome,
): CalculatorState {
  const message = state.message === state.calculationError ? null : state.message;

  if (!outcome.ok) {
    const text = calculationErrorMessage(outcome.error);
    if (outcome.error.codigo !== 'division_por_cero') return failCalculation(state, text);
    if (purpose === 'parcial') return { ...state, message, value: '0', display: '0' };
    return failCalculation(
      commit(state, {
        ...entryOf(state),
        draft: null,
        display: text,
        discountMode: false,
        failed: true,
      }),
      'Revisa la operación o presiona C para empezar de nuevo.',
    );
  }

  const { resultado } = outcome;
  const { valor } = resultado;
  const shown = { value: valor, display: formatDecimal(valor) };
  switch (purpose) {
    case 'parcial':
      return { ...state, ...shown, message };
    case 'descuento':
      return askDiscountRate(state, { tipo: 'numero', origen: 'resultado', valor });
    case 'resultado':
      return commit(
        { ...state, message: phrase === null ? null : heard(phrase) },
        {
          ...EMPTY_ENTRY,
          ...shown,
          expression: `${resultado.expresion} =`,
          result: resultado,
        },
      );
  }
}

function failCalculation(state: CalculatorState, text: string): CalculatorState {
  const message: Message = { tone: 'error', text };
  return { ...state, message, calculationError: message };
}

// --- Transiciones comunes ---

const reject = (state: CalculatorState, text: string): CalculatorState => ({
  ...state,
  message: { tone: 'error', text },
});

const request = (
  state: CalculatorState,
  purpose: PendingCalculation['purpose'],
  comando: CalculationCommand,
  tokens: CalculationToken[],
  phrase: string | null = null,
): CalculatorState => ({
  ...state,
  calculation: { id: state.nextId, purpose, request: { comando, tokens }, phrase },
  nextId: state.nextId + 1,
});

function entryOf(state: CalculatorState): Entry {
  const { tokens, draft, value, display, expression, result, discountMode, failed } = state;
  return { tokens, draft, value, display, expression, result, discountMode, failed };
}

/** Cambia la entrada y guarda la anterior como un paso de Deshacer. */
const commit = (state: CalculatorState, entry: Entry): CalculatorState => ({
  ...state,
  ...entry,
  calculation: null,
  past: [...state.past, entryOf(state)].slice(-MAX_UNDO_STEPS),
});

const edit = (
  state: CalculatorState,
  change: Pick<Entry, 'tokens'> & Partial<Pick<Entry, 'draft' | 'discountMode'>>,
): CalculatorState => refresh(commit(state, { ...EMPTY_ENTRY, value: state.value, ...change }));

const editDraft = (state: CalculatorState, text: string): CalculatorState =>
  edit(state, {
    tokens: state.tokens,
    draft: /\d/.test(text) ? { text, origen: state.draft?.origen ?? 'ingresado' } : null,
    discountMode: state.discountMode,
  });

/** Actualiza la operación y el visor. Pide el resultado parcial si hay algo que calcular. */
function refresh(state: CalculatorState): CalculatorState {
  const tokens = currentTokens(state);
  const next: CalculatorState = { ...state, expression: formatTokens(tokens) };
  if (state.draft) {
    const { text } = state.draft;
    return { ...next, value: draftValue(text), display: formatDraft(text) };
  }
  const operands = isComplete(tokens) ? tokens : tokens.slice(0, -1);
  if (operands.length === 0) return { ...next, value: '0', display: '0' };
  const [first] = operands;
  if (operands.length === 1 && first.tipo === 'numero') {
    return { ...next, value: first.valor, display: formatDecimal(first.valor) };
  }
  return request(
    { ...next, display: formatDecimal(state.value) },
    'parcial',
    'evaluar',
    operands,
  );
}

// --- Tokens y texto ---

/** La operación completa como copia nueva. Un resultado cuenta como su primer número. */
function currentTokens({ tokens, draft, result }: Entry): CalculationToken[] {
  if (result) return [{ tipo: 'numero', origen: 'resultado', valor: result.valor }];
  return draft
    ? [...tokens, { tipo: 'numero', origen: draft.origen, valor: draftValue(draft.text) }]
    : [...tokens];
}

function isComplete(tokens: readonly CalculationToken[]): boolean {
  const last = tokens.at(-1);
  return last !== undefined && last.tipo !== 'operador';
}

/** "1,50" → "1.5" */
function draftValue(text: string): DecimalText {
  const [integer, decimals = ''] = text.split(',');
  const significant = decimals.replace(/0+$/, '');
  const value = significant ? `${integer}.${significant}` : integer;
  return value === '-0' ? '0' : value;
}

/** Agrupa los miles y conserva los decimales tal como se escriben. */
function formatDraft(text: string): string {
  const [integer, decimals] = text.split(',');
  const grouped = formatDecimal(integer);
  return decimals === undefined ? grouped : `${grouped},${decimals}`;
}

const formatTokens = (tokens: readonly CalculationToken[]): string =>
  tokens
    .map(token => {
      switch (token.tipo) {
        case 'numero':
          return formatDecimal(token.valor, 8);
        case 'operador':
          return ` ${OPERATOR_SYMBOLS[token.operador]} `;
        case 'porcentaje':
          return '%';
      }
    })
    .join('');
