import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { failure, iva, loadCalculator, startWeb } from './support/web.mjs';

const web = await startWeb();
after(() => web.close());

const readRepoFile = (path) => readFile(new URL(`../../../${path}`, import.meta.url), 'utf8');

async function renderApp(props) {
  const { default: App } = await web.load('/src/App.tsx');
  return renderToStaticMarkup(createElement(App, props));
}

const decode = (text) =>
  text
    .replaceAll('&quot;', '"')
    .replaceAll('&#x27;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');

const textOf = (html) => decode(html.replace(/<[^>]*>/g, '')).trim();

const attributesOf = (source) =>
  Object.fromEntries(
    [...source.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, decode(value)]),
  );

const buttonsOf = (html) =>
  [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map(([, source, content]) => {
    const attributes = attributesOf(source);
    return {
      attributes,
      classes: (attributes.class ?? '').split(/\s+/),
      text: textOf(content),
      name: attributes['aria-label'] ?? textOf(content),
    };
  });

const withClass = (buttons, name) => buttons.filter(({ classes }) => classes.includes(name));

/** Solo para bloques sin otro div dentro, como el resultado y el mensaje. */
function blockOf(html, className) {
  const match = html.match(
    new RegExp(`<div\\b([^>]*\\bclass="${className}(?:\\s[^"]*)?"[^>]*)>([\\s\\S]*?)</div>`),
  );
  assert.ok(match, `falta el bloque ${className}`);
  return { attributes: attributesOf(match[1]), text: textOf(match[2]) };
}

function dialogOf(html, title) {
  const dialog = [...html.matchAll(/<dialog\b[^>]*>([\s\S]*?)<\/dialog>/g)]
    .map(([, content]) => content)
    .find((content) => textOf(content.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/)?.[1] ?? '') === title);
  assert.ok(dialog, `falta el diálogo ${title}`);
  return dialog;
}

const symbolsOf = (html) =>
  Object.fromEntries(
    [...html.matchAll(/<symbol\b([^>]*)>([\s\S]*?)<\/symbol>/g)].map(([, source, content]) => {
      const { id, viewBox } = attributesOf(source);
      const shapes = [...content.matchAll(/<(\w+)\b([^>]*)>/g)].map(([, tag, attributes]) => ({
        tag,
        ...attributesOf(attributes),
      }));
      return [id, { viewBox, shapes }];
    }),
  );

const normalizeCss = (css) =>
  css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/ ?([{};,>()]) ?/g, '$1')
    .replace(/: /g, ':')
    .replaceAll(';}', '}')
    .toLowerCase()
    .trim();

/** Una entrada por regla; las de @media llevan su condición como prefijo. */
function cssRules(css, condition = '') {
  const rules = [];
  let depth = 0;
  let start = 0;
  let open = 0;
  for (let index = 0; index < css.length; index += 1) {
    if (css[index] === '{') {
      if (depth === 0) open = index;
      depth += 1;
    } else if (css[index] === '}') {
      depth -= 1;
      if (depth > 0) continue;
      const selector = css.slice(start, open);
      const body = css.slice(open + 1, index);
      if (selector.startsWith('@media')) rules.push(...cssRules(body, `${selector} `));
      else rules.push(`${condition}${selector}{${body}}`);
      start = index + 1;
    }
  }
  return rules;
}

test('the page is titled k-Calc', async () => {
  const html = await readRepoFile('apps/web/index.html');
  assert.equal(html.match(/<title>([^<]*)<\/title>/)?.[1], 'k-Calc');
});

