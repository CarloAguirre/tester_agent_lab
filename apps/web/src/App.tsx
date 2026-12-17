import { useCallback, useState } from 'react';
import { Calculator } from './components/Calculator';
import { Header } from './components/Header';
import { HistoryPanel } from './components/HistoryPanel';
import { IconSprite } from './components/Icons';
import { Toast, type Notice } from './components/Toast';
import type { CalculationPort } from './services/calculationPort';

export default function App({ calculationPort }: { calculationPort?: CalculationPort }) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const showNotice = useCallback((text: string) => setNotice({ text }), []);

  return (
    <>
      <IconSprite />
      <Header />
      <main>
        <h1>
          Calcula, agrega o quita IVA <strong>y copia el resultado.</strong>
        </h1>
        <Calculator port={calculationPort} onNotice={showNotice} />
        <HistoryPanel />
        <p className="mk">
          Maqueta v1 para validar con Administración y Finanzas. Los montos son de ejemplo.
        </p>
      </main>
      <Toast notice={notice} />
    </>
  );
}
