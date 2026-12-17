import { useEffect, useReducer } from 'react';
import type { CalculationResponse } from '@test-app/contracts';
import type { CalculationPort } from '../services/calculationPort';
import { initialState, selectView, transition } from '../state/calculator';

/** Conecta la máquina de estados con el motor. Sin puerto, el cálculo no está disponible. */
export function useCalculator(port?: CalculationPort) {
  const [state, dispatch] = useReducer(transition, initialState);
  const { pending } = state;

  useEffect(() => {
    if (!pending) return;
    const settle = (response: CalculationResponse | null) =>
      dispatch({ type: 'settled', pending, response });
    if (!port) {
      settle(null);
      return;
    }
    port.calculate(pending.request).then(settle, () => settle(null));
  }, [pending, port]);

  return { view: selectView(state), dispatch };
}
