import { useEffect, useLayoutEffect, useMemo, useReducer } from 'react';
import { loadHistory, saveHistory } from '../history/storage';
import type { CalculationPort } from './calculationPort';
import { formatClock } from './format';
import { pendingRequest, reduceSession, startSession, view, type EntryStamp } from './state';

/** Id único aunque dos respuestas lleguen en el mismo milisegundo, y hora de llegada. */
function stampNow(): EntryStamp {
  const now = new Date();
  return { id: `${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 10)}`, hora: formatClock(now) };
}

/**
 * Conecta la sesión pura con el puerto y con sessionStorage: envía cada solicitud pendiente una
 * vez y devuelve su respuesta, con la hora de llegada, a la sesión, que descarta la que ya no
 * corresponde. El historial se lee al abrir y se guarda cada vez que cambia.
 */
export function useCalculator(port: CalculationPort) {
  const [session, dispatch] = useReducer(reduceSession, undefined, () => startSession(loadHistory()));
  const { calculator, history, fresh } = session;
  const request = pendingRequest(calculator);

  useEffect(() => {
    if (!request) return;
    void port(request).then(response => dispatch({ type: 'response', request, response, stamp: stampNow() }));
  }, [port, request]);

  // Se guarda en el mismo commit que muestra la fila: una recarga inmediata ya la encuentra.
  useLayoutEffect(() => saveHistory(history), [history]);

  return { view: useMemo(() => view(calculator), [calculator]), history, fresh, dispatch };
}
