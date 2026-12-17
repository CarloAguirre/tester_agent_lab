import type { CalculationPort } from '@test-app/contracts';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { initialState, reducer } from './state';

/** Conecta el reductor con el puerto: envía cada cálculo pendiente y entrega su respuesta. */
export function useCalculator(port: CalculationPort) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const [flashedVat, flashVat] = useFlash(300);
  const { calculation } = state;

  useEffect(() => {
    if (!calculation) return;
    let active = true;
    const { id, request } = calculation;
    void port.calcular(request).then(outcome => {
      if (!active) return;
      dispatch({ type: 'resolved', id, outcome });
      if (outcome.ok && request.comando !== 'evaluar') flashVat(request.comando);
    });
    return () => {
      active = false;
    };
  }, [calculation, port, flashVat]);

  return { state, dispatch, flashedVat };
}

/** Marca un control por un instante. */
export function useFlash(milliseconds: number) {
  const [flashed, setFlashed] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const flash = useCallback(
    (id: string) => {
      window.clearTimeout(timer.current);
      setFlashed(id);
      timer.current = window.setTimeout(() => setFlashed(null), milliseconds);
    },
    [milliseconds],
  );
  return [flashed, flash] as const;
}
