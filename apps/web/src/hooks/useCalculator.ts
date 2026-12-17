import { useEffect, useReducer } from 'react';
import type { CalculationResponse } from '@test-app/contracts';
import { formatNumber, formatPlain } from '../lib/format';
import type { CalculationPort } from '../services/calculationPort';
import {
  initialState,
  selectView,
  transition,
  type CalculatorAction,
  type CalculatorState,
  type PendingCalculation,
} from '../state/calculator';
import {
  addEntry,
  createEntry,
  loadHistory,
  saveHistory,
  type HistoryEntry,
} from '../state/history';

interface Session {
  calculator: CalculatorState;
  history: HistoryEntry[];
  /** Fila que entra con animación; las recuperadas al recargar no la llevan. */
  newEntryId: string | null;
}

type SessionAction =
  | CalculatorAction
  | {
      type: 'calculated';
      pending: PendingCalculation;
      response: CalculationResponse | null;
      /** Fila por registrar si la respuesta aún se espera. */
      entry: HistoryEntry | null;
    }
  | { type: 'reuse'; entry: HistoryEntry }
  | { type: 'clear-history' };

const startSession = (): Session => ({
  calculator: initialState,
  history: loadHistory(),
  newEntryId: null,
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

function sessionReducer(session: Session, action: SessionAction): Session {
  const { calculator, history } = session;
  switch (action.type) {
    case 'calculated': {
      const { pending, response, entry } = action;
      const next = {
        ...session,
        calculator: transition(calculator, { type: 'settled', pending, response }),
      };
      // Un cálculo descartado con C no se registra.
      return entry && pending === calculator.pending
        ? { ...next, history: addEntry(history, entry), newEntryId: entry.id }
        : next;
    }
    case 'reuse':
      return { ...session, calculator: reuse(calculator, action.entry) };
    case 'clear-history':
      return { ...session, history: [] };
    default:
      return { ...session, calculator: transition(calculator, action) };
  }
}

/**
 * Conecta la máquina de estados con el motor y el historial de la pestaña.
 * Sin puerto, el cálculo no está disponible.
 */
export function useCalculator(port?: CalculationPort) {
  const [session, dispatch] = useReducer(sessionReducer, undefined, startSession);
  const { calculator, history, newEntryId } = session;
  const { pending } = calculator;

  useEffect(() => {
    if (!pending) return;
    const settle = (response: CalculationResponse | null) => {
      const confirmed = pending.intent === 'commit' && response?.ok;
      const entry = confirmed ? createEntry(response.result, new Date()) : null;
      dispatch({ type: 'calculated', pending, response, entry });
    };
    if (!port) {
      settle(null);
      return;
    }
    port.calculate(pending.request).then(settle, () => settle(null));
  }, [pending, port]);

  useEffect(() => saveHistory(history), [history]);

  return { view: selectView(calculator), history, newEntryId, dispatch };
}
