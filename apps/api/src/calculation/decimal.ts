import type { DecimalText } from '@test-app/contracts';

/** Fracción exacta. `den` es siempre positivo. */
export type Fraction = { readonly num: bigint; readonly den: bigint };

const TEXT_DECIMALS = 8;
const TEXT_SCALE = 10n ** BigInt(TEXT_DECIMALS);

export const ZERO: Fraction = { num: 0n, den: 1n };

export function parseDecimal(text: DecimalText): Fraction {
  const [integer, decimals = ''] = text.split('.');
  return { num: BigInt(integer + decimals), den: 10n ** BigInt(decimals.length) };
}

export function negate(a: Fraction): Fraction {
  return { num: -a.num, den: a.den };
}

export function add(a: Fraction, b: Fraction): Fraction {
  // En "a + b%" el denominador de b% contiene al de a. Multiplicarlos duplicaría
  // su largo en cada porcentaje encadenado, con costo exponencial.
  if (b.den % a.den === 0n) return { num: a.num * (b.den / a.den) + b.num, den: b.den };
  return { num: a.num * b.den + b.num * a.den, den: a.den * b.den };
}

export function multiply(a: Fraction, b: Fraction): Fraction {
  return { num: a.num * b.num, den: a.den * b.den };
}

/** Devuelve `undefined` al dividir por cero. */
export function divide(a: Fraction, b: Fraction): Fraction | undefined {
  if (b.num === 0n) return undefined;
  const sign = b.num < 0n ? -1n : 1n;
  return { num: sign * a.num * b.den, den: sign * a.den * b.num };
}

/** Redondea al entero más cercano, con 0,5 hacia +∞ (RN-04). */
export function roundHalfUp({ num, den }: Fraction): bigint {
  const dividend = 2n * num + den;
  const divisor = 2n * den;
  const quotient = dividend / divisor;
  // La división de bigint trunca hacia cero; aquí se necesita hacia −∞.
  return dividend % divisor < 0n ? quotient - 1n : quotient;
}

/** Decimal canónico, redondeado a 8 decimales. */
export function toDecimalText({ num, den }: Fraction): DecimalText {
  const units = roundHalfUp({ num: num * TEXT_SCALE, den });
  const digits = String(units < 0n ? -units : units).padStart(TEXT_DECIMALS + 1, '0');
  const integer = digits.slice(0, -TEXT_DECIMALS);
  const decimals = digits.slice(-TEXT_DECIMALS).replace(/0+$/, '');
  return (units < 0n ? '-' : '') + integer + (decimals && '.' + decimals);
}
