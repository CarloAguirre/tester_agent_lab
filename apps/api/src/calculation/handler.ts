import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  parseCalculationRequest,
  type CalculationResponse,
  type CalculationServiceError,
} from '@test-app/contracts';
import { calculate } from './engine.js';

/** Holgado: una petición compacta en los límites del contrato ocupa menos de 16 KiB. */
const MAX_BODY_BYTES = 64 * 1024;

const INVALID_REQUEST: CalculationResponse = { ok: false, error: { codigo: 'peticion_invalida' } };

export function handleCalculate(req: IncomingMessage, res: ServerResponse): void {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    send(res, 405, INVALID_REQUEST);
    return;
  }

  let chunks: Buffer[] = [];
  let size = 0;
  req.on('data', (chunk: Buffer) => {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    else chunks = [];
  });
  // El exceso se descarta, pero se lee hasta el final: cortar antes la conexión
  // puede impedir que el cliente reciba el 413. Si el cliente aborta, 'end' no llega.
  req.on('end', () => {
    if (size > MAX_BODY_BYTES) {
      send(res, 413, INVALID_REQUEST);
      return;
    }
    const response = respond(Buffer.concat(chunks).toString('utf8'));
    send(res, response.ok ? 200 : errorStatus(response.error), response);
  });
}

function respond(text: string): CalculationResponse {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return INVALID_REQUEST;
  }
  const parsed = parseCalculationRequest(body);
  return parsed.ok ? calculate(parsed.peticion) : parsed;
}

function errorStatus({ codigo }: CalculationServiceError): number {
  return codigo === 'peticion_invalida' ? 400 : 422;
}

function send(res: ServerResponse, status: number, body: CalculationResponse): void {
  res.writeHead(status);
  res.end(JSON.stringify(body));
}
