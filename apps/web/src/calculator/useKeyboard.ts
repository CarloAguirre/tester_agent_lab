import { useEffect } from 'react';
import type { CalculationOperator } from '@test-app/contracts';
import type { CalculatorAction, Digit } from './state';

/** Teclas del teclado en pantalla. */
export type PadKey = Digit | CalculationOperator | 'dec' | 'pct' | 'eq' | 'back' | 'clear' | 'undo';

export type KeyCommand =
  | { kind: 'action'; action: CalculatorAction; pad: PadKey | null }
  | { kind: 'shortcuts' };

export function padAction(key: PadKey): CalculatorAction {
  switch (key) {
    case 'dec':
      return { type: 'decimal' };
    case 'pct':
      return { type: 'percent' };
    case 'eq':
      return { type: 'equals' };
    case 'back':
      return { type: 'backspace' };
    case 'clear':
      return { type: 'clear' };
    case 'undo':
      return { type: 'undo' };
    case '+':
    case '-':
    case '*':
    case '/':
      return { type: 'operator', operator: key };
    default:
      return { type: 'digit', digit: key };
  }
}

/** RN-19: teclas que equivalen a una tecla en pantalla. */
const PAD_KEYS = new Map<string, PadKey>([
  [',', 'dec'],
  ['.', 'dec'],
  ['+', '+'],
  ['-', '-'],
  ['*', '*'],
  ['/', '/'],
  ['x', '*'],
  ['X', '*'],
  ['%', 'pct'],
  ['Enter', 'eq'],
  ['=', 'eq'],
  ['Backspace', 'back'],
  ['Escape', 'clear'],
  ['Delete', 'clear'],
]);

/** RN-19: atajos de IVA y descuento. */
const SHORTCUT_ACTIONS = new Map<string, CalculatorAction>([
  ['i', { type: 'addIva' }],
  ['I', { type: 'removeIva' }],
  ['D', { type: 'discount' }],
]);

const isDigit = (key: string): key is Digit => /^\d$/.test(key);

/** Comando de una tecla física, o null si no es un atajo de la calculadora. */
export function keyCommand(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'target'>): KeyCommand | null {
  const { key } = event;
  const modifier = event.ctrlKey || event.metaKey;
  if (modifier && key.toLowerCase() === 'z') return { kind: 'action', action: { type: 'undo' }, pad: null };
  if (modifier || event.altKey) return null;
  if (isDigit(key)) return { kind: 'action', action: padAction(key), pad: key };
  // Enter sobre un botón con foco lo activa; no calcula.
  if (key === 'Enter' && event.target instanceof Element && event.target.closest('button')) return null;
  const pad = PAD_KEYS.get(key);
  if (pad) return { kind: 'action', action: padAction(pad), pad };
  const action = SHORTCUT_ACTIONS.get(key);
  if (action) return { kind: 'action', action, pad: null };
  if (key === '?') return { kind: 'shortcuts' };
  return null;
}

/** Atajos de teclado en toda la página. No actúan con un diálogo abierto (RN-19). */
export function useKeyboard(onCommand: (command: KeyCommand) => void): void {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (document.querySelector('dialog[open]')) return;
      const command = keyCommand(event);
      if (!command) return;
      if (command.kind === 'action') event.preventDefault();
      onCommand(command);
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onCommand]);
}
