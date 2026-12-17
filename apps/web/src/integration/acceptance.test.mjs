// Aceptación contra el prototipo versionado y la API compilada. `npm test` compila la API antes.
// jsdom no dibuja: esto no reemplaza la comparación de píxeles ni prueba el render en móvil.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../api/dist/app.js';
import App from '../App';
import { createCalculationClient } from '../api/calculate';

const here = dirname(fileURLToPath(import.meta.url));
const readText = path => readFileSync(resolve(here, path), 'utf8');
const mockup = readText('../../../../prototipo/design/maqueta.html');
const { scenarios } = JSON.parse(readText('../../../../prototipo/visual-checks.json'));

const nodeFetch = globalThis.fetch;
const client = createCalculationClient();
const originalShowModal = HTMLDialogElement.prototype.showModal;
let server;
/** Cuerpos enviados a la API, completos y en orden. */
let bodies = [];

beforeAll(async () => {
  server = createApp();
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  // jsdom no abre diálogos modales.
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute('open', '');
  };
});

afterAll(async () => {
  HTMLDialogElement.prototype.showModal = originalShowModal;
  await new Promise(done => {
    server.close(done);
    server.closeAllConnections();
  });
});

beforeEach(() => {
  sessionStorage.clear();
  bodies = [];
  // Node no resuelve rutas relativas ni acepta el AbortSignal de jsdom. El resto es la petición real.
  vi.stubGlobal('fetch', (path, { signal: _signal, ...init }) => {
    bodies.push(JSON.parse(init.body));
    return nodeFetch(`http://127.0.0.1:${server.address().port}${path}`, init);
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const open = () => render(createElement(App, { port: client }));

// --- Lo que ve la persona ---

const textOf = (selector, root = document) => root.querySelector(selector)?.textContent ?? '';
const textsOf = (selector, root = document) =>
  [...root.querySelectorAll(selector)].map(element => element.textContent);

const screenState = () => ({
  display: textOf('#res'),
  expression: textOf('#expr'),
  message: textOf('#msg'),
  copy: textsOf('.copy .btn'),
  copyDisabled: [...document.querySelectorAll('.copy .btn')].map(button => button.disabled),
  breakdown: [...document.querySelectorAll('.desg-row')].map(row => textsOf('span', row)),
  history: [...document.querySelectorAll('.hist li.it')].map(row => [
    ...textsOf('.chip', row),
    textOf('.e', row),
    textOf('.r', row),
  ]),
  dialog: textOf('dialog[open] h2'),
});

const INITIAL = {
  display: '0',
  expression: '',
  message: '',
  copy: ['Copiar $ 0', '0plano'],
  copyDisabled: [false, false],
  breakdown: [],
  history: [],
  dialog: '',
};

// --- Escenarios del gate visual ---

const EXPECTED = {
  arithmetic: {
    ...INITIAL,
    display: '5',
    expression: '2 + 3 =',
    copy: ['Copiar $ 5', '5plano'],
    history: [['Básica', '2 + 3', '$ 5']],
  },
  iva: {
    ...INITIAL,
    display: '1.190',
    expression: '$ 1.000 + IVA 19% =',
    copy: ['Copiar $ 1.190', '1190plano'],
    breakdown: [
      ['Neto', '$ 1.000'],
      ['IVA 19%', '$ 190'],
      ['Total', '$ 1.190'],
    ],
    history: [['IVA', '$ 1.000 + IVA 19% · IVA $ 190', '$ 1.190']],
  },
  discount: {
    ...INITIAL,
    display: '850',
    expression: '1.000 − 15% =',
    copy: ['Copiar $ 850', '850plano'],
    breakdown: [
      ['Monto base', '$ 1.000'],
      ['Descuento 15%', '− $ 150'],
      ['Total con descuento', '$ 850'],
    ],
    history: [['Descuento', '1.000 − 15%', '$ 850']],
  },
  'division-error': {
    ...INITIAL,
    display: 'No se puede dividir por cero.',
    expression: '1 ÷ 0',
    message: 'Revisa la operación o presiona C para empezar de nuevo.',
    copyDisabled: [true, true],
  },
  shortcuts: { ...INITIAL, dialog: 'Atajos de teclado' },
};

/** "Shift+/" es la tecla que escribe "?"; "Shift+D" escribe "D". */
function pressScenarioKey(combination) {
  const shiftKey = combination.startsWith('Shift+');
  const key = combination.replace('Shift+', '');
  fireEvent.keyDown(document.body, { key: shiftKey && key === '/' ? '?' : key, shiftKey });
}

describe('escenarios de visual-checks.json', () => {
  it.each(scenarios)('$id llega al estado completo esperado', async ({ id, keys }) => {
    open();
    expect(screenState()).toEqual(INITIAL);
    keys.forEach(pressScenarioKey);
    await waitFor(() => expect(screenState()).toEqual(EXPECTED[id]));
  });
});

// --- Paridad con la maqueta ---

/** Reglas en orden, con su @media: "@media(...) selector {declaraciones}". */
function cssRules(css, context = '') {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ');
  const rules = [];
  let depth = 0;
  let start = 0;
  let bodyStart = 0;
  for (let index = 0; index < text.length; index++) {
    if (text[index] === '{' && depth++ === 0) bodyStart = index + 1;
    if (text[index] !== '}' || --depth > 0) continue;
    const prelude = text.slice(start, bodyStart - 1).trim();
    const body = text.slice(bodyStart, index).trim();
    if (prelude.startsWith('@media')) rules.push(...cssRules(body, `${prelude} `));
    else rules.push(`${context}${prelude} {${body}}`);
    start = index + 1;
  }
  return rules;
}

describe('paridad con maqueta.html', () => {
  it('conserva sus reglas de estilo, incluidas las adaptables, el foco y el movimiento reducido', () => {
    // Solo las usa el diálogo de notas (CU-13), que no se desarrolla.
    const onlyInNotes = /^(@media\S+ )?(\.notes|\.tabs?|\.src|\.tag|\.stack|table)\b/;
    const expected = cssRules(/<style>([\s\S]*?)<\/style>/.exec(mockup)[1]).filter(
      rule => !onlyInNotes.test(rule),
    );
    expect(expected).toEqual(
      expect.arrayContaining([
        ':focus-visible {outline:2px solid var(--verde);outline-offset:2px}',
        '@media(max-width:860px) main {grid-template-columns:minmax(0,1fr)}',
        '@media(max-width:600px) .k {min-height:52px}',
        '@media(prefers-reduced-motion:reduce) * {animation:none!important;transition:none!important}',
      ]),
    );
    // #root no existe en la maqueta: se anula para que su contenido cuelgue de body.
    const actual = cssRules(readText('../styles.css'));
    expect(actual.filter(rule => rule !== '#root {display:contents}')).toEqual(expected);
  });

  it('el diálogo lista los mismos atajos, en el mismo orden', () => {
    const source = /const ATAJOS=\[(.*)\];/.exec(mockup)[1];
    const expected = [...source.matchAll(/\['([^']+)','([^']+)'\]/g)].map(([, name, keys]) => [
      name,
      keys,
    ]);
    expect(expected).toContainEqual(['Calcular', 'Enter o =']);

    open();
    const cells = textsOf('dialog .kb > span');
    const actual = expected.map((_, index) => cells.slice(index * 2, index * 2 + 2));
    expect(actual).toEqual(expected);
    expect(cells).toHaveLength(expected.length * 2);
  });
});

// --- Dictado de punta a punta ---

describe('dictado', () => {
  it('calcula en la API un descuento dictado y no le envía la frase', async () => {
    let recognition;
    vi.stubGlobal(
      'webkitSpeechRecognition',
      class {
        start() {
          recognition = this;
        }
        stop() {}
        abort() {}
      },
    );
    const phrase = '15% de descuento sobre 850.000';
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Dictar operación (tecla D)' }));
    act(() => {
      recognition.onstart();
      const result = Object.assign([{ transcript: phrase }], { isFinal: true });
      recognition.onresult({ results: [result] });
      recognition.onend();
    });

    await waitFor(() =>
      expect(screenState()).toEqual({
        ...INITIAL,
        display: '722.500',
        expression: '850.000 − 15% =',
        message: `Escuché: «${phrase}»`,
        copy: ['Copiar $ 722.500', '722500plano'],
        breakdown: [
          ['Monto base', '$ 850.000'],
          ['Descuento 15%', '− $ 127.500'],
          ['Total con descuento', '$ 722.500'],
        ],
        history: [['Descuento', 'Voz', '850.000 − 15%', '$ 722.500']],
      }),
    );
    expect(bodies).toEqual([
      {
        comando: 'evaluar',
        tokens: [
          { tipo: 'numero', origen: 'ingresado', valor: '850000' },
          { tipo: 'operador', operador: '-' },
          { tipo: 'numero', origen: 'ingresado', valor: '15' },
          { tipo: 'porcentaje' },
        ],
      },
    ]);
  });
});
