import type { CalculationRequest, CalculationToken } from '@test-app/contracts';

export type ParsedPhrase =
  | { kind: 'calculation'; request: CalculationRequest }
  /** La frase es solo un número: queda como entrada, sin calcular (CU-09 A2). */
  | { kind: 'entry'; value: number };

/** Expresiones que no son tokens del contrato; '%de' es "por ciento de". */
type Marker = '+iva' | '-iva' | '%de' | 'dto';
type PhraseSymbol = CalculationToken | Marker;

/** Expresiones de RN-13. El orden importa: "por ciento" se busca antes que "por". */
const EXPRESSIONS: readonly [RegExp, Exclude<PhraseSymbol, number>][] = [
  [/\b(mas|con|agregar(le)?|agrega|sumar(le)?|suma) (el )?iva\b/g, '+iva'],
  [/\b(menos|sin|quitar(le)?|quita|sacar(le)?|saca|restar(le)?|resta) (el )?iva\b/g, '-iva'],
  [/\b(de )?descuento( del?)?\b/g, 'dto'],
  [/\bpor ciento del?\b/g, '%de'],
  [/\bpor ciento\b/g, '%'],
  [/\b(dividid[oa] (por|en|entre)|entre)\b/g, '/'],
  [/\b(multiplicado por|por|veces|x)\b/g, '*'],
  [/\bmas\b/g, '+'],
  [/\bmenos\b/g, '-'],
];

/** Cambian el valor o la operación y no se interpretan: ignorarlas daría otro resultado. */
const NOT_INTERPRETED = new Set(['iva', 'medio', 'media', 'coma', 'punto', 'billon', 'billones']);

const NUMBER_WORDS = new Map<string, number>([
  ['cero', 0], ['un', 1], ['uno', 1], ['una', 1], ['dos', 2], ['tres', 3], ['cuatro', 4],
  ['cinco', 5], ['seis', 6], ['siete', 7], ['ocho', 8], ['nueve', 9], ['diez', 10],
  ['once', 11], ['doce', 12], ['trece', 13], ['catorce', 14], ['quince', 15],
  ['dieciseis', 16], ['diecisiete', 17], ['dieciocho', 18], ['diecinueve', 19],
  ['veinte', 20], ['veintiun', 21], ['veintiuno', 21], ['veintiuna', 21], ['veintidos', 22],
  ['veintitres', 23], ['veinticuatro', 24], ['veinticinco', 25], ['veintiseis', 26],
  ['veintisiete', 27], ['veintiocho', 28], ['veintinueve', 29],
  ['treinta', 30], ['cuarenta', 40], ['cincuenta', 50], ['sesenta', 60],
  ['setenta', 70], ['ochenta', 80], ['noventa', 90],
  ['cien', 100], ['ciento', 100],
  ['doscientos', 200], ['doscientas', 200], ['trescientos', 300], ['trescientas', 300],
  ['cuatrocientos', 400], ['cuatrocientas', 400], ['quinientos', 500], ['quinientas', 500],
  ['seiscientos', 600], ['seiscientas', 600], ['setecientos', 700], ['setecientas', 700],
  ['ochocientos', 800], ['ochocientas', 800], ['novecientos', 900], ['novecientas', 900],
]);

const DIGITS = /^\d+(\.\d+)?$/;

/** Número a medio leer: "dos millones | quinientos mil | veinte". */
interface NumberParts {
  millions: number | null;
  thousands: number | null;
  units: number | null;
  /** La próxima palabra debe ser menor: tras "treinta" sigue una unidad. */
  room: number;
}

const NO_NUMBER: NumberParts = { millions: null, thousands: null, units: null, room: 1000 };

function roomAfter(value: number): number {
  if (value >= 100) return 100;
  return value >= 20 && value % 10 === 0 ? 10 : 0;
}

