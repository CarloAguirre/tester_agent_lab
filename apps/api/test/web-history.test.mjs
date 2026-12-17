import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import {
  CALCULATOR_CONTEXT,
  basica,
  descuento,
  failure,
  iva,
  keyEvent,
  loadCalculator,
  startWeb,
} from './support/web.mjs';

const KEY = 'kcalc.historial.v1';
const COPY_FAILURE = 'No se pudo copiar. Selecciona el número y usa Ctrl + C.';

const SUM = { tipo: 'basica', operacion: '2 + 3', resultado: 5, desglose: null, voz: null };
const THIRDS = {
  tipo: 'basica',
  operacion: '1.000.000 ÷ 3',
  resultado: 333333.33333333,
  desglose: null,
  voz: null,
};
const DISCOUNT = {
  tipo: 'dto',
  operacion: '850.000 − 15%',
  resultado: 722500,
  desglose: { base: 850000, porcentaje: 15, descuento: 127500, total: 722500 },
  voz: null,
};
const SPOKEN_VAT = {
  tipo: 'iva',
  operacion: '$ 2.000.000 + IVA 19%',
  resultado: 2380000,
  desglose: { neto: 2000000, iva: 380000, total: 2380000 },
  voz: 'dos millones más IVA',
};

const web = await startWeb();
after(() => web.close());

/** Hora local del 16-12-2026. */
const at = (hours, minutes) => () => new Date(2026, 11, 16, hours, minutes);

function memoryStorage(initial = {}) {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, String(value)),
    removeItem: (key) => void items.delete(key),
  };
}

/** Cada llamada equivale a abrir o recargar la pestaña con ese almacenamiento. */
async function openHistory(storage, now = at(17, 26)) {
  const { createHistoryStore } = await web.load('/src/history/store.ts');
  return createHistoryStore({ getStorage: () => storage, now });
}

/** Portapapeles con las dos vías del navegador: la API y la copia de respaldo. */
function controlledClipboard({ api = true, fallback = false } = {}) {
  let content = 'contenido anterior';
  return {
    content: () => content,
    write: async (text) => {
      if (!api) throw new Error('NotAllowedError');
      content = text;
    },
    fallback: (text) => {
      if (fallback) content = text;
      return fallback;
    },
  };
}

function* elementsIn(node) {
  if (Array.isArray(node)) {
    for (const child of node) yield* elementsIn(child);
  } else if (node?.props) {
    yield node;
    yield* elementsIn(node.props.children);
  }
}

function textIn(node) {
  if (Array.isArray(node)) return node.map(textIn).join('');
  if (node?.props) return textIn(node.props.children);
  return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
}

/** Presiona un botón de un componente sin estado, por su nombre accesible. */
function pressButton(element, name) {
  const button = [...elementsIn(element)].find(
    ({ type, props }) => type === 'button' && (props['aria-label'] ?? textIn(props.children)) === name,
  );
  assert.ok(button, `falta el botón ${name}`);
  return button.props.onClick();
}

const withoutId = ({ id, ...record }) => record;

test('each record is saved with its time, type, operation, breakdown and spoken phrase (RN-12)', async () => {
  const storage = memoryStorage();
  (await openHistory(storage, at(9, 5))).add(DISCOUNT);
  const history = await openHistory(storage, at(17, 26));
  history.add(SPOKEN_VAT);

  const saved = JSON.parse(storage.getItem(KEY));
  assert.deepEqual(saved.map(withoutId), [
    {
      hora: '17:26',
      tipo: 'iva',
      operacion: '$ 2.000.000 + IVA 19%',
      resultado: 2380000,
      desglose: { neto: 2000000, iva: 380000, total: 2380000 },
      voz: 'dos millones más IVA',
    },
    {
      hora: '09:05',
      tipo: 'dto',
      operacion: '850.000 − 15%',
      resultado: 722500,
      desglose: { base: 850000, porcentaje: 15, descuento: 127500, total: 722500 },
      voz: null,
    },
  ]);
  assert.ok(saved.every(({ id }) => typeof id === 'string' && id !== ''));
  assert.deepEqual(history.list(), saved);
});

