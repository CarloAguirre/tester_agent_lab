import { useCallback, useEffect, useRef, useState } from 'react';
import type { CalculatorAction } from '../calculator/state';
import { parsePhrase } from './parsePhrase';
import { isRecognitionSupported, listen, type Listening } from './recognition';

export type DictationStatus = 'ready' | 'listening' | 'denied' | 'unsupported';

const UNAVAILABLE_MESSAGES = {
  denied: 'Sin permiso de micrófono. Puedes seguir con el teclado.',
  unsupported:
    'El dictado no está disponible en este navegador. Usa Chrome o Edge, o escribe con el teclado.',
} as const;

/** Escucha frases y las envía a la calculadora. `dispatch` debe ser estable. */
export function useDictation(dispatch: (action: CalculatorAction) => void) {
  const [status, setStatus] = useState<DictationStatus>(() =>
    isRecognitionSupported() ? 'ready' : 'unsupported',
  );
  const listening = useRef<Listening | null>(null);

  const release = useCallback(() => {
    listening.current?.release();
    listening.current = null;
  }, []);
  useEffect(() => release, [release]);

  /** Camino común de lo dictado y de las frases de ejemplo. */
  const submitPhrase = useCallback(
    (phrase: string) => {
      const command = parsePhrase(phrase);
      if (command.tipo === 'no_reconocida') {
        const text = `No entendí «${phrase}». Prueba con «dos millones más IVA».`;
        dispatch({ type: 'notify', message: { tone: 'error', text } });
      } else {
        dispatch({ type: 'phrase', phrase, command });
      }
    },
    [dispatch],
  );

  const toggle = useCallback(() => {
    const notify = (tone: 'error' | 'voice', text: string) =>
      dispatch({ type: 'notify', message: { tone, text } });

    if (status === 'denied' || status === 'unsupported') {
      notify('error', UNAVAILABLE_MESSAGES[status]);
      return;
    }
    if (listening.current) {
      listening.current.stop();
      return;
    }

    let answered = false;
    listening.current = listen({
      onStart: () => {
        setStatus('listening');
        notify('voice', 'Escuchando… di, por ejemplo, «dos millones más IVA».');
      },
      onPartial: text => {
        if (!answered) notify('voice', `Escuchando: «${text}»`);
      },
      onFinal: text => {
        if (answered) return;
        answered = true;
        submitPhrase(text);
      },
      onFailure: failure => {
        if (failure === 'sin_voz') return;
        answered = true;
        if (failure === 'no_disponible') {
          notify('error', UNAVAILABLE_MESSAGES.unsupported);
          return;
        }
        release();
        setStatus('denied');
        notify('error', UNAVAILABLE_MESSAGES.denied);
      },
      onEnd: () => {
        listening.current = null;
        setStatus('ready');
        if (!answered) dispatch({ type: 'listeningEnded' });
      },
    });
  }, [dispatch, release, status, submitPhrase]);

  return { status, toggle, submitPhrase };
}
