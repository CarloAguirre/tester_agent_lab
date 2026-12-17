import {
  parseCalculationResponse,
  type CalculationOutcome,
  type CalculationPort,
} from '@test-app/contracts';

const DEFAULT_TIMEOUT_MS = 10_000;

/** Puerto de cálculo sobre `POST /api/calculate`. El tiempo límite incluye leer el cuerpo. */
export function createCalculationClient({ timeoutMs = DEFAULT_TIMEOUT_MS } = {}): CalculationPort {
  return {
    async calcular(peticion): Promise<CalculationOutcome> {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch('/api/calculate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(peticion),
          signal: controller.signal,
        });
        // Un 4xx también trae la causa en el cuerpo, por eso decide el contenido y no el estado.
        const body: unknown = await response.json();
        return parseCalculationResponse(body);
      } catch {
        return { ok: false, error: { codigo: 'falla_comunicacion' } };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
