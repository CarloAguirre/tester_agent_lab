import type { CalculationError, CalculationRequest, CalculationResponse } from '@test-app/contracts';

/** Respuesta del contrato, o el aviso de que no hay servicio que la entregue. */
export type CalculationOutcome =
  | CalculationResponse
  | { ok: false; error: { code: 'servicio_no_conectado' } };

export type CalculationFailureCode = CalculationError['code'] | 'servicio_no_conectado';

/** Los fallos se informan en la respuesta; la promesa no se rechaza. */
export interface CalculationPort {
  calculate(request: CalculationRequest): Promise<CalculationOutcome>;
}

/** Se usa hasta que KC.006 conecte la API. No simula resultados. */
export const disconnectedPort: CalculationPort = {
  calculate: async () => ({ ok: false, error: { code: 'servicio_no_conectado' } }),
};
