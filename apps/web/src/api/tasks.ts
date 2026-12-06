import type { CreateTaskDto, Task } from '@test-app/contracts';

function isTask(value: unknown): value is Task {
  return typeof value === 'object' && value !== null &&
    'id' in value && typeof value.id === 'string' &&
    'title' in value && typeof value.title === 'string' &&
    'completed' in value && typeof value.completed === 'boolean';
}

async function request(path: string, options?: RequestInit): Promise<unknown> {
  const response = await fetch(path, options);
  if (!response.ok) throw new Error('No se pudo completar la operación (HTTP ' + response.status + ').');
  return response.json();
}

function json(method: string, body: unknown): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

export async function listTasks(signal?: AbortSignal): Promise<Task[]> {
  const data = await request('/api/tasks', { signal });
  if (!Array.isArray(data) || !data.every(isTask)) throw new Error('Respuesta de tareas inválida.');
  return data;
}

export async function createTask(dto: CreateTaskDto): Promise<Task> {
  const data = await request('/api/tasks', json('POST', dto));
  if (!isTask(data)) throw new Error('Respuesta de tarea inválida.');
  return data;
}

export async function updateTask(id: string, completed: boolean): Promise<Task> {
  const data = await request('/api/tasks/' + encodeURIComponent(id), json('PATCH', { completed }));
  if (!isTask(data)) throw new Error('Respuesta de tarea inválida.');
  return data;
}
