import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { calculate } from '../dist/calculation/engine.js';
import { CALCULATOR_CONTEXT, keyEvent, startWeb } from './support/web.mjs';

// La maqueta se lee como texto y nunca se ejecuta. Estas pruebas no miden píxeles:
// esa comparación la hace ACC en Chromium.

const readRepoFile = (path) => readFile(new URL(`../../../${path}`, import.meta.url), 'utf8');

const web = await startWeb();
after(() => web.close());

const mockup = await readRepoFile('prototipo/design/maqueta.html');
const bodyStart = mockup.indexOf('<body>');
const scriptStart = mockup.indexOf('<script>', bodyStart);
const mockupBody = mockup.slice(bodyStart, scriptStart);
const mockupScript = mockup.slice(scriptStart);

const dictation = { status: () => 'available', subscribe: () => () => {}, toggle: () => {} };

async function renderApp(props) {
  const { default: App } = await web.load('/src/App.tsx');
  return renderToStaticMarkup(createElement(App, { dictation, ...props }));
}

const decode = (text) =>
  text
    .replaceAll('&quot;', '"')
    .replaceAll('&#x27;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');

const attributesOf = (source) =>
  Object.fromEntries(
    [...source.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, decode(value)]),
  );

const VOID_TAGS = new Set(['img']);

const nodesOf = (html) =>
  [...html.matchAll(/<(\/?)([a-z][\w-]*)([^>]*?)(\/?)>|([^<]+)/gi)].map(
    ([, closing, tag, attributes, selfClosing, text]) => {
      if (text !== undefined) return { kind: 'text', text: decode(text).trim() };
      if (closing) return { kind: 'close' };
      return {
        kind: 'open',
        tag,
        attributes: attributesOf(attributes),
        isEmpty: selfClosing !== '' || VOID_TAGS.has(tag),
      };
    },
  );

const classesOf = ({ attributes }) => (attributes.class ?? '').split(/\s+/).filter(Boolean);

/** Elementos con sus clases, ayuda e ícono, y textos, en el orden del documento. */
const outlineOf = (nodes) =>
  nodes.flatMap((node) => {
    if (node.kind === 'close') return [];
    if (node.kind === 'text') return node.text === '' ? [] : [`"${node.text}"`];
    const { title, href } = node.attributes;
    return [
      [node.tag, ...classesOf(node)].join('.') +
        (title ? ` [${title}]` : '') +
        (href ? ` ${href}` : ''),
    ];
  });

const outline = (html) => outlineOf(nodesOf(html));

/** Esquema del primer elemento con esa etiqueta y clase, con todo su contenido. */
function regionOf(html, tag, className) {
  const nodes = nodesOf(html);
  const start = nodes.findIndex(
    (node) =>
      node.kind === 'open' &&
      node.tag === tag &&
      (!className || classesOf(node).includes(className)),
  );
  assert.ok(start >= 0, `falta ${tag}.${className}`);
  let depth = 0;
  for (let index = start; index < nodes.length; index += 1) {
    const { kind, isEmpty } = nodes[index];
    if (kind === 'open' && !isEmpty) depth += 1;
    if (kind === 'close') depth -= 1;
    if (depth === 0) return outlineOf(nodes.slice(start, index + 1));
  }
  throw new Error(`${tag}.${className} no se cierra`);
}

const icon = (name) => `<svg class="i"><use href="#${name}"/></svg>`;

