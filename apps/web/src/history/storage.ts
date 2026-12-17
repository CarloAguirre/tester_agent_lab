import { parseCalculationResponse, type CalculationResult } from '@test-app/contracts';

/** RN-11 */
const STORAGE_KEY = 'kcalc.historial.v1';
const MAX_ENTRIES = 50;

/** RN-12. Tipo, operación, cifra y desglose van en `resultado`. */
export type HistoryEntry = {
  id: number;
  /** "17:26" */
  hora: string;
  resultado: CalculationResult;
  /** Frase escuchada si se dictó; `null` si se ingresó a mano. */
  voz: string | null;
};

/** Agrega el cálculo al inicio y descarta los que pasan del máximo. */
export function addEntry(
  entries: readonly HistoryEntry[],
  { resultado, voz, fecha }: Pick<HistoryEntry, 'resultado' | 'voz'> & { fecha: Date },
): HistoryEntry[] {
  // La más reciente va primero y tiene el id mayor.
  const id = (entries.at(0)?.id ?? 0) + 1;
  return [{ id, hora: formatTime(fecha), resultado, voz }, ...entries].slice(0, MAX_ENTRIES);
}

/** Sin acceso al almacenamiento, o con contenido ilegible, el historial parte vacío. */
export function loadHistory(): HistoryEntry[] {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.flatMap(parseEntry).slice(0, MAX_ENTRIES) : [];
  } catch {
    return [];
  }
}

/** Sin acceso al almacenamiento, el historial sigue en pantalla hasta recargar. */
export function saveHistory(entries: readonly HistoryEntry[]): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // El navegador bloquea el almacenamiento o no queda espacio.
  }
}

/** Devuelve la entrada, o nada si no es válida. */
function parseEntry(value: unknown): HistoryEntry[] {
  if (typeof value !== 'object' || value === null) return [];
  if (!('id' in value && 'hora' in value && 'resultado' in value && 'voz' in value)) return [];
  const { id, hora, voz } = value;
  if (typeof id !== 'number' || !Number.isSafeInteger(id)) return [];
  if (typeof hora !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) return [];
  if (voz !== null && typeof voz !== 'string') return [];
  const outcome = parseCalculationResponse({ ok: true, resultado: value.resultado });
  return outcome.ok ? [{ id, hora, resultado: outcome.resultado, voz }] : [];
}

const twoDigits = (value: number): string => String(value).padStart(2, '0');

const formatTime = (date: Date): string =>
  `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
