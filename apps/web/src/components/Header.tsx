import logo from 'virtual:kabeli-logo';
import { Icon } from './Icons';

interface HeaderProps {
  reading: boolean;
  onToggleReading: () => void;
}

export function Header({ reading, onToggleReading }: HeaderProps) {
  return (
    <header>
      <img src={logo} alt="Kabeli" />
      <div className="prod">
        <b>k-Calc</b>
        <span>Calculadora interna</span>
      </div>
      <div className="hdr-r">
        <button
          type="button"
          className="ghost"
          aria-pressed={reading}
          title="Leer el resultado en voz alta (tecla L)"
          onClick={onToggleReading}
        >
          <Icon name="vol" />
          <span className="lbl">Leer resultado</span>
          <span className="sw" aria-hidden="true" />
        </button>
        <button type="button" className="ghost" title="Atajos de teclado (tecla ?)">
          <Icon name="kbd" />
          <span className="lbl">Atajos</span>
        </button>
        <button type="button" className="ghost" title="Notas de la maqueta">
          <Icon name="note" />
          <span className="lbl">Notas v1</span>
        </button>
      </div>
    </header>
  );
}
