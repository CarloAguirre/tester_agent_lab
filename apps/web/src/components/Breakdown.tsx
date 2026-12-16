import type { BreakdownView } from '../calculator/state';
import { Icon } from './Icon';

interface BreakdownProps {
  breakdown: BreakdownView;
  onCopy: (text: string) => void;
}

export function Breakdown({ breakdown, onCopy }: BreakdownProps) {
  return (
    <div className="desg" role="group" aria-label="Desglose">
      <div className="desg-h">
        <span>{breakdown.title}</span>
        <span>Clic en una cifra para copiarla</span>
      </div>
      {breakdown.rows.map(({ label, amount, copy, highlighted }) => (
        <div key={label} className={highlighted ? 'desg-row tot' : 'desg-row'}>
          <span>{label}</span>
          <span className="v num">{amount}</span>
          <button className="ic" aria-label={`Copiar ${label}`} onClick={() => onCopy(copy)}>
            <Icon name="copy" />
          </button>
        </div>
      ))}
    </div>
  );
}
