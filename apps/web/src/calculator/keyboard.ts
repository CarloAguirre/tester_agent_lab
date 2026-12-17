import type { InputAction } from './state';

export type Command =
  | InputAction
  | { type: 'copy'; format: 'clp' | 'plain' }
  | { type: 'dictate' }
  | { type: 'toggleSpeech' }
  | { type: 'openShortcuts' };

export type KeyInput = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;

export interface KeyContext {
  dialogOpen: boolean;
  /** El foco está en un botón: Enter lo activa a él. */
  onButton: boolean;
  hasSelection: boolean;
}

/** RN-19, sin las combinaciones con Ctrl ni los dígitos. */
const COMMANDS = new Map<string, Command>([
  [',', { type: 'decimal' }],
  ['.', { type: 'decimal' }],
  ['+', { type: 'operator', operator: '+' }],
  ['-', { type: 'operator', operator: '-' }],
  ['*', { type: 'operator', operator: '*' }],
  ['x', { type: 'operator', operator: '*' }],
  ['X', { type: 'operator', operator: '*' }],
  ['/', { type: 'operator', operator: '/' }],
  ['%', { type: 'percent' }],
  ['Enter', { type: 'equals' }],
  ['=', { type: 'equals' }],
  ['Backspace', { type: 'backspace' }],
  ['Escape', { type: 'clear' }],
  ['Delete', { type: 'clear' }],
  ['i', { type: 'addVat' }],
  ['I', { type: 'removeVat' }],
  ['D', { type: 'discount' }],
  ['d', { type: 'dictate' }],
  ['l', { type: 'toggleSpeech' }],
  ['L', { type: 'toggleSpeech' }],
  ['?', { type: 'openShortcuts' }],
]);

/** Devuelve null si la tecla no tiene acción o le corresponde al navegador. */
export function commandForKey(input: KeyInput, context: KeyContext): Command | null {
  const { key } = input;
  if (context.dialogOpen) return null;
  if (input.ctrlKey || input.metaKey) {
    switch (key.toLowerCase()) {
      case 'z':
        return { type: 'undo' };
      case 'c':
        if (context.hasSelection) return null;
        return { type: 'copy', format: input.shiftKey ? 'plain' : 'clp' };
      default:
        return null;
    }
  }
  if (input.altKey || (key === 'Enter' && context.onButton)) return null;
  if (/^\d$/.test(key)) return { type: 'digit', digit: key };
  return COMMANDS.get(key) ?? null;
}
