// Intérprete de frases dictadas (RN-13). No calcula: produce la operación que resuelve el motor.

import type { CalculationRequest, CalculationToken } from '@test-app/contracts';

export type Interpretation =
  | { kind: 'operation'; request: CalculationRequest }
  | { kind: 'number'; value: number }
  | { kind: 'unrecognized' };

type Word = CalculationToken | 'add-vat' | 'remove-vat' | 'discount';

// ---------- números ----------

const NUMBER_WORDS = new Map<string, number>([
  ['cero', 0],
  ['un', 1],
  ['uno', 1],
  ['una', 1],
  ['dos', 2],
  ['tres', 3],
  ['cuatro', 4],
  ['cinco', 5],
  ['seis', 6],
  ['siete', 7],
  ['ocho', 8],
  ['nueve', 9],
  ['diez', 10],
  ['once', 11],
  ['doce', 12],
  ['trece', 13],
  ['catorce', 14],
  ['quince', 15],
  ['dieciseis', 16],
  ['diecisiete', 17],
  ['dieciocho', 18],
  ['diecinueve', 19],
  ['veinte', 20],
  ['veintiun', 21],
  ['veintiuno', 21],
  ['veintiuna', 21],
  ['veintidos', 22],
  ['veintitres', 23],
  ['veinticuatro', 24],
  ['veinticinco', 25],
  ['veintiseis', 26],
  ['veintisiete', 27],
  ['veintiocho', 28],
  ['veintinueve', 29],
  ['treinta', 30],
  ['cuarenta', 40],
  ['cincuenta', 50],
  ['sesenta', 60],
  ['setenta', 70],
  ['ochenta', 80],
  ['noventa', 90],
  ['cien', 100],
  ['ciento', 100],
  ['doscientos', 200],
  ['doscientas', 200],
  ['trescientos', 300],
  ['trescientas', 300],
  ['cuatrocientos', 400],
  ['cuatrocientas', 400],
  ['quinientos', 500],
  ['quinientas', 500],
  ['seiscientos', 600],
  ['seiscientas', 600],
  ['setecientos', 700],
  ['setecientas', 700],
  ['ochocientos', 800],
  ['ochocientas', 800],
  ['novecientos', 900],
  ['novecientas', 900],
]);

/** Número a medio leer. Cada parte es null mientras no se menciona. */
interface Reading {
  millions: number | null;
  thousands: number | null;
  units: number | null;
  /** `units` vino en cifras: ninguna palabra la completa. */
  inDigits: boolean;
}

const EMPTY_READING: Reading = { millions: null, thousands: null, units: null, inDigits: false };

const isNumberWord = (word: string) =>
  /^\d/.test(word) || NUMBER_WORDS.has(word) || /^(mil|millon|millones)$/.test(word);

/** "ciento" + "veinte" o "treinta" + "cinco", pero no "dos" + "tres". */
const completes = (units: number, value: number) =>
  units % 100 === 0
    ? units > 0 && value > 0 && value < 100
    : units % 100 >= 20 && units % 10 === 0 && value > 0 && value < 10;

/** Agrega una palabra al número; null si juntas no forman uno solo. */
function extend(reading: Reading, word: string): Reading | null {
  const { millions, thousands, units } = reading;
  if (word === 'millon' || word === 'millones') {
    if (millions !== null) return null;
    const count = thousands === null && units === null ? 1 : (thousands ?? 0) + (units ?? 0);
    return { ...EMPTY_READING, millions: count * 1_000_000 };
  }
  if (word === 'mil') {
    if (thousands !== null) return null;
    return { ...reading, thousands: (units ?? 1) * 1000, units: null };
  }

  const named = NUMBER_WORDS.get(word);
  const inDigits = named === undefined;
  const value = named ?? Number(word);
  if (units === null) {
    const limit = thousands !== null ? 1000 : millions !== null ? 1_000_000 : Infinity;
    return value < limit ? { ...reading, units: value, inDigits } : null;
  }
  if (inDigits || reading.inDigits || !completes(units, value)) return null;
  return { ...reading, units: units + value };
}

/** El redondeo quita el ruido binario de "1,1 millones". */
const valueOf = ({ millions, thousands, units }: Reading) =>
  Number(((millions ?? 0) + (thousands ?? 0) + (units ?? 0)).toFixed(8));

// ---------- palabras ----------

const SYMBOLS = new Map<string, Word>([
  ['+', '+'],
  ['mas', '+'],
  ['-', '-'],
  ['−', '-'],
  ['menos', '-'],
  ['*', '*'],
  ['×', '*'],
  ['x', '*'],
  ['por', '*'],
  ['veces', '*'],
  ['/', '/'],
  ['÷', '/'],
  ['entre', '/'],
  ['%', '%'],
  ['@add-vat', 'add-vat'],
  ['@remove-vat', 'remove-vat'],
  ['@discount', 'discount'],
]);

