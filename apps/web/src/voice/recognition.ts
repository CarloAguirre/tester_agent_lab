export type ListeningFailure = 'sin_permiso' | 'sin_voz' | 'no_disponible';

type Listeners = {
  onStart: () => void;
  onPartial: (text: string) => void;
  onFinal: (text: string) => void;
  onFailure: (failure: ListeningFailure) => void;
  onEnd: () => void;
};

export type Listening = {
  /** Termina la escucha. El navegador aún puede entregar lo que alcanzó a oír. */
  stop: () => void;
  /** Suelta el micrófono y deja de atender sus eventos. */
  release: () => void;
};

const recognitionConstructor = () => window.SpeechRecognition ?? window.webkitSpeechRecognition;

export const isRecognitionSupported = (): boolean => recognitionConstructor() !== undefined;

const FAILURES: ReadonlyMap<string, ListeningFailure> = new Map<string, ListeningFailure>([
  ['not-allowed', 'sin_permiso'],
  ['service-not-allowed', 'sin_permiso'],
  ['no-speech', 'sin_voz'],
  ['aborted', 'sin_voz'],
]);

/** Escucha una frase en español de Chile. Devuelve `null` si el navegador no lo permite. */
export function listen(listeners: Listeners): Listening | null {
  const Recognition = recognitionConstructor();
  if (!Recognition) return null;

  const recognition = new Recognition();
  recognition.lang = 'es-CL';
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.onstart = listeners.onStart;
  recognition.onresult = ({ results }) => {
    const parts = Array.from(results);
    const text = parts
      .map(part => part[0].transcript)
      .join('')
      .trim();
    if (text === '') return;
    if (parts.every(part => part.isFinal)) listeners.onFinal(text);
    else listeners.onPartial(text);
  };
  recognition.onerror = ({ error }) => listeners.onFailure(FAILURES.get(error) ?? 'no_disponible');
  recognition.onend = listeners.onEnd;
  recognition.start();

  return {
    stop: () => recognition.stop(),
    release: () => {
      recognition.onstart = null;
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      recognition.abort();
    },
  };
}
