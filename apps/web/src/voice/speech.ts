import type { CalculationResult } from '@test-app/contracts';
import { formatNumber } from '../calculator/format';

/** Los métodos no usan `this`: se pueden pasar sueltos a useSyncExternalStore. */
export interface Speech {
  enabled: () => boolean;
  subscribe: (listener: () => void) => () => void;
  /** Activa o desactiva la lectura y devuelve el aviso que corresponde mostrar. */
  toggle: () => string;
  /** Lee un resultado nuevo, solo si la lectura está activada. */
  read: (result: CalculationResult) => void;
}

interface SpeechBrowser {
  speechSynthesis?: Pick<SpeechSynthesis, 'speak' | 'cancel'>;
  SpeechSynthesisUtterance?: new (text: string) => SpeechSynthesisUtterance;
}

function spokenText(result: CalculationResult): string {
  switch (result.tipo) {
    case 'basica':
      return formatNumber(result.resultado);
    case 'iva': {
      const { neto, iva, total } = result.desglose;
      return `${formatNumber(neto)} neto, ${formatNumber(iva)} de IVA, total ${formatNumber(total)} pesos`;
    }
    case 'dto':
      return `${formatNumber(result.resultado)} pesos`;
  }
}

/** Lectura en voz alta con la síntesis del navegador (CU-10, RN-15). */
export function createSpeech(browser: SpeechBrowser): Speech {
  const listeners = new Set<() => void>();
  let enabled = false;

  const speak = (text: string) => {
    const { speechSynthesis, SpeechSynthesisUtterance } = browser;
    if (!speechSynthesis || !SpeechSynthesisUtterance) return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'es-CL';
    speechSynthesis.cancel();
    speechSynthesis.speak(utterance);
  };

  return {
    enabled: () => enabled,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    toggle: () => {
      enabled = !enabled;
      listeners.forEach((listener) => listener());
      if (!enabled) {
        browser.speechSynthesis?.cancel();
        return 'Lectura del resultado desactivada';
      }
      speak('Lectura activada');
      return 'Lectura del resultado activada';
    },
    read: (result) => {
      if (enabled) speak(spokenText(result));
    },
  };
}

export const browserSpeech = createSpeech(globalThis);
