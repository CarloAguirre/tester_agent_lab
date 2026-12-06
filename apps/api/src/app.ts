import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isCreateTaskDto } from '@test-app/contracts';
import type { HealthResponse, Task } from '@test-app/contracts';

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status);
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 64 * 1024) {
      // Drain the request without retaining an oversized body.
      chunks.length = 0;
    } else {
      chunks.push(buffer);
    }
  }
  if (size > 64 * 1024) throw new Error('Request body too large');
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export function createApp() {
  const tasks: Task[] = [];

  return createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (req.method === 'GET' && req.url === '/api/health') {
      const body: HealthResponse = { status: 'ok' };
      sendJson(res, 200, body);
      return;
    }
    if (req.method === 'GET' && req.url === '/api/tasks') {
      sendJson(res, 200, tasks);
      return;
    }
    if (req.method === 'POST' && req.url === '/api/tasks') {
      let body: unknown;
      try {
        body = await readJson(req);
      } catch {
        sendJson(res, 400, { error: 'Invalid request body' });
        return;
      }
      if (!isCreateTaskDto(body)) {
        sendJson(res, 400, { error: 'Invalid title' });
        return;
      }
      const task: Task = {
        id: randomUUID(),
        title: body.title.trim(),
        completed: false,
      };
      tasks.push(task);
      sendJson(res, 201, task);
      return;
    }
    if (req.method === 'PATCH') {
      const match = /^\/api\/tasks\/([^/?]+)$/.exec(req.url ?? '');
      if (match) {
        const task = tasks.find((item) => item.id === match[1]);
        if (!task) {
          sendJson(res, 404, { error: 'Task not found' });
          return;
        }
        let body: unknown;
        try {
          body = await readJson(req);
        } catch {
          sendJson(res, 400, { error: 'Invalid request body' });
          return;
        }
        if (
          typeof body !== 'object' ||
          body === null ||
          !('completed' in body) ||
          typeof body.completed !== 'boolean'
        ) {
          sendJson(res, 400, { error: 'Invalid completed value' });
          return;
        }
        task.completed = body.completed;
        sendJson(res, 200, task);
        return;
      }
    }
    sendJson(res, 404, { error: 'Not found' });
  });
}
