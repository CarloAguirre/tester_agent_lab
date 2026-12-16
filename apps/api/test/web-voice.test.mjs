import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../dist/calculation/engine.js';
import { basica, descuento, failure, iva, loadCalculator, startWeb } from './support/web.mjs';

const LISTENING = 'Escuchando… di, por ejemplo, «dos millones más IVA».';
const DENIED = 'Sin permiso de micrófono. Puedes seguir con el teclado.';
const UNSUPPORTED =
  'El dictado no está disponible en este navegador. Usa Chrome o Edge, o escribe con el teclado.';

/** Frases mínimas de CU-09: solicitud, resultado en el visor y tipo. */
const PHRASES = [
  ['dos millones más IVA', 'agregar_iva', [2000000], '2.380.000', 'iva'],
  ['quince por ciento de ochenta mil', 'evaluar', [15, '%', '*', 80000], '12.000', 'basica'],
  ['850 mil menos 15 por ciento', 'evaluar', [850000, '-', 15, '%'], '722.500', 'dto'],
  ['15% de descuento sobre 850.000', 'evaluar', [850000, '-', 15, '%'], '722.500', 'dto'],
  ['quitar IVA a 1.190.000', 'quitar_iva', [1190000], '1.000.000', 'iva'],
  ['120 horas por 45 mil', 'evaluar', [120, '*', 45000], '5.400.000', 'basica'],
  ['un millón dividido en tres', 'evaluar', [1000000, '/', 3], '333.333,33', 'basica'],
];

const web = await startWeb();
after(() => web.close());

async function loadVoiceCalculator() {
  const calculator = await loadCalculator(web);
  const { reduce, historyRecordOf } = await web.load('/src/calculator/state.ts');
  const say = (state, phrase) => reduce(state, { type: 'phrase', phrase });
  return { ...calculator, reduce, historyRecordOf, say };
}

/** Navegador con un reconocimiento que solo avanza cuando la prueba lo indica. */
function controlledBrowser(name = 'webkitSpeechRecognition') {
  const sessions = [];
  class Recognition extends EventTarget {
    lang = '';
    interimResults = false;
    active = false;

    start() {
      if (this.active) throw new Error('InvalidStateError');
      this.active = true;
      if (!sessions.includes(this)) sessions.push(this);
    }

    stop() {
      this.end();
    }

    abort() {
      this.fail('aborted');
    }

    emit(type, data = {}) {
      const event = Object.assign(new Event(type), data);
      this[`on${type}`]?.(event);
      this.dispatchEvent(event);
    }

    /** La persona da el permiso y comienza la escucha. */
    allow() {
      this.emit('start');
    }

    hear(transcripts, isFinal) {
      const results = transcripts.map((transcript) =>
        Object.assign([{ transcript, confidence: 0.9 }], { isFinal }),
      );
      this.emit('result', { resultIndex: 0, results });
    }

    fail(error) {
      this.emit('error', { error });
      this.end();
    }

    end() {
      if (!this.active) return;
      this.active = false;
      this.emit('end');
    }
  }
  return { browser: { [name]: Recognition }, sessions, session: () => sessions.at(-1) };
}

async function openDictation(browser) {
  const { createDictation } = await web.load('/src/voice/recognition.ts');
  const dictation = createDictation(browser);
  const events = [];
  return { dictation, events, press: () => dictation.toggle((event) => events.push(event)) };
}

/** Navegador que anota lo que se lee y lo que queda en cola. */
function speakingBrowser() {
  const spoken = [];
  let queue = [];
  class SpeechSynthesisUtterance {
    lang = '';
    constructor(text) {
      this.text = text;
    }
  }
  const speechSynthesis = {
    speak: ({ text, lang }) => {
      spoken.push([text, lang]);
      queue.push(text);
    },
    cancel: () => {
      queue = [];
    },
  };
  return {
    browser: { speechSynthesis, SpeechSynthesisUtterance },
    spoken,
    queue: () => queue,
  };
}

async function openSpeech(browser) {
  const { createSpeech } = await web.load('/src/voice/speech.ts');
  return createSpeech(browser);
}

test('the phrases of CU-09 become the request of the contract', async () => {
  const { parsePhrase } = await web.load('/src/voice/parser.ts');
  for (const [phrase, operacion, tokens] of PHRASES) {
    assert.deepEqual(
      parsePhrase(phrase),
      { kind: 'calculation', request: { operacion, tokens } },
      phrase,
    );
  }
});

