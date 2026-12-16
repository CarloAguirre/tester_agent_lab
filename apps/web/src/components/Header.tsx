import { kabeliLogo } from '../assets/kabeliLogo';
import { Icon } from './Icon';

interface HeaderProps {
  speechEnabled: boolean;
  onToggleSpeech: () => void;
  onOpenShortcuts: () => void;
  onOpenNotes: () => void;
}

/** En pantallas angostas se oculta el texto de los botones; aria-label conserva su nombre. */
export function Header({
  speechEnabled,
  onToggleSpeech,
  onOpenShortcuts,
  onOpenNotes,
}: HeaderProps) {
  return (
    <header>
      <img src={kabeliLogo} alt="Kabeli" />
      <div className="prod">
        <b>k-Calc</b>
        <span>Calculadora interna</span>
      </div>
      <div className="hdr-r">
        <button
          className="ghost"
          aria-pressed={speechEnabled}
          aria-label="Leer resultado"
          title="Leer el resultado en voz alta (tecla L)"
          onClick={onToggleSpeech}
        >
          <Icon name="vol" />
          <span className="lbl">Leer resultado</span>
          <span className="sw" aria-hidden="true" />
        </button>
        <button
          className="ghost"
          aria-label="Atajos"
          title="Atajos de teclado (tecla ?)"
          onClick={onOpenShortcuts}
        >
          <Icon name="kbd" />
          <span className="lbl">Atajos</span>
        </button>
        <button
          className="ghost"
          aria-label="Notas v1"
          title="Notas de la maqueta"
          onClick={onOpenNotes}
        >
          <Icon name="note" />
          <span className="lbl">Notas v1</span>
        </button>
      </div>
    </header>
  );
}
