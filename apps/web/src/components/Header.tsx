import { logo } from 'virtual:kabeli-maqueta';
import { Icon } from './Icons';

interface HeaderProps {
  onShortcuts: () => void;
  onNotes: () => void;
}

export function Header({ onShortcuts, onNotes }: HeaderProps) {
  return (
    <header>
      <img src={logo} alt="Kabeli" />
      <div className="prod">
        <b>k-Calc</b>
        <span>Calculadora interna</span>
      </div>
      <div className="hdr-r">
        <button className="ghost" aria-pressed="false" title="Leer el resultado en voz alta (tecla L)">
          <Icon name="vol" />
          <span className="lbl">Leer resultado</span>
          <span className="sw" aria-hidden="true" />
        </button>
        <button className="ghost" title="Atajos de teclado (tecla ?)" onClick={onShortcuts}>
          <Icon name="kbd" />
          <span className="lbl">Atajos</span>
        </button>
        <button className="ghost" title="Notas de la maqueta" onClick={onNotes}>
          <Icon name="note" />
          <span className="lbl">Notas v1</span>
        </button>
      </div>
    </header>
  );
}
