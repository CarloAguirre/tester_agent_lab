import { useCallback, useEffect, useState } from 'react';
import { useCalculator } from '../hooks/useCalculator';
import { useKeyboard } from '../hooks/useKeyboard';
import type { CalculationPort } from '../services/calculationPort';
import type { CalculatorAction, Message } from '../state/calculator';
import { Breakdown } from './Breakdown';
import { Icon, type IconName } from './Icons';
import { Keypad } from './Keypad';

const KEY_FLASH_MS = 120;
const VAT_FLASH_MS = 300;

const MESSAGE_ICONS: Record<Message['tone'], IconName | null> = {
  info: null,
  ok: 'check',
  err: 'alert',
};

interface Flash {
  action: CalculatorAction;
  duration: number;
}

interface CalculatorProps {
  port?: CalculationPort;
  onNotice: (text: string) => void;
}

export function Calculator({ port, onNotice }: CalculatorProps) {
  const { view, dispatch } = useCalculator(port);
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

  const copy = useCallback(
    async (text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        onNotice(`Copiado: ${text}`);
      } catch {
        dispatch({
          type: 'notify',
          message: {
            text: 'No se pudo copiar. Selecciona el número y usa Ctrl + C.',
            tone: 'err',
          },
        });
      }
    },
    [dispatch, onNotice],
  );

  const handleKeyAction = useCallback(
    (action: CalculatorAction) => {
      setFlash({ action, duration: KEY_FLASH_MS });
      dispatch(action);
    },
    [dispatch],
  );
  const handleKeyCopy = useCallback(
    (format: 'clp' | 'plain') => {
      if (!hasError) void copy(format === 'plain' ? copyPlainText : copyText);
    },
    [copy, copyPlainText, copyText, hasError],
  );
  useKeyboard({ onAction: handleKeyAction, onCopy: handleKeyCopy });

  const vatClass = (type: CalculatorAction['type']) =>
    flash?.action.type === type ? 'kiva sel' : 'kiva';
  const messageIcon = message && MESSAGE_ICONS[message.tone];

  return (
    <section className="card calc" aria-label="Calculadora">
      <div className="disp">
        <div className="disp-top">
          <button
            type="button"
            className="mic"
            aria-disabled="false"
            aria-label="Dictar operación (tecla D)"
            title="Dictar operación (tecla D)"
          >
            <Icon name="mic" />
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
          onClick={() => void copy(copyText)}
        >
          <Icon name="copy" />
          <span>Copiar {copyText}</span>
        </button>
        <button
          type="button"
          className="btn sec"
          title="Copiar como número plano, sin símbolo ni puntos"
          disabled={hasError}
          onClick={() => void copy(copyPlainText)}
        >
          <span>{copyPlainText}</span>
          <small>plano</small>
        </button>
      </div>

      <Breakdown result={result} onCopy={(text) => void copy(text)} />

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
