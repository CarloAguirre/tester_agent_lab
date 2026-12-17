import { logo } from 'virtual:prototype-assets';
import { Icon } from './Icon';

type Props = {
  reading: boolean;
  onToggleReading: () => void;
  onOpenShortcuts: () => void;
};

export const Header = ({ reading, onToggleReading, onOpenShortcuts }: Props) => (
  <header>
    <img src={logo} alt="Kabeli" />
    <div className="prod">
      <b>k-Calc</b>
      <span>Calculadora interna</span>
    </div>
    <div className="hdr-r">
      <button
        className="ghost"
        aria-label="Leer resultado (tecla L)"
        aria-pressed={reading}
        title="Leer el resultado en voz alta (tecla L)"
        onClick={onToggleReading}
      >
        <Icon name="vol" />
        <span className="lbl">Leer resultado</span>
        <span className="sw" aria-hidden="true" />
      </button>
      <button
        className="ghost"
        aria-label="Atajos (tecla ?)"
        title="Atajos de teclado (tecla ?)"
        onClick={onOpenShortcuts}
      >
        <Icon name="kbd" />
        <span className="lbl">Atajos</span>
      </button>
      {/* Solo se conserva su apariencia: las notas de la maqueta no son parte del producto. */}
      <button
        className="ghost"
        aria-label="Notas v1"
        aria-disabled="true"
        title="Notas de la maqueta"
      >
        <Icon name="note" />
        <span className="lbl">Notas v1</span>
      </button>
    </div>
  </header>
);
