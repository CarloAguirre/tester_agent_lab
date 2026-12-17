// Adaptador de SpeechRecognition. Los eventos del navegador no salen de este archivo.

/** Cómo terminó la escucha. `silence` incluye detenerla sin haber dicho nada. */
export type DictationOutcome =
  | { kind: 'phrase'; phrase: string }
  | { kind: 'silence' | 'denied' | 'failed' };

interface DictationHandlers {
  /** El permiso está dado y el micrófono escucha. */
  onStart: () => void;
  onPartial: (text: string) => void;
  /** Se llama una sola vez. */
  onEnd: (outcome: DictationOutcome) => void;
}

export interface Dictation {
  /** Deja de escuchar; lo ya dicho todavía puede llegar a `onEnd`. */
  stop: () => void;
  /** Descarta la escucha sin más avisos. */
  cancel: () => void;
}

// TypeScript no incluye esta API en todas sus versiones: se declara solo lo que se usa.
interface Recognition {
  lang: string;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((event: RecognitionResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

interface RecognitionResultEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
}

type RecognitionConstructor = new () => Recognition;

function findConstructor(): RecognitionConstructor | undefined {
  const api = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return api.SpeechRecognition ?? api.webkitSpeechRecognition;
}

export const isDictationSupported = () => findConstructor() !== undefined;

function outcomeOfError(error: string): DictationOutcome {
  switch (error) {
    case 'not-allowed':
    case 'service-not-allowed':
      return { kind: 'denied' };
    case 'no-speech':
    case 'aborted':
      return { kind: 'silence' };
    default:
      return { kind: 'failed' };
  }
}

/** Escucha una frase. Devuelve null si el navegador no tiene reconocimiento de voz. */
export function startDictation({
  onStart,
  onPartial,
  onEnd,
}: DictationHandlers): Dictation | null {
  const RecognitionApi = findConstructor();
  if (!RecognitionApi) return null;

  const recognition = new RecognitionApi();
  let outcome: DictationOutcome = { kind: 'silence' };
  recognition.lang = 'es-CL';
  recognition.interimResults = true;
  recognition.onstart = onStart;
  recognition.onresult = ({ results }) => {
    const pieces = Array.from(results);
    const text = pieces
      .map((piece) => piece[0].transcript)
      .join('')
      .trim();
    if (text === '') return;
    if (pieces.every((piece) => piece.isFinal)) outcome = { kind: 'phrase', phrase: text };
    else onPartial(text);
  };
  recognition.onerror = ({ error }) => {
    outcome = outcomeOfError(error);
  };
  recognition.onend = () => onEnd(outcome);
  recognition.start();

  return {
    stop: () => recognition.stop(),
    cancel: () => {
      recognition.onstart = null;
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      recognition.abort();
    },
  };
}
