import type { CalculationResult } from '@test-app/contracts';
import { formatCLP, formatNumber } from '../lib/format';
import { Icon } from './Icons';

interface Row {
  label: string;
  amount: number;
  highlighted?: boolean;
}

function describe(result: CalculationResult): { title: string; rows: Row[] } | null {
  switch (result.kind) {
    case 'basica':
      return null;
    case 'iva': {
      const { direction, net, vat, total } = result.breakdown;
      const added = direction === 'add';
      return {
        title: added ? 'Agregaste IVA a un monto neto' : 'Quitaste el IVA a un monto total',
        rows: [
          { label: 'Neto', amount: net, highlighted: !added },
          { label: 'IVA 19%', amount: vat },
          { label: 'Total', amount: total, highlighted: added },
        ],
      };
    }
    case 'dto': {
      const { base, percent, discount, total } = result.breakdown;
      const title = `Descuento ${formatNumber(percent)}%`;
      return {
        title,
        rows: [
          { label: 'Monto base', amount: base },
          { label: title, amount: -discount },
          { label: 'Total con descuento', amount: total, highlighted: true },
        ],
      };
    }
  }
}

interface BreakdownProps {
  result: CalculationResult | null;
  onCopy: (text: string) => void;
}

export function Breakdown({ result, onCopy }: BreakdownProps) {
  const breakdown = result && describe(result);
  if (!breakdown) return null;
  return (
    <div className="desg" role="group" aria-label="Desglose">
      <div className="desg-h">
        <span>{breakdown.title}</span>
        <span>Clic en una cifra para copiarla</span>
      </div>
      {breakdown.rows.map(({ label, amount, highlighted }) => {
        const figure = formatCLP(Math.abs(amount));
        return (
          <div key={label} className={highlighted ? 'desg-row tot' : 'desg-row'}>
            <span>{label}</span>
            <span className="v num">{amount < 0 ? `− ${figure}` : figure}</span>
            <button
              type="button"
              className="ic"
              aria-label={`Copiar ${label}`}
              onClick={() => onCopy(figure)}
            >
              <Icon name="copy" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