/** Deja palabras en minúscula, sin tildes, y las cifras con punto decimal. */
function wordsOf(phrase: string): string[] {
  let text = phrase
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\bi\.?v\.?a\b\.?/g, 'iva')
    .replace(/(\d)\.(?=\d{3}(?!\d))/g, '$1')
    .replace(/(\d),(?=\d)/g, '$1.')
    .replace(/[.,;:]+(?=\s|$)/g, ' ')
    .replace(/[$¿?¡!«»"]/g, ' ')
    .replace(/%/g, ' por ciento ')
    .replace(/\+/g, ' mas ')
    .replace(/[-−]/g, ' menos ')
    .replace(/[*×]/g, ' por ')
    .replace(/[/÷]/g, ' dividido por ')
    .replace(/(\d)(?=[a-z])/g, '$1 ')
    .replace(/([a-z])(?=\d)/g, '$1 ')
    .replace(/\s+/g, ' ');
  for (const [expression, symbol] of EXPRESSIONS) text = text.replace(expression, ` ${symbol} `);
  return text.split(/\s+/).filter(Boolean);
}

/** Números y operaciones en el orden en que se dijeron; null si algo no se puede interpretar. */
function symbolsOf(words: string[]): PhraseSymbol[] | null {
  const symbols: PhraseSymbol[] = [];
  let parts = NO_NUMBER;

  const endNumber = () => {
    const { millions, thousands, units } = parts;
    if (millions !== null || thousands !== null || units !== null) {
      const value = (millions ?? 0) + (thousands ?? 0) + (units ?? 0);
      // Descarta el error binario de multiplicar decimales, como en "1,1 millones".
      symbols.push(Number(value.toPrecision(15)));
    }
    parts = NO_NUMBER;
  };

  for (const [index, word] of words.entries()) {
    if (NOT_INTERPRETED.has(word)) return null;

    const symbol = EXPRESSIONS.find(([, known]) => known === word)?.[1];
    if (symbol) {
      endNumber();
      symbols.push(symbol);
      continue;
    }

    if (DIGITS.test(word)) {
      const value = Number(word);
      if (!Number.isFinite(value)) return null;
      const limit =
        parts.thousands !== null ? 1000 : parts.millions !== null ? 1_000_000 : Infinity;
      if (parts.units !== null || value >= limit) endNumber();
      parts = { ...parts, units: value, room: 0 };
      continue;
    }
    if (/\d/.test(word)) return null;

    const value = NUMBER_WORDS.get(word);
    if (value !== undefined) {
      const next = words[index + 1] ?? '';
      const isArticle =
        (word === 'un' || word === 'una') && (DIGITS.test(next) || NUMBER_WORDS.has(next));
      if (isArticle) continue;
      if (value >= parts.room) endNumber();
      parts = { ...parts, units: (parts.units ?? 0) + value, room: roomAfter(value) };
    } else if (word === 'mil') {
      if (parts.thousands !== null) endNumber();
      parts = { ...parts, thousands: (parts.units ?? 1) * 1000, units: null, room: 1000 };
    } else if (word === 'millon' || word === 'millones') {
      if (parts.millions !== null) endNumber();
      const { thousands, units } = parts;
      const count = thousands === null ? (units ?? 1) : thousands + (units ?? 0);
      parts = { ...NO_NUMBER, millions: count * 1_000_000 };
    } else if (word !== 'y' && word !== 'de') {
      // Una palabra ajena, como "horas" o "pesos", separa los números.
      endNumber();
    }
  }
  endNumber();
  return symbols;
}

const shapeOf = (symbols: PhraseSymbol[]) =>
  symbols.map((symbol) => (typeof symbol === 'number' ? 'n' : symbol)).join('');

const isToken = (symbol: PhraseSymbol): symbol is CalculationToken =>
  symbol !== '+iva' && symbol !== '-iva' && symbol !== '%de' && symbol !== 'dto';

/** "15% de descuento sobre 850.000" y sus variantes son base − p % (RN-07). */
function discountTokens(symbols: PhraseSymbol[]): CalculationToken[] | null {
  const rest = symbols.filter((symbol) => symbol !== 'dto');
  const [first, second] = rest.filter((symbol) => typeof symbol === 'number');
  if (first === undefined || second === undefined) return null;
  switch (shapeOf(rest)) {
    case 'n%n':
    case 'n%den':
      return [second, '-', first, '%'];
    case 'nn%':
    case 'n-n%':
      return [first, '-', second, '%'];
    default:
      return null;
  }
}

function tokensOf(symbols: PhraseSymbol[]): CalculationToken[] | null {
  if (symbols.includes('dto')) return discountTokens(symbols);
  // Después de + o −, el contrato calcula el % sobre lo acumulado: "% de" solo vale al inicio.
  const tokens: PhraseSymbol[] =
    symbols[1] === '%de' ? [...symbols.slice(0, 1), '%', '*', ...symbols.slice(2)] : symbols;
  return tokens.every(isToken) && /^n%?([-+*/]n%?)*$/.test(shapeOf(tokens)) ? tokens : null;
}

/** El IVA se aplica a toda la operación, así que solo se acepta al inicio o al final. */
function splitVat(symbols: PhraseSymbol[]) {
  const first = symbols.at(0);
  if (first === '+iva' || first === '-iva') return { vat: first, rest: symbols.slice(1) };
  const last = symbols.at(-1);
  if (last === '+iva' || last === '-iva') return { vat: last, rest: symbols.slice(0, -1) };
  return { vat: null, rest: symbols };
}

/** Convierte una frase en español en una solicitud del contrato; null si no la entiende (RN-13). */
export function parsePhrase(phrase: string): ParsedPhrase | null {
  const symbols = symbolsOf(wordsOf(phrase));
  if (!symbols) return null;
  const { vat, rest } = splitVat(symbols);
  const tokens = tokensOf(rest);
  if (!tokens) return null;

  if (vat) {
    const operacion = vat === '+iva' ? 'agregar_iva' : 'quitar_iva';
    return { kind: 'calculation', request: { operacion, tokens } };
  }
  const [value] = tokens;
  return tokens.length === 1 && typeof value === 'number'
    ? { kind: 'entry', value }
    : { kind: 'calculation', request: { operacion: 'evaluar', tokens } };
}