/** Cambian la cifra y no se interpretan: ignorarlas daría un resultado equivocado. */
const UNSUPPORTED = new Set([
  'iva',
  'medio',
  'media',
  'billon',
  'billones',
  'luca',
  'lucas',
  'palo',
  'palos',
]);

/** Sin mayúsculas ni tildes, cifras con punto decimal y expresiones compuestas como un símbolo. */
const normalize = (phrase: string) =>
  phrase
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/(\d)\.(?=\d{3}(?!\d))/g, '$1')
    .replace(/(\d),(?=\d)/g, '$1.')
    .replace(/\bi\.\s*v\.\s*a\b\.?/g, 'iva')
    .replace(/(?:\+|\b(?:mas|con|agrega(?:r|le)?|suma(?:r|le)?))\s*(?:el\s+)?iva\b/g, ' @add-vat ')
    .replace(
      /(?:[-−]|\b(?:menos|sin|quita(?:r|le)?|saca(?:r|le)?|resta(?:r|le)?))\s*(?:el\s+)?iva\b/g,
      ' @remove-vat ',
    )
    .replace(/\b(?:de\s+|un\s+)?descuento\b/g, ' @discount ')
    .replace(/\bpor\s?ciento\b/g, '%')
    .replace(/%\s*del?\b/g, '% * ')
    .replace(/\bdividid[oa]s?\s+(?:por|en|entre)\b/g, '/')
    .replace(/\bmultiplicad[oa]s?\s+por\b/g, '*');

/** Ignora las palabras que no conoce ("horas", "pesos"), que sí separan números. */
function readWords(phrase: string): Word[] | null {
  const words: Word[] = [];
  let reading: Reading | null = null;
  for (const word of normalize(phrase).match(/\d+(?:\.\d+)?|@[a-z-]+|[a-z]+|[-+*/%×÷−]/g) ?? []) {
    if (isNumberWord(word)) {
      reading = extend(reading ?? EMPTY_READING, word);
      if (!reading) return null;
      continue;
    }
    if (word === 'y') continue;
    if (UNSUPPORTED.has(word)) return null;
    if (reading) words.push(valueOf(reading));
    reading = null;
    const symbol = SYMBOLS.get(word);
    if (symbol) words.push(symbol);
  }
  if (reading) words.push(valueOf(reading));
  return words;
}

// ---------- operación ----------

/** Números separados por operadores, cada uno con su % opcional. */
function isSequence(words: Word[]): words is CalculationToken[] {
  const shape = words.map((word) => {
    if (typeof word === 'number') return 'n';
    if (word === '%') return '%';
    return '+-*/'.includes(word) ? 'o' : '?';
  });
  return /^n%?(?:on%?)*$/.test(shape.join(''));
}

/** "15% de descuento sobre X", "descuento de 15% a X" o "X con 15% de descuento". */
function discountRequest(words: Word[]): CalculationRequest | null {
  const percentAt = words.indexOf('%');
  const percent = words[percentAt - 1];
  if (typeof percent !== 'number') return null;
  const before = words.slice(0, percentAt - 1);
  const after = words.slice(percentAt + 1);
  if (before.at(-1) === '-') before.pop();
  if (before.length > 0 && after.length > 0) return null;
  const tokens = [...before, ...after];
  return isSequence(tokens) ? { operation: 'discount', tokens, percent } : null;
}

function toRequest(words: Word[]): CalculationRequest | null {
  const vatRequest = (
    operation: 'add-vat' | 'remove-vat',
    tokens: Word[],
  ): CalculationRequest | null => (isSequence(tokens) ? { operation, tokens } : null);

  // El IVA se aplica a toda la operación: solo se admite en un extremo de la frase.
  const first = words.at(0);
  const last = words.at(-1);
  if (first === 'add-vat' || first === 'remove-vat') return vatRequest(first, words.slice(1));
  if (last === 'add-vat' || last === 'remove-vat') return vatRequest(last, words.slice(0, -1));

  if (words.includes('discount')) {
    return discountRequest(words.filter((word) => word !== 'discount'));
  }
  return isSequence(words) ? { operation: 'evaluate', tokens: words } : null;
}

export function interpretPhrase(phrase: string): Interpretation {
  const words = readWords(phrase);
  const request = words && toRequest(words);
  if (!request) return { kind: 'unrecognized' };
  const [value] = request.tokens;
  return request.operation === 'evaluate' &&
    request.tokens.length === 1 &&
    typeof value === 'number'
    ? { kind: 'number', value }
    : { kind: 'operation', request };
}