test('numbers are understood in words and in digits, up to the millions (RN-13)', async () => {
  const { parsePhrase } = await web.load('/src/voice/parser.ts');
  const cases = [
    ['ochenta mil', 80000],
    ['mil', 1000],
    ['ciento veinte', 120],
    ['veintidós', 22],
    ['treinta y cinco mil cuatrocientos', 35400],
    ['un millón doscientos cincuenta mil', 1250000],
    ['doscientos mil millones', 200000000000],
    ['1.190.000', 1190000],
    ['2 millones', 2000000],
    ['1,5 millones', 1500000],
    ['333,5', 333.5],
  ];
  for (const [phrase, value] of cases) {
    assert.deepEqual(parsePhrase(phrase), { kind: 'entry', value }, phrase);
  }
});

test('each expression of RN-13 maps to its operation', async () => {
  const { parsePhrase } = await web.load('/src/voice/parser.ts');
  const cases = [
    ['cien más veinte', 'evaluar', [100, '+', 20]],
    ['cien menos veinte', 'evaluar', [100, '-', 20]],
    ['dos por tres', 'evaluar', [2, '*', 3]],
    ['tres veces cuatro', 'evaluar', [3, '*', 4]],
    ['ocho multiplicado por dos', 'evaluar', [8, '*', 2]],
    ['diez dividido por cuatro', 'evaluar', [10, '/', 4]],
    ['diez dividido en cuatro', 'evaluar', [10, '/', 4]],
    ['diez dividido entre cuatro', 'evaluar', [10, '/', 4]],
    ['200 más 10 por ciento', 'evaluar', [200, '+', 10, '%']],
    ['850.000 con 15% de descuento', 'evaluar', [850000, '-', 15, '%']],
    ['50.000 con IVA', 'agregar_iva', [50000]],
    ['agregar IVA a 50.000', 'agregar_iva', [50000]],
    ['1.190.000 menos IVA', 'quitar_iva', [1190000]],
    ['1.190.000 sin IVA', 'quitar_iva', [1190000]],
    ['sacar IVA a 1.190.000', 'quitar_iva', [1190000]],
    ['cien más veinte más IVA', 'agregar_iva', [100, '+', 20]],
  ];
  for (const [phrase, operacion, tokens] of cases) {
    assert.deepEqual(
      parsePhrase(phrase),
      { kind: 'calculation', request: { operacion, tokens } },
      phrase,
    );
  }
});

test('a phrase is not given another meaning when part of it cannot be used', async () => {
  const { parsePhrase } = await web.load('/src/voice/parser.ts');
  const cases = [
    ['ochocientos cincuenta mil con un quince por ciento de descuento', 'evaluar', [850000, '-', 15, '%']],
    ['descuento de 15% a 850.000', 'evaluar', [850000, '-', 15, '%']],
    ['120 horas por 45 mil más IVA', 'agregar_iva', [120, '*', 45000]],
    ['100 + 20', 'evaluar', [100, '+', 20]],
  ];
  for (const [phrase, operacion, tokens] of cases) {
    assert.deepEqual(
      parsePhrase(phrase),
      { kind: 'calculation', request: { operacion, tokens } },
      phrase,
    );
  }

  const notUnderstood = [
    'dos tres',
    'cien más',
    'un millón y medio',
    'IVA de 50.000',
    'cien más IVA más veinte',
    '200 más 10 por ciento de 50',
  ];
  for (const phrase of notUnderstood) assert.equal(parsePhrase(phrase), null, phrase);
});

test('a spoken number over 15 digits is not entered (RN-09)', async () => {
  const { initialState, press, viewOf, say } = await loadVoiceCalculator();
  const view = viewOf(say(press(initialState, ...'12'), '1234567890123456'));
  assert.deepEqual(view.message, { text: 'Máximo 15 dígitos por número.', tone: 'err' });
  assert.equal(view.display, '12');
});

test('a spoken calculation shows its result and is recorded with the phrase (CU-09)', async () => {
  const { initialState, press, viewOf, say, reduce, historyRecordOf } = await loadVoiceCalculator();
  for (const [phrase, , , display, tipo] of PHRASES) {
    // Lo que había en el visor no se mezcla con la frase.
    const asked = say(press(initialState, ...'12+'), phrase);
    assert.ok(asked.pending, phrase);
    const outcome = calculate(asked.pending);
    const record = historyRecordOf(asked, asked.pending, outcome);
    assert.equal(record.tipo, tipo, phrase);
    assert.equal(record.voz, phrase);

    const view = viewOf(reduce(asked, { type: 'settle', request: asked.pending, outcome }));
    assert.equal(view.display, display, phrase);
    assert.deepEqual(view.message, { text: `Escuché: «${phrase}»`, tone: 'voz' });
  }
});

