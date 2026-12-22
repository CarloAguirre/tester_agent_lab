/**
 * Aritmética decimal exacta del motor: cada número es una fracción num / den de enteros BigInt,
 * con den > 0. No hay coma flotante binaria (0,1 + 0,2 = 0,3).
 *
 * Las fracciones no se simplifican: el máximo común divisor de números grandes es caro. El tamaño
 * crece en forma lineal con la entrada, que el límite del cuerpo HTTP acota. La única operación
 * que combina lo acumulado consigo mismo es a + b% (a·b/100), y `add` la mantiene lineal.
 */
export interface Decimal {
  readonly num: bigint;
  readonly den: bigint;
}

export const ZERO: Decimal = { num: 0n, den: 1n };

/** Lee un DecimalString ya validado por el contrato, por ejemplo "-12.5". */
export function parseDecimal(text: string): Decimal {
  const negative = text.startsWith('-');
  const [integer, fraction = ''] = (negative ? text.slice(1) : text).split('.');
  const digits = BigInt(integer + fraction);
  return { num: negative ? -digits : digits, den: 10n ** BigInt(fraction.length) };
}

export function isZero(value: Decimal): boolean {
  return value.num === 0n;
}

export function add(a: Decimal, b: Decimal): Decimal {
  // Si un denominador es múltiplo del otro se usa el mayor. En a + b% el término tiene el
  // denominador de a por 100; multiplicarlos elevaría al cuadrado el denominador en cada
  // porcentaje encadenado.
  if (b.den % a.den === 0n) return { num: a.num * (b.den / a.den) + b.num, den: b.den };
  if (a.den % b.den === 0n) return { num: a.num + b.num * (a.den / b.den), den: a.den };
  return { num: a.num * b.den + b.num * a.den, den: a.den * b.den };
}

export function subtract(a: Decimal, b: Decimal): Decimal {
  return add(a, { num: -b.num, den: b.den });
}

export function multiply(a: Decimal, b: Decimal): Decimal {
  return { num: a.num * b.num, den: a.den * b.den };
}

/** a ÷ b. Quien llama comprueba antes que b no sea cero (RN-08). */
export function divide(a: Decimal, b: Decimal): Decimal {
  const sign = b.num < 0n ? -1n : 1n;
  return { num: sign * a.num * b.den, den: sign * a.den * b.num };
}

/** Redondea a `scale` decimales con 0,5 hacia +infinito, como Math.round. Devuelve valor × 10^scale. */
export function roundScaled(value: Decimal, scale: number): bigint {
  // floor(valor × 10^scale + 1/2); la división de BigInt trunca hacia cero.
  const numerator = 2n * value.num * 10n ** BigInt(scale) + value.den;
  const denominator = 2n * value.den;
  const quotient = numerator / denominator;
  return numerator % denominator < 0n ? quotient - 1n : quotient;
}

/** Texto de scaled / 10^scale: punto decimal, sin ceros sobrantes ni "-0". */
export function formatScaled(scaled: bigint, scale: number): string {
  const digits = (scaled < 0n ? -scaled : scaled).toString().padStart(scale + 1, '0');
  const integer = digits.slice(0, digits.length - scale);
  const fraction = digits.slice(digits.length - scale).replace(/0+$/, '');
  const text = fraction ? `${integer}.${fraction}` : integer;
  return scaled < 0n ? `-${text}` : text;
}

/** Dígitos de la parte entera; el 0 de 0,5 cuenta como uno (RN-09). */
export function integerDigits(value: Decimal): number {
  return ((value.num < 0n ? -value.num : value.num) / value.den).toString().length;
}
