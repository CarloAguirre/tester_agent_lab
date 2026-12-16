/**
 * Contrato de POST /api/calculations.
 *
 * Decisiones sobre discrepancias entre las referencias de k-Calc:
 * 1. El cálculo es un servicio backend sin estado (EDT KC.001), aunque
 *    casos-de-uso.md dice "Sin backend". El historial nunca se envía (RN-11).
 * 2. El IVA es fijo, 19%, y no forma parte de la solicitud (RN-01).
 * 3. Los montos de IVA y descuento se redondean al peso, con 0,5 hacia arriba,
 *    y el desglose siempre suma (RN-04). La maqueta no redondea los descuentos.
 * 4. Las frases de ejemplo se implementan porque KC.005 las pide, aunque
 *    DESIGN.md las limita a la maqueta.
 * 5. "Notas v1" y el pie de la maqueta se conservan por la fidelidad visual
 *    vinculante de la EDT, aunque DESIGN.md y CU-13 los excluyen. Las
 *    propuestas no aprobadas no se implementan.
 */

/** RN-01. Porcentaje entero: total = neto × (100 + 19) / 100. */
export const IVA_PERCENT = 19;

/** RN-09. Límite de dígitos por número ingresado, sin contar la coma. */
export const MAX_DIGITS_PER_NUMBER = 15;

export type CalculationOperator = '+' | '-' | '*' | '/';

/**
 * '%' es posfijo: afecta al número anterior. Después de + o −, es relativo a
 * todo lo acumulado a la izquierda; en otro caso, vale b/100 (RN-06).
 * × y ÷ se calculan antes que + y − (RN-05).
 */
export type CalculationToken = number | CalculationOperator | '%';

/** Las operaciones de IVA evalúan primero los tokens (CU-02 A3). */
export type CalculationOperation = 'evaluar' | 'agregar_iva' | 'quitar_iva';

export interface CalculationRequest {
  operacion: CalculationOperation;
  tokens: CalculationToken[];
}

/** Pesos enteros; neto + iva = total (RN-02, RN-03, RN-04). */
export interface IvaBreakdown {
  neto: number;
  iva: number;
  total: number;
}

/**
 * Pesos enteros; base − descuento = total (RN-04, RN-07).
 * `descuento` es la rebaja sin signo; la interfaz antepone "−".
 */
export interface DiscountBreakdown {
  base: number;
  porcentaje: number;
  descuento: number;
  total: number;
}

/** `tipo` usa los valores del historial (RN-12). */
export type CalculationResult =
  | { tipo: 'basica'; resultado: number; desglose: null }
  /** `resultado` es el total al agregar IVA y el neto al quitarlo. */
  | { tipo: 'iva'; resultado: number; desglose: IvaBreakdown }
  /** Solo cuando la operación es exactamente base − p % (RN-07). */
  | { tipo: 'dto'; resultado: number; desglose: DiscountBreakdown };

const CALCULATION_ERROR_CODES = [
  /** Operación vacía, incompleta o mal formada (CU-01 A1 y A3, CU-02 A1, CU-05). */
  'entrada_invalida',
  /** "No se puede dividir por cero." (RN-08) */
  'division_por_cero',
  /** "Ingresa un monto distinto de cero." (CU-02 A2) */
  'monto_cero',
  /** "Máximo 15 dígitos por número." (RN-09) */
  'limite_excedido',
] as const;

export type CalculationErrorCode = (typeof CALCULATION_ERROR_CODES)[number];

export interface CalculationError {
  code: CalculationErrorCode;
}

export type CalculationResponse =
  | { ok: true; result: CalculationResult }
  | { ok: false; error: CalculationError };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isFiniteNumber(value: unknown): value is number {
  return Number.isFinite(value);
}

function isPesos(value: unknown): value is number {
  return Number.isSafeInteger(value);
}

function parseIvaBreakdown(value: unknown): IvaBreakdown | null {
  if (!isRecord(value)) return null;
  const { neto, iva, total } = value;
  if (!isPesos(neto) || !isPesos(iva) || !isPesos(total)) return null;
  return neto + iva === total ? { neto, iva, total } : null;
}

function parseDiscountBreakdown(value: unknown): DiscountBreakdown | null {
  if (!isRecord(value)) return null;
  const { base, porcentaje, descuento, total } = value;
  if (!isPesos(base) || !isPesos(descuento) || !isPesos(total)) return null;
  if (!isFiniteNumber(porcentaje)) return null;
  return base - descuento === total ? { base, porcentaje, descuento, total } : null;
}

function parseResult(value: unknown): CalculationResult | null {
  if (!isRecord(value)) return null;
  const { tipo, resultado } = value;
  if (!isFiniteNumber(resultado)) return null;

  switch (tipo) {
    case 'basica':
      return value.desglose === null ? { tipo, resultado, desglose: null } : null;
    case 'iva': {
      const desglose = parseIvaBreakdown(value.desglose);
      if (!desglose) return null;
      const matches = resultado === desglose.neto || resultado === desglose.total;
      return matches ? { tipo, resultado, desglose } : null;
    }
    case 'dto': {
      const desglose = parseDiscountBreakdown(value.desglose);
      return desglose && resultado === desglose.total ? { tipo, resultado, desglose } : null;
    }
    default:
      return null;
  }
}

function parseError(value: unknown): CalculationError | null {
  if (!isRecord(value)) return null;
  const code = CALCULATION_ERROR_CODES.find((known) => known === value.code);
  return code ? { code } : null;
}

/** Valida el JSON recibido de la API; devuelve null si no cumple el contrato. */
export function parseCalculationResponse(value: unknown): CalculationResponse | null {
  if (!isRecord(value)) return null;
  if (value.ok === true) {
    const result = parseResult(value.result);
    return result && { ok: true, result };
  }
  if (value.ok === false) {
    const error = parseError(value.error);
    return error && { ok: false, error };
  }
  return null;
}
