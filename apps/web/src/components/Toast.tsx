import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';

const TOAST_MS = 1800;

/** Aviso vigente y la función que lo muestra durante 1,8 s. */
export function useToast() {
  const [notice, setNotice] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const showToast = useCallback((text: string) => {
    window.clearTimeout(timer.current);
    setNotice(text);
    timer.current = window.setTimeout(() => setNotice(null), TOAST_MS);
  }, []);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return { notice, showToast };
}

export function Toast({ notice }: { notice: string | null }) {
  // Conserva el texto mientras el aviso se desvanece.
  const [text, setText] = useState(notice);
  if (notice !== null && notice !== text) setText(notice);

  return (
    <div className={notice === null ? 'toast' : 'toast show'} role="status" aria-live="polite">
      <Icon name="check" />
      <span>{text}</span>
    </div>
  );
}
