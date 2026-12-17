import { useEffect, useReducer } from 'react';
import type { CalculationResponse } from '@test-app/contracts';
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
  /** Último resultado de esta visita; los recuperados al recargar no cuentan. */
  newEntry: HistoryEntry | null;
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
  | { type: 'clear-history' }
  /** Estado de la escucha; null al terminar sin una frase. */
  | { type: 'listening'; text: string | null };

const startSession = (): Session => ({
  calculator: initialState,
  history: loadHistory(),
  newEntry: null,
});

function sessionReducer(session: Session, action: SessionAction): Session {
  const { calculator, history } = session;
  const update = (calculatorAction: CalculatorAction): Session => ({
    ...session,
    calculator: transition(calculator, calculatorAction),
  });
  switch (action.type) {
    case 'calculated': {
      const { pending, response, entry } = action;
      const next = update({ type: 'settled', pending, response });
      // Un cálculo descartado con C no se registra.
      return entry && pending === calculator.pending
        ? { ...next, history: addEntry(history, entry), newEntry: entry }
        : next;
    }
    case 'clear-history':
      return { ...session, history: [] };
    case 'listening':
      if (action.text !== null) {
        return update({ type: 'notify', message: { text: action.text, tone: 'voz' } });
      }
      // Solo se quita el aviso de la escucha, no el de otra acción.
      return calculator.message?.tone === 'voz'
        ? update({ type: 'notify', message: null })
        : session;
    default:
      return update(action);
  }
}

/**
 * Conecta la máquina de estados con el motor y el historial de la pestaña.
 * Sin puerto, el cálculo no está disponible.
 */
export function useCalculator(port?: CalculationPort) {
  const [session, dispatch] = useReducer(sessionReducer, undefined, startSession);
  const { calculator, history, newEntry } = session;
  const { pending, copyRequest } = calculator;

  useEffect(() => {
    if (!pending) return;
    const settle = (response: CalculationResponse | null) => {
      const confirmed = pending.intent === 'commit' && response?.ok;
      const entry = confirmed
        ? createEntry(response.result, new Date(), pending.phrase ?? null)
        : null;
      dispatch({ type: 'calculated', pending, response, entry });
    };
    if (!port) {
      settle(null);
      return;
    }
    port.calculate(pending.request).then(settle, () => settle(null));
  }, [pending, port]);

  useEffect(() => saveHistory(history), [history]);

  return { view: selectView(calculator), history, newEntry, copyRequest, dispatch };
}