test('a typed calculation after a spoken one is not recorded as voice (RN-12)', async () => {
  const { initialState, press, settle, viewOf, say, historyRecordOf } = await loadVoiceCalculator();
  const spoken = settle(
    say(initialState, 'dos millones más IVA'),
    iva(2380000, 2000000, 380000, 2380000),
  );
  const typed = press(spoken, ...'2+3=');
  assert.deepEqual(historyRecordOf(typed, typed.pending, basica(5)), {
    tipo: 'basica',
    operacion: '2 + 3',
    resultado: 5,
    desglose: null,
    voz: null,
  });
  assert.equal(viewOf(settle(typed, basica(5))).message.text, '');
});

test('a phrase with only a number stays as input, without calculating (CU-09 A2)', async () => {
  const { initialState, press, viewOf, say } = await loadVoiceCalculator();
  const entered = say(press(initialState, ...'12+'), 'ochenta mil');
  assert.equal(entered.pending, null);
  assert.equal(viewOf(entered).display, '80.000');
  assert.equal(viewOf(entered).expression, '80.000');
  assert.deepEqual(viewOf(entered).message, { text: 'Escuché: «ochenta mil»', tone: 'voz' });
  assert.deepEqual(press(entered, ...'*2=').pending, {
    operacion: 'evaluar',
    tokens: [80000, '*', 2],
  });
});

test('a phrase that is not understood explains it and keeps the operation (CU-09 A1)', async () => {
  const { initialState, press, viewOf, say } = await loadVoiceCalculator();
  const before = press(initialState, ...'12+3');
  for (const phrase of ['hola qué tal', 'más IVA', 'por ciento']) {
    const state = say(before, phrase);
    assert.deepEqual(viewOf(state).message, {
      text: `No entendí «${phrase}». Prueba con «dos millones más IVA».`,
      tone: 'err',
    });
    assert.equal(state.pending, null, phrase);
    assert.equal(viewOf(state).expression, '12 + 3', phrase);
  }
});

test('a spoken division by zero shows the spoken operation and is not recorded (RN-08)', async () => {
  const { initialState, press, settle, viewOf, say, historyRecordOf } = await loadVoiceCalculator();
  const asked = say(press(initialState, ...'12+'), 'diez dividido en cero');
  assert.deepEqual(asked.pending, { operacion: 'evaluar', tokens: [10, '/', 0] });
  const outcome = failure('division_por_cero');
  assert.equal(historyRecordOf(asked, asked.pending, outcome), null);

  const view = viewOf(settle(asked, outcome));
  assert.equal(view.error, true);
  assert.equal(view.expression, '10 ÷ 0');
  assert.equal(view.display, 'No se puede dividir por cero.');
});

test('the dictation listens in es-CL and delivers the partial and final phrase', async () => {
  for (const name of ['SpeechRecognition', 'webkitSpeechRecognition']) {
    const { browser, session } = controlledBrowser(name);
    const { dictation, events, press } = await openDictation(browser);
    const statuses = [];
    dictation.subscribe(() => statuses.push(dictation.status()));
    assert.equal(dictation.status(), 'available');

    press();
    assert.equal(session().lang, 'es-CL');
    assert.equal(session().interimResults, true);
    assert.equal(dictation.status(), 'available', 'aún no se da el permiso');

    session().allow();
    assert.equal(dictation.status(), 'listening');
    session().hear(['dos millones', ' más'], false);
    session().hear(['dos millones más IVA'], true);
    session().end();

    assert.equal(dictation.status(), 'available');
    assert.deepEqual(statuses, ['listening', 'available']);
    assert.deepEqual(events, [
      { type: 'listening' },
      { type: 'partial', phrase: 'dos millones más' },
      { type: 'phrase', phrase: 'dos millones más IVA' },
    ]);
  }
});

test('another press stops listening without using the partial phrase', async () => {
  const { browser, session } = controlledBrowser();
  const { dictation, events, press } = await openDictation(browser);
  press();
  session().allow();
  session().hear(['dos mill'], false);
  press();

  assert.equal(session().active, false);
  assert.equal(dictation.status(), 'available');
  assert.deepEqual(events, [
    { type: 'listening' },
    { type: 'partial', phrase: 'dos mill' },
    { type: 'stopped' },
  ]);
});

