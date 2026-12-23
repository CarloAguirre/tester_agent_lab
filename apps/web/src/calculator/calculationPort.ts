import { parseCalculationResponse, type CalculationRequest, type CalculationResponse } from '@test-app/contracts';

/**
 * Puerto de cálculo: la interfaz entrega una solicitud del contrato (KC.001) y recibe su
 * respuesta, sin conocer el motor. No rechaza: una falla de transporte llega como error del
 * contrato.
 */
export type CalculationPort = (request: CalculationRequest) => Promise<CalculationResponse>;

/** POST /api/calculate. La respuesta se valida aquí, en el límite con la red. */
export const httpCalculationPort: CalculationPort = async request => {
  const body: unknown = await fetch('/api/calculate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  })
    .then(response => response.json())
    .catch(() => undefined);
  const parsed = parseCalculationResponse(body);
  return parsed.ok ? parsed.value : { error: parsed.error };
};
