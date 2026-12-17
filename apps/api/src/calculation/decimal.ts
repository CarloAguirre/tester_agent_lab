/**
 * Fracción exacta con denominador positivo. No se simplifica: el tamaño crece de forma lineal
 * con la petición, que está acotada, y calcular el MCD en cada paso costaría más.
 */
export interface Rational {
  readonly numerator: bigint;
  readonly denominator: bigint;
}

export function integer(value: bigint): Rational {
  return { numerator: value, denominator: 1n };
}

/** Convierte el decimal que escribió la persona (0,1), no su aproximación binaria. */
export function fromNumber(value: number): Rational {
  const [mantissa = '0', exponent = '0'] = String(value).split('e');
  const [whole = '0', fraction = ''] = mantissa.split('.');
  const digits = BigInt(whole + fraction);
  const scale = Number(exponent) - fraction.length;
  return scale >= 0
    ? integer(digits * 10n ** BigInt(scale))
    : { numerator: digits, denominator: 10n ** BigInt(-scale) };
}

export function isZero(value: Rational): boolean {
  return value.numerator === 0n;
}

export function negate(value: Rational): Rational {
  return { numerator: -value.numerator, denominator: value.denominator };
}

export function add(a: Rational, b: Rational): Rational {
  return {
    numerator: a.numerator * b.denominator + b.numerator * a.denominator,
    denominator: a.denominator * b.denominator,
  };
}

export function multiply(a: Rational, b: Rational): Rational {
  return {
    numerator: a.numerator * b.numerator,
    denominator: a.denominator * b.denominator,
  };
}

/** `b` debe ser distinto de cero. */
export function divide(a: Rational, b: Rational): Rational {
  const sign = b.numerator < 0n ? -1n : 1n;
  return {
    numerator: a.numerator * b.denominator * sign,
    denominator: a.denominator * b.numerator * sign,
  };
}

/** Redondea `value × 10^decimals` al entero más cercano; 0,5 va hacia +∞, también en negativos. */
export function roundScaled(value: Rational, decimals: number): bigint {
  const numerator = 2n * value.numerator * 10n ** BigInt(decimals) + value.denominator;
  const denominator = 2n * value.denominator;
  const quotient = numerator / denominator;
  // La división de BigInt trunca hacia cero; aquí se necesita el piso.
  return numerator < 0n && numerator % denominator !== 0n ? quotient - 1n : quotient;
}
