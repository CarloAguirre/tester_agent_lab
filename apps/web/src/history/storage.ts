import { parseCalculationResponse } from '@test-app/contracts';
import { MAX_HISTORY, type HistoryEntry } from '../calculator/state';

/*
 * Límite con sessionStorage (RN-11): el historial dura mientras la pestaña esté abierta y
 * aguanta recargar. Nada va a localStorage, cookies ni al servidor. Lo guardado se valida al
 * leerlo: una entrada inválida se descarta sin perder las demás, y sin almacenamiento el
 * historial sigue en la pestaña.
 */

export const HISTORY_KEY = 'kcalc.historial.v1';

const HORA = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function parseEntry(raw: unknown): HistoryEntry | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const { id, hora, operacion, voz, frase, resultado, tipo, desglose } = raw as Record<string, unknown>;
  if (typeof id !== 'string' || id === '') return null;
  if (typeof hora !== 'string' || !HORA.test(hora)) return null;
  if (typeof operacion !== 'string' || typeof voz !== 'boolean' || typeof frase !== 'string') return null;
  // El resultado y su desglose cumplen el mismo contrato que la respuesta del motor.
  const result = parseCalculationResponse({ resultado, tipo, desglose });
  if (!result.ok || 'error' in result.value) return null;
  return { ...result.value, id, hora, operacion, voz, frase };
}

/** Lista guardada a entradas válidas, sin ids repetidos y con a lo más MAX_HISTORY. */
export function parseHistory(raw: unknown): HistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const ids = new Set<string>();
  const entries: HistoryEntry[] = [];
  for (const item of raw) {
    const entry = parseEntry(item);
    if (!entry || ids.has(entry.id)) continue;
    ids.add(entry.id);
    entries.push(entry);
    if (entries.length === MAX_HISTORY) break;
  }
  return entries;
}

export function loadHistory(): HistoryEntry[] {
  try {
    const stored = sessionStorage.getItem(HISTORY_KEY);
    return stored === null ? [] : parseHistory(JSON.parse(stored));
  } catch {
    // JSON inválido o almacenamiento bloqueado: la sesión parte vacía.
    return [];
  }
}

export function saveHistory(entries: readonly HistoryEntry[]): void {
  try {
    sessionStorage.setItem(HISTORY_KEY, JSON.stringify(entries));
  } catch {
    // Sin almacenamiento o sin cuota: el historial sigue en la pestaña.
  }
}
