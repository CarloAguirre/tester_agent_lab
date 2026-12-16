import { useEffect, useState } from 'react';

type LabState = 'loading' | 'error' | 'ready';

const labMessages: Record<LabState, string> = {
  loading: 'Cargando estado del laboratorio…',
  error: 'No se pudo obtener el estado del laboratorio.',
  ready: 'Laboratorio listo',
};

async function assertLabReady(signal: AbortSignal): Promise<void> {
  const response = await fetch('/api/status', { signal });
  if (!response.ok) throw new Error('API unavailable');
  const data: unknown = await response.json();
  if (
    typeof data !== 'object' || data === null
    || !('service' in data) || data.service !== 'agent-lab'
    || !('status' in data) || data.status !== 'ready'
  ) {
    throw new Error('Invalid status response');
  }
}

export default function App() {
  const [labState, setLabState] = useState<LabState>('loading');

  useEffect(() => {
    const controller = new AbortController();
    const settle = (next: LabState) => {
      if (!controller.signal.aborted) setLabState(next);
    };
    assertLabReady(controller.signal).then(() => settle('ready'), () => settle('error'));
    return () => controller.abort();
  }, []);

  return <main style={{ fontFamily: 'system-ui', maxWidth: 720, margin: '80px auto', padding: 24 }}>
    <h1>Tester Agent Lab</h1>
    <p>Proyecto base. Sin funcionalidades de negocio implementadas.</p>
    <p role={labState === 'error' ? 'alert' : 'status'}>{labMessages[labState]}</p>
  </main>;
}
