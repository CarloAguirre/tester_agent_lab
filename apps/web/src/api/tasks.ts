import type { CreateTaskDto, Task } from '@test-app/contracts';

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, options);
  if (!response.ok) {
    throw new Error('La solicitud falló (' + response.status + ').');
  }
  return response.json() as Promise<T>;
}

export function listTasks(signal?: AbortSignal) {
  return request<Task[]>('/api/tasks', { signal });
}

export function createTask(input: CreateTaskDto) {
  return request<Task>('/api/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function updateTask(id: string, completed: boolean) {
  return request<Task>('/api/tasks/' + encodeURIComponent(id), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ completed }),
  });
}
