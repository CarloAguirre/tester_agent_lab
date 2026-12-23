import type { CalculatorView } from '../calculator/state';
import { Icon } from './Icons';

interface CopyButtonsProps {
  copy: CalculatorView['copy'];
  onCopy: (text: string) => void;
}

/** Botones de copia con el valor exacto a la vista (CU-06); deshabilitados con un error (RN-08). */
export function CopyButtons({ copy, onCopy }: CopyButtonsProps) {
  return (
    <div className="copy">
      <button className="btn pri" disabled={!copy.enabled} onClick={() => onCopy(copy.formatted)}>
        <Icon name="copy" />
        <span>Copiar {copy.formatted}</span>
      </button>
      <button
        className="btn sec"
        disabled={!copy.enabled}
        title="Copiar como número plano, sin símbolo ni puntos"
        onClick={() => onCopy(copy.plain)}
      >
        <span>{copy.plain}</span>
        <small>plano</small>
      </button>
    </div>
  );
}
