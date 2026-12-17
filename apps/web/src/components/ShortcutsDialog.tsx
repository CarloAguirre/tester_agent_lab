import { Fragment, useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './Icons';

interface DialogProps {
  titleId: string;
  title: string;
  className?: string;
  onClose: () => void;
  children: ReactNode;
}

/** Diálogo modal que se abre al montarse. Esc lo cierra el navegador. */
export function Dialog({ titleId, title, className, onClose, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);

  // close() devuelve el foco a donde estaba y avisa con el evento `close`.
  const close = () => ref.current?.close();

  return (
    <dialog
      ref={ref}
      className={className}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        // El contenido cubre el diálogo: un clic directo en él es un clic en el fondo.
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="dh">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="ic" aria-label="Cerrar" onClick={close}>
          <Icon name="x" />
        </button>
      </div>
      {children}
    </dialog>
  );
}

/** Acción y teclas; cada alternativa es una combinación equivalente. */
const SHORTCUTS: [string, string[]][] = [
  ['Números y coma decimal', ['0–9 , .']],
  ['Sumar, restar, multiplicar, dividir', ['+ − * /']],
  ['Porcentaje', ['%']],
  ['Calcular', ['Enter', '=']],
  ['Agregar IVA (neto → total)', ['I']],
  ['Quitar IVA (total → neto)', ['Mayús + I']],
  ['Descuento sobre el monto', ['Mayús + D']],
  ['Borrar último dígito', ['Retroceso']],
  ['Borrar todo', ['Esc']],
  ['Deshacer', ['Ctrl + Z']],
  ['Copiar resultado en formato chileno', ['Ctrl + C']],
  ['Copiar como número plano', ['Ctrl + Mayús + C']],
  ['Dictar operación', ['D']],
  ['Activar o desactivar la lectura en voz alta', ['L']],
  ['Ver estos atajos', ['?']],
];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog titleId="dAT" title="Atajos de teclado" onClose={onClose}>
      <div className="db">
        <div className="kb">
          {SHORTCUTS.map(([action, combinations]) => (
            <Fragment key={action}>
              <span>{action}</span>
              <span>
                {combinations.map((combination, index) => (
                  <Fragment key={combination}>
                    {index > 0 && ' o '}
                    <kbd>{combination}</kbd>
                  </Fragment>
                ))}
              </span>
            </Fragment>
          ))}
        </div>
      </div>
    </Dialog>
  );
}
