/** Formato chileno: miles con punto y decimales con coma. */
export function formatNumber(value: number, maxDecimals = 2): string {
  return new Intl.NumberFormat('es-CL', { maximumFractionDigits: maxDecimals }).format(value);
}

/** Pesos enteros, con 0,5 hacia arriba. */
export function formatCLP(value: number): string {
  return `$ ${formatNumber(Math.round(value), 0)}`;
}

/** Sin símbolo ni separador de miles, con coma decimal. */
export function formatPlain(value: number, maxDecimals = 2): string {
  return new Intl.NumberFormat('es-CL', {
    maximumFractionDigits: maxDecimals,
    useGrouping: false,
  }).format(value);
}
