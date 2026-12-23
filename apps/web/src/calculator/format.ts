import {
  SIMBOLOS_OPERADOR,
  type CalculationOperator,
  type CalculationResult,
  type DecimalString,
} from '@test-app/contracts';

/*
 * Presentación chilena (RN-10) de los números del contrato, que viajan con punto decimal.
 * Usa Intl.NumberFormat('es-CL') como la maqueta, para que el navegador agrupe igual que ella.
 * Un número del contrato tiene a lo más 15 dígitos, así que pasa a number sin perder precisión.
 */

const LOCALE = 'es-CL';
const grouped = new Map<number, Intl.NumberFormat>();
const plain = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 2, useGrouping: false });

function group(value: number, decimals: number): string {
  let format = grouped.get(decimals);
  if (!format) {
    format = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: decimals });
    grouped.set(decimals, format);
  }
  return format.format(value);
}

export function isOperator(token: string | undefined): token is CalculationOperator {
  return token !== undefined && Object.hasOwn(SIMBOLOS_OPERADOR, token);
}

/** Cifra del visor: miles con punto, coma decimal y hasta 2 decimales, redondeados. */
export function formatNumber(value: DecimalString): string {
  return group(Number(value), 2);
}

/** Monto en pesos: "$ " con espacio y el número redondeado al peso, 0,5 hacia arriba. */
export function formatPesos(value: DecimalString): string {
  // + 0 convierte -0 en 0.
  return `$ ${group(Math.round(Number(value)) + 0, 0)}`;
}

/**
 * Cifra de un resultado como se rotula y se copia (RN-10): en pesos, salvo un básico con
 * decimales, que va como cifra. Igual que la maqueta.
 */
export function formatAmount(value: DecimalString, tipo: CalculationResult['tipo']): string {
  return tipo !== 'basica' || !value.includes('.') ? formatPesos(value) : formatNumber(value);
}

/** Hora HH:MM en 24 h (RN-12), de 00:00 a 23:59. */
export function formatClock(date: Date): string {
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Número plano: sin símbolo ni separador de miles, coma decimal y hasta 2 decimales. */
export function formatPlain(value: DecimalString): string {
  return plain.format(Number(value));
}

/** Número en curso, como se teclea: miles en la parte entera y los decimales sin tocar. */
export function formatTyped(entry: string): string {
  const [integer = '', decimals] = entry.split(',');
  return group(Number(integer) || 0, 0) + (decimals === undefined ? '' : `,${decimals}`);
}

/** Línea de la operación: símbolos de operador, % pegado al número y hasta 8 decimales. */
export function formatExpression(tokens: readonly string[]): string {
  return tokens
    .map(token => (token === '%' ? '%' : isOperator(token) ? ` ${SIMBOLOS_OPERADOR[token]} ` : group(Number(token), 8)))
    .join('');
}
