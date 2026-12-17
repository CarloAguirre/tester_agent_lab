import type { ReactNode } from 'react';
import type { CalculatorAction } from '../state/calculator';
import { Icon } from './Icons';

interface Key {
  label: ReactNode;
  action: CalculatorAction;
  variant?: 'fn' | 'op' | 'eq';
  /** Nombre accesible cuando el símbolo no basta. */
  name?: string;
}

const digit = (value: string): Key => ({ label: value, action: { type: 'digit', digit: value } });

const KEYS: Key[] = [
  { label: 'C', variant: 'fn', action: { type: 'clear' }, name: 'Borrar todo (Esc)' },
  {
    label: <Icon name="back" />,
    variant: 'fn',
    action: { type: 'backspace' },
    name: 'Borrar último (Retroceso)',
  },
  { label: '%', variant: 'op', action: { type: 'percent' }, name: 'Porcentaje (%)' },
  { label: '÷', variant: 'op', action: { type: 'operator', operator: '/' }, name: 'Dividir (/)' },
  digit('7'),
  digit('8'),
  digit('9'),
  {
    label: '×',
    variant: 'op',
    action: { type: 'operator', operator: '*' },
    name: 'Multiplicar (*)',
  },
  digit('4'),
  digit('5'),
  digit('6'),
  { label: '−', variant: 'op', action: { type: 'operator', operator: '-' }, name: 'Restar (-)' },
  digit('1'),
  digit('2'),
  digit('3'),
  { label: '+', variant: 'op', action: { type: 'operator', operator: '+' }, name: 'Sumar (+)' },
  {
    label: <Icon name="undo" />,
    variant: 'fn',
    action: { type: 'undo' },
    name: 'Deshacer (Ctrl + Z)',
  },
  digit('0'),
  { label: ',', action: { type: 'decimal' }, name: 'Coma decimal (, o .)' },
  { label: '=', variant: 'eq', action: { type: 'equals' }, name: 'Calcular (Enter)' },
];

interface KeypadProps {
  /** Acción recién pulsada en el teclado físico; su tecla se ilumina. */
  flashed: CalculatorAction | null;
  onAction: (action: CalculatorAction) => void;
}

export function Keypad({ flashed, onAction }: KeypadProps) {
  const flashedId = JSON.stringify(flashed);
  return (
    <div className="pad">
      {KEYS.map(({ label, action, variant, name }) => {
        const id = JSON.stringify(action);
        const classes = ['k', variant, id === flashedId && 'flash'].filter(Boolean).join(' ');
        return (
          <button
            key={id}
            type="button"
            className={classes}
            aria-label={name}
            title={name}
            onClick={() => onAction(action)}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
