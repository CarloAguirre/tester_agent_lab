import { useCallback, useEffect, useState } from 'react';
import { Calculator } from './components/Calculator';
import { Header } from './components/Header';
import { HistoryPanel } from './components/HistoryPanel';
import { IconSprite } from './components/Icons';
import { NotesDialog } from './components/NotesDialog';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { Toast, type Notice } from './components/Toast';
import { VoiceExamples } from './components/VoiceExamples';
import { useCalculator } from './hooks/useCalculator';
import { useVoice } from './hooks/useVoice';
import { copyToClipboard } from './lib/clipboard';
import type { CalculationPort } from './services/calculationPort';

export default function App({ calculationPort }: { calculationPort?: CalculationPort }) {
  const { view, history, newEntry, copyRequest, dispatch } = useCalculator(calculationPort);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [dialog, setDialog] = useState<'shortcuts' | 'notes' | null>(null);
  const { micState, toggleDictation, reading, toggleReading } = useVoice({
    dispatch,
    newEntry,
    onNotice: setNotice,
  });

  const copy = useCallback(
    async (text: string) => {
      if (await copyToClipboard(text)) {
        setNotice({ text: `Copiado: ${text}` });
        return;
      }
      dispatch({
        type: 'notify',
        message: {
          text: 'No se pudo copiar. Selecciona el número y usa Ctrl + C.',
          tone: 'err',
        },
      });
    },
    [dispatch],
  );

  useEffect(() => {
    if (copyRequest) void copy(copyRequest.text);
  }, [copyRequest, copy]);

  const showShortcuts = useCallback(() => setDialog('shortcuts'), []);
  const closeDialog = () => setDialog(null);

  const clearHistory = () => {
    dispatch({ type: 'clear-history' });
    setNotice({ text: 'Historial borrado' });
  };

  return (
    <>
      <IconSprite />
      <Header
        reading={reading}
        onToggleReading={toggleReading}
        onShowShortcuts={showShortcuts}
        onShowNotes={() => setDialog('notes')}
      />
      <main>
        <h1>
          Calcula, agrega o quita IVA <strong>y copia el resultado.</strong>
        </h1>
        <Calculator
          view={view}
          micState={micState}
          dispatch={dispatch}
          onCopy={copy}
          onToggleDictation={toggleDictation}
          onToggleReading={toggleReading}
          onShowShortcuts={showShortcuts}
        />
        <HistoryPanel
          entries={history}
          newEntryId={newEntry?.id ?? null}
          onReuse={(entry) => dispatch({ type: 'reuse', entry })}
          onCopy={copy}
          onClear={clearHistory}
        />
        <VoiceExamples onSelect={(phrase) => dispatch({ type: 'dictate', phrase })} />
        <p className="mk">
          Maqueta v1 para validar con Administración y Finanzas. Los montos son de ejemplo.
        </p>
      </main>
      <Toast notice={notice} />
      {dialog === 'shortcuts' && <ShortcutsDialog onClose={closeDialog} />}
      {dialog === 'notes' && <NotesDialog onClose={closeDialog} />}
    </>
  );
}