test('the screen shows the texts and controls of the mockup', async () => {
  const html = await renderApp();
  const buttons = buttonsOf(html);

  assert.equal(
    textOf(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? ''),
    'Calcula, agrega o quita IVA y copia el resultado.',
  );
  assert.deepEqual(
    withClass(buttons, 'ghost').map(({ text }) => text).slice(0, 3),
    ['Leer resultado', 'Atajos', 'Notas v1'],
  );
  assert.deepEqual(
    withClass(buttons, 'kiva').map(({ text }) => text),
    ['+ IVAneto → total', '− IVAtotal → neto', 'Descuento% sobre monto'],
  );
  assert.deepEqual(
    withClass(buttons, 'btn').map(({ text }) => text),
    ['Copiar $ 0', '0plano'],
  );
  assert.deepEqual(
    withClass(buttons, 'ej').map(({ text }) => text),
    [
      '«dos millones más IVA»',
      '«quince por ciento de ochenta mil»',
      '«850 mil menos 15 por ciento»',
      '«quitar IVA a 1.190.000»',
      '«120 horas por 45 mil»',
      '«un millón dividido en tres»',
    ],
  );
  assert.ok(
    textOf(html).includes(
      'Maqueta v1 para validar con Administración y Finanzas. Los montos son de ejemplo.',
    ),
  );
});

test('the keypad has the 4×5 keys of the mockup in order', async () => {
  const keys = withClass(buttonsOf(await renderApp()), 'k');
  assert.deepEqual(keys.map(({ name }) => name), [
    'Borrar todo (Esc)', 'Borrar último (Retroceso)', 'Porcentaje (%)', 'Dividir (/)',
    '7', '8', '9', 'Multiplicar (*)',
    '4', '5', '6', 'Restar (-)',
    '1', '2', '3', 'Sumar (+)',
    'Deshacer (Ctrl + Z)', '0', 'Coma decimal (, o .)', 'Calcular (Enter)',
  ]);
});

test('each key stays highlighted for its own time when typing fast', async (t) => {
  const { createFlashes } = await web.load('/src/calculator/useCalculator.ts');
  const { Keypad } = await web.load('/src/components/Keypad.tsx');
  t.mock.timers.enable({ apis: ['setTimeout'] });

  const flashes = createFlashes();
  const highlighted = () => {
    const html = renderToStaticMarkup(
      createElement(Keypad, { flashed: flashes.current(), onAction: () => {} }),
    );
    return withClass(buttonsOf(html), 'flash').map(({ name }) => name);
  };

  assert.deepEqual(highlighted(), []);
  flashes.flash('2', 120);
  t.mock.timers.tick(50);
  flashes.flash('+', 120);
  assert.deepEqual(highlighted(), ['2', 'Sumar (+)']);
  t.mock.timers.tick(70);
  assert.deepEqual(highlighted(), ['Sumar (+)']);
  t.mock.timers.tick(50);
  assert.deepEqual(highlighted(), []);
});

const dictationWith = (status) => ({
  status: () => status,
  subscribe: () => () => {},
  toggle: () => {},
});

