import type { CalculationPort, CalculationResult } from '@test-app/contracts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { VoiceExamples } from './components/VoiceExamples';
import { saveHistory } from './history/storage';
import { useHistory } from './history/useHistory';
import { describeResult, speak, stopSpeaking } from './voice/speech';
import { useDictation } from './voice/useDictation';

const disconnectedPort: CalculationPort = {
  calcular: async () => ({ ok: false, error: { codigo: 'falla_comunicacion' } }),
};

/** `useHistory` registra todo como ingresado a mano; aquí queda la frase de lo dictado. */
const phraseByResult = new WeakMap<CalculationResult, string>();

/** El historial, con la frase de cada cálculo dictado también en el almacenamiento. */
function useHistoryWithVoice() {
  const history = useHistory();
  const { add, addedId } = history;

  const addResult = useCallback(
    (result: CalculationResult, phrase: string | null) => {
      // Copia propia: dos cálculos no comparten frase aunque el puerto repita el objeto.
      const resultado = { ...result };
      if (phrase !== null) phraseByResult.set(resultado, phrase);
      add(resultado);
    },
    [add],
  );

  const entries = useMemo(
    () =>
      history.entries.map(entry => ({
        ...entry,
        voz: entry.voz ?? phraseByResult.get(entry.resultado) ?? null,
      })),
    [history.entries],
  );
  useEffect(() => {
    if (addedId !== null) saveHistory(entries);
  }, [addedId, entries]);

  return { entries, addedId, add: addResult, clear: history.clear };
}

export default function App({ port = disconnectedPort }: { port?: CalculationPort }) {
  const history = useHistoryWithVoice();
  const { add: addToHistory } = history;
  const [toast, showToast] = useFlash(1800);

  const [reading, setReading] = useState(false);
  // `onResult` debe ser estable, por eso consulta la preferencia en una referencia.
  const readingNow = useRef(reading);
  const toggleReading = useCallback(() => {
    const next = !readingNow.current;
    readingNow.current = next;
    setReading(next);
    showToast(next ? 'Lectura del resultado activada' : 'Lectura del resultado desactivada');
    if (next) speak('Lectura activada');
    else stopSpeaking();
  }, [showToast]);

  const onResult = useCallback(
    (result: CalculationResult, phrase: string | null) => {
      addToHistory(result, phrase);
      if (readingNow.current) speak(describeResult(result));
    },
    [addToHistory],
  );
  const { state, dispatch, flashedVat } = useCalculator(port, onResult);
  const { value, failed } = state;
  const dictation = useDictation(dispatch);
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
  const flashedKey = useKeyboard({
    dispatch,
    openShortcuts,
    copyResult,
    toggleDictation: dictation.toggle,
    toggleReading,
  });

  return (
    <>
      <IconSprite />
      <Header
        reading={reading}
        onToggleReading={toggleReading}
        onOpenShortcuts={openShortcuts}
      />
      <main>
        <h1>
          Calcula, agrega o quita IVA <strong>y copia el resultado.</strong>
        </h1>
        <Calculator
          state={state}
          dispatch={dispatch}
          flashedKey={flashedKey}
          flashedVat={flashedVat}
          dictationStatus={dictation.status}
          onToggleDictation={dictation.toggle}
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
        <VoiceExamples onSelect={dictation.submitPhrase} />
        <p className="mk">
          Maqueta v1 para validar con Administración y Finanzas. Los montos son de ejemplo.
        </p>
      </main>
      <Toast text={toast} />
      <ShortcutsDialog ref={shortcuts} />
    </>
  );
}
