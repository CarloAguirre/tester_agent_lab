import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CalculationResult, IvaBreakdown } from '@test-app/contracts';
import type { CalculationPort } from './calculator/calculationPort';
import { useCalculator } from './calculator/useCalculator';
import { padAction, useKeyboard, type KeyCommand, type PadKey } from './calculator/useKeyboard';
import { copyText } from './clipboard';
import { Breakdown } from './components/Breakdown';
import { CommercialActions } from './components/CommercialActions';
import { CopyButtons } from './components/CopyButtons';
import { Display } from './components/Display';
import { Header } from './components/Header';
import { HistoryPanel } from './components/HistoryPanel';
import { IconSprite } from './components/Icons';
import { Keypad } from './components/Keypad';
import { NotesDialog } from './components/NotesDialog';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { Toast } from './components/Toast';
import { VoiceExamples } from './components/VoiceExamples';

/** Marcas visuales breves: cada activación reinicia su propio plazo. */
function useTransient<T>(duration: number) {
  const [active, setActive] = useState<ReadonlySet<T>>(() => new Set());
  const timers = useRef(new Map<T, number>());

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(timer => window.clearTimeout(timer));
  }, []);

  const trigger = useCallback(
    (key: T) => {
      window.clearTimeout(timers.current.get(key));
      setActive(previous => new Set(previous).add(key));
      timers.current.set(
        key,
        window.setTimeout(() => {
          timers.current.delete(key);
          setActive(previous => {
            const next = new Set(previous);
            next.delete(key);
            return next;
          });
        }, duration),
      );
    },
    [duration],
  );

  return [active, trigger] as const;
}

/** Duración del aviso de abajo (wireflow: 1,8 s). */
const TOAST_MS = 1800;

/** k-Calc (KC.003, KC.004): página única que abre directo en la calculadora (RN-16). */
export default function App({ port }: { port: CalculationPort }) {
  const { view, history, fresh, dispatch } = useCalculator(port);
  const shortcuts = useRef<HTMLDialogElement>(null);
  const notes = useRef<HTMLDialogElement>(null);
  const [flashingKeys, flashKey] = useTransient<PadKey>(120);
  const [flashingIva, flashIva] = useTransient<IvaBreakdown['operacion']>(300);
  const flashedResults = useRef(new WeakSet<CalculationResult>());
  const [toastText, setToastText] = useState('');
  const [toastShown, showToastFor] = useTransient<'toast'>(TOAST_MS);

  const openShortcuts = useCallback(() => shortcuts.current?.showModal(), []);
  const openNotes = useCallback(() => notes.current?.showModal(), []);

  /** Cada aviso nuevo reemplaza al anterior y reinicia su plazo. */
  const notify = useCallback(
    (text: string) => {
      setToastText(text);
      showToastFor('toast');
    },
    [showToastFor],
  );

  /** CU-06: el aviso repite lo copiado; si el navegador no deja, lo explica el display. */
  const copy = useCallback(
    async (text: string) => {
      if (await copyText(text)) notify(`Copiado: ${text}`);
      else dispatch({ type: 'copyFailed' });
    },
    [dispatch, notify],
  );

  const clearHistory = useCallback(() => {
    dispatch({ type: 'clearHistory' });
    notify('Historial borrado');
  }, [dispatch, notify]);

  // Ctrl + C copia lo que está a la vista en el último commit.
  const copyValues = useRef(view.copy);
  useLayoutEffect(() => {
    copyValues.current = view.copy;
  }, [view.copy]);

  useKeyboard(
    useCallback(
      (command: KeyCommand) => {
        if (command.kind === 'shortcuts') return openShortcuts();
        if (command.kind === 'copy') {
          const { enabled, formatted, plain } = copyValues.current;
          // RN-08: con un error en el display no hay nada que copiar.
          if (enabled) void copy(command.plain ? plain : formatted);
          return;
        }
        if (command.pad) flashKey(command.pad);
        dispatch(command.action);
      },
      [copy, dispatch, flashKey, openShortcuts],
    ),
  );

  // El botón del IVA aplicado queda marcado un instante, una vez por resultado.
  const { result } = view;
  useEffect(() => {
    if (result?.tipo !== 'iva' || flashedResults.current.has(result)) return;
    flashedResults.current.add(result);
    flashIva(result.desglose.operacion);
  }, [result, flashIva]);

  return (
    <>
      <IconSprite />
      <Header onShortcuts={openShortcuts} onNotes={openNotes} />
      <main>
        <h1>
          Calcula, agrega o quita IVA <strong>y copia el resultado.</strong>
        </h1>
        <section className="card calc" aria-label="Calculadora">
          <Display
            expression={view.expression}
            display={view.display}
            isError={view.displayIsError}
            message={view.message}
          />
          <CopyButtons copy={view.copy} onCopy={text => void copy(text)} />
          <Breakdown breakdown={view.breakdown} onCopy={text => void copy(text)} />
          <CommercialActions discountActive={view.discountActive} flashing={flashingIva} onAction={dispatch} />
          <Keypad flashing={flashingKeys} onKey={key => dispatch(padAction(key))} />
        </section>
        <HistoryPanel
          entries={history}
          fresh={fresh}
          onUse={id => dispatch({ type: 'use', id })}
          onCopy={text => void copy(text)}
          onClear={clearHistory}
        />
        <VoiceExamples />
        <p className="mk">Maqueta v1 para validar con Administración y Finanzas. Los montos son de ejemplo.</p>
      </main>
      <Toast text={toastText} visible={toastShown.has('toast')} />
      <ShortcutsDialog dialogRef={shortcuts} />
      <NotesDialog dialogRef={notes} />
    </>
  );
}
