import { Fragment, type RefObject } from 'react';
import { Icon } from './Icons';

/** Tabla de RN-19, con los textos de la maqueta. " o " separa teclas alternativas. */
const SHORTCUTS: ReadonlyArray<readonly [description: string, keys: string]> = [
  ['Números y coma decimal', '0–9 , .'],
  ['Sumar, restar, multiplicar, dividir', '+ − * /'],
  ['Porcentaje', '%'],
  ['Calcular', 'Enter o ='],
  ['Agregar IVA (neto → total)', 'I'],
  ['Quitar IVA (total → neto)', 'Mayús + I'],
  ['Descuento sobre el monto', 'Mayús + D'],
  ['Borrar último dígito', 'Retroceso'],
  ['Borrar todo', 'Esc'],
  ['Deshacer', 'Ctrl + Z'],
  ['Copiar resultado en formato chileno', 'Ctrl + C'],
  ['Copiar como número plano', 'Ctrl + Mayús + C'],
  ['Dictar operación', 'D'],
  ['Activar o desactivar la lectura en voz alta', 'L'],
  ['Ver estos atajos', '?'],
];

/** Diálogo modal de atajos (CU-12): se cierra con Esc (nativo), con la X o con un clic fuera. */
export function ShortcutsDialog({ dialogRef }: { dialogRef: RefObject<HTMLDialogElement | null> }) {
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="dAT"
      onClick={event => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div className="dh">
        <h2 id="dAT">Atajos de teclado</h2>
        <button className="ic" aria-label="Cerrar" onClick={() => dialogRef.current?.close()}>
          <Icon name="x" />
        </button>
      </div>
      <div className="db">
        <div className="kb">
          {SHORTCUTS.map(([description, keys]) => (
            <Fragment key={description}>
              <span>{description}</span>
              <span>
                {keys.split(' o ').map((key, index) => (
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
