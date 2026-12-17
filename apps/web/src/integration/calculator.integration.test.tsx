import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../api/src/app';
import { createCalculationClient } from '../api/calculation';
import App from '../App';

// La app y el cliente reales contra el servidor API real. Las cifras esperadas son literales.

// ---------- servidor ----------

let server: Server;
let apiUrl = '';
/** Dirección sin nadie escuchando: la conexión se rechaza de verdad. */
let deadUrl = '';
/** A dónde llegan las rutas relativas, como hace el proxy de Vite. */
let target = '';

async function start(instance: Server): Promise<string> {
  await new Promise<void>((done) => instance.listen(0, '127.0.0.1', done));
  return `http://127.0.0.1:${(instance.address() as AddressInfo).port}`;
}

async function stop(instance: Server): Promise<void> {
  const closed = new Promise<void>((done) => instance.close(() => done()));
  instance.closeAllConnections();
  await closed;
}

beforeAll(async () => {
  server = createApp();
  apiUrl = await start(server);
  const closed = createApp();
  deadUrl = await start(closed);
  await stop(closed);
});

afterAll(() => stop(server));

beforeEach(() => {
  sessionStorage.clear();
  target = apiUrl;
  const networkFetch = globalThis.fetch;
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) =>
    // El fetch de Node no admite rutas relativas ni el AbortSignal de jsdom.
    networkFetch(`${target}${path}`, { ...init, signal: null }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// ---------- interacción y lectura de la pantalla ----------

const renderApp = () => render(<App calculationPort={createCalculationClient()} />);

/** Teclea sin esperar respuestas. */
const press = (...keys: string[]) =>
  keys.forEach((key) =>
    fireEvent.keyDown(document.body, { key, shiftKey: key === 'D' || key === 'I' }),
  );

const text = (selector: string, root: ParentNode = document) =>
  root.querySelector(selector)?.textContent;
const texts = (selector: string, root: ParentNode = document) =>
  [...root.querySelectorAll(selector)].map((element) => element.textContent);

const screenState = () => ({
  display: text('.res'),
  expression: text('.expr'),
  breakdown: texts('.desg-row .v'),
  history: [...document.querySelectorAll('.hist li:not(.empty)')].map((row) => [
    ...texts('.chip', row),
    text('.e', row),
    text('.r', row),
  ]),
});

describe('calculadora con el servicio real', () => {
  it.each([
    [
      '2+3 Enter',
      [...'2+3', 'Enter'],
      {
        display: '5',
        expression: '2 + 3 =',
        breakdown: [],
        history: [['Básica', '2 + 3', '$ 5']],
      },
    ],
    [
      '1000 i',
      [...'1000i'],
      {
        display: '1.190',
        expression: '$ 1.000 + IVA 19% =',
        breakdown: ['$ 1.000', '$ 190', '$ 1.190'],
        history: [['IVA', '$ 1.000 + IVA 19% · IVA $ 190', '$ 1.190']],
      },
    ],
    [
      '1190 Mayús+I',
      [...'1190I'],
      {
        display: '1.000',
        expression: '$ 1.190 − IVA 19% =',
        breakdown: ['$ 1.000', '$ 190', '$ 1.190'],
        history: [['IVA', '$ 1.190 − IVA 19% · IVA $ 190', '$ 1.000']],
      },
    ],
    [
      '1000 Mayús+D 15 Enter',
      [...'1000D15', 'Enter'],
      {
        display: '850',
        expression: '1.000 − 15% =',
        breakdown: ['$ 1.000', '− $ 150', '$ 850'],
        history: [['Descuento', '1.000 − 15%', '$ 850']],
      },
    ],
    [
      '1/0 Enter',
      [...'1/0', 'Enter'],
      {
        display: 'No se puede dividir por cero.',
        expression: '1 ÷ 0',
        breakdown: [],
        history: [],
      },
    ],
  ])('%s, tecleado rápido, muestra lo que calcula el backend', async (_case, keys, expected) => {
    renderApp();
    press(...keys);
    await waitFor(() => expect(screenState()).toEqual(expected));
  });

  it('una cadena de cálculos tecleada sin pausas conserva el orden', async () => {
    renderApp();
    press(...'2+3=*4=+1=');
    await waitFor(() =>
      expect(screenState()).toEqual({
        display: '21',
        expression: '20 + 1 =',
        breakdown: [],
        history: [
          ['Básica', '20 + 1', '$ 21'],
          ['Básica', '5 × 4', '$ 20'],
          ['Básica', '2 + 3', '$ 5'],
        ],
      }),
    );
  });

  it('la vista previa muestra el resultado parcial sin registrarlo', async () => {
    renderApp();
    press(...'2+3*4+');
    await waitFor(() => expect(text('.res')).toBe('14'));
    expect(screenState().history).toEqual([]);
  });

  it('lo dictado da el mismo resultado que lo tecleado y también se encadena', async () => {
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: '«dos millones más IVA»' }));
    press(...'2000000i');
    const row = ['$ 2.000.000 + IVA 19% · IVA $ 380.000', '$ 2.380.000'];
    await waitFor(() =>
      expect(screenState()).toEqual({
        display: '2.380.000',
        expression: '$ 2.000.000 + IVA 19% =',
        breakdown: ['$ 2.000.000', '$ 380.000', '$ 2.380.000'],
        history: [
          ['IVA', ...row],
          ['IVA', 'Voz', ...row],
        ],
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: '«un millón dividido en tres»' }));
    press(...'*3=');
    await waitFor(() => expect(screenState().history).toHaveLength(4));
    expect(screenState().history[1]).toEqual(['Básica', 'Voz', '1.000.000 ÷ 3', '333.333,33']);
    expect(text('.res')).toBe('1.000.000');
  });

  it('sin conexión conserva la operación y al volver se puede reintentar', async () => {
    target = deadUrl;
    renderApp();
    press(...'2+3=');
    await waitFor(() => expect(text('.msg')).toMatch(/no está disponible/i));
    expect(screenState()).toEqual({
      display: '3',
      expression: '2 + 3',
      breakdown: [],
      history: [],
    });

    target = apiUrl;
    press('=');
    await waitFor(() => expect(text('.res')).toBe('5'));
    expect(screenState().history).toEqual([['Básica', '2 + 3', '$ 5']]);
  });

  // Va al final: main.tsx monta la app sin ofrecer cómo desmontarla.
  it('la entrada de producción está conectada al backend', async () => {
    const root = document.createElement('div');
    root.id = 'root';
    document.body.append(root);
    await act(async () => {
      await import('../main');
    });
    press(...'2+3=');
    await waitFor(() => expect(text('.res')).toBe('5'));
  });
});
