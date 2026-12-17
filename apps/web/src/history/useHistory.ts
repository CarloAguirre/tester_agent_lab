import type { CalculationResult } from '@test-app/contracts';
import { useCallback, useRef, useState } from 'react';
import { addEntry, loadHistory, saveHistory, type HistoryEntry } from './storage';

type History = {
  entries: readonly HistoryEntry[];
  /** Fila recién agregada, que entra con animación. Las recuperadas al recargar no se animan. */
  addedId: number | null;
};

/** Vive fuera del reductor de la calculadora para que Deshacer no lo altere (RN-18). */
export function useHistory() {
  const [history, setHistory] = useState<History>(() => ({
    entries: loadHistory(),
    addedId: null,
  }));
  const latest = useRef(history);

  const update = useCallback((next: History) => {
    latest.current = next;
    setHistory(next);
    saveHistory(next.entries);
  }, []);

  const add = useCallback(
    (resultado: CalculationResult) => {
      const entries = addEntry(latest.current.entries, {
        resultado,
        voz: null,
        fecha: new Date(),
      });
      update({ entries, addedId: entries[0].id });
    },
    [update],
  );

  const clear = useCallback(() => update({ entries: [], addedId: null }), [update]);

  return { ...history, add, clear };
}
