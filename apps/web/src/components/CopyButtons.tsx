import type { CalculatorView } from '../calculator/state';
import { Icon } from './Icons';

/** Botones de copia con el valor exacto a la vista (CU-06); deshabilitados con un error (RN-08). */
export function CopyButtons({ copy }: { copy: CalculatorView['copy'] }) {
  return (
    <div className="copy">
      <button className="btn pri" disabled={!copy.enabled}>
        <Icon name="copy" />
        <span>Copiar {copy.formatted}</span>
      </button>
      <button className="btn sec" disabled={!copy.enabled} title="Copiar como número plano, sin símbolo ni puntos">
        <span>{copy.plain}</span>
        <small>plano</small>
      </button>
    </div>
  );
}
