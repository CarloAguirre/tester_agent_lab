import type { BreakdownView } from '../calculator/state';
import { Icon } from './Icons';

interface BreakdownProps {
  breakdown: BreakdownView | null;
  onCopy: (text: string) => void;
}

/** Desglose de IVA o descuento (P-02), bajo los botones de copia; cada cifra se copia (CU-06 A2). */
export function Breakdown({ breakdown, onCopy }: BreakdownProps) {
  return (
    <div>
      {breakdown && (
        <div className="desg" aria-label="Desglose">
          <div className="desg-h">
            <span>{breakdown.title}</span>
            <span>Clic en una cifra para copiarla</span>
          </div>
          {breakdown.rows.map(row => (
            <div key={row.label} className={row.highlight ? 'desg-row tot' : 'desg-row'}>
              <span>{row.label}</span>
              <span className="v num">{row.amount}</span>
              <button className="ic" aria-label={`Copiar ${row.label}`} onClick={() => onCopy(row.copy)}>
                <Icon name="copy" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
