import { Fragment, type MouseEvent, type Ref } from 'react';
import { Icon } from './Icon';

/** Cada acción con sus teclas alternativas. */
const SHORTCUTS: [action: string, keys: string[]][] = [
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

/** El fondo pertenece al propio dialog: un clic en él tiene al dialog como destino. */
export function closeOnBackdrop(event: MouseEvent<HTMLDialogElement>) {
  if (event.target === event.currentTarget) event.currentTarget.close();
}

export function DialogHeader({ id, title }: { id: string; title: string }) {
  return (
    <div className="dh">
      <h2 id={id}>{title}</h2>
      <button
        className="ic"
        aria-label="Cerrar"
        onClick={(event) => event.currentTarget.closest('dialog')?.close()}
      >
        <Icon name="x" />
      </button>
    </div>
  );
}

export function ShortcutsDialog({ ref }: { ref: Ref<HTMLDialogElement> }) {
  return (
    <dialog ref={ref} aria-labelledby="dAT" onClick={closeOnBackdrop}>
      <DialogHeader id="dAT" title="Atajos de teclado" />
      <div className="db">
        <div className="kb">
          {SHORTCUTS.map(([action, keys]) => (
            <Fragment key={action}>
              <span>{action}</span>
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
}
