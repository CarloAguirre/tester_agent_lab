// Historial de la pestaña (RN-11, RN-12). Lo leído de sessionStorage se valida aquí.

import type { CalculationResult } from '@test-app/contracts';

const STORAGE_KEY = 'kcalc.historial.v1';
const MAX_ENTRIES = 50;

export interface HistoryEntry {
  id: string;
  /** HH:MM, 24 h. */
  time: string;
  result: CalculationResult;
  /** Frase escuchada, o null si no fue dictado. */
  voice: string | null;
}

export function createEntry(
  result: CalculationResult,
  at: Date,
  voice: string | null = null,
): HistoryEntry {
  const twoDigits = (value: number) => String(value).padStart(2, '0');
  return {
    id: `${at.getTime()}-${Math.random()}`,
    time: `${twoDigits(at.getHours())}:${twoDigits(at.getMinutes())}`,
    result,
    voice,
  };
}

/** La más reciente queda primero; al superar el máximo se descarta la más antigua. */
export const addEntry = (entries: HistoryEntry[], entry: HistoryEntry): HistoryEntry[] =>
  [entry, ...entries].slice(0, MAX_ENTRIES);

// ---------- almacenamiento ----------

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const hasNumbers = (value: Record<string, unknown>, names: string[]) =>
  names.every((name) => Number.isFinite(value[name]));

function isResult(value: unknown): value is CalculationResult {
  if (!isRecord(value)) return false;
  const { kind, expression, breakdown } = value;
  if (typeof expression !== 'string' || !hasNumbers(value, ['value'])) return false;
  switch (kind) {
    case 'basica':
      return true;
    case 'iva':
      return (
        isRecord(breakdown) &&
        (breakdown.direction === 'add' || breakdown.direction === 'remove') &&
        hasNumbers(breakdown, ['net', 'vat', 'total'])
      );
    case 'dto':
      return isRecord(breakdown) && hasNumbers(breakdown, ['base', 'percent', 'discount', 'total']);
    default:
      return false;
  }
}

const isEntry = (value: unknown): value is HistoryEntry =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  typeof value.time === 'string' &&
  /^([01]\d|2[0-3]):[0-5]\d$/.test(value.time) &&
  (value.voice === null || typeof value.voice === 'string') &&
  isResult(value.result);

/** Descarta las entradas inválidas. Sin almacenamiento disponible, parte vacío. */
export function loadHistory(): HistoryEntry[] {
  try {
    const stored: unknown = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter(isEntry).slice(0, MAX_ENTRIES) : [];
  } catch {
    return [];
  }
}

export function saveHistory(entries: HistoryEntry[]): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Bloqueado o lleno: el historial sigue en memoria hasta recargar.
  }
}
