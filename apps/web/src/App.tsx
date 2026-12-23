import { useCallback, useEffect, useRef, useState } from 'react';
import type { CalculationResult, IvaBreakdown } from '@test-app/contracts';
import type { CalculationPort } from './calculator/calculationPort';
import { useCalculator } from './calculator/useCalculator';
import { padAction, useKeyboard, type KeyCommand, type PadKey } from './calculator/useKeyboard';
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

/** k-Calc (KC.003): página única que abre directo en la calculadora (RN-16). */
export default function App({ port }: { port: CalculationPort }) {
  const { view, dispatch } = useCalculator(port);
  const shortcuts = useRef<HTMLDialogElement>(null);
  const notes = useRef<HTMLDialogElement>(null);
  const [flashingKeys, flashKey] = useTransient<PadKey>(120);
  const [flashingIva, flashIva] = useTransient<IvaBreakdown['operacion']>(300);
  const flashedResults = useRef(new WeakSet<CalculationResult>());

  const openShortcuts = useCallback(() => shortcuts.current?.showModal(), []);
  const openNotes = useCallback(() => notes.current?.showModal(), []);

  useKeyboard(
    useCallback(
      (command: KeyCommand) => {
        if (command.kind === 'shortcuts') return openShortcuts();
        if (command.pad) flashKey(command.pad);
        dispatch(command.action);
      },
      [dispatch, flashKey, openShortcuts],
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
          <CopyButtons copy={view.copy} />
          <Breakdown breakdown={view.breakdown} />
          <CommercialActions discountActive={view.discountActive} flashing={flashingIva} onAction={dispatch} />
          <Keypad flashing={flashingKeys} onKey={key => dispatch(padAction(key))} />
        </section>
        <HistoryPanel />
        <VoiceExamples />
        <p className="mk">Maqueta v1 para validar con Administración y Finanzas. Los montos son de ejemplo.</p>
      </main>
      <Toast />
      <ShortcutsDialog dialogRef={shortcuts} />
      <NotesDialog dialogRef={notes} />
    </>
  );
}
