import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CalculationRequest, CalculationResponse } from '@test-app/contracts';
import App from '../App';

// Los dobles reemplazan las API del navegador: el micrófono y el audio reales no se verifican aquí.

// ---------- doble de SpeechRecognition ----------

type RecognitionEvent = 'start' | 'result' | 'error' | 'end';
type Handler = ((event: Event) => void) | null;

/** Reconocimientos iniciados, en orden. */
let started: FakeRecognition[] = [];

class FakeRecognition extends EventTarget {
  lang = '';
  interimResults = false;
  continuous = false;
  maxAlternatives = 1;
  onstart: Handler = null;
  onresult: Handler = null;
  onerror: Handler = null;
  onend: Handler = null;
  private running = false;

  // Como en el navegador, la escucha empieza después, con el evento `start`.
  start() {
    if (this.running) throw new DOMException('Ya iniciado', 'InvalidStateError');
    this.running = true;
    started.push(this);
  }

  stop() {
    this.finish();
  }

  abort() {
    if (this.running) this.fail('aborted');
  }

  emit(type: RecognitionEvent, data: object = {}) {
    const event = Object.assign(new Event(type), data);
    act(() => {
      this.dispatchEvent(event);
      this[`on${type}` as const]?.(event);
    });
  }

  /** El navegador puede repartir la transcripción parcial en varios tramos. */
  hearPartial(...pieces: string[]) {
    if (this.interimResults) this.emitTranscript(pieces, false);
  }

  hearFinal(phrase: string) {
    this.emitTranscript([phrase], true);
    this.finish();
  }

  fail(error: string) {
    this.emit('error', { error });
    this.finish();
  }

  private finish() {
    if (!this.running) return;
    this.running = false;
    this.emit('end');
  }

  private emitTranscript(pieces: string[], isFinal: boolean) {
    const results = pieces.map((transcript) =>
      Object.assign([{ transcript, confidence: 0.9 }], { isFinal }),
    );
    this.emit('result', { resultIndex: 0, results });
  }
}

const supportRecognition = (name = 'webkitSpeechRecognition') =>
  vi.stubGlobal(name, FakeRecognition);

function recognizer(): FakeRecognition {
  const latest = started.at(-1);
  if (!latest) throw new Error('No se inició el reconocimiento');
  return latest;
}

// ---------- doble de speechSynthesis ----------

function recordSpeech() {
  const spoken: { text: string; lang: string }[] = [];
  vi.stubGlobal(
    'SpeechSynthesisUtterance',
    class {
      lang = '';
      constructor(public text: string) {}
    },
  );
  vi.stubGlobal('speechSynthesis', {
    speak: ({ text, lang }: { text: string; lang: string }) => spoken.push({ text, lang }),
    cancel: () => {},
    getVoices: () => [],
  });
  return spoken;
}

// ---------- respuestas del motor ----------

const SUM: CalculationResponse = {
  ok: true,
  result: { kind: 'basica', expression: '2 + 3', value: 5 },
};
const DIVISION: CalculationResponse = {
  ok: true,
  result: { kind: 'basica', expression: '1.000.000 ÷ 3', value: 333333.33333333 },
};
const VAT_ADDED: CalculationResponse = {
  ok: true,
  result: {
    kind: 'iva',
    expression: '$ 2.000.000 + IVA 19%',
    value: 2380000,
    breakdown: { direction: 'add', net: 2000000, vat: 380000, total: 2380000 },
  },
};
const VAT_REMOVED: CalculationResponse = {
  ok: true,
  result: {
    kind: 'iva',
    expression: '$ 1.190.000 − IVA 19%',
    value: 1000000,
    breakdown: { direction: 'remove', net: 1000000, vat: 190000, total: 1190000 },
  },
};
const DISCOUNT: CalculationResponse = {
  ok: true,
  result: {
    kind: 'dto',
    expression: '850.000 − 15%',
    value: 722500,
    breakdown: { base: 850000, percent: 15, discount: 127500, total: 722500 },
  },
};
const PREVIEW: CalculationResponse = {
  ok: true,
  result: { kind: 'basica', expression: '', value: 0 },
};

