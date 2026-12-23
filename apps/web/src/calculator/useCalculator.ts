import { useEffect, useMemo, useReducer } from 'react';
import type { CalculationPort } from './calculationPort';
import { initialState, pendingRequest, reduce, view } from './state';

/**
 * Conecta el estado puro con el puerto: envía cada solicitud pendiente una vez y devuelve su
 * respuesta al estado, que descarta la que ya no corresponde.
 */
export function useCalculator(port: CalculationPort) {
  const [state, dispatch] = useReducer(reduce, initialState);
  const request = pendingRequest(state);

  useEffect(() => {
    if (!request) return;
    void port(request).then(response => dispatch({ type: 'response', request, response }));
  }, [port, request]);

  return { view: useMemo(() => view(state), [state]), dispatch };
}
