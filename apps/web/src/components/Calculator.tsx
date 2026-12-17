import type { ReactNode } from 'react';
import { formatPlain, formatResult } from '../calculator/format';
import type { CalculatorState, Message, UserAction } from '../calculator/state';
import { actionId } from '../calculator/useKeyboard';
import type { DictationStatus } from '../voice/useDictation';
import { Breakdown } from './Breakdown';
import { Icon, type IconName } from './Icon';

type PadKey = { label: ReactNode; action: UserAction; style?: 'fn' | 'op' | 'eq'; name?: string };

const digit = (value: string): PadKey => ({
  label: value,
  action: { type: 'digit', digit: value },
});

const PAD: readonly PadKey[] = [
  { label: 'C', action: { type: 'clear' }, style: 'fn', name: 'Borrar todo (Esc)' },
  {
    label: <Icon name="back" />,
    action: { type: 'backspace' },
    style: 'fn',
    name: 'Borrar último (Retroceso)',
  },
  { label: '%', action: { type: 'percent' }, style: 'op', name: 'Porcentaje (%)' },
  { label: '÷', action: { type: 'operator', operator: '/' }, style: 'op', name: 'Dividir (/)' },
  digit('7'),
  digit('8'),
  digit('9'),
  { label: '×', action: { type: 'operator', operator: '*' }, style: 'op', name: 'Multiplicar (*)' },
  digit('4'),
  digit('5'),
  digit('6'),
  { label: '−', action: { type: 'operator', operator: '-' }, style: 'op', name: 'Restar (-)' },
  digit('1'),
  digit('2'),
  digit('3'),
  { label: '+', action: { type: 'operator', operator: '+' }, style: 'op', name: 'Sumar (+)' },
  {
    label: <Icon name="undo" />,
    action: { type: 'undo' },
    style: 'fn',
    name: 'Deshacer (Ctrl + Z)',
  },
  digit('0'),
  { label: ',', action: { type: 'comma' }, name: 'Coma decimal (, o .)' },
  { label: '=', action: { type: 'equals' }, style: 'eq', name: 'Calcular (Enter)' },
];

const MESSAGE_STYLES: Readonly<Record<Message['tone'], { className: string; icon?: IconName }>> = {
  error: { className: 'msg err', icon: 'alert' },
  success: { className: 'msg ok', icon: 'check' },
  info: { className: 'msg' },
  voice: { className: 'msg voz', icon: 'mic' },
};

const MICROPHONE_LABELS: Readonly<Record<DictationStatus, string>> = {
  ready: 'Dictar operación (tecla D)',
  listening: 'Detener dictado',
  denied: 'Dictado no disponible',
  unsupported: 'Dictado no disponible',
};

const classes = (...names: Array<string | false | undefined>): string =>
  names.filter(Boolean).join(' ');

type Props = {
  state: CalculatorState;
  dispatch: (action: UserAction) => void;
  flashedKey: string | null;
  flashedVat: string | null;
  dictationStatus: DictationStatus;
  onToggleDictation: () => void;
  onCopy: (text: string) => void;
};

export function Calculator({
  state,
  dispatch,
  flashedKey,
  flashedVat,
  dictationStatus,
  onToggleDictation,
  onCopy,
}: Props) {
  const { value, result, failed, message } = state;
  const cannotDictate = dictationStatus === 'denied' || dictationStatus === 'unsupported';
  const messageStyle = MESSAGE_STYLES[message?.tone ?? 'info'];

  return (
    <section className="card calc" aria-label="Calculadora">
      <div className="disp">
        <div className="disp-top">
          <button
            className={classes('mic', dictationStatus === 'listening' && 'on')}
            aria-label={MICROPHONE_LABELS[dictationStatus]}
            aria-disabled={cannotDictate}
            title="Dictar operación (tecla D)"
            onClick={onToggleDictation}
          >
            <svg className="i">
              <use href={cannotDictate ? '#micoff' : '#mic'} />
            </svg>
          </button>
          <div className="expr num" id="expr" aria-label="Operación">
            {state.expression}
          </div>
        </div>
        <div
          className={failed ? 'res err' : 'res num'}
          id="res"
          aria-live="polite"
          aria-atomic="true"
        >
          {state.display}
        </div>
        <div className={messageStyle.className} id="msg" aria-live="polite">
          {message && messageStyle.icon && <Icon name={messageStyle.icon} />}
          {message && <span>{message.text}</span>}
        </div>
      </div>

      {/* Cada botón copia la cifra de su etiqueta, aunque haya un cálculo en espera. */}
      <div className="copy">
        <button
          className="btn pri"
          disabled={failed}
          onClick={() => onCopy(formatResult(value))}
        >
          <Icon name="copy" />
          <span>{`Copiar ${formatResult(value)}`}</span>
        </button>
        <button
          className="btn sec"
          disabled={failed}
          title="Copiar como número plano, sin símbolo ni puntos"
          onClick={() => onCopy(formatPlain(value))}
        >
          <span>{formatPlain(value)}</span>
          <small>plano</small>
        </button>
      </div>

      {result && result.tipo !== 'basica' && <Breakdown result={result} onCopy={onCopy} />}

      <div className="iva" role="group" aria-label="Atajos de IVA y descuento">
        <button
          className={classes('kiva', flashedVat === 'agregar_iva' && 'sel')}
          title="Tecla I"
          onClick={() => dispatch({ type: 'vat', command: 'agregar_iva' })}
        >
          <b>+ IVA</b>
          <span>neto → total</span>
        </button>
        <button
          className={classes('kiva', flashedVat === 'quitar_iva' && 'sel')}
          title="Tecla Mayús + I"
          onClick={() => dispatch({ type: 'vat', command: 'quitar_iva' })}
        >
          <b>− IVA</b>
          <span>total → neto</span>
        </button>
        <button
          className={classes('kiva alt', state.discountMode && 'sel')}
          title="Tecla Mayús + D"
          onClick={() => dispatch({ type: 'discount' })}
        >
          <b>Descuento</b>
          <span>% sobre monto</span>
        </button>
      </div>

      <div className="pad">
        {PAD.map(({ label, action, style, name }) => {
          const id = actionId(action);
          return (
            <button
              key={id}
              className={classes('k', style, flashedKey === id && 'flash')}
              aria-label={name}
              title={name}
              onClick={() => dispatch(action)}
            >
              {label}
            </button>
          );
        })}
      </div>
    </section>
  );
}
