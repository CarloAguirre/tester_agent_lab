import { useEffect, useState } from 'react';
import { Icon } from './Icons';

/** Cada aviso es un objeto nuevo: repetir el mismo texto vuelve a mostrarlo. */
export interface Notice {
  text: string;
}

export function Toast({ notice }: { notice: Notice | null }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!notice) return;
    setVisible(true);
    const timer = setTimeout(() => setVisible(false), 1800);
    return () => clearTimeout(timer);
  }, [notice]);

  return (
    <div className={visible ? 'toast show' : 'toast'} role="status" aria-live="polite">
      <Icon name="check" />
      <span>{notice?.text}</span>
    </div>
  );
}