/** Responde las confirmaciones en orden; la última se repite. */
function renderApp(...responses: CalculationResponse[]) {
  const confirmed: CalculationRequest[] = [];
  const port = {
    calculate: async (request: CalculationRequest) => {
      if (request.operation === 'preview') return PREVIEW;
      confirmed.push(request);
      return responses[Math.min(confirmed.length, responses.length) - 1];
    },
  };
  render(
    <StrictMode>
      <App calculationPort={port} />
    </StrictMode>,
  );
  return { confirmed };
}

// ---------- interacción y lectura de la pantalla ----------

function query(selector: string): Element {
  const element = document.querySelector(selector);
  if (!element) throw new Error(`Falta ${selector}`);
  return element;
}

const key = (value: string, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(document.body, { key: value, ...init });
const type = (keys: string) => [...keys].forEach((value) => key(value));
const button = (name: string | RegExp) => screen.getByRole('button', { name });

const display = () => query('.res').textContent;
const message = () => query('.msg').textContent;
const toast = () => document.querySelector('.toast.show')?.textContent;
const rowElements = () => [...document.querySelectorAll<HTMLElement>('.hist li:not(.empty)')];
const chips = () =>
  rowElements().map((row) => [...row.querySelectorAll('.chip')].map((chip) => chip.textContent));

const mic = () => query('.mic');
const micState = () => ({
  label: mic().getAttribute('aria-label'),
  icon: mic().querySelector('use')?.getAttribute('href'),
  disabled: mic().getAttribute('aria-disabled'),
  listening: mic().classList.contains('on'),
});
const IDLE = {
  label: 'Dictar operación (tecla D)',
  icon: '#mic',
  disabled: 'false',
  listening: false,
};
const LISTENING = { label: 'Detener dictado', icon: '#mic', disabled: 'false', listening: true };
const UNAVAILABLE = {
  label: 'Dictado no disponible',
  icon: '#micoff',
  disabled: 'true',
  listening: false,
};

function listen() {
  key('d');
  recognizer().emit('start');
}

function dictate(phrase: string) {
  listen();
  recognizer().hearFinal(phrase);
}

/** Teclea una operación y espera las filas que debe haber después. */
async function calculate(keys: string, expectedRows: number) {
  type(keys);
  await waitFor(() => expect(rowElements()).toHaveLength(expectedRows));
}

beforeEach(() => {
  sessionStorage.clear();
  started = [];
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('dictado', () => {
  it.each<[string, string, () => void]>([
    ['el micrófono', 'webkitSpeechRecognition', () => fireEvent.click(mic())],
    ['la tecla D', 'SpeechRecognition', () => key('d')],
  ])('%s inicia y detiene la escucha con %s', (_control, api, toggle) => {
    supportRecognition(api);
    renderApp(SUM);
    expect(micState()).toEqual(IDLE);

    toggle();
    // Mientras el navegador pide permiso todavía no se escucha.
    expect(micState()).toEqual(IDLE);
    recognizer().emit('start');
    expect(recognizer().lang).toBe('es-CL');
    expect(micState()).toEqual(LISTENING);
    expect(message()).toBe('Escuchando… di, por ejemplo, «dos millones más IVA».');

    toggle();
    expect(micState()).toEqual(IDLE);
    expect(started).toHaveLength(1);
  });

  it('muestra la transcripción parcial y luego calcula con origen voz', async () => {
    supportRecognition();
    const { confirmed } = renderApp(VAT_ADDED, SUM);
    type('7');
    listen();
    recognizer().hearPartial('dos millones');
    expect(message()).toBe('Escuchando: «dos millones»');
    recognizer().hearPartial('dos millones', ' más IVA');
    expect(message()).toBe('Escuchando: «dos millones más IVA»');
    expect(confirmed).toEqual([]);

    recognizer().hearFinal('dos millones más IVA');
    await waitFor(() => expect(display()).toBe('2.380.000'));
    expect(message()).toBe('Escuché: «dos millones más IVA»');
    expect(query('.msg').classList.contains('voz')).toBe(true);
    expect(query('.msg use').getAttribute('href')).toBe('#mic');
    expect(micState()).toEqual(IDLE);
    expect(confirmed).toEqual([{ operation: 'add-vat', tokens: [2000000] }]);
    expect(chips()).toEqual([['IVA', 'Voz']]);

    // El origen voz no pasa al cálculo siguiente.
    await calculate('2+3=', 2);
    expect(chips()).toEqual([['Básica'], ['IVA', 'Voz']]);
    expect(message()).toBe('');
  });

  it('una frase que es solo un número queda como entrada, sin calcular', async () => {
    supportRecognition();
    const { confirmed } = renderApp(SUM);
    dictate('ochenta mil');
    expect(display()).toBe('80.000');
    expect(message()).toBe('Escuché: «ochenta mil»');
    expect(confirmed).toEqual([]);
    expect(rowElements()).toHaveLength(0);

    await calculate('+5=', 1);
    expect(confirmed).toEqual([{ operation: 'evaluate', tokens: [80000, '+', 5] }]);
    expect(chips()).toEqual([['Básica']]);
  });

  it('una frase no reconocida lo informa y no calcula ni cambia lo ingresado', async () => {
    supportRecognition();
    const { confirmed } = renderApp(SUM);
    type('12');
    dictate('buenos días');
    expect(message()).toBe('No entendí «buenos días». Prueba con «dos millones más IVA».');
    expect(query('.msg').classList.contains('err')).toBe(true);
    expect(display()).toBe('12');
    expect(confirmed).toEqual([]);

    await calculate('+3=', 1);
    expect(confirmed).toEqual([{ operation: 'evaluate', tokens: [12, '+', 3] }]);
  });

  it('un error de cálculo dictado se muestra y no se registra', async () => {
    supportRecognition();
    renderApp({ ok: false, error: { code: 'DIVISION_BY_ZERO' } });
    dictate('diez dividido por cero');
    await waitFor(() => expect(display()).toBe('No se puede dividir por cero.'));
    expect(rowElements()).toHaveLength(0);
  });

  it('un número dictado de más de 15 dígitos se rechaza y conserva lo ingresado', () => {
    supportRecognition();
    renderApp(SUM);
    type('12');
    dictate('1234567890123456');
    expect(message()).toBe('Máximo 15 dígitos por número.');
    expect(display()).toBe('12');
  });

  it('deshacer un número dictado recupera lo anterior en un paso', () => {
    supportRecognition();
    renderApp(SUM);
    type('12');
    dictate('ochenta mil');
    key('z', { ctrlKey: true });
    expect(display()).toBe('12');
  });

  it('si el motor falla, la operación dictada queda editable como si se hubiera tecleado', async () => {
    render(<App />);
    fireEvent.click(button('«dos millones más IVA»'));
    await waitFor(() => expect(message()).toMatch(/no está disponible/i));
    expect(rowElements()).toHaveLength(0);
    key('5');
    expect(display()).toBe('20.000.005');
  });

  it('D mayúscula sigue siendo Descuento y d no actúa con un diálogo abierto', async () => {
    supportRecognition();
    renderApp(SUM);
    type('850000');
    key('D', { shiftKey: true });
    await waitFor(() => expect(button(/^Descuento/).getAttribute('aria-pressed')).toBe('true'));
    expect(started).toHaveLength(0);

    const dialog = document.createElement('dialog');
    dialog.setAttribute('open', '');
    document.body.append(dialog);
    key('d');
    expect(started).toHaveLength(0);

    dialog.remove();
    key('d');
    expect(started).toHaveLength(1);
  });
});

describe('dictado no disponible', () => {
  it('sin soporte, el micrófono aparece tachado, lo explica y el teclado sigue operativo', async () => {
    const explanation =
      'El dictado no está disponible en este navegador. Usa Chrome o Edge, o escribe con el teclado.';
    renderApp(SUM);
    await waitFor(() => expect(micState()).toEqual(UNAVAILABLE));

    key('d');
    expect(message()).toBe(explanation);
    key('Escape');
    expect(message()).toBe('');
    fireEvent.click(mic());
    expect(message()).toBe(explanation);

    await calculate('2+3=', 1);
    expect(display()).toBe('5');
  });

  it.each(['not-allowed', 'service-not-allowed'])(
    'con permiso denegado (%s) lo informa y el teclado sigue operativo',
    async (error) => {
      supportRecognition();
      renderApp(SUM);
      key('d');
      recognizer().fail(error);
      expect(message()).toBe('Sin permiso de micrófono. Puedes seguir con el teclado.');
      expect(micState()).toEqual(UNAVAILABLE);

      await calculate('2+3=', 1);
      expect(display()).toBe('5');

      // Al insistir repite el motivo real, sin volver a escuchar.
      key('d');
      expect(message()).toBe('Sin permiso de micrófono. Puedes seguir con el teclado.');
      expect(started).toHaveLength(1);
    },
  );

  it('si el reconocimiento falla, avisa y permite reintentar', () => {
    supportRecognition();
    renderApp(SUM);
    listen();
    recognizer().fail('network');
    expect(message()).toBe('No se pudo escuchar. Intenta de nuevo o sigue con el teclado.');
    expect(micState()).toEqual(IDLE);
    listen();
    expect(micState()).toEqual(LISTENING);
  });

  it('si no se oyó nada, el micrófono queda disponible para reintentar', async () => {
    supportRecognition();
    renderApp(VAT_ADDED);
    listen();
    recognizer().fail('no-speech');
    expect(micState()).toEqual(IDLE);
    expect(message()).toBe('');

    dictate('dos millones más IVA');
    await waitFor(() => expect(display()).toBe('2.380.000'));
  });
});

describe('frases de ejemplo', () => {
  it('ofrece las seis de la maqueta, en orden', () => {
    renderApp(SUM);
    const items = [...query('.ejs').children].map((item) => [
      item.tagName.toLowerCase(),
      item.textContent,
    ]);
    expect(items).toEqual([
      ['span', 'Frases de ejemplo para probar el dictado:'],
      ['button', '«dos millones más IVA»'],
      ['button', '«quince por ciento de ochenta mil»'],
      ['button', '«850 mil menos 15 por ciento»'],
      ['button', '«quitar IVA a 1.190.000»'],
      ['button', '«120 horas por 45 mil»'],
      ['button', '«un millón dividido en tres»'],
      ['span', 'Simulan lo que se escucharía.'],
    ]);
  });

  // Sin reconocimiento de voz: los ejemplos no dependen del micrófono.
  it.each<[string, CalculationRequest, CalculationResponse, string, string]>([
    [
      'dos millones más IVA',
      { operation: 'add-vat', tokens: [2000000] },
      VAT_ADDED,
      '2.380.000',
      'IVA',
    ],
    [
      'quince por ciento de ochenta mil',
      { operation: 'evaluate', tokens: [15, '%', '*', 80000] },
      { ok: true, result: { kind: 'basica', expression: '15% × 80.000', value: 12000 } },
      '12.000',
      'Básica',
    ],
    [
      '850 mil menos 15 por ciento',
      { operation: 'evaluate', tokens: [850000, '-', 15, '%'] },
      DISCOUNT,
      '722.500',
      'Descuento',
    ],
    [
      'quitar IVA a 1.190.000',
      { operation: 'remove-vat', tokens: [1190000] },
      VAT_REMOVED,
      '1.000.000',
      'IVA',
    ],
    [
      '120 horas por 45 mil',
      { operation: 'evaluate', tokens: [120, '*', 45000] },
      { ok: true, result: { kind: 'basica', expression: '120 × 45.000', value: 5400000 } },
      '5.400.000',
      'Básica',
    ],
    [
      'un millón dividido en tres',
      { operation: 'evaluate', tokens: [1000000, '/', 3] },
      DIVISION,
      '333.333,33',
      'Básica',
    ],
  ])('«%s» sigue el flujo del dictado', async (phrase, request, response, shown, kind) => {
    const { confirmed } = renderApp(response);
    fireEvent.click(button(`«${phrase}»`));
    await waitFor(() => expect(display()).toBe(shown));
    expect(message()).toBe(`Escuché: «${phrase}»`);
    expect(confirmed).toEqual([request]);
    expect(chips()).toEqual([[kind, 'Voz']]);
  });
});

describe('lectura del resultado', () => {
  const toggleState = () => button('Leer resultado').getAttribute('aria-pressed');

  it('inicia desactivada; el botón y la tecla L la alternan con sus avisos', async () => {
    const spoken = recordSpeech();
    renderApp(SUM);
    expect(toggleState()).toBe('false');
    await calculate('2+3=', 1);
    expect(spoken).toEqual([]);

    // Al activarla no lee el resultado que ya estaba en el visor.
    fireEvent.click(button('Leer resultado'));
    expect(toggleState()).toBe('true');
    await waitFor(() => expect(toast()).toBe('Lectura del resultado activada'));
    expect(spoken).toEqual([{ text: 'Lectura activada', lang: 'es-CL' }]);

    key('L', { shiftKey: true });
    expect(toggleState()).toBe('false');
    await waitFor(() => expect(toast()).toBe('Lectura del resultado desactivada'));
    await calculate('2+3=', 2);
    expect(spoken).toHaveLength(1);

    key('l');
    expect(toggleState()).toBe('true');
    expect(spoken.map(({ text }) => text)).toEqual(['Lectura activada', 'Lectura activada']);
  });

  it.each<[string, string, CalculationResponse, string]>([
    ['una operación básica', '2+3=', SUM, '5'],
    ['un resultado con decimales', '1000000/3=', DIVISION, '333.333,33'],
    ['un descuento', '850000-15%=', DISCOUNT, '722.500 pesos'],
    [
      'IVA agregado',
      '2000000i',
      VAT_ADDED,
      '2.000.000 neto, 380.000 de IVA, total 2.380.000 pesos',
    ],
    [
      'IVA quitado',
      '1190000I',
      VAT_REMOVED,
      '1.000.000 neto, 190.000 de IVA, total 1.190.000 pesos',
    ],
  ])('lee %s una sola vez y en es-CL', async (_case, keys, response, text) => {
    const spoken = recordSpeech();
    renderApp(response);
    key('l');
    await calculate(keys, 1);
    await waitFor(() =>
      expect(spoken).toEqual([
        { text: 'Lectura activada', lang: 'es-CL' },
        { text, lang: 'es-CL' },
      ]),
    );
  });

  it('lee solo resultados nuevos: ni deshacer ni usar el historial los repiten', async () => {
    const spoken = recordSpeech();
    renderApp(SUM, SUM, DISCOUNT);
    key('l');
    await calculate('2+3=', 1);
    key('Escape');
    key('z', { ctrlKey: true });
    expect(display()).toBe('5');
    fireEvent.click(within(rowElements()[0]).getByRole('button', { name: /^Usar/ }));
    expect(message()).toContain('Usando $ 5 del historial');

    // Un cálculo nuevo con la misma cifra sí se lee.
    key('Escape');
    await calculate('2+3=', 2);
    await calculate('850000-15%=', 3);
    await waitFor(() =>
      expect(spoken.map(({ text }) => text)).toEqual([
        'Lectura activada',
        '5',
        '5',
        '722.500 pesos',
      ]),
    );
  });

  it('sin síntesis de voz, activarla no impide calcular', async () => {
    renderApp(SUM);
    key('l');
    expect(toggleState()).toBe('true');
    await calculate('2+3=', 1);
    expect(display()).toBe('5');
  });
});
