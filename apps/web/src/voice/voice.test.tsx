import type {
  CalculationOutcome,
  CalculationPort,
  CalculationRequest,
} from '@test-app/contracts';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';

// --- Dobles de las API del navegador ---

type Handler = ((event: Event) => void) | null;

/** Admite `onresult` y `addEventListener`, como el reconocimiento del navegador. */
class FakeRecognition extends EventTarget {
  static started: FakeRecognition[] = [];

  lang = '';
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  onstart: Handler = null;
  onresult: Handler = null;
  onerror: Handler = null;
  onend: Handler = null;
  active = false;

  start() {
    if (this.active) throw new DOMException('Ya está escuchando', 'InvalidStateError');
    this.active = true;
    FakeRecognition.started.push(this);
  }

  stop() {
    this.finish();
  }

  abort() {
    this.finish();
  }

  finish() {
    if (!this.active) return;
    this.active = false;
    this.emit(new Event('end'));
  }

  emit(event: Event) {
    const handlers: Readonly<Record<string, Handler>> = {
      start: this.onstart,
      result: this.onresult,
      error: this.onerror,
      end: this.onend,
    };
    handlers[event.type]?.call(this, event);
    this.dispatchEvent(event);
  }
}

class FakeUtterance {
  text: string;
  lang = '';

  constructor(text: string) {
    this.text = text;
  }
}

/** Textos leídos en voz alta, en orden, con su idioma. */
let spoken: string[] = [];

const recognition = (): FakeRecognition => {
  const latest = FakeRecognition.started.at(-1);
  if (!latest) throw new Error('No se inició el reconocimiento');
  return latest;
};

const allowMicrophone = () => act(() => recognition().emit(new Event('start')));

const hear = (transcript: string, isFinal: boolean) =>
  act(() => {
    const result = Object.assign([{ transcript, confidence: 0.9 }], { isFinal });
    recognition().emit(Object.assign(new Event('result'), { resultIndex: 0, results: [result] }));
  });

/** La persona termina la frase y el navegador cierra la escucha. */
function say(phrase: string) {
  hear(phrase, true);
  act(() => recognition().finish());
}

const failRecognition = (error: string) =>
  act(() => {
    recognition().emit(Object.assign(new Event('error'), { error, message: '' }));
    recognition().finish();
  });

// --- Puerto de cálculo ---

const basic = (valor: string, expresion: string): CalculationOutcome => ({
  ok: true,
  resultado: { tipo: 'basica', valor, expresion },
});

/** "evaluar 2 + 3": comando y tokens tal como los recibe el puerto. */
const describeRequest = ({ comando, tokens }: CalculationRequest): string =>
  [
    comando,
    ...tokens.map(token => {
      switch (token.tipo) {
        case 'numero':
          return token.valor;
        case 'operador':
          return token.operador;
        case 'porcentaje':
          return '%';
      }
    }),
  ].join(' ');

const ANSWERS: Readonly<Record<string, CalculationOutcome>> = {
  'evaluar 2 + 3': basic('5', '2 + 3'),
  'evaluar 15 % * 80000': basic('12000', '15% × 80.000'),
  'evaluar 120 * 45000': basic('5400000', '120 × 45.000'),
  'evaluar 1000000 / 3': basic('333333.33333333', '1.000.000 ÷ 3'),
  'evaluar 850000 - 15 %': {
    ok: true,
    resultado: {
      tipo: 'dto',
      valor: '722500',
      expresion: '850.000 − 15%',
      desglose: { base: '850000', porcentaje: '15', descuento: '127500', total: '722500' },
    },
  },
  'agregar_iva 1000000': {
    ok: true,
    resultado: {
      tipo: 'iva',
      valor: '1190000',
      expresion: '$ 1.000.000 + IVA 19%',
      desglose: { operacion: 'agregar', neto: '1000000', iva: '190000', total: '1190000' },
    },
  },
  'agregar_iva 2000000': {
    ok: true,
    resultado: {
      tipo: 'iva',
      valor: '2380000',
      expresion: '$ 2.000.000 + IVA 19%',
      desglose: { operacion: 'agregar', neto: '2000000', iva: '380000', total: '2380000' },
    },
  },
  'quitar_iva 1190000': {
    ok: true,
    resultado: {
      tipo: 'iva',
      valor: '1000000',
      expresion: '$ 1.190.000 − IVA 19%',
      desglose: { operacion: 'quitar', neto: '1000000', iva: '190000', total: '1190000' },
    },
  },
};

