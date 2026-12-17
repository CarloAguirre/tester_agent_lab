import { createServer } from 'node:http';
import type { HealthResponse } from '@test-app/contracts';
import { handleCalculate } from './calculation/route.js';

export function createApp() {
  return createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (req.method === 'GET' && req.url === '/api/health') {
      const body: HealthResponse = { status: 'ok' };
      res.writeHead(200);
      res.end(JSON.stringify(body));
      return;
    }
    if (req.method === 'POST' && req.url === '/api/calculate') {
      handleCalculate(req, res);
      return;
    }
    res.writeHead(404);
    res.end(JSON.stringify({ error: 'Not found' }));
  });
}
