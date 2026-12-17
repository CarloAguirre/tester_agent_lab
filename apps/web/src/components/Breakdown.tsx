import type { CalculationResult, DecimalText } from '@test-app/contracts';
import { formatDecimal, formatPesos } from '../calculator/format';
import { Icon } from './Icon';

type DetailedResult = Exclude<CalculationResult, { tipo: 'basica' }>;
type Row = { label: string; value: DecimalText; highlighted?: boolean };

const negate = (value: DecimalText): DecimalText => {
  if (value === '0') return value;
  return value.startsWith('-') ? value.slice(1) : `-${value}`;
};

const formatAmount = (value: DecimalText): string =>
  value.startsWith('-') ? `− ${formatPesos(value.slice(1))}` : formatPesos(value);

function describe(result: DetailedResult): { title: string; rows: Row[] } {
  if (result.tipo === 'iva') {
    const { operacion, neto, iva, total } = result.desglose;
    const adds = operacion === 'agregar';
    return {
      title: adds ? 'Agregaste IVA a un monto neto' : 'Quitaste el IVA a un monto total',
      rows: [
        { label: 'Neto', value: neto, highlighted: !adds },
        { label: 'IVA 19%', value: iva },
        { label: 'Total', value: total, highlighted: adds },
      ],
    };
  }
  const { base, porcentaje, descuento, total } = result.desglose;
  const title = `Descuento ${formatDecimal(porcentaje)}%`;
  return {
    title,
    rows: [
      { label: 'Monto base', value: base },
      { label: title, value: negate(descuento) },
      { label: 'Total con descuento', value: total, highlighted: true },
    ],
  };
}

type Props = { result: DetailedResult; onCopy: (text: string) => void };

export function Breakdown({ result, onCopy }: Props) {
  const { title, rows } = describe(result);
  return (
    <div className="desg" aria-label="Desglose">
      <div className="desg-h">
        <span>{title}</span>
        <span>Clic en una cifra para copiarla</span>
      </div>
      {rows.map(({ label, value, highlighted }) => (
        <div key={label} className={highlighted ? 'desg-row tot' : 'desg-row'}>
          <span>{label}</span>
          <span className="v num">{formatAmount(value)}</span>
          {/* El signo del descuento es de presentación: se copia el monto. */}
          <button
            className="ic"
            aria-label={`Copiar ${label}`}
            onClick={() => onCopy(formatPesos(value.replace('-', '')))}
          >
            <Icon name="copy" />
          </button>
        </div>
      ))}
    </div>
  );
}