let requests: string[] = [];

const port: CalculationPort = {
  calcular: async request => {
    const key = describeRequest(request);
    requests.push(key);
    const outcome = ANSWERS[key];
    if (!outcome) throw new Error(`Petición sin respuesta preparada: ${key}`);
    return outcome;
  },
};

// --- Lo que ve la persona ---

type User = ReturnType<typeof userEvent.setup>;

const LISTENING_MESSAGE = 'Escuchando… di, por ejemplo, «dos millones más IVA».';
const DENIED_MESSAGE = 'Sin permiso de micrófono. Puedes seguir con el teclado.';
const UNSUPPORTED_MESSAGE =
  'El dictado no está disponible en este navegador. Usa Chrome o Edge, o escribe con el teclado.';

const READY = {
  label: 'Dictar operación (tecla D)',
  disabled: 'false',
  green: false,
  icon: '#mic',
};
const LISTENING = { label: 'Detener dictado', disabled: 'false', green: true, icon: '#mic' };
const UNAVAILABLE = {
  label: 'Dictado no disponible',
  disabled: 'true',
  green: false,
  icon: '#micoff',
};

const textOf = (selector: string) => document.querySelector(selector)?.textContent ?? '';
const display = () => textOf('#res');
const message = () => textOf('#msg');
const toast = () => textOf('.toast.show');
const showsResult = (text: string) => waitFor(() => expect(display()).toBe(text));
const showsMessage = (text: string) => waitFor(() => expect(message()).toBe(text));

function micButton(): HTMLButtonElement {
  const button = document.querySelector<HTMLButtonElement>('button.mic');
  if (!button) throw new Error('Falta el micrófono');
  return button;
}

function microphone() {
  const button = micButton();
  return {
    label: button.getAttribute('aria-label'),
    disabled: button.getAttribute('aria-disabled'),
    green: button.classList.contains('on'),
    icon: button.querySelector('use')?.getAttribute('href'),
  };
}

/** Chips de cada fila del historial, de la más reciente a la más antigua. */
const historyChips = () =>
  [...document.querySelectorAll('.hist li.it')].map(row =>
    [...row.querySelectorAll('.chip')].map(chip => chip.textContent),
  );

const readingButton = () => screen.getByRole('button', { name: /^Leer resultado/ });

function open() {
  const user = userEvent.setup();
  const { unmount } = render(<App port={port} />);
  return { user, unmount };
}

async function openListening() {
  const app = open();
  await app.user.click(micButton());
  allowMicrophone();
  return app;
}

