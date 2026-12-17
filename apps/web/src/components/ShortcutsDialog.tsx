import { Fragment, type RefObject } from 'react';
import { Icon } from './Icon';

/** Cada atajo con sus teclas alternativas. */
const SHORTCUTS: ReadonlyArray<readonly [description: string, keys: readonly string[]]> = [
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

/** Se abre con `showModal()`: el navegador aporta Esc, el foco atrapado y su devolución. */
export const ShortcutsDialog = ({ ref }: { ref: RefObject<HTMLDialogElement | null> }) => (
  <dialog
    ref={ref}
    aria-labelledby="dAT"
    onClick={event => {
      // El contenido cubre todo el diálogo: un clic directo sobre él viene del fondo.
      if (event.target === event.currentTarget) event.currentTarget.close();
    }}
  >
    <div className="dh">
      <h2 id="dAT">Atajos de teclado</h2>
      <button className="ic" aria-label="Cerrar" onClick={() => ref.current?.close()}>
        <Icon name="x" />
      </button>
    </div>
    <div className="db">
      <div className="kb">
        {SHORTCUTS.map(([description, keys]) => (
          <Fragment key={description}>
            <span>{description}</span>
            <span>
              {keys.map((key, index) => (
                <Fragment key={key}>
                  {index > 0 && ' o '}
                  <kbd>{key}</kbd>
                </Fragment>
              ))}
            </span>
          </Fragment>
        ))}
      </div>
    </div>
  </dialog>
);
