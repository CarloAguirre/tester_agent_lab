import type { IncomingMessage, ServerResponse } from 'node:http';
import { parseCalculationRequest, type CalculationResponse } from '@test-app/contracts';
import { calculate } from './engine.js';

/** Holgado para una operación tecleada o dictada; también acota el costo del cálculo exacto. */
const MAX_BODY_BYTES = 16 * 1024;

function send(res: ServerResponse, status: number, body: CalculationResponse): void {
  res.writeHead(status);
  res.end(JSON.stringify(body));
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // El parser del contrato responde MALFORMED_REQUEST a un cuerpo undefined.
    return undefined;
  }
}

function respond(res: ServerResponse, text: string): void {
  const parsed = parseCalculationRequest(parseJson(text));
  if (!parsed.ok) return send(res, 400, parsed);

  const outcome = calculate(parsed.request);
  send(res, outcome.ok ? 200 : 422, outcome);
}

/** POST /api/calculate. No guarda ni registra la operación (RN-11). */
export function handleCalculate(req: IncomingMessage, res: ServerResponse): void {
  const chunks: Buffer[] = [];
  let size = 0;

  req.on('data', (chunk: Buffer) => {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
  });

  // El cuerpo excesivo se descarta, pero se lee hasta el final: responder antes podría cortar
  // la conexión sin que el cliente alcance a recibir el 413.
  req.on('end', () => {
    if (size > MAX_BODY_BYTES) {
      return send(res, 413, { ok: false, error: { code: 'MALFORMED_REQUEST' } });
    }
    respond(res, Buffer.concat(chunks).toString('utf8'));
  });
}
