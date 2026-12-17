import { useCallback, useEffect, useRef, useState } from 'react';
import type { Notice } from '../components/Toast';
import type { HistoryEntry } from '../state/history';
import {
  isDictationSupported,
  startDictation,
  type Dictation,
  type DictationOutcome,
} from '../voice/recognition';
import { speak, spokenResult, stopSpeaking } from '../voice/speech';
import type { SessionAction } from './useCalculator';

const NO_SUPPORT =
  'El dictado no está disponible en este navegador. Usa Chrome o Edge, o escribe con el teclado.';
const NO_PERMISSION = 'Sin permiso de micrófono. Puedes seguir con el teclado.';
const FAILED = 'No se pudo escuchar. Intenta de nuevo o sigue con el teclado.';

export type MicState = 'idle' | 'listening' | 'unavailable';

interface VoiceOptions {
  dispatch: (action: SessionAction) => void;
  /** Último resultado obtenido en esta visita. */
  newEntry: HistoryEntry | null;
  onNotice: (notice: Notice) => void;
}

/** Conecta el dictado y la lectura del navegador con la calculadora. */
export function useVoice({ dispatch, newEntry, onNotice }: VoiceOptions) {
  // ---------- dictado ----------

  const dictation = useRef<Dictation | null>(null);
  const [listening, setListening] = useState(false);
  /** Por qué el micrófono quedó deshabilitado (RN-14). */
  const [unavailable, setUnavailable] = useState<string | null>(null);

  useEffect(() => {
    // Como en la maqueta, el micrófono parte disponible y se tacha al comprobar el soporte.
    const timer = setTimeout(() => {
      if (!isDictationSupported()) setUnavailable(NO_SUPPORT);
    });
    return () => clearTimeout(timer);
  }, []);

  useEffect(
    () => () => {
      dictation.current?.cancel();
      dictation.current = null;
    },
    [],
  );

  const toggleDictation = useCallback(() => {
    const showError = (text: string) =>
      dispatch({ type: 'notify', message: { text, tone: 'err' } });
    const disable = (reason: string) => {
      setUnavailable(reason);
      showError(reason);
    };
    const finish = (outcome: DictationOutcome) => {
      dictation.current = null;
      setListening(false);
      switch (outcome.kind) {
        case 'phrase':
          return dispatch({ type: 'dictate', phrase: outcome.phrase });
        case 'silence':
          return dispatch({ type: 'listening', text: null });
        case 'denied':
          return disable(NO_PERMISSION);
        case 'failed':
          return showError(FAILED);
      }
    };

    if (unavailable) {
      showError(unavailable);
      return;
    }
    if (dictation.current) {
      dictation.current.stop();
      return;
    }
    dictation.current = startDictation({
      onStart: () => {
        setListening(true);
        dispatch({
          type: 'listening',
          text: 'Escuchando… di, por ejemplo, «dos millones más IVA».',
        });
      },
      onPartial: (text) => dispatch({ type: 'listening', text: `Escuchando: «${text}»` }),
      onEnd: finish,
    });
    if (!dictation.current) disable(NO_SUPPORT);
  }, [dispatch, unavailable]);

  // ---------- lectura ----------

  const [reading, setReading] = useState(false);
  const lastEntry = useRef(newEntry);

  useEffect(() => {
    if (!newEntry || newEntry === lastEntry.current) return;
    // También se anota con la lectura apagada: al activarla no se lee un resultado anterior.
    lastEntry.current = newEntry;
    if (reading) speak(spokenResult(newEntry.result));
  }, [newEntry, reading]);

  const toggleReading = useCallback(() => {
    setReading(!reading);
    onNotice({ text: `Lectura del resultado ${reading ? 'desactivada' : 'activada'}` });
    if (reading) stopSpeaking();
    else speak('Lectura activada');
  }, [onNotice, reading]);

  const micState: MicState = unavailable ? 'unavailable' : listening ? 'listening' : 'idle';
  return { micState, toggleDictation, reading, toggleReading };
}
