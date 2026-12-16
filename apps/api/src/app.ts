import { createServer } from 'node:http';
import type { HealthResponse } from '@test-app/contracts';

export function createApp() {
  return createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (req.method === 'GET' && req.url === '/api/health') {
      const body: HealthResponse = { status: 'ok' };
      res.writeHead(200);
      res.end(JSON.stringify(body));
      return;
    }
    if (req.method === 'GET' && req.url === '/api/status') {
      res.writeHead(200);
      res.end(JSON.stringify({ service: 'agent-lab', status: 'ready' }));
      return;
    }
    res.writeHead(404);
    res.end(JSON.stringify({ error: 'Not found' }));
  });
}
