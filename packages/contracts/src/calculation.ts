/**
 * Contrato de cálculo de k-Calc: cuerpo de POST /api/calculate y de su respuesta.
 * Fuentes: prototipo/design/casos-de-uso.md.docx (CU-nn, RN-nn) y prototipo/design/maqueta.html.
 *
 * REGLAS DE CÁLCULO
 *
 * - RN-01: el IVA es fijo, 19%. Ninguna solicitud permite indicar otra tasa.
 * - RN-02: agregar IVA, total = neto × 1,19. Ejemplo: 1.000.000 + IVA = 1.190.000.
 * - RN-03: quitar IVA, neto = total ÷ 1,19. Ejemplo: 1.190.000 − IVA = 1.000.000.
 *   Nunca total ÷ 0,19 ni total × 0,81.
 * - RN-04: en IVA y descuentos, los dos montos principales se redondean al peso (0,5 hacia
 *   arriba) y el tercero se obtiene por diferencia, para que el desglose siempre sume.
 *   Ejemplo: 1.001 − 50% = 500,5, que se muestra como 1.001 − 500 = 501.
 * - RN-05: × y ÷ se calculan antes que + y −. Ejemplo: 2 + 3 × 4 = 14.
 * - RN-06: tras + o −, b% se aplica sobre todo lo acumulado a la izquierda: 200 + 10% = 220.
 *   Solo, o como factor de × o ÷, b% vale b/100: 15% × 80.000 = 12.000.
 * - RN-07: descuento, total = base − base·p/100. Ejemplo: 850.000 − 15% = 722.500.
 *   Una solicitud "evaluar" con exactamente [base, -, p, %] también responde tipo "dto" con
 *   desglose (CU-04 A2). "previsualizar" responde siempre "basica", sin desglose.
 * - RN-08: dividir por cero no da resultado. Ejemplo: 5 ÷ 0 responde DIVISION_POR_CERO.
 * - RN-09: máximo 15 dígitos por número, sumando enteros y decimales. No cuentan el signo ni el
 *   punto; sí cuenta el cero inicial de 0.5, como en la maqueta.
 *
 * Las operaciones de IVA y descuento evalúan primero sus tokens y se aplican sobre ese
 * resultado (CU-02 A3, CU-04 A3). Con IVA, un resultado igual a cero responde MONTO_CERO.
 *
 * DECISIONES TÉCNICAS
 *
 * - Los números viajan como cadenas decimales normalizadas: punto decimal, sin ceros sobrantes,
 *   sin exponente y sin "-0". El formato chileno (RN-10) es presentación y no viaja.
 * - El motor debe usar aritmética decimal exacta, no coma flotante binaria.
 * - Un resultado tiene hasta 8 decimales y 15 dígitos, recortando decimales si hace falta, para
 *   que pueda ser el primer número de la operación siguiente (CU-01 A6). Si la parte entera no
 *   cabe, responde RESULTADO_FUERA_DE_LIMITE.
 * - Los números negativos son válidos porque un resultado negativo se puede encadenar. RN-04 no
 *   los menciona; 0,5 se redondea hacia +infinito, como Math.round en la maqueta.
 * - Los documentos no fijan un rango para el porcentaje de descuento; el contrato no lo inventa.
 * - ENTRADA_INVALIDA y RESULTADO_FUERA_DE_LIMITE no tienen un texto general aprobado: los de
 *   este archivo son técnicos.
 *
 * DISCREPANCIAS ENTRE REFERENCIAS Y SU RESOLUCIÓN
 *
 * - Redondeo del descuento: la maqueta redondea cada fila por separado (1.001 / −501 / 501, que
 *   no suma) y deja decimales en el display. Prevalece RN-04 y el resultado es el total en pesos.
 * - Copia desde el historial: la maqueta copia como entero un resultado básico decimal. Prevalece
 *   RN-10: se copia el mismo formato mostrado (333.333,33). Lo mismo vale para el aviso y la
 *   etiqueta accesible de "Usar", que conserva el valor completo al reutilizarlo.
 * - Número plano: la maqueta copia hasta 8 decimales. Prevalece RN-10, con máximo 2.
 * - Notas v1 y frases de ejemplo: los documentos las excluyen de producción, pero la EDT pide
 *   ejemplos seleccionables y la comparación visual es estricta contra maqueta.html. Se conservan
 *   ambos elementos, visibles y funcionales.
 * - Porcentaje que inicia un producto tras + o −: en 100 + 15% × 200 la maqueta da 3.100.
 *   Prevalece RN-06 (primer factor = b/100): el resultado es 130.
 * - Símbolo "$" y parcial en el display: los casos de uso muestran "$ 1.190.000" y un parcial al
 *   teclear; la maqueta muestra 1.190.000 y el número en curso. Prevalece la maqueta.
 * - Servidor: RN-11 dice que nada se envía a un servidor y los requisitos no funcionales dicen
 *   "sin backend", pero la EDT pide un backend de cálculo. Prevalece la EDT en lo mínimo: solo
 *   viajan los datos de la operación, que no se guardan ni se registran. El historial y las
 *   frases dictadas se quedan en el navegador y no tienen campo en este contrato.
 */

