import type { CalculationError, CalculationRequest, CalculationResponse } from '@test-app/contracts';

/** Respuesta del contrato, o el aviso de que el servicio no entregó una válida. */
export type CalculationOutcome =
  | CalculationResponse
  | { ok: false; error: { code: 'servicio_no_disponible' } };

export type CalculationFailureCode = CalculationError['code'] | 'servicio_no_disponible';

/** Los fallos se informan en la respuesta; la promesa no se rechaza. */
export interface CalculationPort {
  calculate(request: CalculationRequest): Promise<CalculationOutcome>;
}
