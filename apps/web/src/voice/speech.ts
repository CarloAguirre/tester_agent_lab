// Lectura en voz alta (RN-15): texto que se lee y adaptador de speechSynthesis.

import type { CalculationResult } from '@test-app/contracts';
import { formatNumber } from '../lib/format';

export function spokenResult(result: CalculationResult): string {
  switch (result.kind) {
    case 'iva': {
      const { net, vat, total } = result.breakdown;
      return `${formatNumber(net)} neto, ${formatNumber(vat)} de IVA, total ${formatNumber(total)} pesos`;
    }
    case 'dto':
      return `${formatNumber(result.value)} pesos`;
    case 'basica':
      return formatNumber(result.value);
  }
}

const isSpeechSupported = () => 'speechSynthesis' in window;

/** Interrumpe lo que se esté leyendo. Sin síntesis de voz no hace nada. */
export function speak(text: string): void {
  if (!isSpeechSupported()) return;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'es-CL';
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
}

export function stopSpeaking(): void {
  if (isSpeechSupported()) window.speechSynthesis.cancel();
}
