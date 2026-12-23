import { useEffect, useRef, useState } from 'react';
import { historyRow, type HistoryEntry } from '../calculator/state';
import { Icon } from './Icons';

interface HistoryPanelProps {
  entries: readonly HistoryEntry[];
  /** Fila recién registrada, que entra con la animación de la maqueta. */
  fresh: string | null;
  onUse: (id: string) => void;
  onCopy: (text: string) => void;
  onClear: () => void;
}

/**
 * Panel de historial (P-03) y su confirmación de borrado en línea (P-04). Lista del más
 * reciente al más antiguo con tipo, hora, operación y resultado (CU-07). Borrar se oculta sin
 * cálculos; al pedirlo, el foco va a Cancelar y Cancelar lo devuelve a Borrar (CU-08).
 */
export function HistoryPanel({ entries, fresh, onUse, onCopy, onClear }: HistoryPanelProps) {
  const [confirming, setConfirming] = useState(false);
  const clearButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const count = entries.length;

  useEffect(() => {
    if (confirming) cancelButton.current?.focus();
  }, [confirming]);

  return (
    <section className="card hist" aria-labelledby="hT">
      <div className="hist-h">
        <Icon name="hist" />
        <h2 id="hT">Historial</h2>
        <span className="cnt">{count ? `${count} ${count === 1 ? 'cálculo' : 'cálculos'}` : ''}</span>
        <button
          ref={clearButton}
          className="ghost"
          hidden={count === 0}
          onClick={() => {
            setConfirming(true);
            cancelButton.current?.focus();
          }}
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
            <span>Cada resultado queda aquí para que sepas de dónde salió y puedas reutilizarlo.</span>
          </li>
        ) : (
          entries.map(entry => {
            const row = historyRow(entry);
            return (
              <li key={row.id} className={row.id === fresh ? 'it new' : 'it'}>
                <div className="meta">
                  <span className={`chip ${row.kind}`}>{row.label}</span>
                  {row.voice && <span className="chip voz">Voz</span>}
                  <span className="num">{row.time}</span>
                </div>
                <div className="e num">{row.operation}</div>
                <div className="r num">{row.amount}</div>
                <div className="acts">
                  <button className="use" aria-label={`Usar ${row.amount} en la calculadora`} onClick={() => onUse(row.id)}>
                    Usar
                  </button>
                  <button className="ic" aria-label={`Copiar ${row.amount}`} onClick={() => onCopy(row.amount)}>
                    <Icon name="copy" />
                  </button>
                </div>
              </li>
            );
          })
        )}
      </ol>
      <div>
        {confirming && (
          <div className="confirm" role="alertdialog" aria-label="Confirmar borrado">
            <span>{`¿Borrar los ${count} cálculos del historial? No se puede deshacer.`}</span>
            <button
              className="btn dng"
              onClick={() => {
                setConfirming(false);
                onClear();
              }}
            >
              Borrar historial
            </button>
            <button
              ref={cancelButton}
              className="btn sec"
              onClick={() => {
                setConfirming(false);
                clearButton.current?.focus();
              }}
            >
              Cancelar
            </button>
          </div>
        )}
      </div>
      <div className="hist-f">El historial dura mientras esta pestaña esté abierta.</div>
    </section>
  );
}