beforeEach(() => {
  sessionStorage.clear();
  requests = [];
  spoken = [];
  FakeRecognition.started = [];
  vi.stubGlobal('webkitSpeechRecognition', FakeRecognition);
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
  vi.stubGlobal('speechSynthesis', {
    speak: ({ text, lang }: FakeUtterance) => spoken.push(`${lang}: ${text}`),
    cancel: () => undefined,
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe('escucha', () => {
  it.each<[string, (user: User) => Promise<void>]>([
    ['el micrófono', user => user.click(micButton())],
    ['la tecla D', user => user.keyboard('d')],
  ])('%s la inicia, la detiene y la vuelve a iniciar', async (_source, toggle) => {
    const { user } = open();
    expect(microphone()).toEqual(READY);

    await toggle(user);
    allowMicrophone();
    expect(recognition().lang).toBe('es-CL');
    expect(microphone()).toEqual(LISTENING);
    expect(message()).toBe(LISTENING_MESSAGE);
    expect(document.querySelector('#msg.voz')).not.toBeNull();

    await toggle(user);
    expect(recognition().active).toBe(false);
    expect(microphone()).toEqual(READY);

    await toggle(user);
    allowMicrophone();
    expect(recognition().active).toBe(true);
    expect(microphone()).toEqual(LISTENING);
  });

  it('Mayús + D sigue siendo Descuento y no dicta', async () => {
    const { user } = open();
    await user.keyboard('850000{Shift>}D{/Shift}');
    expect(message()).toBe('Ingresa el % de descuento sobre $ 850.000 y presiona =');
    expect(FakeRecognition.started).toHaveLength(0);

    await user.keyboard('d');
    expect(FakeRecognition.started).toHaveLength(1);
  });

  it('con el diálogo de atajos abierto, D y L no actúan', async () => {
    const { user } = open();
    const dialog = document.querySelector('dialog');
    dialog?.setAttribute('open', '');
    await user.keyboard('dl');
    expect(FakeRecognition.started).toHaveLength(0);
    expect(readingButton().getAttribute('aria-pressed')).toBe('false');

    dialog?.removeAttribute('open');
    await user.keyboard('dl');
    expect(FakeRecognition.started).toHaveLength(1);
    expect(readingButton().getAttribute('aria-pressed')).toBe('true');
  });

  it('muestra lo que va escuchando y calcula solo al terminar la frase', async () => {
    await openListening();
    hear('dos millones', false);
    expect(message()).toBe('Escuchando: «dos millones»');
    expect(requests).toEqual([]);

    say('dos millones más IVA');
    await showsResult('2.380.000');
    await showsMessage('Escuché: «dos millones más IVA»');
    expect(document.querySelector('#msg.voz')).not.toBeNull();
    expect(requests).toEqual(['agregar_iva 2000000']);
    expect(microphone()).toEqual(READY);
    expect(historyChips()).toEqual([['IVA', 'Voz']]);
    expect(JSON.parse(sessionStorage.getItem('kcalc.historial.v1') ?? '[]')[0].voz).toBe(
      'dos millones más IVA',
    );
  });

  it('un cálculo a mano después de dictar no lleva el chip Voz', async () => {
    const { user } = await openListening();
    say('dos millones más IVA');
    await waitFor(() => expect(historyChips()).toEqual([['IVA', 'Voz']]));

    await user.keyboard('2+3=');
    await waitFor(() => expect(historyChips()).toEqual([['Básica'], ['IVA', 'Voz']]));
    expect(message()).toBe('');
  });

  it('el chip Voz se conserva al recargar, también después de un cálculo a mano', async () => {
    const { user, unmount } = await openListening();
    say('dos millones más IVA');
    await waitFor(() => expect(historyChips()).toEqual([['IVA', 'Voz']]));
    await user.keyboard('2+3=');
    await waitFor(() => expect(historyChips()).toEqual([['Básica'], ['IVA', 'Voz']]));

    unmount();
    open();
    expect(historyChips()).toEqual([['Básica'], ['IVA', 'Voz']]);
  });

  it('rechaza un número dictado de más de 15 dígitos y conserva la entrada', async () => {
    const { user } = open();
    await user.keyboard('12');
    await user.click(micButton());
    allowMicrophone();
    say('1234567890123456');
    expect(message()).toBe('Máximo 15 dígitos por número.');
    expect(display()).toBe('12');
    expect(requests).toEqual([]);
  });

  it('si termina sin oír una frase, retira el aviso de escucha', async () => {
    await openListening();
    expect(message()).toBe(LISTENING_MESSAGE);
    failRecognition('no-speech');
    expect(message()).toBe('');
  });

  it('un número solo queda como entrada editable, sin calcular', async () => {
    const { user } = await openListening();
    say('ochenta mil');
    await showsResult('80.000');
    expect(message()).toBe('Escuché: «ochenta mil»');
    expect(requests).toEqual([]);
    expect(historyChips()).toEqual([]);

    await user.keyboard('{Backspace}');
    expect(display()).toBe('8.000');
  });

  it('si no entiende la frase, lo explica y conserva la entrada', async () => {
    const { user } = open();
    await user.keyboard('12');
    await user.click(micButton());
    allowMicrophone();
    say('hola');
    await showsMessage('No entendí «hola». Prueba con «dos millones más IVA».');
    expect(document.querySelector('#msg.err')).not.toBeNull();
    expect(display()).toBe('12');
    expect(requests).toEqual([]);
    expect(historyChips()).toEqual([]);
  });

  it('al desmontar libera el micrófono y deja de atender sus eventos', async () => {
    const { unmount } = await openListening();
    hear('dos millones', false);
    expect(message()).toBe('Escuchando: «dos millones»');

    unmount();
    expect(recognition().active).toBe(false);

    let attended = false;
    const late = Object.defineProperty(new Event('result'), 'results', {
      get: () => {
        attended = true;
        return [];
      },
    });
    recognition().emit(late);
    expect(attended).toBe(false);
  });
});

describe('cuando no se puede dictar', () => {
  it('con el permiso denegado deshabilita el micrófono y el teclado sigue funcionando', async () => {
    const { user } = open();
    await user.click(micButton());
    failRecognition('not-allowed');
    expect(microphone()).toEqual(UNAVAILABLE);
    expect(message()).toBe(DENIED_MESSAGE);
    expect(document.querySelector('#msg.err')).not.toBeNull();

    await user.keyboard('2+3=');
    await showsResult('5');
  });

  it('un silencio no se toma como permiso denegado', async () => {
    const { user } = await openListening();
    failRecognition('no-speech');
    expect(microphone()).toEqual(READY);

    await user.click(micButton());
    allowMicrophone();
    expect(microphone()).toEqual(LISTENING);
  });

  it('sin soporte lo explica con el micrófono y con D, y el resto sigue funcionando', async () => {
    vi.unstubAllGlobals();
    const { user } = open();
    expect(microphone()).toEqual(UNAVAILABLE);

    await user.click(micButton());
    expect(message()).toBe(UNSUPPORTED_MESSAGE);
    await user.keyboard('{Escape}');
    expect(message()).toBe('');
    await user.keyboard('d');
    expect(message()).toBe(UNSUPPORTED_MESSAGE);

    await user.keyboard('2+3=');
    await showsResult('5');
    await user.click(screen.getByRole('button', { name: '«dos millones más IVA»' }));
    await showsResult('2.380.000');
  });
});

describe('frases de ejemplo', () => {
  it.each([
    ['dos millones más IVA', 'agregar_iva 2000000', '2.380.000', 'IVA'],
    ['quince por ciento de ochenta mil', 'evaluar 15 % * 80000', '12.000', 'Básica'],
    ['850 mil menos 15 por ciento', 'evaluar 850000 - 15 %', '722.500', 'Descuento'],
    ['quitar IVA a 1.190.000', 'quitar_iva 1190000', '1.000.000', 'IVA'],
    ['120 horas por 45 mil', 'evaluar 120 * 45000', '5.400.000', 'Básica'],
    ['un millón dividido en tres', 'evaluar 1000000 / 3', '333.333,33', 'Básica'],
  ])('«%s» calcula como si se hubiera dictado', async (phrase, request, result, type) => {
    const { user } = open();
    await user.click(screen.getByRole('button', { name: `«${phrase}»` }));
    await showsResult(result);
    await showsMessage(`Escuché: «${phrase}»`);
    expect(requests).toEqual([request]);
    expect(historyChips()).toEqual([[type, 'Voz']]);
  });
});

describe('lectura del resultado', () => {
  it.each<[string, (user: User) => Promise<void>]>([
    ['el botón', user => user.click(readingButton())],
    ['la tecla L', user => user.keyboard('l')],
    ['la tecla L en mayúscula', user => user.keyboard('L')],
  ])('se alterna con %s y lee solo los resultados nuevos', async (_source, toggle) => {
    const { user } = open();
    expect(readingButton().getAttribute('aria-pressed')).toBe('false');
    await user.keyboard('2+3=');
    await showsResult('5');
    expect(spoken).toEqual([]);

    await toggle(user);
    expect(readingButton().getAttribute('aria-pressed')).toBe('true');
    expect(toast()).toBe('Lectura del resultado activada');
    expect(spoken).toEqual(['es-CL: Lectura activada']);

    await user.keyboard('1000000i');
    await showsResult('1.190.000');
    await user.keyboard('850000-15%=');
    await waitFor(() => expect(textOf('#expr')).toBe('850.000 − 15% ='));
    await user.keyboard('1000000/3=');
    await showsResult('333.333,33');
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    expect(message()).toBe('Se deshizo el último paso.');

    const everythingRead = [
      'es-CL: Lectura activada',
      'es-CL: 1.000.000 neto, 190.000 de IVA, total 1.190.000 pesos',
      'es-CL: 722.500 pesos',
      'es-CL: 333.333,33',
    ];
    await waitFor(() => expect(spoken).toEqual(everythingRead));

    await toggle(user);
    expect(readingButton().getAttribute('aria-pressed')).toBe('false');
    expect(toast()).toBe('Lectura del resultado desactivada');
    await user.keyboard('{Escape}2+3=');
    await showsResult('5');
    expect(spoken).toEqual(everythingRead);
  });

  it('sin síntesis de voz, activarla no impide calcular', async () => {
    vi.unstubAllGlobals();
    const { user } = open();
    await user.keyboard('l2+3=');
    await showsResult('5');
    expect(historyChips()).toEqual([['Básica']]);
  });
});
