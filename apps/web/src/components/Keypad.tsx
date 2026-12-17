import type { ReactNode } from 'react';
import type { InputAction } from '../calculator/state';
import { Icon } from './Icon';

interface Key {
  content: ReactNode;
  action: InputAction;
  variant?: 'fn' | 'op' | 'eq';
  /** Los dígitos no lo llevan: su texto ya es el nombre accesible. */
  label?: string;
}

const digit = (value: string): Key => ({ content: value, action: { type: 'digit', digit: value } });

const KEYS: Key[] = [
  { content: 'C', action: { type: 'clear' }, variant: 'fn', label: 'Borrar todo (Esc)' },
  {
    content: <Icon name="back" />,
    action: { type: 'backspace' },
    variant: 'fn',
    label: 'Borrar último (Retroceso)',
  },
  { content: '%', action: { type: 'percent' }, variant: 'op', label: 'Porcentaje (%)' },
  { content: '÷', action: { type: 'operator', operator: '/' }, variant: 'op', label: 'Dividir (/)' },
  digit('7'),
  digit('8'),
  digit('9'),
  {
    content: '×',
    action: { type: 'operator', operator: '*' },
    variant: 'op',
    label: 'Multiplicar (*)',
  },
  digit('4'),
  digit('5'),
  digit('6'),
  { content: '−', action: { type: 'operator', operator: '-' }, variant: 'op', label: 'Restar (-)' },
  digit('1'),
  digit('2'),
  digit('3'),
  { content: '+', action: { type: 'operator', operator: '+' }, variant: 'op', label: 'Sumar (+)' },
  {
    content: <Icon name="undo" />,
    action: { type: 'undo' },
    variant: 'fn',
    label: 'Deshacer (Ctrl + Z)',
  },
  digit('0'),
  { content: ',', action: { type: 'decimal' }, label: 'Coma decimal (, o .)' },
  { content: '=', action: { type: 'equals' }, variant: 'eq', label: 'Calcular (Enter)' },
];

/** Identifica la tecla en pantalla que corresponde a una acción. */
export function keyIdOf(action: { type: string; digit?: string; operator?: string }): string {
  return action.digit ?? action.operator ?? action.type;
}

interface KeypadProps {
  flashed: ReadonlySet<string>;
  onAction: (action: InputAction) => void;
}

export function Keypad({ flashed, onAction }: KeypadProps) {
  return (
    <div className="pad">
      {KEYS.map(({ content, action, variant, label }) => {
        const id = keyIdOf(action);
        const classes = ['k', variant, flashed.has(id) && 'flash'].filter(Boolean).join(' ');
        return (
          <button
            key={id}
            className={classes}
            aria-label={label}
            title={label}
            onClick={() => onAction(action)}
          >
            {content}
          </button>
        );
      })}
    </div>
  );
}
