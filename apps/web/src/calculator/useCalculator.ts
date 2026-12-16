import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { HistoryStore } from '../history/store';
import type { CalculationPort } from './port';
import { completedCalculation, reduce, type CalculatorState } from './state';

const VAT_FLASH_MS = 300;

/** Conecta el estado puro con el puerto de cálculo, el historial y los destellos de los botones. */
export function useCalculator(
  port: CalculationPort,
  history: HistoryStore,
  initialState: CalculatorState,
) {
  const [state, dispatch] = useReducer(reduce, initialState);
  const [flashed, setFlashed] = useState<string | null>(null);
  const flashTimer = useRef<number | undefined>(undefined);

  const flash = useCallback((id: string, duration: number) => {
    window.clearTimeout(flashTimer.current);
    setFlashed(id);
    flashTimer.current = window.setTimeout(() => setFlashed(null), duration);
  }, []);

  useEffect(() => () => window.clearTimeout(flashTimer.current), []);

  const { pending } = state;
  useEffect(() => {
    if (!pending) return;
    let current = true;
    void port.calculate(pending).then((outcome) => {
      if (!current) return;
      // `state` es el del render que pidió el cálculo; su intención no cambia mientras siga pendiente.
      const completed = completedCalculation(state, pending, outcome);
      if (completed) history.add({ ...completed, voz: null });
      dispatch({ type: 'settle', request: pending, outcome });
      if (outcome.ok && outcome.result.tipo === 'iva') flash(pending.operacion, VAT_FLASH_MS);
    });
    return () => {
      current = false;
    };
  }, [pending, port, history, flash]);

  return { state, dispatch, flashed, flash };
}
