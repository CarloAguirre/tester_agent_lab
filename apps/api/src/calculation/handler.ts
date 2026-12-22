import type { IncomingMessage, ServerResponse } from 'node:http';
import { createCalculationError, parseCalculationRequest, type CalculationResponse } from '@test-app/contracts';
import { calculate } from './engine.js';

/**
 * Tope del cuerpo. Una operación tecleada ocupa cientos de bytes; el tope también acota el tamaño
 * de los números exactos que maneja el motor.
 */
const MAX_BODY_BYTES = 16 * 1024;

const ENTRADA_INVALIDA: CalculationResponse = { error: createCalculationError('ENTRADA_INVALIDA') };

interface Reply {
  status: number;
  body: unknown;
}

/**
 * POST /api/calculate (KC.001). Sin estado. RN-11: el cuerpo y los tokens no se guardan ni se
 * registran. Los errores nunca incluyen la entrada, mensajes de excepción ni trazas.
 */
export function handleCalculate(req: IncomingMessage, res: ServerResponse): void {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    send(res, { status: 405, body: ENTRADA_INVALIDA });
    return;
  }
  readBody(req)
    .then(text => send(res, text === null ? { status: 413, body: ENTRADA_INVALIDA } : reply(text)))
    .catch(() => {
      // Un rechazo sin capturar terminaría el proceso.
      if (!res.headersSent) send(res, { status: 500, body: { error: 'Internal server error' } });
    });
}

/** Del texto del cuerpo al estado HTTP y la respuesta del contrato. */
function reply(text: string): Reply {
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    return { status: 400, body: ENTRADA_INVALIDA };
  }
  const request = parseCalculationRequest(input);
  if (!request.ok) return { status: 400, body: { error: request.error } };

  const response = calculate(request.value);
  // El motor solo responde errores de una solicitud válida que no tiene resultado.
  return { status: 'error' in response ? 422 : 200, body: response };
}

function send(res: ServerResponse, { status, body }: Reply): void {
  res.writeHead(status);
  res.end(JSON.stringify(body));
}

/**
 * Lee el cuerpo completo; null si supera el tope, con o sin Content-Length. El exceso se lee y se
 * descarta sin acumularlo, para que el cliente termine de enviar y reciba la respuesta.
 */
function readBody(req: IncomingMessage): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let tooLarge = Number(req.headers['content-length']) > MAX_BODY_BYTES;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) tooLarge = true;
      if (!tooLarge) chunks.push(chunk);
    });
    req.on('end', () => resolve(tooLarge ? null : Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
