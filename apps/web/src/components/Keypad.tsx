import type { PadKey } from '../calculator/useKeyboard';
import { Icon, type IconName } from './Icons';

interface PadButton {
  key: PadKey;
  content: string | { icon: IconName };
  variant?: 'fn' | 'op' | 'eq';
  /** aria-label y title con el atajo. */
  label?: string;
}

/** Teclado de 4 × 5 de la maqueta, en el mismo orden. */
const KEYS: readonly PadButton[] = [
  { key: 'clear', content: 'C', variant: 'fn', label: 'Borrar todo (Esc)' },
  { key: 'back', content: { icon: 'back' }, variant: 'fn', label: 'Borrar último (Retroceso)' },
  { key: 'pct', content: '%', variant: 'op', label: 'Porcentaje (%)' },
  { key: '/', content: '÷', variant: 'op', label: 'Dividir (/)' },
  { key: '7', content: '7' },
  { key: '8', content: '8' },
  { key: '9', content: '9' },
  { key: '*', content: '×', variant: 'op', label: 'Multiplicar (*)' },
  { key: '4', content: '4' },
  { key: '5', content: '5' },
  { key: '6', content: '6' },
  { key: '-', content: '−', variant: 'op', label: 'Restar (-)' },
  { key: '1', content: '1' },
  { key: '2', content: '2' },
  { key: '3', content: '3' },
  { key: '+', content: '+', variant: 'op', label: 'Sumar (+)' },
  { key: 'undo', content: { icon: 'undo' }, variant: 'fn', label: 'Deshacer (Ctrl + Z)' },
  { key: '0', content: '0' },
  { key: 'dec', content: ',', label: 'Coma decimal (, o .)' },
  { key: 'eq', content: '=', variant: 'eq', label: 'Calcular (Enter)' },
];

interface KeypadProps {
  /** Teclas presionadas con el teclado físico, resaltadas un instante. */
  flashing: ReadonlySet<PadKey>;
  onKey: (key: PadKey) => void;
}

export function Keypad({ flashing, onKey }: KeypadProps) {
  return (
    <div className="pad">
      {KEYS.map(({ key, content, variant, label }) => (
        <button
          key={key}
          className={['k', variant, flashing.has(key) && 'flash'].filter(Boolean).join(' ')}
          aria-label={label}
          title={label}
          onClick={() => onKey(key)}
        >
          {typeof content === 'string' ? content : <Icon name={content.icon} />}
        </button>
      ))}
    </div>
  );
}