test('the time just after midnight is 00, not 24', async () => {
  const history = await openHistory(memoryStorage(), at(0, 7));
  history.add(SUM);
  assert.equal(history.list()[0].hora, '00:07');
});

test('record 51 displaces the oldest one, also after reloading (RN-11)', async () => {
  const storage = memoryStorage();
  const history = await openHistory(storage);
  for (let resultado = 1; resultado <= 51; resultado += 1) history.add({ ...SUM, resultado });

  for (const records of [history.list(), (await openHistory(storage)).list()]) {
    assert.equal(records.length, 50);
    assert.equal(records[0].resultado, 51);
    assert.equal(records[49].resultado, 2);
    assert.equal(new Set(records.map(({ id }) => id)).size, 50);
  }
});

test('corrupt data produces an empty history that still accepts records', async () => {
  const valid = { id: 'a1', hora: '17:26', ...SPOKEN_VAT };
  const opened = await openHistory(memoryStorage({ [KEY]: JSON.stringify([valid]) }));
  assert.equal(opened.list()[0]?.resultado, 2380000);

  const corrupt = [
    '{"hist',
    'null',
    '7',
    '{"length":1}',
    '[null]',
    '[{}]',
    ...[
      { id: null },
      { hora: '25:00' },
      { hora: '9:5' },
      { tipo: 'otro' },
      { operacion: 5 },
      { resultado: '2380000' },
      { resultado: null },
      { desglose: null },
      { desglose: { neto: 2000000, total: 2380000 } },
      { voz: true },
    ].map((change) => JSON.stringify([{ ...valid, ...change }])),
  ];
  for (const raw of corrupt) {
    const storage = memoryStorage({ [KEY]: raw });
    const history = await openHistory(storage);
    assert.deepEqual(history.list(), [], raw);
    history.add(SUM);
    assert.deepEqual((await openHistory(storage)).list().map(({ resultado }) => resultado), [5], raw);
  }
});

test('without available storage, the history works in memory', async () => {
  const { createHistoryStore } = await web.load('/src/history/store.ts');
  const denied = () => {
    throw new Error('SecurityError');
  };
  const full = { ...memoryStorage(), setItem: denied };

  for (const getStorage of [denied, () => full]) {
    const history = createHistoryStore({ getStorage, now: at(17, 26) });
    history.add(SUM);
    history.add(DISCOUNT);
    assert.deepEqual(history.list().map(({ resultado }) => resultado), [722500, 5]);
    history.clear();
    assert.deepEqual(history.list(), []);
  }
});

test('only finished calculations go to the history', async () => {
  const { initialState, press } = await loadCalculator(web);
  const { completedCalculation } = await web.load('/src/calculator/state.ts');
  const completed = (state, outcome, request = state.pending) =>
    completedCalculation(state, request, outcome);

  assert.deepEqual(completed(press(initialState, ...'2+3='), basica(5)), {
    tipo: 'basica',
    operacion: '2 + 3',
    resultado: 5,
    desglose: null,
  });
  assert.deepEqual(
    completed(press(initialState, ...'1000000', 'i'), iva(1190000, 1000000, 190000, 1190000)),
    {
      tipo: 'iva',
      operacion: '$ 1.000.000 + IVA 19%',
      resultado: 1190000,
      desglose: { neto: 1000000, iva: 190000, total: 1190000 },
    },
  );
  assert.equal(
    completed(press(initialState, ...'1190000', 'I'), iva(1000000, 1000000, 190000, 1190000))
      .operacion,
    '$ 1.190.000 − IVA 19%',
  );
  assert.deepEqual(
    completed(
      press(initialState, ...'850000', 'D', ...'15='),
      descuento(850000, 15, 127500, 722500),
    ),
    {
      tipo: 'dto',
      operacion: '850.000 − 15%',
      resultado: 722500,
      desglose: { base: 850000, porcentaje: 15, descuento: 127500, total: 722500 },
    },
  );

  const asked = press(initialState, ...'2+3=');
  const unfinished = [
    ['división por cero', press(initialState, ...'1/0='), failure('division_por_cero')],
    ['resultado parcial', press(initialState, ...'2+3*'), basica(5)],
    ['base del descuento', press(initialState, ...'2+3', 'D'), basica(5)],
    ['respuesta tardía', press(asked, 'Escape', '9'), basica(5), asked.pending],
  ];
  for (const [name, ...args] of unfinished) assert.equal(completed(...args), null, name);
});

