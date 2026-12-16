import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const WEB_ROOT = fileURLToPath(new URL('../../../web', import.meta.url));

/** Carga los módulos TS/TSX de apps/web con su propia configuración de Vite, sin abrir puertos. */
export async function startWeb() {
  const server = await createServer({
    root: WEB_ROOT,
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  return {
    load: (path) => server.ssrLoadModule(path),
    close: () => server.close(),
  };
}

export const CALCULATOR_CONTEXT = { dialogOpen: false, onButton: false, hasSelection: false };

/** 'a' es la tecla sola; 'Ctrl+a' agrega el modificador. */
export function keyEvent(name) {
  const ctrlKey = name.startsWith('Ctrl+');
  const key = ctrlKey ? name.slice('Ctrl+'.length) : name;
  return { key, ctrlKey, metaKey: false, altKey: false, shiftKey: /^[A-Z?]$/.test(key) };
}

/** Opera la calculadora como una persona: teclas físicas y respuestas del servicio. */
export async function loadCalculator(web) {
  const { initialState, reduce, viewOf } = await web.load('/src/calculator/state.ts');
  const { commandForKey } = await web.load('/src/calculator/keyboard.ts');

  const press = (state, ...keys) =>
    keys.reduce((current, name) => {
      const command = commandForKey(keyEvent(name), CALCULATOR_CONTEXT);
      assert.ok(command, `la tecla ${name} no tiene acción`);
      return reduce(current, command);
    }, state);

  const settle = (state, outcome, request = state.pending) => {
    assert.ok(request, 'no hay un cálculo solicitado');
    return reduce(state, { type: 'settle', request, outcome });
  };

  return { initialState, press, settle, viewOf };
}

export const basica = (resultado) => ({
  ok: true,
  result: { tipo: 'basica', resultado, desglose: null },
});

export const iva = (resultado, neto, impuesto, total) => ({
  ok: true,
  result: { tipo: 'iva', resultado, desglose: { neto, iva: impuesto, total } },
});

export const descuento = (base, porcentaje, rebaja, total) => ({
  ok: true,
  result: {
    tipo: 'dto',
    resultado: total,
    desglose: { base, porcentaje, descuento: rebaja, total },
  },
});

export const failure = (code) => ({ ok: false, error: { code } });
