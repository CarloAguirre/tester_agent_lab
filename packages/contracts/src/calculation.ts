// Contrato de POST /api/calculate. Reglas y discrepancias resueltas: DECISIONS.md.

export type Operator = '+' | '-' | '*' | '/';
export type CalculationToken = number | Operator | '%';

export type CalculationRequest =
  | { operation: 'evaluate' | 'preview' | 'add-vat' | 'remove-vat'; tokens: CalculationToken[] }
  | { operation: 'discount'; tokens: CalculationToken[]; percent: number };

/** Pesos enteros; net + vat = total. */
export interface VatBreakdown {
  /** `add` resalta el total; `remove` resalta el neto. */
  direction: 'add' | 'remove';
  net: number;
  vat: number;
  total: number;
}

/** Montos en pesos enteros; base - discount = total. */
export interface DiscountBreakdown {
  base: number;
  percent: number;
  /** Monto que se resta a la base. La interfaz antepone el signo "−". */
  discount: number;
  total: number;
}

/** `expression` está en formato chileno y no incluye el " =" final. */
export type CalculationResult =
  | { kind: 'basica'; expression: string; value: number }
  | { kind: 'iva'; expression: string; value: number; breakdown: VatBreakdown }
  | { kind: 'dto'; expression: string; value: number; breakdown: DiscountBreakdown };

/** Errores que detecta el parser. */
export type CalculationRequestError =
  | {
      code:
        | 'MALFORMED_REQUEST'
        | 'UNKNOWN_TOKEN'
        | 'INVALID_NUMBER'
        | 'TOO_MANY_DIGITS'
        | 'INVALID_SEQUENCE';
    }
  /** `operator` es la operación a la que le falta un número; se omite si falta el primero. */
  | { code: 'INCOMPLETE_SEQUENCE'; operator?: Operator };

/** Errores que solo se conocen al calcular una petición válida. */
export interface CalculationDomainError {
  code: 'DIVISION_BY_ZERO' | 'ZERO_AMOUNT' | 'RESULT_OUT_OF_RANGE';
}

export type CalculationError = CalculationRequestError | CalculationDomainError;

export type CalculationResponse =
  | { ok: true; result: CalculationResult }
  | { ok: false; error: CalculationError };

export type ParsedCalculationRequest =
  | { ok: true; request: CalculationRequest }
  | { ok: false; error: CalculationRequestError };

const MAX_DIGITS = 15;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOperator(value: unknown): value is Operator {
  return value === '+' || value === '-' || value === '*' || value === '/';
}

/** Cuenta enteros y decimales, incluido el cero inicial de 0,5 y los ceros que oculta el exponente. */
function countDigits(value: number): number {
  const [mantissa = '', exponent = '0'] = String(Math.abs(value)).split('e');
  return mantissa.replace('.', '').length + Math.abs(Number(exponent));
}

function numberError(value: number): CalculationRequestError | null {
  if (!Number.isFinite(value)) return { code: 'INVALID_NUMBER' };
  if (countDigits(value) > MAX_DIGITS) return { code: 'TOO_MANY_DIGITS' };
  return null;
}

function parseTokens(values: unknown[]): CalculationToken[] | CalculationRequestError {
  const tokens: CalculationToken[] = [];
  for (const value of values) {
    if (typeof value === 'number') {
      const error = numberError(value);
      if (error) return error;
      tokens.push(value);
    } else if (isOperator(value) || value === '%') {
      tokens.push(value);
    } else {
      return { code: 'UNKNOWN_TOKEN' };
    }
  }
  return tokens;
}

function sequenceError(
  tokens: CalculationToken[],
  allowPendingOperator: boolean,
): CalculationRequestError | null {
  let previous: CalculationToken | undefined;

  const missingNumber = (): CalculationRequestError =>
    isOperator(previous)
      ? { code: 'INCOMPLETE_SEQUENCE', operator: previous }
      : { code: 'INCOMPLETE_SEQUENCE' };

  for (const token of tokens) {
    const needsNumber = previous === undefined || isOperator(previous);
    if (typeof token === 'number') {
      if (!needsNumber) return { code: 'INVALID_SEQUENCE' };
    } else {
      if (needsNumber) return missingNumber();
      if (token === '%' && previous === '%') return { code: 'INVALID_SEQUENCE' };
    }
    previous = token;
  }

  if (previous === undefined) return missingNumber();
  if (isOperator(previous) && !allowPendingOperator) return missingNumber();
  return null;
}

/** Valida el cuerpo ya deserializado. Un JSON ilegible también debe responder MALFORMED_REQUEST. */
export function parseCalculationRequest(body: unknown): ParsedCalculationRequest {
  const fail = (error: CalculationRequestError): ParsedCalculationRequest => ({ ok: false, error });
  const malformed = fail({ code: 'MALFORMED_REQUEST' });

  if (!isRecord(body)) return malformed;
  const { operation, tokens: rawTokens, percent, ...unknownFields } = body;
  if (Object.keys(unknownFields).length > 0 || !Array.isArray(rawTokens)) return malformed;

  switch (operation) {
    case 'evaluate':
    case 'preview':
    case 'add-vat':
    case 'remove-vat': {
      if ('percent' in body) return malformed;
      const tokens = parseTokens(rawTokens);
      if (!Array.isArray(tokens)) return fail(tokens);
      const error = sequenceError(tokens, operation === 'preview');
      return error ? fail(error) : { ok: true, request: { operation, tokens } };
    }
    case 'discount': {
      if (typeof percent !== 'number') return malformed;
      const tokens = parseTokens(rawTokens);
      if (!Array.isArray(tokens)) return fail(tokens);
      const error = numberError(percent) ?? sequenceError(tokens, false);
      return error ? fail(error) : { ok: true, request: { operation, tokens, percent } };
    }
    default:
      return malformed;
  }
}
