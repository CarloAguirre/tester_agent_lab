import type { CalculationRequest } from '@test-app/contracts';
import { useState, useSyncExternalStore } from 'react';
import type { HistoryStore } from '../history/store';
import type { Speech } from '../voice/speech';
import type { CalculationPort } from './port';
import { historyRecordOf, reduce, type Action, type CalculatorState } from './state';

const VAT_FLASH_MS = 300;

/** La respuesta del servicio solo la aplica el controlador. */
type UserAction = Exclude<Action, { type: 'settle' }>;

interface ControllerOptions {
  port: CalculationPort;
  history: Pick<HistoryStore, 'add'>;
  speech: Pick<Speech, 'read'>;
  initialState: CalculatorState;
  onVatResult?: (operacion: CalculationRequest['operacion']) => void;
}

/**
 * Conecta el estado puro con el cálculo, el historial y la lectura. Mientras hay
 * una solicitud pendiente, lo que hace la persona espera en orden: escribir rápido
 * da el mismo resultado que escribir despacio.
 * Los métodos no usan `this`: se pueden pasar sueltos a useSyncExternalStore.
 */
export function createCalculatorController({
  port,
  history,
  speech,
  initialState,
  onVatResult,
}: ControllerOptions) {
  const listeners = new Set<() => void>();
  let waiting: (() => void)[] = [];
  let state = initialState;

  const apply = (action: Action) => {
    state = reduce(state, action);
    listeners.forEach((listener) => listener());
    if (state.pending) void calculate(state.pending);
  };

  const runWaiting = () => {
    while (!state.pending && waiting.length > 0) waiting.shift()?.();
  };

  const calculate = async (request: CalculationRequest) => {
    const outcome = await port.calculate(request);
    const record = historyRecordOf(state, request, outcome);
    // Lo que sigue contaba con este resultado: aplicarlo sobre la entrada conservada la alteraría.
    if (
      !outcome.ok &&
      outcome.error.code === 'servicio_no_disponible' &&
      state.intent !== 'partial'
    ) {
      waiting = [];
    }
    apply({ type: 'settle', request, outcome });
    if (record) {
      history.add(record);
      speech.read(record);
      if (record.tipo === 'iva') onVatResult?.(request.operacion);
    }
    runWaiting();
  };

  /** Ejecuta la tarea cuando no quedan solicitudes ni acciones anteriores. */
  const whenReady = (task: () => void) => {
    waiting.push(task);
    runWaiting();
  };

  return {
    getState: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispatch: (action: UserAction) => whenReady(() => apply(action)),
    whenReady,
  };
}

/**
 * Botones destacados por un momento. Cada uno se apaga a su tiempo: al escribir
 * rápido, una tecla no apaga la anterior.
 */
export function createFlashes() {
  const listeners = new Set<() => void>();
  let flashed: ReadonlySet<string> = new Set();

  const replace = (next: ReadonlySet<string>) => {
    flashed = next;
    listeners.forEach((listener) => listener());
  };

  return {
    current: () => flashed,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    flash: (id: string, duration: number) => {
      replace(new Set([...flashed, id]));
      setTimeout(() => replace(new Set([...flashed].filter((other) => other !== id))), duration);
    },
  };
}

/** Controlador de la página, con los destellos de los botones. */
export function useCalculator(options: Omit<ControllerOptions, 'onVatResult'>) {
  const [flashes] = useState(createFlashes);
  const [controller] = useState(() =>
    createCalculatorController({
      ...options,
      onVatResult: (operacion) => flashes.flash(operacion, VAT_FLASH_MS),
    }),
  );
  const flashed = useSyncExternalStore(flashes.subscribe, flashes.current, flashes.current);
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getState,
    controller.getState,
  );

  return { controller, state, flashed, flash: flashes.flash };
}