/** Filas de una lista de textos declarada en el script de la maqueta. */
function rowsIn(name) {
  const start = mockupScript.indexOf(`const ${name}=[`);
  assert.ok(start >= 0, `la maqueta no declara ${name}`);
  const source = mockupScript.slice(
    start + `const ${name}=`.length,
    mockupScript.indexOf('];', start) + 1,
  );
  return [...source.matchAll(/\[((?:'[^']*',?)+)\]/g)].map(([, row]) =>
    [...row.matchAll(/'([^']*)'/g)].map(([, value]) => value),
  );
}

function captureIn(source, pattern) {
  const match = source.match(pattern);
  assert.ok(match, `la maqueta no contiene ${pattern}`);
  return match[1];
}

test('each fixed region has the elements, classes, icons, help and texts of the mockup', async () => {
  const html = await renderApp();
  const regions = [
    ['header'],
    ['h1'],
    ['div', 'disp'],
    ['div', 'copy'],
    ['div', 'iva'],
    ['div', 'hist-h'],
    ['div', 'hist-f'],
    ['p', 'mk'],
    ['div', 'toast'],
    ['div', 'dh'],
  ];
  for (const [tag, className] of regions) {
    assert.deepEqual(
      regionOf(html, tag, className),
      regionOf(mockupBody, tag, className),
      `${tag}.${className}`,
    );
  }
});

test('the keypad has the keys, variants, icons and help of the mockup', async () => {
  const rows = rowsIn('KEYS');
  assert.equal(rows.length, 20);
  const keys = rows.map(([label, variant = '', , help = '']) => {
    const content = label === 'back' || label === 'undo' ? icon(label) : label;
    return `<button class="k ${variant}" title="${help}">${content}</button>`;
  });
  assert.deepEqual(
    regionOf(await renderApp(), 'div', 'pad'),
    outline(`<div class="pad">${keys.join('')}</div>`),
  );
});

test('the shortcuts table shows each action and key of the mockup (CU-12)', async () => {
  const rows = rowsIn('ATAJOS');
  assert.equal(rows.length, 15);
  const cells = rows.map(([action, keys]) => {
    const alternatives = keys.split(' o ').map((key) => `<kbd>${key}</kbd>`);
    return `<span>${action}</span><span>${alternatives.join(' o ')}</span>`;
  });
  assert.deepEqual(
    regionOf(await renderApp(), 'div', 'kb'),
    outline(`<div class="kb">${cells.join('')}</div>`),
  );
});

test('the examples and the empty history have the content of the mockup', async () => {
  const html = await renderApp();

  const [phrases] = rowsIn('EJ');
  assert.equal(phrases.length, 6);
  const intro = captureIn(mockupBody, /<div class="ejs"[^>]*>(<span>[^<]*<\/span>)<\/div>/);
  const note = captureIn(mockupScript, /'(<span>Simulan[^<]*<\/span>)'/);
  const buttons = phrases.map((phrase) => `<button class="ej">«${phrase}»</button>`);
  assert.deepEqual(
    regionOf(html, 'div', 'ejs'),
    outline(`<div class="ejs">${intro}${buttons.join('')}${note}</div>`),
  );

  const empty = captureIn(mockupScript, /`(<li class="empty">[\s\S]*?<\/li>)`/).replace(
    /\$\{ico\('(\w+)'\)\}/g,
    (_, name) => icon(name),
  );
  assert.deepEqual(regionOf(html, 'li', 'empty'), outline(empty));
});

test('the header buttons keep their name when the text is hidden under 600 px', async () => {
  const header = (await renderApp()).match(/<header>[\s\S]*?<\/header>/)[0];
  const names = [...header.matchAll(/<button\b([^>]*)>/g)].map(
    ([, source]) => attributesOf(source)['aria-label'],
  );
  assert.deepEqual(names, ['Leer resultado', 'Atajos', 'Notas v1']);
});

test('the stylesheet is that of the mockup, in the same order and without additions', async () => {
  const rulesOf = (css) =>
    css
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\s+/g, ' ')
      .replace(/ ?([{};,>]) ?/g, '$1')
      .trim()
      .split('}');
  const expected = rulesOf(mockup.match(/<style>([\s\S]*?)<\/style>/)[1]);
  assert.ok(expected.length > 100);
  assert.deepEqual(rulesOf(await readRepoFile('apps/web/src/styles.css')), expected);
});

test('the page loads the fonts and the viewport of the mockup', async () => {
  const headOf = (html) =>
    [...html.slice(0, html.indexOf('</head>')).matchAll(/<(link|meta)\b([^>]*)>/g)]
      .map(([, tag, source]) => ({ tag, ...attributesOf(source) }))
      .filter(({ tag, name }) => tag === 'link' || name === 'viewport');
  const expected = headOf(mockup);
  assert.equal(expected.length, 3);
  assert.deepEqual(headOf(await readRepoFile('apps/web/index.html')), expected);
});

/** Teclas de visual-checks.json con el valor que entrega el navegador. */
const BROWSER_KEYS = { 'Shift+D': 'D', 'Shift+/': '?' };

/** Presiona las teclas con el motor real y muestra la página resultante. */
async function runScenario(keys) {
  const { createCalculatorController } = await web.load('/src/calculator/useCalculator.ts');
  const { commandForKey } = await web.load('/src/calculator/keyboard.ts');
  const { initialState } = await web.load('/src/calculator/state.ts');
  const { createHistoryStore } = await web.load('/src/history/store.ts');
  const storage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const history = createHistoryStore({
    getStorage: () => storage,
    now: () => new Date(2026, 11, 16, 17, 26),
  });
  const controller = createCalculatorController({
    port: { calculate: async (request) => calculate(request) },
    history,
    speech: { read: () => {} },
    initialState,
  });

  let opensShortcuts = false;
  for (const name of keys) {
    const command = commandForKey(keyEvent(BROWSER_KEYS[name] ?? name), CALCULATOR_CONTEXT);
    assert.ok(command, `la tecla ${name} no tiene acción`);
    if (command.type === 'openShortcuts') opensShortcuts = true;
    else controller.dispatch(command);
    await new Promise((resolve) => setImmediate(resolve));
  }
  return {
    opensShortcuts,
    html: await renderApp({ history, initialState: controller.getState() }),
  };
}

const displayOf = ({ expression, result, tone = 'num', message = '' }) => `
  <div class="disp">
    <div class="disp-top">
      <button class="mic" title="Dictar operación (tecla D)">${icon('mic')}</button>
      <div class="expr num">${expression}</div>
    </div>
    <div class="res ${tone}">${result}</div>
    ${message || '<div class="msg"></div>'}
  </div>`;

const copyOf = (clp, plain) => `
  <div class="copy">
    <button class="btn pri">${icon('copy')}<span>Copiar ${clp}</span></button>
    <button class="btn sec" title="Copiar como número plano, sin símbolo ni puntos">
      <span>${plain}</span><small>plano</small>
    </button>
  </div>`;

const breakdownOf = (title, rows) => `
  <div class="desg">
    <div class="desg-h"><span>${title}</span><span>Clic en una cifra para copiarla</span></div>
    ${rows
      .map(
        ([label, amount, highlighted]) => `
          <div class="desg-row${highlighted ? ' tot' : ''}">
            <span>${label}</span><span class="v num">${amount}</span>
            <button class="ic">${icon('copy')}</button>
          </div>`,
      )
      .join('')}
  </div>`;

const recordOf = (kind, label, operation, amount) => `
  <ol><li class="it">
    <div class="meta">
      <span class="chip ${kind}">${label}</span><span class="num">17:26</span>
    </div>
    <div class="e num">${operation}</div>
    <div class="r num">${amount}</div>
    <div class="acts">
      <button class="use">Usar</button><button class="ic">${icon('copy')}</button>
    </div>
  </li></ol>`;

/** Pantalla que muestra la maqueta al terminar cada escenario de ACC. */
const SCENARIOS = {
  arithmetic: {
    display: displayOf({ expression: '2 + 3 =', result: '5' }),
    copy: copyOf('$ 5', '5'),
    record: recordOf('basica', 'Básica', '2 + 3', '$ 5'),
  },
  iva: {
    display: displayOf({ expression: '$ 1.000 + IVA 19% =', result: '1.190' }),
    copy: copyOf('$ 1.190', '1190'),
    breakdown: breakdownOf('Agregaste IVA a un monto neto', [
      ['Neto', '$ 1.000'],
      ['IVA 19%', '$ 190'],
      ['Total', '$ 1.190', true],
    ]),
    record: recordOf('iva', 'IVA', '$ 1.000 + IVA 19% · IVA $ 190', '$ 1.190'),
  },
  discount: {
    display: displayOf({ expression: '1.000 − 15% =', result: '850' }),
    copy: copyOf('$ 850', '850'),
    breakdown: breakdownOf('Descuento 15%', [
      ['Monto base', '$ 1.000'],
      ['Descuento 15%', '− $ 150'],
      ['Total con descuento', '$ 850', true],
    ]),
    record: recordOf('dto', 'Descuento', '1.000 − 15%', '$ 850'),
  },
  'division-error': {
    display: displayOf({
      expression: '1 ÷ 0',
      result: 'No se puede dividir por cero.',
      tone: 'err',
      message: `<div class="msg err">${icon('alert')}<span>Revisa la operación o presiona C para empezar de nuevo.</span></div>`,
    }),
    copy: copyOf('$ 0', '0'),
  },
  shortcuts: {
    display: displayOf({ expression: '', result: '0' }),
    copy: copyOf('$ 0', '0'),
    opensShortcuts: true,
  },
};

test('the keys of each ACC scenario lead to the screen of the mockup', async () => {
  const { scenarios } = JSON.parse(await readRepoFile('prototipo/visual-checks.json'));
  assert.deepEqual(scenarios.map(({ id }) => id), Object.keys(SCENARIOS));

  for (const { id, keys } of scenarios) {
    const expected = SCENARIOS[id];
    const { html, opensShortcuts } = await runScenario(keys);
    assert.deepEqual(regionOf(html, 'div', 'disp'), outline(expected.display), id);
    assert.deepEqual(regionOf(html, 'div', 'copy'), outline(expected.copy), id);
    assert.equal(opensShortcuts, expected.opensShortcuts ?? false, id);

    if (expected.breakdown) {
      assert.deepEqual(regionOf(html, 'div', 'desg'), outline(expected.breakdown), id);
    } else {
      assert.equal(html.includes('class="desg"'), false, id);
    }
    if (expected.record) {
      assert.deepEqual(regionOf(html, 'ol'), outline(expected.record), id);
    } else {
      assert.ok(regionOf(html, 'ol').includes('"Aún no hay cálculos"'), id);
    }
  }
});
