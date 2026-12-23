import type { Message, MessageTone } from '../calculator/state';
import { Icon, type IconName } from './Icons';

const TONE: Record<MessageTone, { className: string; icon: IconName | null }> = {
  info: { className: 'msg', icon: null },
  error: { className: 'msg err', icon: 'alert' },
  ok: { className: 'msg ok', icon: 'check' },
};

interface DisplayProps {
  expression: string;
  display: string;
  isError: boolean;
  message: Message | null;
}

/** Visor: dictado, operación, resultado y mensaje en la misma línea (aria-live). */
export function Display({ expression, display, isError, message }: DisplayProps) {
  const tone = message ? TONE[message.tone] : null;
  return (
    <div className="disp">
      <div className="disp-top">
        <button
          className="mic"
          aria-label="Dictar operación (tecla D)"
          title="Dictar operación (tecla D)"
          aria-disabled="false"
        >
          <Icon name="mic" />
        </button>
        <div className="expr num" aria-label="Operación">
          {expression}
        </div>
      </div>
      <div className={isError ? 'res err' : 'res num'} aria-live="polite" aria-atomic="true">
        {display}
      </div>
      <div className={tone?.className ?? 'msg'} aria-live="polite">
        {message && tone && (
          <>
            {tone.icon && <Icon name={tone.icon} />}
            <span>{message.text}</span>
          </>
        )}
      </div>
    </div>
  );
}
