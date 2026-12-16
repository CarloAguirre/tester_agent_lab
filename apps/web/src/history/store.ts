import { parseCalculationResponse } from '@test-app/contracts';
import type { CompletedCalculation } from '../calculator/state';

const STORAGE_KEY = 'kcalc.historial.v1';
const MAX_RECORDS = 50;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export type NewHistoryRecord = CompletedCalculation & {
  /** Frase escuchada si el cálculo fue dictado. */
  voz: string | null;
};

/** Registro de RN-12. `hora` es HH:MM de 24 h. */
export type HistoryRecord = NewHistoryRecord & { id: string; hora: string };

/** Los métodos no usan `this`: se pueden pasar sueltos a useSyncExternalStore. */
export interface HistoryStore {
  /** Del más reciente al más antiguo; la lista es la misma hasta el próximo cambio. */
  list: () => readonly HistoryRecord[];
  add: (record: NewHistoryRecord) => void;
  clear: () => void;
  subscribe: (listener: () => void) => () => void;
}

interface HistoryStoreOptions {
  /** Puede lanzar un error si el navegador bloquea el almacenamiento. */
  getStorage: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  now: () => Date;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseRecord(value: unknown): HistoryRecord | null {
  if (!isObject(value)) return null;
  const { id, hora, operacion, voz } = value;
  if (typeof id !== 'string' || typeof operacion !== 'string') return null;
  if (typeof hora !== 'string' || !TIME.test(hora)) return null;
  if (voz !== null && typeof voz !== 'string') return null;
  // Tipo, resultado y desglose cumplen el mismo contrato que la respuesta de la API.
  const calculation = parseCalculationResponse({ ok: true, result: value });
  return calculation?.ok ? { ...calculation.result, id, hora, operacion, voz } : null;
}

/** Un registro inválido descarta todo: los datos no son los que guardó k-Calc. */
function parseRecords(raw: string | null): HistoryRecord[] {
  const value: unknown = JSON.parse(raw ?? '[]');
  if (!Array.isArray(value)) return [];
  const records = value.map(parseRecord).filter((record) => record !== null);
  return records.length === value.length ? records.slice(0, MAX_RECORDS) : [];
}

function timeOf(date: Date): string {
  return [date.getHours(), date.getMinutes()]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
}

/** Historial de la pestaña (RN-11). Sin almacenamiento disponible, funciona en memoria. */
export function createHistoryStore({ getStorage, now }: HistoryStoreOptions): HistoryStore {
  const listeners = new Set<() => void>();

  const load = (): HistoryRecord[] => {
    try {
      return parseRecords(getStorage().getItem(STORAGE_KEY));
    } catch {
      return [];
    }
  };
  let records = load();

  const replace = (next: HistoryRecord[]) => {
    records = next;
    try {
      if (next.length === 0) getStorage().removeItem(STORAGE_KEY);
      else getStorage().setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Almacenamiento bloqueado o lleno: el historial sigue en memoria.
    }
    listeners.forEach((listener) => listener());
  };

  return {
    list: () => records,
    add: (record) => {
      const date = now();
      const id = `${date.getTime()}-${Math.random().toString(36).slice(2)}`;
      replace([{ ...record, id, hora: timeOf(date) }, ...records].slice(0, MAX_RECORDS));
    },
    clear: () => replace([]),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const sessionHistory = createHistoryStore({
  getStorage: () => window.sessionStorage,
  now: () => new Date(),
});