test('denying the permission disables the dictation and repeats the reason (CU-09 A3)', async () => {
  for (const error of ['not-allowed', 'service-not-allowed']) {
    const { browser, sessions, session } = controlledBrowser();
    const { dictation, events, press } = await openDictation(browser);
    press();
    session().fail(error);
    assert.equal(dictation.status(), 'unavailable');
    assert.deepEqual(events, [{ type: 'denied' }]);

    press();
    assert.deepEqual(events, [{ type: 'denied' }, { type: 'denied' }]);
    assert.equal(sessions.some(({ active }) => active), false);
  }
});

test('without recognition, the dictation is unavailable from the start (CU-09 A4)', async () => {
  const { dictation, events, press } = await openDictation({});
  assert.equal(dictation.status(), 'unavailable');
  press();
  assert.deepEqual(events, [{ type: 'unsupported' }]);
});

test('a temporary recognition error ends the listening and allows trying again', async () => {
  for (const error of ['no-speech', 'network', 'audio-capture']) {
    const { browser, session } = controlledBrowser();
    const { dictation, events, press } = await openDictation(browser);
    press();
    session().allow();
    session().fail(error);
    assert.equal(dictation.status(), 'available', error);
    assert.deepEqual(events, [{ type: 'listening' }, { type: 'stopped' }], error);

    press();
    session().allow();
    assert.equal(dictation.status(), 'listening', error);
  }
});

test('the display follows the dictation from listening to the request', async () => {
  const { initialState, viewOf, reduce } = await loadVoiceCalculator();
  const { browser, session } = controlledBrowser();
  const { dictation } = await openDictation(browser);
  let state = initialState;
  const press = () =>
    dictation.toggle((event) => {
      state = reduce(state, event);
    });

  press();
  session().allow();
  assert.deepEqual(viewOf(state).message, { text: LISTENING, tone: 'voz' });
  session().hear(['dos millones'], false);
  assert.deepEqual(viewOf(state).message, { text: 'Escuchando: «dos millones»', tone: 'voz' });
  assert.equal(state.pending, null);
  session().hear(['dos millones más IVA'], true);
  assert.deepEqual(state.pending, { operacion: 'agregar_iva', tokens: [2000000] });

  state = initialState;
  session().end();
  press();
  session().allow();
  press();
  assert.equal(viewOf(state).message.text, '', 'el mensaje de escucha no queda al detenerla');
});

test('without microphone, the reason is shown and the keyboard keeps working (RN-14)', async () => {
  const { initialState, press, viewOf, reduce } = await loadVoiceCalculator();
  for (const [type, text] of [['denied', DENIED], ['unsupported', UNSUPPORTED]]) {
    const state = reduce(press(initialState, ...'12+'), { type });
    assert.deepEqual(viewOf(state).message, { text, tone: 'err' });
    assert.deepEqual(press(state, ...'3=').pending, {
      operacion: 'evaluar',
      tokens: [12, '+', 3],
    });
  }
});

test('the reading starts off and reads only the results that arrive while it is on (RN-15)', async () => {
  const { browser, spoken, queue } = speakingBrowser();
  const speech = await openSpeech(browser);
  const { result: first } = basica(333333.33333333);
  const { result: vat } = iva(1190000, 1000000, 190000, 1190000);
  const { result: discount } = descuento(850000, 15, 127500, 722500);

  assert.equal(speech.enabled(), false);
  speech.read(first);
  assert.deepEqual(spoken, []);

  assert.equal(speech.toggle(), 'Lectura del resultado activada');
  assert.equal(speech.enabled(), true);
  assert.deepEqual(spoken, [['Lectura activada', 'es-CL']]);

  speech.read(first);
  speech.read(vat);
  speech.read(discount);
  assert.deepEqual(spoken.slice(1), [
    ['333.333,33', 'es-CL'],
    ['1.000.000 neto, 190.000 de IVA, total 1.190.000 pesos', 'es-CL'],
    ['722.500 pesos', 'es-CL'],
  ]);
  assert.deepEqual(queue(), ['722.500 pesos'], 'un resultado nuevo reemplaza la lectura anterior');

  assert.equal(speech.toggle(), 'Lectura del resultado desactivada');
  assert.equal(speech.enabled(), false);
  speech.read(first);
  assert.equal(spoken.length, 4);
});