test('Usar takes the result to the display as an input number (CU-07)', async () => {
  const { initialState, press, viewOf } = await loadCalculator(web);
  const { reduce } = await web.load('/src/calculator/state.ts');
  const { HistoryItem } = await web.load('/src/components/HistoryPanel.tsx');
  const history = await openHistory(memoryStorage(), at(17, 26));
  history.add(THIRDS);
  history.add(DISCOUNT);
  const [discount, thirds] = history.list();

  const before = press(initialState, ...'12+');
  let used = before;
  pressButton(
    HistoryItem({
      record: discount,
      onUse: (record) => {
        used = reduce(used, { type: 'reuse', record });
      },
      onCopy: () => {},
    }),
    'Usar $ 722.500 en la calculadora',
  );

  assert.equal(viewOf(used).display, '722.500');
  assert.deepEqual(viewOf(used).message, {
    text: 'Usando $ 722.500 del historial de las 17:26.',
    tone: 'ok',
  });
  assert.deepEqual(press(used, ...'*2=').pending, { operacion: 'evaluar', tokens: [722500, '*', 2] });
  assert.equal(viewOf(press(used, 'Backspace')).display, '72.250');
  assert.equal(viewOf(press(used, 'Ctrl+z')).expression, '12 +');

  const decimal = reduce(initialState, { type: 'reuse', record: thirds });
  assert.deepEqual(viewOf(decimal).copy, { clp: '333.333,33', plain: '333333,33' });
  assert.deepEqual(press(decimal, ...'*3=').pending, {
    operacion: 'evaluar',
    tokens: [333333.33333333, '*', 3],
  });
});

test('the copy buttons copy the result in Chilean and plain format (CU-06)', async () => {
  const { initialState, press, settle, viewOf } = await loadCalculator(web);
  const { copyText } = await web.load('/src/history/clipboard.ts');
  const { CopyBar } = await web.load('/src/components/CopyBar.tsx');
  const integer = settle(
    press(initialState, ...'1000000', 'i'),
    iva(1190000, 1000000, 190000, 1190000),
  );
  const decimal = settle(press(initialState, ...'1000000/3='), basica(333333.33333333));

  const cases = [
    [integer, 'Copiar $ 1.190.000', '$ 1.190.000', 'Copiado: $ 1.190.000'],
    [integer, '1190000plano', '1190000', 'Copiado: 1190000'],
    [decimal, 'Copiar 333.333,33', '333.333,33', 'Copiado: 333.333,33'],
    [decimal, '333333,33plano', '333333,33', 'Copiado: 333333,33'],
  ];
  for (const [state, button, content, notice] of cases) {
    const clipboard = controlledClipboard();
    let copied;
    const onCopy = (text) => {
      copied = copyText(text, clipboard);
    };
    pressButton(CopyBar({ values: viewOf(state).copy, disabled: false, onCopy }), button);
    assert.equal(await copied, notice);
    assert.equal(clipboard.content(), content);
  }
});

test('each figure of the breakdown is copied in Chilean format, without the sign (CU-06 A2)', async () => {
  const { initialState, press, settle, viewOf } = await loadCalculator(web);
  const { Breakdown } = await web.load('/src/components/Breakdown.tsx');
  const vat = settle(press(initialState, ...'1000000', 'i'), iva(1190000, 1000000, 190000, 1190000));
  const discount = settle(
    press(initialState, ...'850000-15%='),
    descuento(850000, 15, 127500, 722500),
  );

  const cases = [
    [vat, 'Copiar Neto', '$ 1.000.000'],
    [vat, 'Copiar IVA 19%', '$ 190.000'],
    [vat, 'Copiar Total', '$ 1.190.000'],
    [discount, 'Copiar Monto base', '$ 850.000'],
    [discount, 'Copiar Descuento 15%', '$ 127.500'],
    [discount, 'Copiar Total con descuento', '$ 722.500'],
  ];
  for (const [state, button, expected] of cases) {
    let copied;
    const onCopy = (text) => {
      copied = text;
    };
    pressButton(Breakdown({ breakdown: viewOf(state).breakdown, onCopy }), button);
    assert.equal(copied, expected, button);
  }
});

