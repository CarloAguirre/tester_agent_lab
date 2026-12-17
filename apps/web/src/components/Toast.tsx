import { useState } from 'react';
import { Icon } from './Icon';

/** Aviso breve al pie. Sin texto queda oculto, pero presente para que se anuncie al cambiar. */
export function Toast({ text }: { text: string | null }) {
  // El último texto se mantiene mientras el aviso se desvanece.
  const [lastText, setLastText] = useState(text);
  if (text !== null && text !== lastText) setLastText(text);

  return (
    <div className={text === null ? 'toast' : 'toast show'} role="status" aria-live="polite">
      <Icon name="check" />
      <span>{text ?? lastText}</span>
    </div>
  );
}
