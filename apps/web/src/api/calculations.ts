import { parseCalculationResponse } from '@test-app/contracts';
import type { CalculationOutcome, CalculationPort } from '../calculator/port';

const TIMEOUT_MS = 5000;

const UNAVAILABLE: CalculationOutcome = { ok: false, error: { code: 'servicio_no_disponible' } };

interface CalculationPortOptions {
  /** Vacío usa el origen de la página, donde Vite redirige /api. */
  origin?: string;
  timeoutMs?: number;
}

/** Cliente de POST /api/calculations. Una falla de red o una respuesta fuera del contrato no se usa. */
export function createCalculationPort({
  origin = '',
  timeoutMs = TIMEOUT_MS,
}: CalculationPortOptions = {}): CalculationPort {
  return {
    calculate: async (request) => {
      try {
        const response = await fetch(`${origin}/api/calculations`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(request),
          signal: AbortSignal.timeout(timeoutMs),
        });
        // Los errores de cálculo llegan con estado 4xx y un cuerpo del contrato.
        const body: unknown = await response.json();
        return parseCalculationResponse(body) ?? UNAVAILABLE;
      } catch {
        return UNAVAILABLE;
      }
    },
  };
}

export const calculationApi = createCalculationPort();
