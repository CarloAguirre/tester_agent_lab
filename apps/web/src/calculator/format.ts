function chileanFormat(maximumFractionDigits: number, useGrouping = true) {
  return new Intl.NumberFormat('es-CL', {
    maximumFractionDigits,
    ...(useGrouping ? {} : { useGrouping }),
  });
}

const INTEGER = chileanFormat(0);
const AMOUNT = chileanFormat(2);
const OPERAND = chileanFormat(8);
const PLAIN = chileanFormat(2, false);
const ENTRY = chileanFormat(15, false);

/** 333333.333 → "333.333,33" */
export const formatNumber = (value: number) => AMOUNT.format(value);

/** Número dentro de una operación; conserva los decimales ingresados. */
export const formatOperand = (value: number) => OPERAND.format(value);

/** 1190000 → "$ 1.190.000". Sumar 0 evita mostrar "-0". */
export const formatClp = (value: number) => `$ ${INTEGER.format(Math.round(value) + 0)}`;

/** Resultado en formato chileno (RN-10): "$ 1.190.000", o "333.333,33" con decimales. */
export const formatAmount = (value: number) =>
  Number.isInteger(value) ? formatClp(value) : formatNumber(value);

/** Número plano de RN-10: 333333.333 → "333333,33" */
export const formatPlain = (value: number) => PLAIN.format(value);

/** Número tal como se escribe en el visor: 1234.5 → "1234,5" */
export const toEntryText = (value: number) => ENTRY.format(value);

export const parseEntryText = (text: string) => Number(text.replace(',', '.'));

/** Agrega los separadores de miles sin perder la coma final: "1234," → "1.234," */
export function formatEntryText(text: string): string {
  const [integer, decimals] = text.split(',');
  const formatted = INTEGER.format(Number(integer));
  return decimals === undefined ? formatted : `${formatted},${decimals}`;
}
