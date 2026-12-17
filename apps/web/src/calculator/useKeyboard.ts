import { useEffect } from 'react';
import type { UserAction } from './state';
import { useFlash } from './useCalculator';

const ACTION_BY_KEY: Readonly<Partial<Record<string, UserAction>>> = {
  ',': { type: 'comma' },
  '.': { type: 'comma' },
  '+': { type: 'operator', operator: '+' },
  '-': { type: 'operator', operator: '-' },
  '*': { type: 'operator', operator: '*' },
  x: { type: 'operator', operator: '*' },
  X: { type: 'operator', operator: '*' },
  '/': { type: 'operator', operator: '/' },
  '%': { type: 'percent' },
  '=': { type: 'equals' },
  Enter: { type: 'equals' },
  Backspace: { type: 'backspace' },
  Escape: { type: 'clear' },
  Delete: { type: 'clear' },
  i: { type: 'vat', command: 'agregar_iva' },
  I: { type: 'vat', command: 'quitar_iva' },
  D: { type: 'discount' },
};

const actionForKey = (key: string): UserAction | undefined =>
  /^\d$/.test(key) ? { type: 'digit', digit: key } : ACTION_BY_KEY[key];

/** Une cada tecla física con su botón en pantalla. */
export function actionId(action: UserAction): string {
  switch (action.type) {
    case 'digit':
      return action.digit;
    case 'operator':
      return action.operator;
    default:
      return action.type;
  }
}

/** `chileno`: "$ 1.190.000". `plano`: "1190000". */
export type CopyFormat = 'chileno' | 'plano';

/** RN-17: con texto seleccionado, Ctrl + C es del navegador. */
const hasSelectedText = (): boolean => Boolean(window.getSelection()?.toString());

type Handlers = {
  dispatch: (action: UserAction) => void;
  openShortcuts: () => void;
  copyResult: (format: CopyFormat) => void;
  toggleDictation: () => void;
  toggleReading: () => void;
};

/** Atiende el teclado físico. Devuelve el `actionId` de la tecla recién presionada. */
export function useKeyboard({
  dispatch,
  openShortcuts,
  copyResult,
  toggleDictation,
  toggleReading,
}: Handlers): string | null {
  const [flashedKey, flashKey] = useFlash(120);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;
      const { key } = event;
      if (event.ctrlKey || event.metaKey) {
        switch (key.toLowerCase()) {
          case 'z':
            event.preventDefault();
            dispatch({ type: 'undo' });
            return;
          case 'c':
            if (!event.shiftKey && hasSelectedText()) return;
            event.preventDefault();
            copyResult(event.shiftKey ? 'plano' : 'chileno');
            return;
        }
        return;
      }
      if (event.altKey) return;
      switch (key) {
        case '?':
          openShortcuts();
          return;
        // Mayús + D es Descuento. Mantener la tecla presionada no alterna varias veces.
        case 'd':
          event.preventDefault();
          if (!event.repeat) toggleDictation();
          return;
        case 'l':
        case 'L':
          event.preventDefault();
          if (!event.repeat) toggleReading();
          return;
      }
      // Enter sobre un botón enfocado lo activa, como espera quien navega con teclado.
      const onButton = event.target instanceof Element && event.target.closest('button');
      if (key === 'Enter' && onButton) return;

      const action = actionForKey(key);
      if (!action) return;
      event.preventDefault();
      flashKey(actionId(action));
      dispatch(action);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [dispatch, openShortcuts, copyResult, toggleDictation, toggleReading, flashKey]);

  return flashedKey;
}
