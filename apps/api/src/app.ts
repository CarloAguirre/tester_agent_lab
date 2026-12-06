import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { isCreateTaskDto } from '@test-app/contracts';
import type { HealthResponse, Task } from '@test-app/contracts';

export function createApp() {
  const tasks = new Map<string, Task>();

  return createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (req.method === 'GET' && req.url === '/api/health') {
      const body: HealthResponse = { status: 'ok' };
      res.writeHead(200);
      res.end(JSON.stringify(body));
      return;
    }
    if (req.method === 'GET' && req.url === '/api/tasks') {
      res.writeHead(200);
      res.end(JSON.stringify([...tasks.values()]));
      return;
    }
    if (req.method === 'POST' && req.url === '/api/tasks') {
      let body: unknown;
      try {
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of req) {
          const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          size += buffer.length;
          if (size <= 16384) chunks.push(buffer);
        }
        if (size > 16384) throw new Error('Request too large');
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        res.writeHead(400);
        res.end(JSON.stringify({ error: 'Invalid request body' }));
        return;
      }
      if (!isCreateTaskDto(body)) {
        res.writeHead(400);
        res.end(JSON.stringify({ error: 'Title must be non-empty and at most 120 characters' }));
        return;
      }
      const task: Task = { id: randomUUID(), title: body.title.trim(), completed: false };
      tasks.set(task.id, task);
      res.writeHead(201);
      res.end(JSON.stringify(task));
      return;
    }
    res.writeHead(404);
    res.end(JSON.stringify({ error: 'Not found' }));
  });
}
