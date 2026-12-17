import type { CalculationPort, CalculationResult } from '@test-app/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useCalculator, useFlash } from './calculator/useCalculator';
import { useKeyboard } from './calculator/useKeyboard';
import { copyText } from './clipboard/copy';
import { Calculator } from './components/Calculator';
import { Header } from './components/Header';
import { HistoryPanel } from './components/HistoryPanel';
import { IconSprite } from './components/Icon';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { Toast } from './components/Toast';
import { VoiceExamples } from './components/VoiceExamples';
import { useHistory } from './history/useHistory';
import { describeResult, speak, stopSpeaking } from './voice/speech';
import { useDictation } from './voice/useDictation';

/** `port` debe ser estable: si cambia, se repite la petición pendiente. */
export default function App({ port }: { port: CalculationPort }) {
  const history = useHistory();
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
  const { copyRequest } = state;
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
  useEffect(() => {
    if (copyRequest) void copy(copyRequest.text);
  }, [copy, copyRequest]);
  const flashedKey = useKeyboard({
    dispatch,
    openShortcuts,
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
