import type { CalculationRequest, CalculationResponse } from '@test-app/contracts';

/** Única vía de la interfaz para calcular. La promesa se rechaza si el motor no responde. */
export interface CalculationPort {
  calculate(request: CalculationRequest): Promise<CalculationResponse>;
}
