import { useEffect } from 'react';
import type { CalculatorAction } from '../state/calculator';

const ACTIONS: Record<string, CalculatorAction> = {
  ',': { type: 'decimal' },
  '.': { type: 'decimal' },
  '+': { type: 'operator', operator: '+' },
  '-': { type: 'operator', operator: '-' },
  '*': { type: 'operator', operator: '*' },
  x: { type: 'operator', operator: '*' },
  X: { type: 'operator', operator: '*' },
  '/': { type: 'operator', operator: '/' },
  '%': { type: 'percent' },
  Enter: { type: 'equals' },
  '=': { type: 'equals' },
  Backspace: { type: 'backspace' },
  Escape: { type: 'clear' },
  Delete: { type: 'clear' },
  i: { type: 'add-vat' },
  I: { type: 'remove-vat' },
  D: { type: 'discount' },
};

interface KeyboardHandlers {
  onAction: (action: CalculatorAction) => void;
  onCopy: (format: 'clp' | 'plain') => void;
  onToggleDictation: () => void;
  onToggleReading: () => void;
  onShowShortcuts: () => void;
}

/** Teclado físico (RN-19). No actúa con un diálogo abierto. */
export function useKeyboard({
  onAction,
  onCopy,
  onToggleDictation,
  onToggleReading,
  onShowShortcuts,
}: KeyboardHandlers) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;
      const { key } = event;

      if (event.ctrlKey || event.metaKey) {
        const letter = key.toLowerCase();
        if (letter === 'z') {
          event.preventDefault();
          onAction({ type: 'undo' });
        } else if (letter === 'c' && !String(window.getSelection() ?? '')) {
          // Con texto seleccionado, la copia es la del navegador (RN-17).
          event.preventDefault();
          onCopy(event.shiftKey ? 'plain' : 'clp');
        }
        return;
      }
      if (event.altKey) return;
      // Enter sobre un botón enfocado ya lo pulsa.
      if (key === 'Enter' && event.target instanceof Element && event.target.closest('button')) {
        return;
      }
      // Mayús + D es Descuento. Mantener la tecla presionada no alterna de nuevo.
      if (key === 'd' || key === 'l' || key === 'L') {
        event.preventDefault();
        if (event.repeat) return;
        if (key === 'd') onToggleDictation();
        else onToggleReading();
        return;
      }

      if (key === '?') {
        event.preventDefault();
        onShowShortcuts();
        return;
      }

      const action: CalculatorAction | undefined = /^\d$/.test(key)
        ? { type: 'digit', digit: key }
        : ACTIONS[key];
      if (!action) return;
      event.preventDefault();
      onAction(action);
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onAction, onCopy, onToggleDictation, onToggleReading, onShowShortcuts]);
}
