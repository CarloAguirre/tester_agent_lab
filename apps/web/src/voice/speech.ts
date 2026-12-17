import type { CalculationResult } from '@test-app/contracts';
import { formatDecimal } from '../calculator/format';

const isSpeechSupported = (): boolean =>
  'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;

/** Lee el texto e interrumpe la lectura anterior. Sin síntesis de voz no hace nada. */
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

/** RN-15 */
export function describeResult(result: CalculationResult): string {
  switch (result.tipo) {
    case 'iva': {
      const { neto, iva, total } = result.desglose;
      return `${formatDecimal(neto)} neto, ${formatDecimal(iva)} de IVA, total ${formatDecimal(total)} pesos`;
    }
    case 'dto':
      return `${formatDecimal(result.valor)} pesos`;
    case 'basica':
      return formatDecimal(result.valor);
  }
}
