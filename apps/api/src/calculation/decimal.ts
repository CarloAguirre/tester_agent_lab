/**
 * Valor exacto num / den, con den > 0. La fracción evita perder precisión en
 * divisiones como 1.000.000 ÷ 3 × 3; solo se redondea al convertir a number.
 */
export interface Decimal {
  readonly num: bigint;
  readonly den: bigint;
}

/** Mismo máximo de decimales que conserva la maqueta. */
const MAX_RESULT_DECIMALS = 8;
/** Dígitos decimales que un number representa siempre sin ambigüedad. */
const EXACT_NUMBER_DIGITS = 15;

export const ZERO: Decimal = { num: 0n, den: 1n };

/** Convierte un number finito; devuelve null si su escritura decimal supera maxDigits. */
export function fromNumber(value: number, maxDigits: number): Decimal | null {
  const [mantissa, exponent = '0'] = String(Math.abs(value)).split('e');
  const [integer, fraction = ''] = mantissa.split('.');
  const scale = fraction.length - Number(exponent);
  const decimals = Math.max(scale, 0);
  const units = BigInt(integer + fraction) * 10n ** BigInt(decimals - scale);
  if (String(units).padStart(decimals + 1, '0').length > maxDigits) return null;
  return { num: value < 0 ? -units : units, den: 10n ** BigInt(decimals) };
}

export function negate(a: Decimal): Decimal {
  return { num: -a.num, den: a.den };
}

export function add(a: Decimal, b: Decimal): Decimal {
  // Reutilizar un denominador múltiplo del otro impide que una cadena de
  // porcentajes (a + b% + c% …) lo duplique en cada paso.
  if (b.den % a.den === 0n) return { num: a.num * (b.den / a.den) + b.num, den: b.den };
  if (a.den % b.den === 0n) return { num: a.num + b.num * (a.den / b.den), den: a.den };
  return { num: a.num * b.den + b.num * a.den, den: a.den * b.den };
}

export function multiply(a: Decimal, b: Decimal): Decimal {
  return { num: a.num * b.num, den: a.den * b.den };
}

/** Devuelve null al dividir por cero. */
export function divide(a: Decimal, b: Decimal): Decimal | null {
  if (b.num === 0n) return null;
  const sign = b.num < 0n ? -1n : 1n;
  return { num: sign * a.num * b.den, den: sign * a.den * b.num };
}

/** Redondea al entero más cercano, con 0,5 hacia arriba (RN-04). */
export function roundHalfUp({ num, den }: Decimal): bigint {
  const dividend = 2n * num + den;
  const divisor = 2n * den;
  const quotient = dividend / divisor;
  return dividend % divisor < 0n ? quotient - 1n : quotient;
}

/** Convierte un entero; devuelve null si number no puede representarlo con exactitud. */
export function toSafeInteger(value: bigint): number | null {
  const converted = Number(value);
  return Number.isSafeInteger(converted) ? converted : null;
}

/**
 * Convierte a number con hasta 8 decimales y 15 dígitos en total, para que el
 * resultado pueda ser el primer número de otra operación. Devuelve null si la
 * parte entera es demasiado grande para ser exacta.
 */
export function toNumber(value: Decimal): number | null {
  const integer = (value.num < 0n ? -value.num : value.num) / value.den;
  const available = EXACT_NUMBER_DIGITS - String(integer).length;
  const decimals = Math.min(MAX_RESULT_DECIMALS, Math.max(available, 0));
  const scale = 10 ** decimals;
  const units = toSafeInteger(roundHalfUp({ num: value.num * BigInt(scale), den: value.den }));
  return units === null ? null : units / scale;
}