test('the microphone shows whether it is available, listening or unavailable (P-05)', async () => {
  const cases = [
    ['available', 'Dictar operación (tecla D)', false, false, '#mic'],
    ['listening', 'Detener dictado', true, false, '#mic'],
    ['unavailable', 'Dictado no disponible', false, true, '#micoff'],
  ];
  for (const [status, name, highlighted, disabled, icon] of cases) {
    const html = await renderApp({ dictation: dictationWith(status) });
    const [mic] = withClass(buttonsOf(html), 'mic');
    assert.equal(mic.name, name);
    assert.equal(mic.classes.includes('on'), highlighted, status);
    assert.equal(mic.attributes['aria-disabled'] === 'true', disabled, status);
    // Debe recibir la pulsación que muestra por qué no está disponible (CU-09 A4).
    assert.equal('disabled' in mic.attributes, false, status);
    const content = html.match(/<button\b[^>]*class="mic[^>]*>([\s\S]*?)<\/button>/)[1];
    assert.equal(content.match(/<use href="([^"]*)"/)?.[1], icon, status);
  }
});

test('Leer resultado starts off and shows when it is on (CU-10)', async () => {
  const pressedIn = (html) =>
    buttonsOf(html).find(({ name }) => name === 'Leer resultado').attributes['aria-pressed'];
  assert.equal(pressedIn(await renderApp()), 'false');

  const speech = {
    enabled: () => true,
    subscribe: () => () => {},
    toggle: () => 'Lectura del resultado desactivada',
    read: () => {},
  };
  assert.equal(pressedIn(await renderApp({ speech })), 'true');
});

test('each example is a button that delivers its phrase', async () => {
  const { VoiceExamples } = await web.load('/src/components/VoiceExamples.tsx');
  const delivered = [];
  const examples = VoiceExamples({ onPhrase: (phrase) => delivered.push(phrase) });
  for (const child of examples.props.children.flat()) {
    if (child.type === 'button') child.props.onClick();
  }
  assert.deepEqual(delivered, [
    'dos millones más IVA',
    'quince por ciento de ochenta mil',
    '850 mil menos 15 por ciento',
    'quitar IVA a 1.190.000',
    '120 horas por 45 mil',
    'un millón dividido en tres',
  ]);
});

test('every button has an accessible name and the result and messages are announced', async () => {
  const html = await renderApp({ dictation: dictationWith('available') });
  const buttons = buttonsOf(html);
  assert.deepEqual(
    buttons.filter(({ name }) => !name).map(({ attributes }) => attributes),
    [],
  );
  assert.equal(withClass(buttons, 'mic')[0]?.name, 'Dictar operación (tecla D)');

  const result = blockOf(html, 'res');
  assert.equal(result.text, '0');
  assert.equal(result.attributes['aria-live'], 'polite');
  assert.equal(blockOf(html, 'msg').attributes['aria-live'], 'polite');
  assert.equal(blockOf(html, 'toast').attributes.role, 'status');
});

test('the history shows its empty state and hides Borrar (CU-07)', async () => {
  const html = await renderApp();
  const text = textOf(html);
  assert.ok(text.includes('Aún no hay cálculos'));
  assert.ok(
    text.includes(
      'Cada resultado queda aquí para que sepas de dónde salió y puedas reutilizarlo.',
    ),
  );
  assert.ok(text.includes('El historial dura mientras esta pestaña esté abierta.'));
  const visible = buttonsOf(html).filter(({ attributes }) => !('hidden' in attributes));
  assert.ok(visible.length > 0);
  assert.equal(visible.some(({ name }) => name === 'Borrar'), false);
});

/** Historial guardado en la pestaña antes de abrir la página. */
async function savedHistory(raw) {
  const { createHistoryStore } = await web.load('/src/history/store.ts');
  const storage = { getItem: () => raw, setItem: () => {}, removeItem: () => {} };
  return createHistoryStore({ getStorage: () => storage, now: () => new Date(2026, 11, 16, 18, 0) });
}

const SAVED_RECORDS = [
  {
    id: 'c',
    hora: '17:26',
    tipo: 'iva',
    operacion: '$ 2.000.000 + IVA 19%',
    resultado: 2380000,
    desglose: { neto: 2000000, iva: 380000, total: 2380000 },
    voz: 'dos millones más IVA',
  },
  {
    id: 'b',
    hora: '17:20',
    tipo: 'dto',
    operacion: '850.000 − 15%',
    resultado: 722500,
    desglose: { base: 850000, porcentaje: 15, descuento: 127500, total: 722500 },
    voz: null,
  },
  {
    id: 'a',
    hora: '09:05',
    tipo: 'basica',
    operacion: '1.000.000 ÷ 3',
    resultado: 333333.33333333,
    desglose: null,
    voz: null,
  },
];

const historyCountOf = (html) =>
  textOf(html.match(/<span class="cnt">([\s\S]*?)<\/span>/)?.[1] ?? '');

test('the saved history is shown on loading, with its count, chips and results (CU-07)', async () => {
  const html = await renderApp({ history: await savedHistory(JSON.stringify(SAVED_RECORDS)) });
  const rows = [...html.matchAll(/<li class="it">([\s\S]*?)<\/li>/g)].map(([, row]) => [
    [...row.matchAll(/<span class="chip [^"]*">([^<]*)<\/span>/g)].map(([, chip]) => chip),
    textOf(row.match(/<span class="num">([^<]*)<\/span>/)?.[1] ?? ''),
    blockOf(row, 'e').text,
    blockOf(row, 'r').text,
  ]);
  assert.deepEqual(rows, [
    [['IVA', 'Voz'], '17:26', '$ 2.000.000 + IVA 19% · IVA $ 380.000', '$ 2.380.000'],
    [['Descuento'], '17:20', '850.000 − 15%', '$ 722.500'],
    [['Básica'], '09:05', '1.000.000 ÷ 3', '333.333,33'],
  ]);
  assert.equal(historyCountOf(html), '3 cálculos');
  assert.equal(textOf(html).includes('Aún no hay cálculos'), false);

  const clear = buttonsOf(html).find(({ name }) => name === 'Borrar');
  assert.ok(clear, 'falta el botón Borrar');
  assert.equal('hidden' in clear.attributes, false);

  const single = await savedHistory(JSON.stringify(SAVED_RECORDS.slice(0, 1)));
  assert.equal(historyCountOf(await renderApp({ history: single })), '1 cálculo');
});

test('corrupt saved data shows the empty history without breaking the screen', async () => {
  const html = await renderApp({ history: await savedHistory('[{"tipo":') });
  assert.ok(textOf(html).includes('Aún no hay cálculos'));
  assert.equal(blockOf(html, 'res').text, '0');
});

test('clearing asks for confirmation with the count and the focus on Cancelar (CU-08)', async () => {
  const { ClearConfirmation } = await web.load('/src/components/HistoryPanel.tsx');
  const html = renderToStaticMarkup(
    createElement(ClearConfirmation, { count: 3, onConfirm: () => {}, onCancel: () => {} }),
  );
  assert.match(html, /role="alertdialog"/);
  assert.ok(
    textOf(html).includes('¿Borrar los 3 cálculos del historial? No se puede deshacer.'),
  );
  assert.deepEqual(
    buttonsOf(html).map(({ name, attributes }) => [
      name,
      Object.keys(attributes).some((attribute) => attribute.toLowerCase() === 'autofocus'),
    ]),
    [['Borrar historial', false], ['Cancelar', true]],
  );
});

test('the toast is visible only while there is a notice', async () => {
  const { Toast } = await web.load('/src/components/Toast.tsx');
  const toastWith = (notice) =>
    blockOf(renderToStaticMarkup(createElement(Toast, { notice })), 'toast');

  const shown = toastWith('Copiado: $ 1.190.000');
  assert.equal(shown.text, 'Copiado: $ 1.190.000');
  assert.equal(shown.attributes.class, 'toast show');
  assert.equal(toastWith(null).attributes.class, 'toast');
});

test('an IVA result shows its breakdown and the value to copy', async () => {
  const { initialState, press, settle } = await loadCalculator(web);
  const state = settle(
    press(initialState, ...'1000000', 'i'),
    iva(1190000, 1000000, 190000, 1190000),
  );
  const html = await renderApp({ initialState: state });
  const buttons = buttonsOf(html);

  assert.equal(blockOf(html, 'res').text, '1.190.000');
  assert.equal(blockOf(html, 'expr').text, '$ 1.000.000 + IVA 19% =');
  assert.ok(textOf(html).includes('Agregaste IVA a un monto neto'));
  assert.deepEqual(
    withClass(buttons, 'btn').map(({ text, attributes }) => [text, 'disabled' in attributes]),
    [['Copiar $ 1.190.000', false], ['1190000plano', false]],
  );
  assert.deepEqual(
    withClass(buttons, 'ic')
      .map(({ name }) => name)
      .filter((name) => name.startsWith('Copiar')),
    ['Copiar Neto', 'Copiar IVA 19%', 'Copiar Total'],
  );
});

test('a division by zero shows the error and disables copying (CU-01 A4)', async () => {
  const { initialState, press, settle } = await loadCalculator(web);
  const state = settle(press(initialState, ...'1/0='), failure('division_por_cero'));
  const html = await renderApp({ initialState: state });

  assert.equal(blockOf(html, 'res').text, 'No se puede dividir por cero.');
  assert.equal(
    blockOf(html, 'msg').text,
    'Revisa la operación o presiona C para empezar de nuevo.',
  );
  assert.deepEqual(
    withClass(buttonsOf(html), 'btn').map(({ attributes }) => 'disabled' in attributes),
    [true, true],
  );
});

test('the shortcuts dialog lists the keys of the mockup (CU-12)', async () => {
  const dialog = dialogOf(await renderApp(), 'Atajos de teclado');
  const rows = [...dialog.matchAll(/<span>([^<]*)<\/span><span>([\s\S]*?)<\/span>/g)].map(
    ([, action, keys]) => [textOf(action), textOf(keys)],
  );
  assert.deepEqual(rows, [
    ['Números y coma decimal', '0–9 , .'],
    ['Sumar, restar, multiplicar, dividir', '+ − * /'],
    ['Porcentaje', '%'],
    ['Calcular', 'Enter o ='],
    ['Agregar IVA (neto → total)', 'I'],
    ['Quitar IVA (total → neto)', 'Mayús + I'],
    ['Descuento sobre el monto', 'Mayús + D'],
    ['Borrar último dígito', 'Retroceso'],
    ['Borrar todo', 'Esc'],
    ['Deshacer', 'Ctrl + Z'],
    ['Copiar resultado en formato chileno', 'Ctrl + C'],
    ['Copiar como número plano', 'Ctrl + Mayús + C'],
    ['Dictar operación', 'D'],
    ['Activar o desactivar la lectura en voz alta', 'L'],
    ['Ver estos atajos', '?'],
  ]);
  assert.deepEqual(buttonsOf(dialog).map(({ name }) => name), ['Cerrar']);
});

test('a dialog closes with the X or a click outside, but not with a click inside (CU-12)', async () => {
  const { DialogHeader, closeOnBackdrop } = await web.load('/src/components/ShortcutsDialog.tsx');
  const openDialog = () => ({
    open: true,
    close() {
      this.open = false;
    },
  });

  const outside = openDialog();
  closeOnBackdrop({ target: outside, currentTarget: outside });
  assert.equal(outside.open, false);

  const inside = openDialog();
  closeOnBackdrop({ target: {}, currentTarget: inside });
  assert.equal(inside.open, true);

  const closed = openDialog();
  const header = DialogHeader({ id: 'dAT', title: 'Atajos de teclado' });
  const button = header.props.children.find(({ type }) => type === 'button');
  button.props.onClick({
    currentTarget: { closest: (selector) => (selector === 'dialog' ? closed : null) },
  });
  assert.equal(closed.open, false);
});

test('the notes dialog has the scope and sources without the unapproved proposals', async () => {
  const html = await renderApp();
  const notes = textOf(dialogOf(html, 'Notas de la maqueta v1'));
  assert.ok(notes.includes('Alcance y fuentes'));
  assert.ok(notes.includes('[Fuente: Levantamiento §6.1]'));
  assert.ok(notes.includes('Conversión a UF, dólar u otras monedas.'));
  assert.doesNotMatch(
    textOf(html),
    /propuesta|nota por cálculo|horas × tarifa|copiar todo el historial/i,
  );
});

test('the SVG symbols and the logo are those of the mockup', async () => {
  const mockup = await readRepoFile('prototipo/design/maqueta.html');
  const html = await renderApp();

  const expected = symbolsOf(mockup);
  assert.equal(Object.keys(expected).length, 13);
  assert.deepEqual(symbolsOf(html), expected);

  const logoOf = (source) => attributesOf(source.match(/<img\b[^>]*>/)?.[0] ?? '');
  assert.equal(logoOf(html).alt, 'Kabeli');
  assert.ok(logoOf(html).src === logoOf(mockup).src, 'el logo difiere de la maqueta');
});

test('the styles keep every rule of the mockup, including focus, breakpoints and reduced motion', async () => {
  const mockup = await readRepoFile('prototipo/design/maqueta.html');
  const expected = cssRules(normalizeCss(mockup.match(/<style>([\s\S]*?)<\/style>/)[1]));
  const actual = new Set(cssRules(normalizeCss(await readRepoFile('apps/web/src/styles.css'))));

  assert.ok(expected.includes(':focus-visible{outline:2px solid var(--verde);outline-offset:2px}'));
  assert.deepEqual(expected.filter((rule) => !actual.has(rule)), []);
});
