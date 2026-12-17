import type { CalculatorView } from '../calculator/state';
import { Icon } from './Icon';

interface CopyBarProps {
  values: CalculatorView['copy'];
  disabled: boolean;
  onCopy: (text: string) => void;
}

export function CopyBar({ values, disabled, onCopy }: CopyBarProps) {
  return (
    <div className="copy">
      <button className="btn pri" disabled={disabled} onClick={() => onCopy(values.clp)}>
        <Icon name="copy" />
        <span>{`Copiar ${values.clp}`}</span>
      </button>
      <button
        className="btn sec"
        title="Copiar como número plano, sin símbolo ni puntos"
        disabled={disabled}
        onClick={() => onCopy(values.plain)}
      >
        <span>{values.plain}</span>
        <small>plano</small>
      </button>
    </div>
  );
}
