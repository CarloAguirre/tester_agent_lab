import { useEffect, useRef, useSyncExternalStore } from 'react';
import { calculationApi } from './api/calculations';
import { commandForKey, type Command } from './calculator/keyboard';
import type { CalculationPort } from './calculator/port';
import {
  copyValueOf,
  initialState as emptyState,
  viewOf,
  type CalculatorState,
} from './calculator/state';
import { useCalculator } from './calculator/useCalculator';
import { Breakdown } from './components/Breakdown';
import { CopyBar } from './components/CopyBar';
import { Display } from './components/Display';
import { Header } from './components/Header';
import { HistoryPanel } from './components/HistoryPanel';
import { IconSprite } from './components/Icon';
import { Keypad, keyIdOf } from './components/Keypad';
import { NotesDialog } from './components/NotesDialog';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { Toast, useToast } from './components/Toast';
import { VatActions } from './components/VatActions';
import { VoiceExamples } from './components/VoiceExamples';
import { copyText } from './history/clipboard';
import { sessionHistory, type HistoryStore } from './history/store';
import { browserDictation, type Dictation } from './voice/recognition';
import { browserSpeech, type Speech } from './voice/speech';

const KEY_FLASH_MS = 120;

interface AppProps {
  port?: CalculationPort;
  history?: HistoryStore;
  dictation?: Dictation;
  speech?: Speech;
  initialState?: CalculatorState;
}

export default function App({
  port = calculationApi,
  history = sessionHistory,
  dictation = browserDictation,
  speech = browserSpeech,
  initialState = emptyState,
}: AppProps) {
  const { controller, state, flashed, flash } = useCalculator({
    port,
    history,
    speech,
    initialState,
  });
  const { dispatch } = controller;
  const records = useSyncExternalStore(history.subscribe, history.list, history.list);
  const dictationStatus = useSyncExternalStore(
    dictation.subscribe,
    dictation.status,
    dictation.status,
  );
  const speechEnabled = useSyncExternalStore(speech.subscribe, speech.enabled, speech.enabled);
  const { notice, showToast } = useToast();
  const shortcuts = useRef<HTMLDialogElement>(null);
  const notes = useRef<HTMLDialogElement>(null);
  const view = viewOf(state);

  const openShortcuts = () => shortcuts.current?.showModal();
  const dictate = () => dictation.toggle(dispatch);
  const toggleSpeech = () => showToast(speech.toggle());
  const copy = async (text: string) => {
    const copied = await copyText(text);
    if (copied === null) dispatch({ type: 'copyFailed' });
    else showToast(copied);
  };
  const clearHistory = () => {
    history.clear();
    showToast('Historial borrado');
  };

  const run = (command: Command) => {
    switch (command.type) {
      case 'openShortcuts':
        return openShortcuts();
      case 'dictate':
        return dictate();
      case 'copy':
        // Espera el cálculo en curso, para no copiar el valor anterior.
        return controller.whenReady(() => {
          const text = copyValueOf(controller.getState(), command.format);
          if (text !== null) void copy(text);
        });
      case 'toggleSpeech':
        return toggleSpeech();
      default:
        return dispatch(command);
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const command = commandForKey(event, {
        dialogOpen: document.querySelector('dialog[open]') !== null,
        onButton: event.target instanceof Element && event.target.closest('button') !== null,
        hasSelection: String(window.getSelection() ?? '') !== '',
      });
      if (!command) return;
      event.preventDefault();
      flash(keyIdOf(command), KEY_FLASH_MS);
      run(command);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  });

  return (
    <>
      <IconSprite />
      <Header
        speechEnabled={speechEnabled}
        onToggleSpeech={toggleSpeech}
        onOpenShortcuts={openShortcuts}
        onOpenNotes={() => notes.current?.showModal()}
      />
      <main>
        <h1>
          Calcula, agrega o quita IVA <strong>y copia el resultado.</strong>
        </h1>
        <section className="card calc" aria-label="Calculadora">
          <Display view={view} dictation={dictationStatus} onDictate={dictate} />
          <CopyBar values={view.copy} disabled={view.error} onCopy={copy} />
          {view.breakdown && <Breakdown breakdown={view.breakdown} onCopy={copy} />}
          <VatActions discountMode={view.discountMode} flashed={flashed} onAction={dispatch} />
          <Keypad flashed={flashed} onAction={dispatch} />
        </section>
        <HistoryPanel
          records={records}
          onUse={(record) => dispatch({ type: 'reuse', record })}
          onCopy={copy}
          onClear={clearHistory}
        />
        <VoiceExamples onPhrase={(phrase) => dispatch({ type: 'phrase', phrase })} />
        <p className="mk">
          Maqueta v1 para validar con Administración y Finanzas. Los montos son de ejemplo.
        </p>
      </main>
      <Toast notice={notice} />
      <ShortcutsDialog ref={shortcuts} />
      <NotesDialog ref={notes} />
    </>
  );
}