/** Tasa de IVA fija, en porcentaje (RN-01). */
export const IVA_PORCENTAJE = 19;

/** Máximo de dígitos por número (RN-09). */
export const MAX_DIGITOS = 15;

/** Operadores del transporte y el símbolo con que se muestran. */
export const SIMBOLOS_OPERADOR = { '+': '+', '-': '−', '*': '×', '/': '÷' } as const;

export type CalculationOperator = keyof typeof SIMBOLOS_OPERADOR;

/** Número decimal normalizado, por ejemplo "1190000", "0.5" o "-5". */
export type DecimalString = string;

/** Un DecimalString, un CalculationOperator o "%". */
export type CalculationToken = string;

export type CalculationRequest =
  | { operacion: 'evaluar' | 'previsualizar' | 'agregar_iva' | 'quitar_iva'; tokens: CalculationToken[] }
  | { operacion: 'descuento'; tokens: CalculationToken[]; porcentaje: DecimalString };

export type CalculationOperation = CalculationRequest['operacion'];

/** Montos en pesos enteros; neto + iva = total. */
export interface IvaBreakdown {
  operacion: 'agregar' | 'quitar';
  neto: DecimalString;
  iva: DecimalString;
  total: DecimalString;
}

/** Montos en pesos enteros; base − descuento = total. */
export interface DiscountBreakdown {
  porcentaje: DecimalString;
  base: DecimalString;
  descuento: DecimalString;
  total: DecimalString;
}

export type CalculationResult =
  | { resultado: DecimalString; tipo: 'basica'; desglose: null }
  | { resultado: DecimalString; tipo: 'iva'; desglose: IvaBreakdown }
  | { resultado: DecimalString; tipo: 'dto'; desglose: DiscountBreakdown };

const MENSAJES = {
  ENTRADA_INVALIDA: 'La operación no es válida.',
  OPERACION_INCOMPLETA: 'Primero ingresa un número.',
  DIVISION_POR_CERO: 'No se puede dividir por cero.',
  MONTO_CERO: 'Ingresa un monto distinto de cero.',
  MAXIMO_DIGITOS: `Máximo ${MAX_DIGITOS} dígitos por número.`,
  RESULTADO_FUERA_DE_LIMITE: `El resultado supera los ${MAX_DIGITOS} dígitos.`,
} as const;

export type CalculationErrorCode = keyof typeof MENSAJES;

/** El código es estable; el mensaje es el texto para la persona usuaria. */
export interface CalculationError {
  codigo: CalculationErrorCode;
  mensaje: string;
}

export type CalculationResponse = CalculationResult | { error: CalculationError };

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: CalculationError };

export function createCalculationError(
  codigo: CalculationErrorCode,
  mensaje: string = MENSAJES[codigo],
): CalculationError {
  return { codigo, mensaje };
}

const DECIMAL = /^(?!-0$)-?(?:0|[1-9]\d*)(?:\.\d*[1-9])?$/;

function numberError(value: unknown): CalculationError | null {
  if (typeof value !== 'string' || !DECIMAL.test(value)) return createCalculationError('ENTRADA_INVALIDA');
  if (value.replace(/[-.]/g, '').length > MAX_DIGITOS) return createCalculationError('MAXIMO_DIGITOS');
  return null;
}

function isDecimal(value: unknown): value is DecimalString {
  return numberError(value) === null;
}

