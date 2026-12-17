import type {
  CalculationCommand,
  CalculationRequest,
  CalculationToken,
  DecimalText,
  Operator,
} from '@test-app/contracts';

export type PhraseCommand =
  | { tipo: 'calculo'; peticion: CalculationRequest }
  /** La frase es solo un número: queda como entrada, sin calcular. */
  | { tipo: 'entrada'; valor: DecimalText };

export type ParsedPhrase = PhraseCommand | { tipo: 'no_reconocida' };

type PhraseToken =
  | CalculationToken
  | { tipo: 'iva'; comando: Exclude<CalculationCommand, 'evaluar'> }
  | { tipo: 'descuento' };

const UNRECOGNIZED: ParsedPhrase = { tipo: 'no_reconocida' };

/**
 * Convierte una frase dictada en un comando del contrato (RN-13).
 * Ignora las palabras que no conoce ("horas", "pesos"), pero rechaza lo que quedaría ambiguo.
 */
export function parsePhrase(phrase: string): ParsedPhrase {
  const text = normalize(phrase);
  // Un IVA que no se agrega ni se quita, como en "el IVA de un millón".
  if (/\biva\b/.test(text)) return UNRECOGNIZED;

  const found = tokenize(text);
  const tokens: CalculationToken[] = [];
  const markers: Array<Exclude<PhraseToken, CalculationToken>> = [];
  for (const token of found) {
    if (token.tipo === 'iva' || token.tipo === 'descuento') markers.push(token);
    else tokens.push(token);
  }
  if (markers.length > 1) return UNRECOGNIZED;

  const [marker] = markers;
  if (marker?.tipo === 'descuento') return parseDiscount(tokens);
  if (!isOperation(tokens)) return UNRECOGNIZED;
  if (marker) {
    // En medio de la operación no se sabe a qué monto se aplica.
    const atEdge = found[0] === marker || found.at(-1) === marker;
    return atEdge ? calculation(marker.comando, tokens) : UNRECOGNIZED;
  }
  const [first] = tokens;
  return tokens.length === 1 && first.tipo === 'numero'
    ? { tipo: 'entrada', valor: first.valor }
    : calculation('evaluar', tokens);
}

const calculation = (comando: CalculationCommand, tokens: CalculationToken[]): ParsedPhrase => ({
  tipo: 'calculo',
  peticion: { comando, tokens },
});

/** Acepta el porcentaje antes o después del monto: "15% … 850.000" y "850.000 … 15%". */
function parseDiscount(tokens: readonly CalculationToken[]): ParsedPhrase {
  const isSimple = tokens.every(token => token.tipo !== 'operador' || token.operador === '-');
  const operands = tokens.filter(token => token.tipo !== 'operador');
  const percent = operands.findIndex(token => token.tipo === 'porcentaje');
  if (!isSimple || operands.length !== 3 || percent < 1) return UNRECOGNIZED;

  const rate = operands[percent - 1];
  const base = operands[percent === 1 ? 2 : 0];
  if (rate.tipo !== 'numero' || base.tipo !== 'numero') return UNRECOGNIZED;
  return calculation('evaluar', [
    base,
    { tipo: 'operador', operador: '-' },
    rate,
    { tipo: 'porcentaje' },
  ]);
}

/** Números, cada uno con su % opcional, separados por un operador. */
function isOperation(tokens: readonly CalculationToken[]): boolean {
  const shape = tokens
    .map(({ tipo }) => (tipo === 'numero' ? 'n' : tipo === 'porcentaje' ? '%' : 'o'))
    .join('');
  return /^n%?(?:on%?)*$/.test(shape);
}

// --- Texto ---

/** Se aplican en orden: las expresiones largas van antes que las que contienen. */
const REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bi\.? ?v\.? ?a\b/g, 'iva'],
  [/(\d)\.(?=\d{3}(?!\d))/g, '$1'],
  [/(\d)\.(?=\d)/g, '$1,'],
  [/(\d)(?=[a-z])|([a-z])(?=\d)/g, '$1$2 '],
  [/%/g, ' por ciento '],
  [/\+/g, ' mas '],
  [/[-−]/g, ' menos '],
  [/[*×]/g, ' por '],
  [/[/÷]/g, ' dividido por '],
  [/(?<!\d),|,(?!\d)|[^a-z\d,]+/g, ' '],
  [/\b(?:mas|con|agregar|agrega|sumar) (?:el )?iva\b/g, '@agregar_iva'],
  [/\b(?:menos|sin|quitar|quita|sacar|saca|restar) (?:el )?iva\b/g, '@quitar_iva'],
  [/\b(?:de )?(?:un )?descuento\b/g, '@descuento'],
  [/\bpor ciento del?\b/g, '% *'],
  [/\bpor ciento\b/g, '%'],
  [/\b(?:dividido (?:por|en|entre)|entre)\b/g, '/'],
  [/\b(?:multiplicado por|por|veces|x)\b/g, '*'],
  [/\bmas\b/g, '+'],
  [/\bmenos\b/g, '-'],
];

