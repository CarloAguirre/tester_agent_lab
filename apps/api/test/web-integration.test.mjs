import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { createApp } from '../dist/app.js';
import { CALCULATOR_CONTEXT, keyEvent, startWeb } from './support/web.mjs';

const RETRY = /de nuevo|otra vez|reint/i;
const IDLE_LIMIT_MS = 10_000;

const web = await startWeb();
after(() => web.close());

/** API real en un puerto efímero. `intercept` ocupa su lugar para simular una falla o una demora. */
async function startApi(t) {
  const app = createApp();
  const api = { intercept: null, forward: (req, res) => app.emit('request', req, res) };
  const server = createServer((req, res) => (api.intercept ?? api.forward)(req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  api.origin = `http://127.0.0.1:${server.address().port}`;
  return api;
}

function memoryStorage() {
  const items = new Map();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

function speakingBrowser() {
  const spoken = [];
  return {
    spoken,
    speechSynthesis: { speak: ({ text }) => spoken.push(text), cancel: () => {} },
    SpeechSynthesisUtterance: class {
      constructor(text) {
        this.text = text;
      }
    },
  };
}

/** Controlador, cliente HTTP, historial y lectura de la web, conectados como en la aplicación. */
async function openCalculator(origin, options = {}) {
  const { createCalculationPort } = await web.load('/src/api/calculations.ts');
  const { createCalculatorController } = await web.load('/src/calculator/useCalculator.ts');
  const { commandForKey } = await web.load('/src/calculator/keyboard.ts');
  const { copyValueOf, initialState, viewOf } = await web.load('/src/calculator/state.ts');
  const { createHistoryStore } = await web.load('/src/history/store.ts');
  const { createSpeech } = await web.load('/src/voice/speech.ts');

  let inFlight = 0;
  const client = createCalculationPort({ origin, ...options });
  const port = {
    calculate: async (request) => {
      inFlight += 1;
      try {
        return await client.calculate(request);
      } finally {
        inFlight -= 1;
      }
    },
  };
  const storage = memoryStorage();
  const history = createHistoryStore({
    getStorage: () => storage,
    now: () => new Date(2026, 11, 16, 17, 26),
  });
  const browser = speakingBrowser();
  const speech = createSpeech(browser);
  const controller = createCalculatorController({ port, history, speech, initialState });

  /** Un paso es una tecla física o una acción de la interfaz, como una frase o "Usar". */
  const send = (...steps) => {
    for (const step of steps) {
      const action =
        typeof step === 'string' ? commandForKey(keyEvent(step), CALCULATOR_CONTEXT) : step;
      assert.ok(action, `la tecla ${step} no tiene acción`);
      controller.dispatch(action);
    }
  };

  /** Espera a que no queden solicitudes ni acciones por procesar. */
  const idle = async () => {
    const limit = Date.now() + IDLE_LIMIT_MS;
    do {
      assert.ok(Date.now() < limit, 'el cálculo no terminó');
      await delay(1);
    } while (inFlight > 0);
  };

  return {
    controller,
    history,
    speech,
    spoken: browser.spoken,
    send,
    idle,
    sendSlowly: async (...steps) => {
      for (const step of steps) {
        send(step);
        await idle();
      }
    },
    view: () => viewOf(controller.getState()),
    copied: (format) => copyValueOf(controller.getState(), format),
    records: () =>
      history.list().map(({ tipo, operacion, resultado }) => [tipo, operacion, resultado]),
  };
}

const phrase = (text) => ({ type: 'phrase', phrase: text });

const rowsOf = ({ breakdown }) => breakdown.rows.map(({ label, amount }) => [label, amount]);

const json = (status, body) => (req, res) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
};

/** Pasos, operación y resultado en el visor, e historial del más reciente al más antiguo. */
const FLOWS = [
  {
    name: 'aritmética con precedencia; el parcial no se registra',
    steps: [...'2+3*4', 'Enter'],
    expression: '2 + 3 × 4 =',
    display: '14',
    records: [['basica', '2 + 3 × 4', 14]],
  },
  {
    name: 'agregar IVA',
    steps: [...'1000', 'i'],
    expression: '$ 1.000 + IVA 19% =',
    display: '1.190',
    records: [['iva', '$ 1.000 + IVA 19%', 1190]],
  },
  {
    name: 'quitar IVA y volver a agregarlo',
    steps: [...'1190000', 'I', 'i'],
    expression: '$ 1.000.000 + IVA 19% =',
    display: '1.190.000',
    records: [
      ['iva', '$ 1.000.000 + IVA 19%', 1190000],
      ['iva', '$ 1.190.000 − IVA 19%', 1000000],
    ],
  },
  {
    name: 'descuento',
    steps: [...'1000', 'D', ...'15', 'Enter'],
    expression: '1.000 − 15% =',
    display: '850',
    records: [['dto', '1.000 − 15%', 850]],
  },
  {
    name: 'descuento escrito con − y %',
    steps: [...'850000-15%='],
    expression: '850.000 − 15% =',
    display: '722.500',
    records: [['dto', '850.000 − 15%', 722500]],
  },
  {
    name: 'IVA sobre una operación en curso',
    steps: [...'800000+200000', 'i'],
    expression: '$ 1.000.000 + IVA 19% =',
    display: '1.190.000',
    records: [['iva', '$ 1.000.000 + IVA 19%', 1190000]],
  },
  {
    name: 'descuento sobre una operación en curso; su base no se registra',
    steps: [...'800000+50000', 'D', ...'15='],
    expression: '850.000 − 15% =',
    display: '722.500',
    records: [['dto', '850.000 − 15%', 722500]],
  },
  {
    name: 'un operador encadena el resultado',
    steps: [...'2+3=*4='],
    expression: '5 × 4 =',
    display: '20',
    records: [
      ['basica', '5 × 4', 20],
      ['basica', '2 + 3', 5],
    ],
  },
  {
    name: 'un dígito después del resultado empieza de nuevo',
    steps: [...'2+3=8'],
    expression: '8',
    display: '8',
    records: [['basica', '2 + 3', 5]],
  },
  {
    name: 'deshacer el resultado recupera la operación',
    steps: [...'2+3=', 'Ctrl+z'],
    expression: '2 + 3',
    display: '3',
    records: [['basica', '2 + 3', 5]],
  },
  {
    name: 'retroceso sobre el resultado lo borra',
    steps: [...'2+3=', 'Backspace'],
    expression: '',
    display: '0',
    records: [['basica', '2 + 3', 5]],
  },
  {
    name: 'reutilizar una fila después de un cálculo',
    steps: [...'2+3=', { type: 'reuse', record: { resultado: 722500, hora: '17:26' } }, ...'*2='],
    expression: '722.500 × 2 =',
    display: '1.445.000',
    records: [
      ['basica', '722.500 × 2', 1445000],
      ['basica', '2 + 3', 5],
    ],
  },
  {
    name: 'una frase y luego el teclado',
    steps: [phrase('120 horas por 45 mil'), ...'/2='],
    expression: '5.400.000 ÷ 2 =',
    display: '2.700.000',
    records: [
      ['basica', '5.400.000 ÷ 2', 2700000],
      ['basica', '120 × 45.000', 5400000],
    ],
  },
];

for (const pace of ['despacio', 'rápido']) {
  test(`the flows give the documented result when typed ${pace}`, async (t) => {
    const { origin } = await startApi(t);
    for (const { name, steps, expression, display, records } of FLOWS) {
      const calculator = await openCalculator(origin);
      if (pace === 'despacio') await calculator.sendSlowly(...steps);
      else calculator.send(...steps);
      await calculator.idle();

      const view = calculator.view();
      assert.equal(view.display, display, name);
      assert.equal(view.expression, expression, name);
      assert.deepEqual(calculator.records(), records, name);
    }
  });
}

test('IVA and discount show their breakdown and the value to copy (CU-02, CU-04)', async (t) => {
  const { origin } = await startApi(t);
  const calculator = await openCalculator(origin);
  calculator.send(...'1000', 'i');
  await calculator.idle();
  assert.deepEqual(rowsOf(calculator.view()), [
    ['Neto', '$ 1.000'],
    ['IVA 19%', '$ 190'],
    ['Total', '$ 1.190'],
  ]);
  assert.equal(calculator.copied('clp'), '$ 1.190');
  assert.equal(calculator.copied('plain'), '1190');

  calculator.send(...'1000', 'D', ...'15', 'Enter');
  await calculator.idle();
  assert.deepEqual(rowsOf(calculator.view()), [
    ['Monto base', '$ 1.000'],
    ['Descuento 15%', '− $ 150'],
    ['Total con descuento', '$ 850'],
  ]);
  assert.equal(calculator.copied('clp'), '$ 850');
});

test('the phrases of CU-09 are calculated by the API and recorded as voice', async (t) => {
  const { origin } = await startApi(t);
  const cases = [
    ['dos millones más IVA', '2.380.000', 'iva'],
    ['quince por ciento de ochenta mil', '12.000', 'basica'],
    ['850 mil menos 15 por ciento', '722.500', 'dto'],
    ['15% de descuento sobre 850.000', '722.500', 'dto'],
    ['quitar IVA a 1.190.000', '1.000.000', 'iva'],
    ['120 horas por 45 mil', '5.400.000', 'basica'],
    ['un millón dividido en tres', '333.333,33', 'basica'],
  ];
  const calculator = await openCalculator(origin);
  for (const [index, [text, display, tipo]] of cases.entries()) {
    calculator.send(phrase(text));
    await calculator.idle();
    assert.equal(calculator.view().display, display, text);
    assert.deepEqual(calculator.view().message, { text: `Escuché: «${text}»`, tone: 'voz' });

    const records = calculator.history.list();
    assert.equal(records.length, index + 1, text);
    assert.equal(records[0].voz, text);
    assert.equal(records[0].tipo, tipo, text);
  }
});

test('only final results are read, once each (RN-15)', async (t) => {
  const { origin } = await startApi(t);
  const { send, idle, speech, spoken } = await openCalculator(origin);
  speech.toggle();
  send(...'2+3*4=');
  await idle();
  send('Ctrl+z', 'Escape', ...'800000+200000', 'i');
  await idle();
  send(...'1/0=');
  await idle();
  assert.deepEqual(spoken, [
    'Lectura activada',
    '14',
    '1.000.000 neto, 190.000 de IVA, total 1.190.000 pesos',
  ]);
});

test('dividing by zero blocks the copy and is not recorded; C or undo recover (RN-08)', async (t) => {
  const { origin } = await startApi(t);
  const { send, idle, view, copied, records } = await openCalculator(origin);
  const divideByZero = async () => {
    send(...'1/0=');
    await idle();
    assert.equal(view().error, true);
    assert.equal(view().display, 'No se puede dividir por cero.');
    assert.deepEqual(view().message, {
      text: 'Revisa la operación o presiona C para empezar de nuevo.',
      tone: 'err',
    });
    assert.equal(copied('clp'), null);
    assert.equal(copied('plain'), null);
    assert.deepEqual(records(), []);
  };

  await divideByZero();
  send('Escape');
  await idle();
  assert.equal(view().display, '0');
  assert.equal(view().error, false);

  await divideByZero();
  send('Ctrl+z');
  await idle();
  assert.equal(view().expression, '1 ÷ 0');
  assert.equal(view().error, false);

  send('Backspace', ...'2=');
  await idle();
  assert.equal(view().display, '0,5');
  assert.deepEqual(records(), [['basica', '1 ÷ 2', 0.5]]);
});

test('actions made while the answer is late are applied after it, in order', async (t) => {
  const api = await startApi(t);
  const { controller, send, idle, view, records } = await openCalculator(api.origin);
  let shown = view().display;
  controller.subscribe(() => {
    shown = view().display;
  });

  const held = new Promise((resolve) => {
    api.intercept = (...exchange) => resolve(exchange);
  });
  send(...'2+3=');
  const exchange = await held;
  send(...'*4=');
  await delay(20);
  assert.deepEqual(records(), [], 'no hay resultado antes de la respuesta');

  api.intercept = null;
  api.forward(...exchange);
  await idle();
  assert.equal(view().display, '20');
  assert.equal(shown, '20', 'los suscriptores conocen el último resultado');
  assert.deepEqual(records(), [
    ['basica', '5 × 4', 20],
    ['basica', '2 + 3', 5],
  ]);
});

test('an unavailable service or an invalid answer keeps the input and allows retrying', async (t) => {
  const api = await startApi(t);
  const failures = [
    ['conexión cortada', (req) => req.socket.destroy()],
    ['error 500 sin cuerpo, como el del proxy de Vite', json(500, '')],
    ['HTML en lugar de JSON', json(200, '<!doctype html>')],
    ['JSON cortado', json(200, '{"ok":true,"result":')],
    ['respuesta sin resultado', json(200, { ok: true })],
    [
      'desglose que no suma',
      json(200, {
        ok: true,
        result: { tipo: 'iva', resultado: 1190, desglose: { neto: 1000, iva: 1, total: 1190 } },
      }),
    ],
  ];
  for (const [name, intercept] of failures) {
    const { send, idle, view, records } = await openCalculator(api.origin);
    api.intercept = intercept;
    send(...'1000', 'i');
    await idle();
    assert.equal(view().display, '1.000', name);
    assert.equal(view().expression, '1.000', name);
    assert.equal(view().breakdown, null, name);
    assert.equal(view().message.tone, 'err', name);
    assert.match(view().message.text, RETRY, name);
    assert.deepEqual(records(), [], name);

    api.intercept = null;
    send('i');
    await idle();
    assert.equal(view().display, '1.190', name);
    assert.equal(view().message.text, '', name);
    assert.deepEqual(records(), [['iva', '$ 1.000 + IVA 19%', 1190]], name);
  }
});

test('a failure during a discount keeps the percentage and the mode to retry', async (t) => {
  const api = await startApi(t);
  const { send, idle, view, records } = await openCalculator(api.origin);
  api.intercept = (req) => req.socket.destroy();
  send(...'1000', 'D', ...'15=');
  await idle();
  assert.equal(view().discountMode, true);
  assert.equal(view().display, '15');
  assert.match(view().message.text, RETRY);

  api.intercept = null;
  send('=');
  await idle();
  assert.equal(view().display, '850');
  assert.deepEqual(records(), [['dto', '1.000 − 15%', 850]]);
});

test('keys typed before a failure do not alter the kept operation', async (t) => {
  const api = await startApi(t);
  const { send, idle, view, records } = await openCalculator(api.origin);
  api.intercept = (req) => req.socket.destroy();
  send(...'800000+50000', 'D', ...'15=');
  await idle();
  assert.equal(view().expression, '800.000 + 50.000');
  assert.match(view().message.text, RETRY);
  assert.deepEqual(records(), []);

  api.intercept = null;
  send('D', ...'15=');
  await idle();
  assert.equal(view().display, '722.500');
  assert.deepEqual(records(), [['dto', '850.000 − 15%', 722500]]);
});

test('copying right after a calculation waits for its result (CU-06)', async (t) => {
  const { origin } = await startApi(t);
  const { controller, send, idle, copied } = await openCalculator(origin);
  const values = [];
  send(...'1000', 'i');
  controller.whenReady(() => values.push(copied('clp')));
  send('Escape');
  await idle();
  assert.deepEqual(values, ['$ 1.190']);
});

test('a service that never answers does not block the calculator', async (t) => {
  const api = await startApi(t);
  const { send, idle, view, records } = await openCalculator(api.origin, { timeoutMs: 500 });
  api.intercept = () => {};
  send(...'1000', 'i');
  await idle();
  assert.equal(view().display, '1.000');
  assert.match(view().message.text, RETRY);

  api.intercept = null;
  send('i');
  await idle();
  assert.equal(view().display, '1.190');
  assert.deepEqual(records(), [['iva', '$ 1.000 + IVA 19%', 1190]]);
});
