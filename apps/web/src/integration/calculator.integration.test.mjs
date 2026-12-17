// La interfaz completa contra la API compilada, por HTTP real. `npm test` compila la API antes.
import { createServer } from 'node:http';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, createElement } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../api/dist/app.js';
import App from '../App';
import { createCalculationClient } from '../api/calculate';

const COMMUNICATION_ERROR = 'No se pudo calcular. Revisa tu conexión e inténtalo de nuevo.';

// --- Servidores ---

const nodeFetch = globalThis.fetch;
const servers = [];

async function listen(server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}`;
}

const close = server =>
  new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  });

let api;
let brokenGateway;
let offline;

/** Origen que atiende las rutas relativas de la página. */
let origin;
/** Comandos enviados, en orden. */
let requests = [];
/** Textos que llegaron al portapapeles, en orden. */
let copied = [];

beforeAll(async () => {
  api = await listen(createApp());
  brokenGateway = await listen(
    createServer((_req, res) => {
      res.writeHead(502, { 'Content-Type': 'text/html' });
      res.end('<h1>Bad Gateway</h1>');
    }),
  );
  // Un puerto que estuvo en uso y ya no tiene quien responda.
  offline = await listen(createServer());
  await close(servers.pop());
});

afterAll(() => Promise.all(servers.map(close)));

beforeEach(() => {
  sessionStorage.clear();
  origin = api;
  requests = [];
  copied = [];
  // Node no resuelve rutas relativas ni acepta el AbortSignal de jsdom. El resto es la petición real.
  vi.stubGlobal('fetch', (path, { signal: _signal, ...init }) => {
    requests.push(JSON.parse(init.body).comando);
    return nodeFetch(origin + path, init);
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'clipboard');
  sessionStorage.clear();
});

// --- Lo que ve y hace la persona ---

const textOf = (selector, root = document) => root.querySelector(selector)?.textContent ?? '';
const display = () => textOf('#res');
const expression = () => textOf('#expr');
const message = () => textOf('#msg');
const showsResult = text => waitFor(() => expect(display()).toBe(text));

const button = name => screen.getByRole('button', { name });
const copyButton = () => document.querySelector('.copy .btn.pri');

const rowElements = () => [...document.querySelectorAll('.hist li.it')];
/** Chips, operación y resultado de cada fila, de la más reciente a la más antigua. */
const rows = () =>
  rowElements().map(row => [
    [...row.querySelectorAll('.chip')].map(chip => chip.textContent).join(' '),
    textOf('.e', row),
    textOf('.r', row),
  ]);
const showsRows = expected => waitFor(() => expect(rows()).toEqual(expected));

const breakdown = () =>
  [...document.querySelectorAll('.desg-row')].map(row => [
    ...[...row.querySelectorAll('span')].map(cell => cell.textContent),
    row.classList.contains('tot') ? 'resaltado' : '',
  ]);

const pressCtrl = key => fireEvent.keyDown(document.body, { key, ctrlKey: true });

function setupUser() {
  const user = userEvent.setup();
  // user-event instala su propio portapapeles en setup(); este lo reemplaza.
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async text => void copied.push(text) },
  });
  return user;
}

const client = createCalculationClient();

function open() {
  const user = setupUser();
  render(createElement(StrictMode, null, createElement(App, { port: client })));
  return user;
}

const SUM_ROW = ['Básica', '2 + 3', '$ 5'];

describe('cálculo con el teclado', () => {
  it('resuelve suma, IVA y descuento con una petición y una fila por cálculo', async () => {
    const user = open();
    await user.keyboard('2+3{Enter}');
    await showsResult('5');
    expect(expression()).toBe('2 + 3 =');
    expect(breakdown()).toEqual([]);
    pressCtrl('c');

    await user.keyboard('1000i');
    await showsResult('1.190');
    expect(breakdown()).toEqual([
      ['Neto', '$ 1.000', ''],
      ['IVA 19%', '$ 190', ''],
      ['Total', '$ 1.190', 'resaltado'],
    ]);
    pressCtrl('c');

    await user.keyboard('1000{Shift>}D{/Shift}15{Enter}');
    await showsResult('850');
    expect(breakdown()).toEqual([
      ['Monto base', '$ 1.000', ''],
      ['Descuento 15%', '− $ 150', ''],
      ['Total con descuento', '$ 850', 'resaltado'],
    ]);
    pressCtrl('c');

    await showsRows([
      ['Descuento', '1.000 − 15%', '$ 850'],
      ['IVA', '$ 1.000 + IVA 19% · IVA $ 190', '$ 1.190'],
      SUM_ROW,
    ]);
    expect(requests).toEqual(['evaluar', 'agregar_iva', 'evaluar']);
    await waitFor(() => expect(copied).toEqual(['$ 5', '$ 1.190', '$ 850']));
  });

  it('muestra el resultado parcial tras un operador y tras un porcentaje, sin registrarlo', async () => {
    const user = open();
    await user.keyboard('2+3*');
    await showsResult('5');
    await user.keyboard('4');
    expect(display()).toBe('4');
    await user.keyboard('=');
    await showsResult('14');
    await showsRows([['Básica', '2 + 3 × 4', '$ 14']]);

    await user.keyboard('200+10%');
    await showsResult('220');
    expect(rows()).toHaveLength(1);
  });

  it('aplica en orden las teclas escritas sin esperar los resultados', async () => {
    const user = open();
    await user.keyboard('2+3=*4=i');
    await showsResult('24');
    await showsRows([
      ['IVA', '$ 20 + IVA 19% · IVA $ 4', '$ 24'],
      ['Básica', '5 × 4', '$ 20'],
      SUM_ROW,
    ]);
  });
});

describe('cálculo con los botones', () => {
  it('el IVA opera sobre la operación en curso y el descuento sobre el resultado', async () => {
    const user = open();
    for (const name of ['8', '0', '0', 'Sumar (+)', '2', '0', '0', /^\+ IVA/]) {
      await user.click(button(name));
    }
    await showsResult('1.190');

    await user.click(button(/^Descuento/));
    expect(message()).toBe('Ingresa el % de descuento sobre $ 1.190 y presiona =');
    for (const name of ['1', '0', 'Calcular (Enter)']) await user.click(button(name));
    await showsResult('1.071');
    await showsRows([
      ['Descuento', '1.190 − 10%', '$ 1.071'],
      ['IVA', '$ 1.000 + IVA 19% · IVA $ 190', '$ 1.190'],
    ]);

    await user.click(copyButton());
    await waitFor(() => expect(copied).toEqual(['$ 1.071']));
  });

  it('un dígito después de un resultado comienza una operación nueva', async () => {
    const user = open();
    await user.keyboard('2+3=');
    await showsResult('5');
    await user.click(button('7'));
    expect(display()).toBe('7');
    expect(expression()).toBe('7');
  });

  it('reutiliza un resultado del historial en otra operación', async () => {
    const user = open();
    await user.keyboard('2+3=');
    await showsRows([SUM_ROW]);
    await user.keyboard('{Escape}');

    await user.click(within(rowElements()[0]).getByRole('button', { name: /^Usar/ }));
    expect(display()).toBe('5');
    await user.keyboard('*4=');
    await showsResult('20');
    await showsRows([['Básica', '5 × 4', '$ 20'], SUM_ROW]);
  });
});

describe('frases', () => {
  it.each([
    [
      'dos millones más IVA',
      '2.380.000',
      ['IVA Voz', '$ 2.000.000 + IVA 19% · IVA $ 380.000', '$ 2.380.000'],
    ],
    ['quince por ciento de ochenta mil', '12.000', ['Básica Voz', '15% × 80.000', '$ 12.000']],
    ['850 mil menos 15 por ciento', '722.500', ['Descuento Voz', '850.000 − 15%', '$ 722.500']],
    [
      'quitar IVA a 1.190.000',
      '1.000.000',
      ['IVA Voz', '$ 1.190.000 − IVA 19% · IVA $ 190.000', '$ 1.000.000'],
    ],
    ['120 horas por 45 mil', '5.400.000', ['Básica Voz', '120 × 45.000', '$ 5.400.000']],
    ['un millón dividido en tres', '333.333,33', ['Básica Voz', '1.000.000 ÷ 3', '333.333,33']],
  ])('«%s» se calcula en la API', async (phrase, result, row) => {
    const user = open();
    await user.click(button(`«${phrase}»`));
    await showsResult(result);
    expect(message()).toBe(`Escuché: «${phrase}»`);
    await showsRows([row]);
    expect(requests).toHaveLength(1);
  });
});

describe('lectura en voz alta', () => {
  it('lee el desglose del IVA calculado por la API', async () => {
    const spoken = [];
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        constructor(text) {
          this.text = text;
        }
      },
    );
    vi.stubGlobal('speechSynthesis', {
      speak: ({ text }) => spoken.push(text),
      cancel: () => undefined,
    });

    const user = open();
    await user.keyboard('l1000i');
    await showsResult('1.190');
    await waitFor(() =>
      expect(spoken).toEqual(['Lectura activada', '1.000 neto, 190 de IVA, total 1.190 pesos']),
    );
  });
});

describe('recuperación', () => {
  it.each([
    ['C', user => user.keyboard('{Escape}'), '', ''],
    ['Deshacer', async () => pressCtrl('z'), '1 ÷ 0', 'Se deshizo el último paso.'],
  ])('la división por cero no se registra y %s la recupera', async (_way, recover, expr, text) => {
    const user = open();
    await user.keyboard('1/0{Enter}');
    await showsResult('No se puede dividir por cero.');
    expect(message()).toBe('Revisa la operación o presiona C para empezar de nuevo.');
    expect(copyButton().disabled).toBe(true);
    expect(rows()).toEqual([]);

    await recover(user);
    expect(display()).toBe('0');
    expect(expression()).toBe(expr);
    expect(message()).toBe(text);
    expect(copyButton().disabled).toBe(false);

    await user.keyboard('{Escape}2+3=');
    await showsResult('5');
    await showsRows([SUM_ROW]);
  });

  it.each([
    ['no hay conexión', () => offline],
    ['responde un proxy sin la API', () => brokenGateway],
  ])('si %s conserva la entrada, y reintentar calcula una sola vez', async (_cause, failing) => {
    const user = open();
    origin = failing();
    await user.keyboard('2+3=');
    await waitFor(() => expect(message()).toBe(COMMUNICATION_ERROR));
    expect(display()).toBe('3');
    expect(expression()).toBe('2 + 3');
    expect(rows()).toEqual([]);

    origin = api;
    await user.keyboard('=');
    await showsResult('5');
    expect(message()).toBe('');
    await showsRows([SUM_ROW]);
  });
});

// Va al final: main.tsx monta la página una vez y no ofrece cómo desmontarla.
describe('página de producción', () => {
  it('main.tsx abre la calculadora ya conectada a la API', async () => {
    const root = document.createElement('div');
    root.id = 'root';
    document.body.append(root);
    await import('../main');
    await showsResult('0');

    const user = setupUser();
    await user.keyboard('1000i');
    await showsResult('1.190');
    await showsRows([['IVA', '$ 1.000 + IVA 19% · IVA $ 190', '$ 1.190']]);
  });
});