const normalize = (phrase: string): string =>
  REPLACEMENTS.reduce(
    (text, [pattern, replacement]) => text.replace(pattern, replacement),
    phrase.toLowerCase().normalize('NFD').replace(/\p{M}/gu, ''),
  );

const operator = (operador: Operator): PhraseToken => ({ tipo: 'operador', operador });

const SYMBOLS: ReadonlyMap<string, PhraseToken> = new Map<string, PhraseToken>([
  ['+', operator('+')],
  ['-', operator('-')],
  ['*', operator('*')],
  ['/', operator('/')],
  ['%', { tipo: 'porcentaje' }],
  ['@agregar_iva', { tipo: 'iva', comando: 'agregar_iva' }],
  ['@quitar_iva', { tipo: 'iva', comando: 'quitar_iva' }],
  ['@descuento', { tipo: 'descuento' }],
]);

function tokenize(text: string): PhraseToken[] {
  const found: PhraseToken[] = [];
  let amount: Amount | null = null;
  const closeNumber = () => {
    if (amount) found.push({ tipo: 'numero', origen: 'ingresado', valor: toDecimalText(amount) });
    amount = null;
  };

  for (const word of text.split(' ')) {
    if (word === '' || word === 'y') continue;
    const symbol = SYMBOLS.get(word);
    if (symbol) {
      closeNumber();
      found.push(symbol);
      continue;
    }
    const extended: Amount | null = amount && extend(amount, word);
    if (extended) {
      amount = extended;
    } else {
      closeNumber();
      amount = extend(NO_AMOUNT, word);
    }
  }
  closeNumber();
  return found;
}

// --- Números ---

const DECIMALS = 20;
/** Los montos son enteros escalados para no perder cifras: "1,5 millones" es exacto. */
const ONE = 10n ** BigInt(DECIMALS);

type Amount = { millions: bigint; thousands: bigint; rest: bigint };

const NO_AMOUNT: Amount = { millions: 0n, thousands: 0n, rest: 0n };

const NUMBER_WORDS: ReadonlyMap<string, bigint> = new Map(
  Object.entries({
    cero: 0n,
    un: 1n,
    uno: 1n,
    una: 1n,
    dos: 2n,
    tres: 3n,
    cuatro: 4n,
    cinco: 5n,
    seis: 6n,
    siete: 7n,
    ocho: 8n,
    nueve: 9n,
    diez: 10n,
    once: 11n,
    doce: 12n,
    trece: 13n,
    catorce: 14n,
    quince: 15n,
    dieciseis: 16n,
    diecisiete: 17n,
    dieciocho: 18n,
    diecinueve: 19n,
    veinte: 20n,
    veintiun: 21n,
    veintiuno: 21n,
    veintiuna: 21n,
    veintidos: 22n,
    veintitres: 23n,
    veinticuatro: 24n,
    veinticinco: 25n,
    veintiseis: 26n,
    veintisiete: 27n,
    veintiocho: 28n,
    veintinueve: 29n,
    treinta: 30n,
    cuarenta: 40n,
    cincuenta: 50n,
    sesenta: 60n,
    setenta: 70n,
    ochenta: 80n,
    noventa: 90n,
    cien: 100n,
    ciento: 100n,
    doscientos: 200n,
    doscientas: 200n,
    trescientos: 300n,
    trescientas: 300n,
    cuatrocientos: 400n,
    cuatrocientas: 400n,
    quinientos: 500n,
    quinientas: 500n,
    seiscientos: 600n,
    seiscientas: 600n,
    setecientos: 700n,
    setecientas: 700n,
    ochocientos: 800n,
    ochocientas: 800n,
    novecientos: 900n,
    novecientas: 900n,
  }),
);

/** Suma la palabra al número en curso, o devuelve `null` si no lo continúa. */
function extend({ millions, thousands, rest }: Amount, word: string): Amount | null {
  if (word === 'mil') {
    return thousands ? null : { millions, thousands: (rest || ONE) * 1000n, rest: 0n };
  }
  if (word === 'millon' || word === 'millones') {
    return millions
      ? null
      : { millions: (thousands + rest || ONE) * 1_000_000n, thousands: 0n, rest: 0n };
  }

  const digits = /^(\d+)(?:,(\d{1,20}))?$/.exec(word);
  if (digits) {
    const value = BigInt(digits[1] + (digits[2] ?? '').padEnd(DECIMALS, '0'));
    const fits =
      rest === 0n &&
      (!thousands || value < 1000n * ONE) &&
      (!millions || value < 1_000_000n * ONE);
    return fits ? { millions, thousands, rest: value } : null;
  }

  const value = NUMBER_WORDS.get(word);
  if (value === undefined) return null;
  // "cuarenta" admite "cinco", pero "cinco" no admite "tres".
  const place = value < 10n ? 10n : value < 100n ? 100n : 1000n;
  return rest % (place * ONE) === 0n ? { millions, thousands, rest: rest + value * ONE } : null;
}

function toDecimalText({ millions, thousands, rest }: Amount): DecimalText {
  const total = millions + thousands + rest;
  const fraction = String(total % ONE)
    .padStart(DECIMALS, '0')
    .replace(/0+$/, '');
  return `${total / ONE}${fraction && `.${fraction}`}`;
}