function isPesos(value: unknown): value is DecimalString {
  return isDecimal(value) && !value.includes('.');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOperator(value: unknown): value is CalculationOperator {
  return typeof value === 'string' && Object.hasOwn(SIMBOLOS_OPERADOR, value);
}

function isErrorCode(value: unknown): value is CalculationErrorCode {
  return typeof value === 'string' && Object.hasOwn(MENSAJES, value);
}

/** Texto cuando falta el monto; null si la operación usa los textos de CU-01. */
const MENSAJE_SIN_MONTO: Record<CalculationOperation, string | null> = {
  evaluar: null,
  previsualizar: null,
  agregar_iva: 'Ingresa un monto antes de usar IVA.',
  quitar_iva: 'Ingresa un monto antes de usar IVA.',
  descuento: 'Ingresa el monto y luego Descuento.',
};

function isOperation(value: unknown): value is CalculationOperation {
  return typeof value === 'string' && Object.hasOwn(MENSAJE_SIN_MONTO, value);
}

/** Gramática: número [%] (operador número [%])*. Al previsualizar se admite un operador final. */
function tokensError(tokens: unknown[], operacion: CalculationOperation): CalculationError | null {
  let previous: 'inicio' | 'numero' | 'porcentaje' | CalculationOperator = 'inicio';

  for (const token of tokens) {
    if (token === '%') {
      if (previous !== 'numero') {
        return createCalculationError('OPERACION_INCOMPLETA', 'Ingresa el porcentaje antes de %.');
      }
      previous = 'porcentaje';
    } else if (isOperator(token)) {
      if (previous === 'inicio') return createCalculationError('OPERACION_INCOMPLETA');
      if (isOperator(previous)) return createCalculationError('ENTRADA_INVALIDA');
      previous = token;
    } else {
      const error = numberError(token);
      if (error) return error;
      if (previous === 'porcentaje') {
        return createCalculationError('ENTRADA_INVALIDA', 'Después de % elige una operación.');
      }
      if (previous === 'numero') return createCalculationError('ENTRADA_INVALIDA');
      previous = 'numero';
    }
  }

  const sinMonto = MENSAJE_SIN_MONTO[operacion] ?? undefined;
  if (previous === 'inicio') return createCalculationError('OPERACION_INCOMPLETA', sinMonto);
  if (isOperator(previous) && operacion !== 'previsualizar') {
    return createCalculationError(
      'OPERACION_INCOMPLETA',
      sinMonto ?? `Falta un número después de ${SIMBOLOS_OPERADOR[previous]}.`,
    );
  }
  return null;
}

/** Valida una solicitud recibida y conserva solo los campos del contrato. */
export function parseCalculationRequest(input: unknown): Parsed<CalculationRequest> {
  if (!isRecord(input)) return { ok: false, error: createCalculationError('ENTRADA_INVALIDA') };
  const { operacion, tokens: rawTokens, porcentaje } = input;
  if (!isOperation(operacion) || !Array.isArray(rawTokens)) {
    return { ok: false, error: createCalculationError('ENTRADA_INVALIDA') };
  }
  const error = tokensError(rawTokens, operacion);
  if (error) return { ok: false, error };
  const tokens: CalculationToken[] = [...rawTokens];

  if (operacion !== 'descuento') return { ok: true, value: { operacion, tokens } };

  const porcentajeError = numberError(porcentaje);
  if (porcentajeError) return { ok: false, error: porcentajeError };
  return { ok: true, value: { operacion, tokens, porcentaje: porcentaje as DecimalString } };
}

function readResponse(input: unknown): CalculationResponse | null {
  if (!isRecord(input)) return null;

  if ('error' in input) {
    const { error } = input;
    if (!isRecord(error) || !isErrorCode(error.codigo) || typeof error.mensaje !== 'string') return null;
    return { error: { codigo: error.codigo, mensaje: error.mensaje } };
  }

  const { resultado, tipo, desglose } = input;
  if (!isDecimal(resultado)) return null;
  if (tipo === 'basica') return desglose === null ? { resultado, tipo, desglose } : null;
  if (!isRecord(desglose)) return null;

  if (tipo === 'iva') {
    const { operacion, neto, iva, total } = desglose;
    if (operacion !== 'agregar' && operacion !== 'quitar') return null;
    if (!isPesos(neto) || !isPesos(iva) || !isPesos(total)) return null;
    if (BigInt(neto) + BigInt(iva) !== BigInt(total)) return null;
    if (resultado !== (operacion === 'agregar' ? total : neto)) return null;
    return { resultado, tipo, desglose: { operacion, neto, iva, total } };
  }

  if (tipo === 'dto') {
    const { porcentaje, base, descuento, total } = desglose;
    if (!isDecimal(porcentaje) || !isPesos(base) || !isPesos(descuento) || !isPesos(total)) return null;
    if (BigInt(base) - BigInt(descuento) !== BigInt(total)) return null;
    if (resultado !== total) return null;
    return { resultado, tipo, desglose: { porcentaje, base, descuento, total } };
  }

  return null;
}

/** Valida una respuesta recibida, sea un resultado o un error del contrato. */
export function parseCalculationResponse(input: unknown): Parsed<CalculationResponse> {
  const value = readResponse(input);
  if (value) return { ok: true, value };
  return { ok: false, error: createCalculationError('ENTRADA_INVALIDA', 'La respuesta no es válida.') };
}
