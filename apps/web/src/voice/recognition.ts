export type DictationStatus = 'available' | 'listening' | 'unavailable';

export type DictationEvent =
  | { type: 'listening' }
  | { type: 'partial'; phrase: string }
  | { type: 'phrase'; phrase: string }
  /** La escucha terminó sin una frase. */
  | { type: 'stopped' }
  | { type: 'denied' }
  | { type: 'unsupported' };

/** Los métodos no usan `this`: se pueden pasar sueltos a useSyncExternalStore. */
export interface Dictation {
  status: () => DictationStatus;
  subscribe: (listener: () => void) => () => void;
  /** Comienza a escuchar, se detiene o informa por qué no puede. */
  toggle: (emit: (event: DictationEvent) => void) => void;
}

/** Parte de SpeechRecognition que se usa; TypeScript no incluye esta API. */
interface Recognition {
  lang: string;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((event: { results: ArrayLike<RecognitionResult> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  abort: () => void;
}

type RecognitionResult = ArrayLike<{ transcript: string }> & { isFinal: boolean };

const PERMISSION_ERRORS = ['not-allowed', 'service-not-allowed'];

/** Dictado con el reconocimiento de voz del navegador (CU-09, RN-14). */
export function createDictation(browser: object): Dictation {
  const Recognition: (new () => Recognition) | undefined =
    Reflect.get(browser, 'SpeechRecognition') ?? Reflect.get(browser, 'webkitSpeechRecognition');

  const listeners = new Set<() => void>();
  let status: DictationStatus = Recognition ? 'available' : 'unavailable';
  /** Desde que se pide el permiso hasta que el navegador termina la escucha. */
  let session: Recognition | null = null;

  const setStatus = (next: DictationStatus) => {
    if (next === status) return;
    status = next;
    listeners.forEach((listener) => listener());
  };

  return {
    status: () => status,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    toggle: (emit) => {
      if (!Recognition) return emit({ type: 'unsupported' });
      if (status === 'unavailable') return emit({ type: 'denied' });
      // abort descarta lo escuchado; stop entregaría una frase a medio decir.
      if (session) return session.abort();

      const recognition = new Recognition();
      let delivered = false;
      recognition.lang = 'es-CL';
      recognition.interimResults = true;
      recognition.onstart = () => {
        setStatus('listening');
        emit({ type: 'listening' });
      };
      recognition.onresult = ({ results }) => {
        const heard = Array.from(results);
        const phrase = heard.map((result) => result[0]?.transcript ?? '').join('').trim();
        if (delivered || phrase === '') return;
        delivered = heard.every(({ isFinal }) => isFinal);
        emit({ type: delivered ? 'phrase' : 'partial', phrase });
      };
      recognition.onerror = ({ error }) => {
        if (!PERMISSION_ERRORS.includes(error)) return;
        setStatus('unavailable');
        emit({ type: 'denied' });
      };
      // El navegador siempre termina con `end`, también después de un error.
      recognition.onend = () => {
        session = null;
        if (status === 'unavailable') return;
        setStatus('available');
        if (!delivered) emit({ type: 'stopped' });
      };
      recognition.start();
      session = recognition;
    },
  };
}

export const browserDictation = createDictation(globalThis);
