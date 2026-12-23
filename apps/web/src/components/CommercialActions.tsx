import type { IvaBreakdown } from '@test-app/contracts';
import type { CalculatorAction } from '../calculator/state';

interface CommercialActionsProps {
  discountActive: boolean;
  /** IVA recién aplicado: su botón queda marcado un instante, como en la maqueta. */
  flashing: ReadonlySet<IvaBreakdown['operacion']>;
  onAction: (action: CalculatorAction) => void;
}

/** + IVA, − IVA y Descuento (CU-02, CU-03, CU-04). */
export function CommercialActions({ discountActive, flashing, onAction }: CommercialActionsProps) {
  return (
    <div className="iva" role="group" aria-label="Atajos de IVA y descuento">
      <button
        className={flashing.has('agregar') ? 'kiva sel' : 'kiva'}
        title="Tecla I"
        onClick={() => onAction({ type: 'addIva' })}
      >
        <b>+ IVA</b>
        <span>neto → total</span>
      </button>
      <button
        className={flashing.has('quitar') ? 'kiva sel' : 'kiva'}
        title="Tecla Mayús + I"
        onClick={() => onAction({ type: 'removeIva' })}
      >
        <b>− IVA</b>
        <span>total → neto</span>
      </button>
      <button
        className={discountActive ? 'kiva alt sel' : 'kiva alt'}
        title="Tecla Mayús + D"
        onClick={() => onAction({ type: 'discount' })}
      >
        <b>Descuento</b>
        <span>% sobre monto</span>
      </button>
    </div>
  );
}
