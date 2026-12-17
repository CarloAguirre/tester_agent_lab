import { useEffect, useReducer } from 'react';
import type { CalculationResponse, CalculationToken } from '@test-app/contracts';
import { formatNumber, formatPlain } from '../lib/format';
import type { CalculationPort } from '../services/calculationPort';
import {
  initialState,
  selectView,
  transition,
  type CalculatorAction,
  type CalculatorState,
  type CalculatorView,
  type Message,
  type PendingCalculation,
} from '../state/calculator';
import {
  addEntry,
  createEntry,
  loadHistory,
  saveHistory,
  type HistoryEntry,
} from '../state/history';
import { interpretPhrase } from '../voice/parser';

interface Session {
  calculator: CalculatorState;
  history: HistoryEntry[];
  /** Último resultado de esta visita; los recuperados al recargar no cuentan. */
  newEntry: HistoryEntry | null;
  /** Último cálculo pedido por voz. */
  dictated: { pending: PendingCalculation; phrase: string } | null;
  /** Último mensaje del dictado. Se ve como tal mientras siga siendo el de la calculadora. */
  voiceMessage: Message | null;
}

export type SessionAction =
  | CalculatorAction
  | {
      type: 'calculated';
      pending: PendingCalculation;
      response: CalculationResponse | null;
      /** Fila por registrar si la respuesta aún se espera. */
      entry: HistoryEntry | null;
    }
  | { type: 'reuse'; entry: HistoryEntry }
  | { type: 'clear-history' }
  /** Estado de la escucha; null al terminar sin una frase. */
  | { type: 'listening'; text: string | null }
  | { type: 'dictate'; phrase: string };

export interface DisplayMessage {
  text: string;
  tone: Message['tone'] | 'voz';
}

export interface SessionView extends Omit<CalculatorView, 'message'> {
  message: DisplayMessage | null;
}

const startSession = (): Session => ({
  calculator: initialState,
  history: loadHistory(),
  newEntry: null,
  dictated: null,
  voiceMessage: null,
});

/** El resultado entra como un número recién tecleado, y se puede deshacer. */
function reuse(calculator: CalculatorState, { result, time }: HistoryEntry): CalculatorState {
  const cleared = transition(calculator, { type: 'clear' });
  return {
    ...cleared,
    draft: { ...cleared.draft, entry: formatPlain(result.value) },
    message: {
      text: `Usando $ ${formatNumber(result.value)} del historial de las ${time}.`,
      tone: 'ok',
    },
  };
}

// ---------- dictado ----------

const notify = (calculator: CalculatorState, message: Message) =>
  transition(calculator, { type: 'notify', message });

function sayVoice(session: Session, text: string): Session {
  const voiceMessage: Message = { text, tone: 'info' };
  return { ...session, calculator: notify(session.calculator, voiceMessage), voiceMessage };
}

const sayHeard = (session: Session, phrase: string) => sayVoice(session, `Escuché: «${phrase}»`);

/** Decimales que admite un número dictado, los mismos con que responde el motor. */
const dictatedEntry = (value: number) => formatPlain(value, 8);

/** Deja el número como entrada en un solo paso de deshacer, con los límites del teclado. */
function enterNumber(calculator: CalculatorState, value: number): CalculatorState {
  const cleared = transition(calculator, { type: 'clear' });
  const typed = [...dictatedEntry(value)].reduce<CalculatorState>(
    (state, key) =>
      transition(state, key === ',' ? { type: 'decimal' } : { type: 'digit', digit: key }),
    cleared,
  );
  // Solo hay mensaje si se rechazó un dígito.
  return typed.message
    ? notify(calculator, typed.message)
    : { ...typed, past: cleared.past };
}

/** Deja la operación como si se hubiera tecleado y pide calcularla. */
function enterOperation(
  calculator: CalculatorState,
  tokens: CalculationToken[],
  pending: PendingCalculation,
): CalculatorState {
  const cleared = transition(calculator, { type: 'clear' });
  const last = tokens.at(-1);
  const draft =
    typeof last === 'number'
      ? { ...cleared.draft, tokens: tokens.slice(0, -1), entry: dictatedEntry(last) }
      : { ...cleared.draft, tokens };
  return { ...cleared, draft, pending };
}

function dictate(session: Session, phrase: string): Session {
  const { calculator } = session;
  const interpretation = interpretPhrase(phrase);
  switch (interpretation.kind) {
    case 'unrecognized':
      return {
        ...session,
        calculator: notify(calculator, {
          text: `No entendí «${phrase}». Prueba con «dos millones más IVA».`,
          tone: 'err',
        }),
      };
    case 'number': {
      const entered = enterNumber(calculator, interpretation.value);
      const next = { ...session, calculator: entered };
      return entered.message ? next : sayHeard(next, phrase);
    }
    case 'operation': {
      const { request } = interpretation;
      const pending: PendingCalculation = { intent: 'commit', request };
      const tokens: CalculationToken[] =
        request.operation === 'discount'
          ? [...request.tokens, '-', request.percent, '%']
          : request.tokens;
      const entered = enterOperation(calculator, tokens, pending);
      return sayHeard({ ...session, calculator: entered, dictated: { pending, phrase } }, phrase);
    }
  }
}

// ---------- sesión ----------

function sessionReducer(session: Session, action: SessionAction): Session {
  const { calculator, history, voiceMessage } = session;
  switch (action.type) {
    case 'calculated': {
      const { pending, response, entry } = action;
      const next = {
        ...session,
        calculator: transition(calculator, { type: 'settled', pending, response }),
      };
      // Un cálculo descartado con C no se registra.
      if (!entry || pending !== calculator.pending) return next;
      const recorded = { ...next, history: addEntry(history, entry), newEntry: entry };
      // Un aviso de lo tecleado durante la espera tiene prioridad.
      return entry.voice !== null && !recorded.calculator.message
        ? sayHeard(recorded, entry.voice)
        : recorded;
    }
    case 'reuse':
      return { ...session, calculator: reuse(calculator, action.entry) };
    case 'clear-history':
      return { ...session, history: [] };
    case 'listening':
      if (action.text !== null) return sayVoice(session, action.text);
      return calculator.message === voiceMessage
        ? { ...session, calculator: { ...calculator, message: null } }
        : session;
    case 'dictate':
      return dictate(session, action.phrase);
    default:
      return { ...session, calculator: transition(calculator, action) };
  }
}

function selectSessionView({ calculator, voiceMessage }: Session): SessionView {
  const view = selectView(calculator);
  return view.message && view.message === voiceMessage
    ? { ...view, message: { text: view.message.text, tone: 'voz' } }
    : view;
}

/**
 * Conecta la máquina de estados con el motor y el historial de la pestaña.
 * Sin puerto, el cálculo no está disponible.
 */
export function useCalculator(port?: CalculationPort) {
  const [session, dispatch] = useReducer(sessionReducer, undefined, startSession);
  const { calculator, history, newEntry, dictated } = session;
  const { pending } = calculator;

  useEffect(() => {
    if (!pending) return;
    const phrase = dictated?.pending === pending ? dictated.phrase : null;
    const settle = (response: CalculationResponse | null) => {
      const confirmed = pending.intent === 'commit' && response?.ok;
      const entry = confirmed ? createEntry(response.result, new Date(), phrase) : null;
      dispatch({ type: 'calculated', pending, response, entry });
    };
    if (!port) {
      settle(null);
      return;
    }
    port.calculate(pending.request).then(settle, () => settle(null));
  }, [pending, dictated, port]);

  useEffect(() => saveHistory(history), [history]);

  return { view: selectSessionView(session), history, newEntry, dispatch };
}
