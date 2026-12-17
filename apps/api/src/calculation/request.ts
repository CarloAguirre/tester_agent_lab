import type { IncomingMessage } from 'node:http';
import type {
  CalculationOperation,
  CalculationRequest,
  CalculationToken,
} from '@test-app/contracts';

const MAX_BODY_BYTES = 16 * 1024;

const OPERATIONS: readonly CalculationOperation[] = ['evaluar', 'agregar_iva', 'quitar_iva'];
const SYMBOLS: readonly CalculationToken[] = ['+', '-', '*', '/', '%'];

/**
 * Lee el cuerpo; devuelve null si supera el límite. El excedente se descarta
 * sin guardarlo, para que el cliente termine de enviar y reciba la respuesta.
 */
export async function readBody(req: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
  }
  return size <= MAX_BODY_BYTES ? Buffer.concat(chunks).toString('utf8') : null;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function parseToken(value: unknown): CalculationToken | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  return SYMBOLS.find((symbol) => symbol === value) ?? null;
}

/** Valida la forma de la solicitud; la sintaxis de la operación la valida el motor. */
export function parseCalculationRequest(text: string): CalculationRequest | null {
  const body = parseJson(text);
  if (typeof body !== 'object' || body === null) return null;
  if (!('operacion' in body) || !('tokens' in body) || !Array.isArray(body.tokens)) return null;

  const operacion = OPERATIONS.find((known) => known === body.operacion);
  if (!operacion) return null;

  const tokens: CalculationToken[] = [];
  for (const value of body.tokens) {
    const token = parseToken(value);
    if (token === null) return null;
    tokens.push(token);
  }
  return { operacion, tokens };
}
