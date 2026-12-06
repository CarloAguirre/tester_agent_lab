import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { isCreateTaskDto, TASK_TITLE_MAX_LENGTH } from '@test-app/contracts';
import type { Task } from '@test-app/contracts';
import { createTask, listTasks, updateTask } from './api/tasks';

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'Ocurrió un error inesperado.';
}

export default function App() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [title, setTitle] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadFailed(false);
    setError('');
    listTasks(controller.signal).then(data => {
      if (!controller.signal.aborted) setTasks(data);
    }).catch(err => {
      if (!controller.signal.aborted) {
        setLoadFailed(true);
        setError(message(err));
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [reload]);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || loading || loadFailed) return;
    const dto = { title };
    if (!isCreateTaskDto(dto)) {
      setError('Ingresa un título no vacío de hasta 120 caracteres.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const task = await createTask(dto);
      setTasks(previous => [...previous, task]);
      setTitle('');
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(task: Task, completed: boolean) {
    if (busy || loading || loadFailed) return;
    setBusy(true);
    setError('');
    try {
      const updated = await updateTask(task.id, completed);
      setTasks(previous => previous.map(item => item.id === updated.id ? updated : item));
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return <main style={{ fontFamily: 'system-ui, sans-serif', maxWidth: 680, margin: '24px auto', padding: 16, color: '#172033' }}>
    <header>
      <h1>TaskFlow</h1>
      <p>Organiza tus tareas y marca las que hayas completado.</p>
    </header>
    <form onSubmit={add} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'end', gap: 12, marginBlock: 24 }}>
      <label style={{ flex: '1 1 220px', minWidth: 0 }}>
        Nueva tarea
        <input value={title} onChange={event => setTitle(event.target.value)}
          maxLength={TASK_TITLE_MAX_LENGTH} required disabled={busy || loading || loadFailed}
          style={{ display: 'block', width: '100%', boxSizing: 'border-box', padding: 12, font: 'inherit', border: '1px solid #64748b', borderRadius: 6, marginTop: 6 }} />
      </label>
      <button type="submit" disabled={busy || loading || loadFailed}
        style={{ padding: '12px 20px', font: 'inherit', border: 0, borderRadius: 6, background: '#244a78', color: 'white' }}>Crear tarea</button>
    </form>
    {error && <p role="alert" style={{ color: '#a11a20', overflowWrap: 'anywhere' }}>{error}</p>}
    <section aria-labelledby="tasks-heading" aria-busy={loading || busy}>
      <h2 id="tasks-heading">Mis tareas</h2>
      {loading ? <p role="status">Cargando tareas…</p> : loadFailed ?
        <button type="button" onClick={() => setReload(value => value + 1)}>Reintentar</button> :
        tasks.length === 0 ? <p role="status">No hay tareas todavía. Crea una para comenzar.</p> :
        <ul style={{ listStyle: 'none', padding: 0, display: 'grid', gap: 10 }}>
          {tasks.map(task => <li key={task.id} style={{ border: '1px solid #cbd5e1', borderRadius: 8, padding: 12 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <input type="checkbox" checked={task.completed} disabled={busy}
                onChange={event => void toggle(task, event.target.checked)}
                style={{ width: 20, height: 20, flexShrink: 0 }} />
              <span style={{ overflowWrap: 'anywhere', minWidth: 0, textDecoration: task.completed ? 'line-through' : 'none' }}>{task.title}</span>
            </label>
          </li>)}
        </ul>}
    </section>
  </main>;
}