test('each history row copies its result in Chilean format (CU-06 A3)', async () => {
  const { HistoryItem } = await web.load('/src/components/HistoryPanel.tsx');
  const history = await openHistory(memoryStorage());
  history.add(THIRDS);
  history.add(SPOKEN_VAT);

  const copied = [];
  const onCopy = (text) => copied.push(text);
  const [vat, thirds] = history.list();
  pressButton(HistoryItem({ record: vat, onUse: () => {}, onCopy }), 'Copiar $ 2.380.000');
  pressButton(HistoryItem({ record: thirds, onUse: () => {}, onCopy }), 'Copiar 333.333,33');
  assert.deepEqual(copied, ['$ 2.380.000', '333.333,33']);
});

test('Ctrl + C respects the selected text and does nothing with an error (CU-06 A5, A6)', async () => {
  const { initialState, press, settle } = await loadCalculator(web);
  const { copyValueOf } = await web.load('/src/calculator/state.ts');
  const { commandForKey } = await web.load('/src/calculator/keyboard.ts');
  const valueFor = (state, key, hasSelection = false) => {
    const command = commandForKey(keyEvent(key), { ...CALCULATOR_CONTEXT, hasSelection });
    return command && copyValueOf(state, command.format);
  };

  const done = settle(press(initialState, ...'1000000+190000='), basica(1190000));
  assert.equal(valueFor(done, 'Ctrl+c'), '$ 1.190.000');
  assert.equal(valueFor(done, 'Ctrl+C'), '1190000');
  assert.equal(valueFor(done, 'Ctrl+c', true), null);

  const failed = settle(press(initialState, ...'1/0='), failure('division_por_cero'));
  assert.equal(valueFor(failed, 'Ctrl+c'), null);
  assert.equal(valueFor(failed, 'Ctrl+C'), null);
});

test('if the clipboard API is denied, the fallback copies the same text', async () => {
  const { copyText } = await web.load('/src/history/clipboard.ts');
  const clipboard = controlledClipboard({ api: false, fallback: true });
  assert.equal(await copyText('$ 1.190.000', clipboard), 'Copiado: $ 1.190.000');
  assert.equal(clipboard.content(), '$ 1.190.000');
});

test('a failed copy explains what to do and gives no success notice (CU-06 A4)', async () => {
  const { initialState, press, viewOf } = await loadCalculator(web);
  const { reduce } = await web.load('/src/calculator/state.ts');
  const { copyText } = await web.load('/src/history/clipboard.ts');

  const denied = controlledClipboard({ api: false });
  const broken = {
    ...denied,
    fallback: () => {
      throw new Error('execCommand no disponible');
    },
  };
  for (const clipboard of [denied, broken]) {
    assert.equal(await copyText('$ 1.190.000', clipboard), null);
    assert.equal(clipboard.content(), 'contenido anterior');
  }

  const view = viewOf(reduce(press(initialState, ...'1190000'), { type: 'copyFailed' }));
  assert.deepEqual(view.message, { text: COPY_FAILURE, tone: 'err' });
  assert.equal(view.display, '1.190.000');
});

test('the history is cleared only when confirmed, and undo does not restore it (CU-08)', async () => {
  const { initialState, press, settle, viewOf } = await loadCalculator(web);
  const { ClearConfirmation } = await web.load('/src/components/HistoryPanel.tsx');
  const storage = memoryStorage();
  const history = await openHistory(storage);
  history.add(SUM);
  history.add(DISCOUNT);
  const confirmation = ClearConfirmation({
    count: 2,
    onConfirm: () => history.clear(),
    onCancel: () => {},
  });

  pressButton(confirmation, 'Cancelar');
  assert.equal((await openHistory(storage)).list().length, 2);

  pressButton(confirmation, 'Borrar historial');
  const undone = press(settle(press(initialState, ...'2+3='), basica(5)), 'Ctrl+z');
  assert.equal(viewOf(undone).expression, '2 + 3');
  assert.deepEqual(history.list(), []);
  assert.deepEqual((await openHistory(storage)).list(), []);
});
