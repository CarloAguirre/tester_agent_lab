import type { DecimalText } from '@test-app/contracts';

// Todo opera sobre el texto: convertir a `number` perdería cifras.

/** "$ 1.190.000", redondeado al peso. */
export const formatPesos = (value: DecimalText): string => `$ ${formatDecimal(value, 0)}`;

/** RN-10. "$ 1.190.000" si es entero; con decimales va sin símbolo, como en la maqueta: "333.333,33". */
export const formatResult = (value: DecimalText): string =>
  value.includes('.') ? formatDecimal(value) : formatPesos(value);

/** "333333,33": sin símbolo ni separador de miles. */
export const formatPlain = (value: DecimalText): string => round(value, 2).replace('.', ',');

/** "333.333,33" */
export function formatDecimal(value: DecimalText, maxDecimals = 2): string {
  const [integer, decimals] = round(value, maxDecimals).split('.');
  const grouped = integer.replace(/\B(?=(?:\d{3})+$)/g, '.');
  return decimals === undefined ? grouped : `${grouped},${decimals}`;
}

/** Redondea 0,5 hacia +∞, también en negativos (calculation-decisions.md). */
function round(value: DecimalText, decimals: number): DecimalText {
  const [integer, fraction = ''] = value.split('.');
  if (fraction.length <= decimals) return value;

  const negative = integer.startsWith('-');
  const kept = BigInt(integer.replace('-', '') + fraction.slice(0, decimals));
  const dropped = fraction.slice(decimals);
  const isTie = /^50*$/.test(dropped);
  const growsMagnitude = isTie ? !negative : dropped >= '5';

  const digits = String(kept + (growsMagnitude ? 1n : 0n)).padStart(decimals + 1, '0');
  const split = digits.length - decimals;
  const roundedFraction = digits.slice(split).replace(/0+$/, '');
  const magnitude = digits.slice(0, split) + (roundedFraction && `.${roundedFraction}`);
  return negative && magnitude !== '0' ? `-${magnitude}` : magnitude;
}
