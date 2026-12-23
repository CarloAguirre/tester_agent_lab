import type { BreakdownView } from '../calculator/state';
import { Icon } from './Icons';

/** Desglose de IVA o descuento (P-02), bajo los botones de copia. */
export function Breakdown({ breakdown }: { breakdown: BreakdownView | null }) {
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
              <button className="ic" aria-label={`Copiar ${row.label}`}>
                <Icon name="copy" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
