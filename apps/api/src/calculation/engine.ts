import type {
  CalculationDomainError,
  CalculationRequest,
  CalculationResult,
  CalculationToken,
  Operator,
} from '@test-app/contracts';
import {
  add,
  divide,
  fromNumber,
  integer,
  isZero,
  multiply,
  negate,
  roundScaled,
  type Rational,
} from './decimal.js';

// Reglas (RN) y decisiones: packages/contracts/src/DECISIONS.md.

export type CalculationOutcome =
  | { ok: true; result: CalculationResult }
  | { ok: false; error: CalculationDomainError };

const ZERO = integer(0n);
const ONE = integer(1n);
const HUNDRED = integer(100n);
const VAT_FACTOR: Rational = { numerator: 119n, denominator: 100n };

const MAX_DIGITS = 15;
const MAX_DECIMALS = 8;
const LIMIT = 10n ** BigInt(MAX_DIGITS);

const OPERATOR_SYMBOLS: Record<Operator, string> = { '+': '+', '-': '−', '*': '×', '/': '÷' };

const numberFormat = new Intl.NumberFormat('es-CL', {
  maximumFractionDigits: MAX_DECIMALS,
  useGrouping: true,
});

/** Interrumpe el cálculo; `calculate` la convierte en un error tipado. */
class CalculationFailure extends Error {
  constructor(readonly code: CalculationDomainError['code']) {
    super(code);
  }
}

function isOperator(token: CalculationToken | undefined): token is Operator {
  return typeof token === 'string' && token !== '%';
}

function formatNumber(value: number): string {
  return numberFormat.format(value).replace('-', '−');
}

function formatTokens(tokens: CalculationToken[]): string {
  return tokens
    .map(token => {
      if (typeof token === 'number') return formatNumber(token);
      return token === '%' ? '%' : ` ${OPERATOR_SYMBOLS[token]} `;
    })
    .join('')
    .trimEnd();
}

/** RN-05 y RN-06. `tokens` es una secuencia completa, ya validada por el parser. */
function evaluateTokens(tokens: CalculationToken[]): Rational {
  let sum = ZERO;
  let term = ZERO;
  let operator: Operator = '+';

  for (const [index, token] of tokens.entries()) {
    if (token === '%') continue;
    if (typeof token !== 'number') {
      operator = token;
      if (operator === '+' || operator === '-') {
        sum = add(sum, term);
        term = ZERO;
      }
      continue;
    }

    const isPercent = tokens[index + 1] === '%';
    const operand = isPercent ? divide(fromNumber(token), HUNDRED) : fromNumber(token);

    if (operator === '*') {
      term = multiply(term, operand);
    } else if (operator === '/') {
      if (isZero(operand)) throw new CalculationFailure('DIVISION_BY_ZERO');
      term = divide(term, operand);
    } else {
      const signed = operator === '-' ? negate(operand) : operand;
      const following = tokens[index + 2];
      const isRelative = isPercent && index > 0 && following !== '*' && following !== '/';
      if (isRelative) sum = multiply(sum, add(ONE, signed));
      else term = signed;
    }
  }

  return add(sum, term);
}

function assertInRange(whole: bigint): void {
  if (whole >= LIMIT || whole <= -LIMIT) throw new CalculationFailure('RESULT_OUT_OF_RANGE');
}

function toPesos(value: Rational): bigint {
  const pesos = roundScaled(value, 0);
  assertInRange(pesos);
  return pesos;
}

/** RN-09: hasta 8 decimales y 15 dígitos en total, para que el resultado se pueda reutilizar. */
function toDisplayNumber(value: Rational): number {
  const whole = value.numerator / value.denominator;
  assertInRange(whole);
  const wholeDigits = String(whole).replace('-', '').length;
  const decimals = Math.min(MAX_DECIMALS, MAX_DIGITS - wholeDigits);
  const scaled = roundScaled(value, decimals);
  // El redondeo puede sumar un dígito entero.
  assertInRange(scaled / 10n ** BigInt(decimals));
  return Number(`${scaled}e-${decimals}`);
}

function applyVat(base: Rational, direction: 'add' | 'remove'): CalculationResult {
  if (isZero(base)) throw new CalculationFailure('ZERO_AMOUNT');

  const isAdd = direction === 'add';
  const net = toPesos(isAdd ? base : divide(base, VAT_FACTOR));
  const total = toPesos(isAdd ? multiply(base, VAT_FACTOR) : base);
  const amount = formatNumber(Number(isAdd ? net : total));

  return {
    kind: 'iva',
    expression: `$ ${amount} ${isAdd ? '+' : '−'} IVA 19%`,
    value: Number(isAdd ? total : net),
    breakdown: { direction, net: Number(net), vat: Number(total - net), total: Number(total) },
  };
}

function applyDiscount(base: Rational, percent: number): CalculationResult {
  const rate = divide(fromNumber(percent), HUNDRED);
  const roundedBase = toPesos(base);
  const total = toPesos(multiply(base, add(ONE, negate(rate))));
  const discount = roundedBase - total;
  assertInRange(discount);

  return {
    kind: 'dto',
    expression: formatTokens([toDisplayNumber(base), '-', percent, '%']),
    value: Number(total),
    breakdown: {
      base: Number(roundedBase),
      percent,
      discount: Number(discount),
      total: Number(total),
    },
  };
}

function evaluate(tokens: CalculationToken[]): CalculationResult {
  const [base, operator, percent, suffix] = tokens;
  // RN-07: solo es descuento si la operación es exactamente base − p %.
  if (
    tokens.length === 4 &&
    typeof base === 'number' &&
    operator === '-' &&
    typeof percent === 'number' &&
    suffix === '%'
  ) {
    return applyDiscount(fromNumber(base), percent);
  }
  return {
    kind: 'basica',
    expression: formatTokens(tokens),
    value: toDisplayNumber(evaluateTokens(tokens)),
  };
}

function preview(tokens: CalculationToken[]): CalculationResult {
  const complete = isOperator(tokens.at(-1)) ? tokens.slice(0, -1) : tokens;
  return { ...evaluate(complete), expression: formatTokens(tokens) };
}

function run(request: CalculationRequest): CalculationResult {
  switch (request.operation) {
    case 'evaluate':
      return evaluate(request.tokens);
    case 'preview':
      return preview(request.tokens);
    case 'add-vat':
      return applyVat(evaluateTokens(request.tokens), 'add');
    case 'remove-vat':
      return applyVat(evaluateTokens(request.tokens), 'remove');
    case 'discount':
      return applyDiscount(evaluateTokens(request.tokens), request.percent);
  }
}

export function calculate(request: CalculationRequest): CalculationOutcome {
  try {
    return { ok: true, result: run(request) };
  } catch (error) {
    if (error instanceof CalculationFailure) return { ok: false, error: { code: error.code } };
    throw error;
  }
}
