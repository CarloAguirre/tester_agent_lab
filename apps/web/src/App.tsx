import type { CalculationPort } from '@test-app/contracts';
import { useCallback, useRef } from 'react';
import { formatPlain, formatResult } from './calculator/format';
import { useCalculator, useFlash } from './calculator/useCalculator';
import { useKeyboard, type CopyFormat } from './calculator/useKeyboard';
import { copyText } from './clipboard/copy';
import { Calculator } from './components/Calculator';
import { Header } from './components/Header';
import { HistoryPanel } from './components/HistoryPanel';
import { IconSprite } from './components/Icon';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { Toast } from './components/Toast';
import { useHistory } from './history/useHistory';

const disconnectedPort: CalculationPort = {
  calcular: async () => ({ ok: false, error: { codigo: 'falla_comunicacion' } }),
};

const EXAMPLE_PHRASES = [
  'dos millones más IVA',
  'quince por ciento de ochenta mil',
  '850 mil menos 15 por ciento',
  'quitar IVA a 1.190.000',
  '120 horas por 45 mil',
  'un millón dividido en tres',
];

export default function App({ port = disconnectedPort }: { port?: CalculationPort }) {
  const history = useHistory();
  const { state, dispatch, flashedVat } = useCalculator(port, history.add);
  const { value, failed } = state;
  const [toast, showToast] = useFlash(1800);
  const shortcuts = useRef<HTMLDialogElement>(null);
  const openShortcuts = useCallback(() => shortcuts.current?.showModal(), []);

  const copy = useCallback(
    async (text: string) => {
      if (await copyText(text)) showToast(`Copiado: ${text}`);
      else dispatch({ type: 'copyFailed' });
    },
    [dispatch, showToast],
  );
  const copyResult = useCallback(
    (format: CopyFormat) => {
      if (failed) return;
      void copy(format === 'plano' ? formatPlain(value) : formatResult(value));
    },
    [copy, failed, value],
  );
  const flashedKey = useKeyboard(dispatch, openShortcuts, copyResult);

  return (
    <>
      <IconSprite />
      <Header onOpenShortcuts={openShortcuts} />
      <main>
        <h1>
          Calcula, agrega o quita IVA <strong>y copia el resultado.</strong>
        </h1>
        <Calculator
          state={state}
          dispatch={dispatch}
          flashedKey={flashedKey}
          flashedVat={flashedVat}
          onCopyResult={copyResult}
          onCopy={copy}
        />
        <HistoryPanel
          entries={history.entries}
          addedId={history.addedId}
          onReuse={({ resultado, hora }) =>
            dispatch({ type: 'reuse', valor: resultado.valor, hora })
          }
          onCopy={copy}
          onClear={() => {
            history.clear();
            showToast('Historial borrado');
          }}
        />
        <div className="ejs">
          <span>Frases de ejemplo para probar el dictado:</span>
          {EXAMPLE_PHRASES.map(phrase => (
            <button key={phrase} className="ej">{`«${phrase}»`}</button>
          ))}
          <span>Simulan lo que se escucharía.</span>
        </div>
        <p className="mk">
          Maqueta v1 para validar con Administración y Finanzas. Los montos son de ejemplo.
        </p>
      </main>
      <Toast text={toast} />
      <ShortcutsDialog ref={shortcuts} />
    </>
  );
}
