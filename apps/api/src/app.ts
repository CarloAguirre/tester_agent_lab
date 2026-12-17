import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { CalculationResponse, HealthResponse } from '@test-app/contracts';
import { calculate } from './calculation/engine.js';
import { parseCalculationRequest, readBody } from './calculation/request.js';

const INVALID_REQUEST: CalculationResponse = { ok: false, error: { code: 'entrada_invalida' } };

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status);
  res.end(JSON.stringify(body));
}

async function handleCalculation(req: IncomingMessage, res: ServerResponse) {
  const text = await readBody(req);
  if (text === null) return sendJson(res, 413, INVALID_REQUEST);
  const request = parseCalculationRequest(text);
  if (!request) return sendJson(res, 400, INVALID_REQUEST);
  const response = calculate(request);
  sendJson(res, response.ok ? 200 : 422, response);
}

export function createApp() {
  return createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (req.method === 'GET' && req.url === '/api/health') {
      const body: HealthResponse = { status: 'ok' };
      sendJson(res, 200, body);
      return;
    }
    if (req.url === '/api/calculations') {
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        sendJson(res, 405, { error: 'Method not allowed' });
        return;
      }
      // Si el cliente corta la conexión a medio envío, la lectura falla y no queda a quién responder.
      handleCalculation(req, res).catch(() => res.destroy());
      return;
    }
    sendJson(res, 404, { error: 'Not found' });
  });
}
