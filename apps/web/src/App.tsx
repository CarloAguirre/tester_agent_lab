import { useEffect, useRef, useSyncExternalStore } from 'react';
import { commandForKey, type Command } from './calculator/keyboard';
import { disconnectedPort, type CalculationPort } from './calculator/port';
import {
  copyValueOf,
  initialState as emptyState,
  viewOf,
  type CalculatorState,
  type UnavailableFeature,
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

const KEY_FLASH_MS = 120;

interface AppProps {
  port?: CalculationPort;
  history?: HistoryStore;
  initialState?: CalculatorState;
}

export default function App({
  port = disconnectedPort,
  history = sessionHistory,
  initialState = emptyState,
}: AppProps) {
  const { state, dispatch, flashed, flash } = useCalculator(port, history, initialState);
  const records = useSyncExternalStore(history.subscribe, history.list, history.list);
  const { notice, showToast } = useToast();
  const shortcuts = useRef<HTMLDialogElement>(null);
  const notes = useRef<HTMLDialogElement>(null);
  const view = viewOf(state);

  const reportUnavailable = (feature: UnavailableFeature) =>
    dispatch({ type: 'unavailable', feature });
  const openShortcuts = () => shortcuts.current?.showModal();
  const dictate = () => reportUnavailable('dictation');
  const toggleSpeech = () => reportUnavailable('speech');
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
      case 'copy': {
        const text = copyValueOf(state, command.format);
        if (text !== null) void copy(text);
        return;
      }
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
        onToggleSpeech={toggleSpeech}
        onOpenShortcuts={openShortcuts}
        onOpenNotes={() => notes.current?.showModal()}
      />
      <main>
        <h1>
          Calcula, agrega o quita IVA <strong>y copia el resultado.</strong>
        </h1>
        <section className="card calc" aria-label="Calculadora">
          <Display view={view} onDictate={dictate} />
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
        <VoiceExamples onDictate={dictate} />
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
