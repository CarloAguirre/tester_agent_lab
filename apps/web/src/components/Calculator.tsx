import { useCallback, useEffect, useState } from 'react';
import { useKeyboard } from '../hooks/useKeyboard';
import type { MicState } from '../hooks/useVoice';
import type { CalculatorAction, CalculatorView, Message } from '../state/calculator';
import { Breakdown } from './Breakdown';
import { Icon, type IconName } from './Icons';
import { Keypad } from './Keypad';

const KEY_FLASH_MS = 120;
const VAT_FLASH_MS = 300;

const MESSAGE_ICONS: Record<Message['tone'], IconName | null> = {
  info: null,
  ok: 'check',
  err: 'alert',
  voz: 'mic',
};

const MIC_LABELS: Record<MicState, string> = {
  idle: 'Dictar operación (tecla D)',
  listening: 'Detener dictado',
  unavailable: 'Dictado no disponible',
};

interface Flash {
  action: CalculatorAction;
  duration: number;
}

interface CalculatorProps {
  view: CalculatorView;
  micState: MicState;
  dispatch: (action: CalculatorAction) => void;
  /** Copia una cifra del desglose. La del visor se pide con la acción `copy`. */
  onCopy: (text: string) => void;
  onToggleDictation: () => void;
  onToggleReading: () => void;
  onShowShortcuts: () => void;
}

export function Calculator({
  view,
  micState,
  dispatch,
  onCopy,
  onToggleDictation,
  onToggleReading,
  onShowShortcuts,
}: CalculatorProps) {
  const { message, result, hasError, copyText, copyPlainText, discountSelected } = view;
  const [flash, setFlash] = useState<Flash | null>(null);

  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), flash.duration);
    return () => clearTimeout(timer);
  }, [flash]);

  useEffect(() => {
    if (result?.kind !== 'iva') return;
    const type = result.breakdown.direction === 'add' ? 'add-vat' : 'remove-vat';
    setFlash({ action: { type }, duration: VAT_FLASH_MS });
  }, [result]);

  const handleKeyAction = useCallback(
    (action: CalculatorAction) => {
      setFlash({ action, duration: KEY_FLASH_MS });
      dispatch(action);
    },
    [dispatch],
  );
  // Pasa por la máquina de estados: durante un cálculo, la copia espera su turno.
  const copyDisplay = useCallback(
    (format: 'clp' | 'plain') => dispatch({ type: 'copy', format }),
    [dispatch],
  );
  useKeyboard({
    onAction: handleKeyAction,
    onCopy: copyDisplay,
    onToggleDictation,
    onToggleReading,
    onShowShortcuts,
  });

  const vatClass = (type: CalculatorAction['type']) =>
    flash?.action.type === type ? 'kiva sel' : 'kiva';
  const messageIcon = message && MESSAGE_ICONS[message.tone];

  return (
    <section className="card calc" aria-label="Calculadora">
      <div className="disp">
        <div className="disp-top">
          <button
            type="button"
            className={micState === 'listening' ? 'mic on' : 'mic'}
            aria-disabled={micState === 'unavailable'}
            aria-label={MIC_LABELS[micState]}
            title="Dictar operación (tecla D)"
            onClick={onToggleDictation}
          >
            <Icon name={micState === 'unavailable' ? 'micoff' : 'mic'} />
          </button>
          <div className="expr num" aria-label="Operación">
            {view.expression}
          </div>
        </div>
        <div className={hasError ? 'res err' : 'res num'} aria-live="polite" aria-atomic="true">
          {view.display}
        </div>
        <div
          className={message && message.tone !== 'info' ? `msg ${message.tone}` : 'msg'}
          aria-live="polite"
        >
          {messageIcon && <Icon name={messageIcon} />}
          {message && <span>{message.text}</span>}
        </div>
      </div>

      <div className="copy">
        <button
          type="button"
          className="btn pri"
          disabled={hasError}
          onClick={() => copyDisplay('clp')}
        >
          <Icon name="copy" />
          <span>Copiar {copyText}</span>
        </button>
        <button
          type="button"
          className="btn sec"
          title="Copiar como número plano, sin símbolo ni puntos"
          disabled={hasError}
          onClick={() => copyDisplay('plain')}
        >
          <span>{copyPlainText}</span>
          <small>plano</small>
        </button>
      </div>

      <Breakdown result={result} onCopy={onCopy} />

      <div className="iva" role="group" aria-label="Atajos de IVA y descuento">
        <button
          type="button"
          className={vatClass('add-vat')}
          title="Tecla I"
          onClick={() => dispatch({ type: 'add-vat' })}
        >
          <b>+ IVA</b>
          <span>neto → total</span>
        </button>
        <button
          type="button"
          className={vatClass('remove-vat')}
          title="Tecla Mayús + I"
          onClick={() => dispatch({ type: 'remove-vat' })}
        >
          <b>− IVA</b>
          <span>total → neto</span>
        </button>
        <button
          type="button"
          className={discountSelected ? 'kiva alt sel' : 'kiva alt'}
          title="Tecla Mayús + D"
          aria-pressed={discountSelected}
          onClick={() => dispatch({ type: 'discount' })}
        >
          <b>Descuento</b>
          <span>% sobre monto</span>
        </button>
      </div>

      <Keypad flashed={flash?.action ?? null} onAction={dispatch} />
    </section>
  );
}
