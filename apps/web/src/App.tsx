import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { TASK_TITLE_MAX_LENGTH, isCreateTaskDto } from '@test-app/contracts';
import type { Task } from '@test-app/contracts';
import { listTasks, createTask, updateTask } from './api/tasks';
import './tasks.css';

export default function App() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [title, setTitle] = useState('');
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    listTasks(controller.signal).then((items) => {
      if (controller.signal.aborted) return;
      setTasks(items);
      setLoaded(true);
    }).catch(() => {
      if (!controller.signal.aborted) setError('No se pudieron cargar las tareas.');
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [attempt]);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || loading || !loaded) return;
    const input = { title };
    if (!isCreateTaskDto(input)) {
      setError('Ingresa un título válido.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const task = await createTask(input);
      setTasks((current) => [...current, task]);
      setTitle('');
    } catch {
      setError('No se pudo crear la tarea. Intenta nuevamente.');
    } finally {
      setBusy(false);
    }
  }

  async function toggle(task: Task, completed: boolean) {
    if (busy || loading) return;
    setBusy(true);
    setError('');
    try {
      const updated = await updateTask(task.id, completed);
      setTasks((current) => current.map((item) => item.id === updated.id ? updated : item));
    } catch {
      setError('No se pudo actualizar la tarea. Intenta nuevamente.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="tasks-page">
      <header>
        <h1>Mis tareas</h1>
        <p>Organiza tus pendientes y marca tu progreso.</p>
      </header>
      <form className="tasks-form" onSubmit={add}>
        <label htmlFor="task-title">Nueva tarea</label>
        <div className="tasks-form-row">
          <input id="task-title" value={title} onChange={(event) => setTitle(event.target.value)}
            maxLength={TASK_TITLE_MAX_LENGTH} required disabled={busy || loading || !loaded} />
          <button type="submit" disabled={busy || loading || !loaded || !title.trim()}>Agregar</button>
        </div>
      </form>
      {error && <p role="alert" className="tasks-error">{error}</p>}
      {!loaded && !loading && <button onClick={() => setAttempt((n) => n + 1)}>Reintentar carga</button>}
      <section aria-labelledby="tasks-heading" aria-busy={loading || busy}>
        <h2 id="tasks-heading">Listado de tareas</h2>
        {loading ? <p role="status">Cargando tareas…</p> : loaded && (
          tasks.length === 0 ? <p role="status">No hay tareas todavía.</p> :
            <ul className="tasks-list">
              {tasks.map((task) => (
                <li key={task.id}>
                  <label className={task.completed ? 'task-completed' : undefined}>
                    <input type="checkbox" checked={task.completed} disabled={busy}
                      onChange={(event) => void toggle(task, event.target.checked)} />
                    <span>{task.title}</span>
                  </label>
                </li>
              ))}
            </ul>
        )}
      </section>
      {busy && <p role="status">Guardando cambios…</p>}
    </main>
  );
}
