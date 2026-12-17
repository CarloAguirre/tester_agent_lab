import { useRef, useState } from 'react';
import type { CalculationResult } from '@test-app/contracts';
import { formatCLP, formatNumber } from '../lib/format';
import type { HistoryEntry } from '../state/history';
import { Icon } from './Icons';

const KIND_LABELS: Record<CalculationResult['kind'], string> = {
  basica: 'Básica',
  iva: 'IVA',
  dto: 'Descuento',
};

/** La cifra que muestra la fila es la misma que se copia (RN-10). */
const figureOf = ({ kind, value }: CalculationResult) =>
  kind === 'basica' && !Number.isInteger(value) ? formatNumber(value) : formatCLP(value);

const operationOf = (result: CalculationResult) =>
  result.kind === 'iva'
    ? `${result.expression} · IVA ${formatCLP(result.breakdown.vat)}`
    : result.expression;

interface HistoryPanelProps {
  entries: HistoryEntry[];
  newEntryId: string | null;
  onReuse: (entry: HistoryEntry) => void;
  onCopy: (text: string) => void;
  onClear: () => void;
}

export function HistoryPanel({ entries, newEntryId, onReuse, onCopy, onClear }: HistoryPanelProps) {
  const [confirming, setConfirming] = useState(false);
  const clearButton = useRef<HTMLButtonElement>(null);
  const count = entries.length;

  return (
    <section className="card hist" aria-labelledby="hT">
      <div className="hist-h">
        <Icon name="hist" />
        <h2 id="hT">Historial</h2>
        <span className="cnt">
          {count > 0 && `${count} ${count === 1 ? 'cálculo' : 'cálculos'}`}
        </span>
        {count > 0 && (
          <button
            ref={clearButton}
            type="button"
            className="ghost"
            onClick={() => setConfirming(true)}
          >
            <Icon name="trash" />
            Borrar
          </button>
        )}
      </div>
      <ol>
        {count === 0 && (
          <li className="empty">
            <Icon name="hist" />
            <b>Aún no hay cálculos</b>
            <span>
              Cada resultado queda aquí para que sepas de dónde salió y puedas reutilizarlo.
            </span>
          </li>
        )}
        {entries.map((entry) => {
          const { id, time, voice, result } = entry;
          const figure = figureOf(result);
          return (
            <li key={id} className={id === newEntryId ? 'it new' : 'it'}>
              <div className="meta">
                <span className={`chip ${result.kind}`}>{KIND_LABELS[result.kind]}</span>
                {voice !== null && <span className="chip voz">Voz</span>}
                <span className="num">{time}</span>
              </div>
              <div className="e num">{operationOf(result)}</div>
              <div className="r num">{figure}</div>
              <div className="acts">
                <button
                  type="button"
                  className="use"
                  aria-label={`Usar ${figure} en la calculadora`}
                  onClick={() => onReuse(entry)}
                >
                  Usar
                </button>
                {/* El nombre lo distingue del botón principal "Copiar $ X". */}
                <button
                  type="button"
                  className="ic"
                  aria-label={`Historial: copiar ${figure}`}
                  onClick={() => onCopy(figure)}
                >
                  <Icon name="copy" />
                </button>
              </div>
            </li>
          );
        })}
      </ol>
      {confirming && (
        <div className="confirm" role="alertdialog" aria-label="Confirmar borrado">
          <span>¿Borrar los {count} cálculos del historial? No se puede deshacer.</span>
          <button
            type="button"
            className="btn dng"
            onClick={() => {
              setConfirming(false);
              onClear();
            }}
          >
            Borrar historial
          </button>
          <button
            type="button"
            className="btn sec"
            autoFocus
            onClick={() => {
              setConfirming(false);
              clearButton.current?.focus();
            }}
          >
            Cancelar
          </button>
        </div>
      )}
      <div className="hist-f">El historial dura mientras esta pestaña esté abierta.</div>
    </section>
  );
}
