import type { CalculationResult } from '@test-app/contracts';
import { useRef, useState } from 'react';
import { formatPesos, formatResult } from '../calculator/format';
import type { HistoryEntry } from '../history/storage';
import { Icon } from './Icon';

const TYPE_LABELS: Readonly<Record<CalculationResult['tipo'], string>> = {
  basica: 'Básica',
  iva: 'IVA',
  dto: 'Descuento',
};

const describeOperation = (result: CalculationResult): string =>
  result.tipo === 'iva'
    ? `${result.expresion} · IVA ${formatPesos(result.desglose.iva)}`
    : result.expresion;

type Props = {
  entries: readonly HistoryEntry[];
  addedId: number | null;
  onReuse: (entry: HistoryEntry) => void;
  onCopy: (text: string) => void;
  onClear: () => void;
};

export function HistoryPanel({ entries, addedId, onReuse, onCopy, onClear }: Props) {
  const [confirming, setConfirming] = useState(false);
  const clearButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);

  return (
    <section className="card hist" aria-labelledby="hT">
      <div className="hist-h">
        <Icon name="hist" />
        <h2 id="hT">Historial</h2>
        {entries.length > 0 && (
          <>
            <span className="cnt">
              {`${entries.length} ${entries.length === 1 ? 'cálculo' : 'cálculos'}`}
            </span>
            <button
              ref={clearButton}
              className="ghost"
              onClick={() => {
                setConfirming(true);
                // Si la confirmación ya estaba abierta, autoFocus no vuelve a actuar.
                cancelButton.current?.focus();
              }}
            >
              <svg className="i">
                <use href="#trash" />
              </svg>
              Borrar
            </button>
          </>
        )}
      </div>
      <ol>
        {entries.length === 0 && (
          <li className="empty">
            <Icon name="hist" />
            <b>Aún no hay cálculos</b>
            <span>
              Cada resultado queda aquí para que sepas de dónde salió y puedas reutilizarlo.
            </span>
          </li>
        )}
        {entries.map(entry => (
          <HistoryRow
            key={entry.id}
            entry={entry}
            isNew={entry.id === addedId}
            onReuse={onReuse}
            onCopy={onCopy}
          />
        ))}
      </ol>
      {confirming && (
        <div className="confirm" role="alertdialog" aria-label="Confirmar borrado">
          <span>
            {`¿Borrar los ${entries.length} cálculos del historial? No se puede deshacer.`}
          </span>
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

type RowProps = Pick<Props, 'onReuse' | 'onCopy'> & { entry: HistoryEntry; isNew: boolean };

function HistoryRow({ entry, isNew, onReuse, onCopy }: RowProps) {
  const { resultado, hora, voz } = entry;
  const amount = formatResult(resultado.valor);
  return (
    <li className={isNew ? 'it new' : 'it'}>
      <div className="meta">
        <span className={`chip ${resultado.tipo}`}>{TYPE_LABELS[resultado.tipo]}</span>
        {voz !== null && <span className="chip voz">Voz</span>}
        <span className="num">{hora}</span>
      </div>
      <div className="e num">{describeOperation(resultado)}</div>
      <div className="r num">{amount}</div>
      <div className="acts">
        <button
          className="use"
          aria-label={`Usar ${amount} en la calculadora`}
          onClick={() => onReuse(entry)}
        >
          Usar
        </button>
        {/* Nombre distinto al del botón principal, que ya se llama "Copiar $ X". */}
        <button
          className="ic"
          aria-label={`Historial: copiar ${amount}`}
          onClick={() => onCopy(amount)}
        >
          <Icon name="copy" />
        </button>
      </div>
    </li>
  );
}
