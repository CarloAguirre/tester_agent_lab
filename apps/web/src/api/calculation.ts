// Cliente de POST /api/calculate. Aquí se valida la respuesta; la interfaz confía en el tipo.

import type { CalculationError, CalculationResponse, CalculationResult } from '@test-app/contracts';
import type { CalculationPort } from '../services/calculationPort';

/** Sin límite, una petición colgada dejaría el teclado en espera. */
const TIMEOUT_MS = 10_000;

const ERROR_CODES: Record<CalculationError['code'], true> = {
  MALFORMED_REQUEST: true,
  UNKNOWN_TOKEN: true,
  INVALID_NUMBER: true,
  TOO_MANY_DIGITS: true,
  INVALID_SEQUENCE: true,
  INCOMPLETE_SEQUENCE: true,
  DIVISION_BY_ZERO: true,
  ZERO_AMOUNT: true,
  RESULT_OUT_OF_RANGE: true,
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const hasNumbers = (value: Record<string, unknown>, names: string[]) =>
  names.every((name) => Number.isFinite(value[name]));

function isResult(value: unknown): value is CalculationResult {
  if (!isRecord(value)) return false;
  const { kind, expression, breakdown } = value;
  if (typeof expression !== 'string' || !hasNumbers(value, ['value'])) return false;
  switch (kind) {
    case 'basica':
      return true;
    case 'iva':
      return (
        isRecord(breakdown) &&
        (breakdown.direction === 'add' || breakdown.direction === 'remove') &&
        hasNumbers(breakdown, ['net', 'vat', 'total'])
      );
    case 'dto':
      return isRecord(breakdown) && hasNumbers(breakdown, ['base', 'percent', 'discount', 'total']);
    default:
      return false;
  }
}

const isError = (value: unknown): value is CalculationError =>
  isRecord(value) && typeof value.code === 'string' && Object.hasOwn(ERROR_CODES, value.code);

/** 400 y 422 traen errores tipados; cualquier otra combinación es una falla del servicio. */
function parseResponse(status: number, body: unknown): CalculationResponse {
  if (isRecord(body)) {
    const { ok, result, error } = body;
    if (status === 200 && ok === true && isResult(result)) return { ok, result };
    if ((status === 400 || status === 422) && ok === false && isError(error)) return { ok, error };
  }
  throw new Error(`Respuesta de cálculo inválida (HTTP ${status})`);
}

export function createCalculationClient(): CalculationPort {
  return {
    async calculate(request) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      try {
        const response = await fetch('/api/calculate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(request),
          signal: controller.signal,
        });
        return parseResponse(response.status, await response.json());
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
