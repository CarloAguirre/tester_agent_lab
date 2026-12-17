import type { InputAction } from '../calculator/state';

interface VatActionsProps {
  discountMode: boolean;
  flashed: ReadonlySet<string>;
  onAction: (action: InputAction) => void;
}

export function VatActions({ discountMode, flashed, onAction }: VatActionsProps) {
  return (
    <div className="iva" role="group" aria-label="Atajos de IVA y descuento">
      <button
        className={flashed.has('agregar_iva') ? 'kiva sel' : 'kiva'}
        title="Tecla I"
        onClick={() => onAction({ type: 'addVat' })}
      >
        <b>+ IVA</b>
        <span>neto → total</span>
      </button>
      <button
        className={flashed.has('quitar_iva') ? 'kiva sel' : 'kiva'}
        title="Tecla Mayús + I"
        onClick={() => onAction({ type: 'removeVat' })}
      >
        <b>− IVA</b>
        <span>total → neto</span>
      </button>
      <button
        className={discountMode ? 'kiva alt sel' : 'kiva alt'}
        title="Tecla Mayús + D"
        onClick={() => onAction({ type: 'discount' })}
      >
        <b>Descuento</b>
        <span>% sobre monto</span>
      </button>
    </div>
  );
}
