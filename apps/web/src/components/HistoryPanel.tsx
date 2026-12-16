import { useRef, useState } from 'react';
import { formatAmount, formatClp } from '../calculator/format';
import type { HistoryRecord } from '../history/store';
import { Icon } from './Icon';

const TYPE_LABELS: Record<HistoryRecord['tipo'], string> = {
  basica: 'Básica',
  iva: 'IVA',
  dto: 'Descuento',
};

interface RecordActions {
  onUse: (record: HistoryRecord) => void;
  onCopy: (text: string) => void;
}

interface HistoryItemProps extends RecordActions {
  record: HistoryRecord;
  /** Entra con animación. */
  isNew?: boolean;
}

export function HistoryItem({ record, isNew = false, onUse, onCopy }: HistoryItemProps) {
  const amount = formatAmount(record.resultado);
  const vat = record.tipo === 'iva' ? ` · IVA ${formatClp(record.desglose.iva)}` : '';
  return (
    <li className={isNew ? 'it new' : 'it'}>
      <div className="meta">
        <span className={`chip ${record.tipo}`}>{TYPE_LABELS[record.tipo]}</span>
        {record.voz !== null && <span className="chip voz">Voz</span>}
        <span className="num">{record.hora}</span>
      </div>
      <div className="e num">{`${record.operacion}${vat}`}</div>
      <div className="r num">{amount}</div>
      <div className="acts">
        <button
          className="use"
          aria-label={`Usar ${amount} en la calculadora`}
          onClick={() => onUse(record)}
        >
          Usar
        </button>
        <button className="ic" aria-label={`Copiar ${amount}`} onClick={() => onCopy(amount)}>
          <Icon name="copy" />
        </button>
      </div>
    </li>
  );
}

interface ClearConfirmationProps {
  count: number;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ClearConfirmation({ count, onConfirm, onCancel }: ClearConfirmationProps) {
  return (
    <div className="confirm" role="alertdialog" aria-label="Confirmar borrado">
      <span>{`¿Borrar los ${count} cálculos del historial? No se puede deshacer.`}</span>
      <button className="btn dng" onClick={onConfirm}>
        Borrar historial
      </button>
      <button className="btn sec" autoFocus onClick={onCancel}>
        Cancelar
      </button>
    </div>
  );
}

interface HistoryPanelProps extends RecordActions {
  records: readonly HistoryRecord[];
  onClear: () => void;
}

export function HistoryPanel({ records, onUse, onCopy, onClear }: HistoryPanelProps) {
  const [confirming, setConfirming] = useState(false);
  const [loadedIds] = useState(() => new Set(records.map(({ id }) => id)));
  const clearButton = useRef<HTMLButtonElement>(null);
  const count = records.length;

  const confirm = () => {
    setConfirming(false);
    onClear();
  };
  const cancel = () => {
    setConfirming(false);
    clearButton.current?.focus();
  };

  return (
    <section className="card hist" aria-labelledby="hT">
      <div className="hist-h">
        <Icon name="hist" />
        <h2 id="hT">Historial</h2>
        <span className="cnt">
          {count > 0 && `${count} ${count === 1 ? 'cálculo' : 'cálculos'}`}
        </span>
        <button
          ref={clearButton}
          className="ghost"
          hidden={count === 0}
          onClick={() => setConfirming(true)}
        >
          <Icon name="trash" />
          Borrar
        </button>
      </div>
      <ol>
        {count === 0 ? (
          <li className="empty">
            <Icon name="hist" />
            <b>Aún no hay cálculos</b>
            <span>
              Cada resultado queda aquí para que sepas de dónde salió y puedas reutilizarlo.
            </span>
          </li>
        ) : (
          records.map((record) => (
            <HistoryItem
              key={record.id}
              record={record}
              isNew={!loadedIds.has(record.id)}
              onUse={onUse}
              onCopy={onCopy}
            />
          ))
        )}
      </ol>
      {confirming && <ClearConfirmation count={count} onConfirm={confirm} onCancel={cancel} />}
      <div className="hist-f">El historial dura mientras esta pestaña esté abierta.</div>
    </section>
  );
}
