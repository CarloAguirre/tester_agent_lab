import type { CalculatorView, MessageTone } from '../calculator/state';
import { Icon, type IconName } from './Icon';

const TONE_ICONS: Record<MessageTone, IconName | null> = {
  '': null,
  ok: 'check',
  err: 'alert',
  voz: 'mic',
};

interface DisplayProps {
  view: CalculatorView;
  onDictate: () => void;
}

export function Display({ view, onDictate }: DisplayProps) {
  const { text, tone } = view.message;
  const icon = TONE_ICONS[tone];
  return (
    <div className="disp">
      <div className="disp-top">
        <button
          className="mic"
          aria-label="Dictar operación (tecla D)"
          title="Dictar operación (tecla D)"
          onClick={onDictate}
        >
          <Icon name="mic" />
        </button>
        <div className="expr num" aria-label="Operación">
          {view.expression}
        </div>
      </div>
      <div className={view.error ? 'res err' : 'res num'} aria-live="polite" aria-atomic="true">
        {view.display}
      </div>
      <div className={`msg ${tone}`} aria-live="polite">
        {text && (
          <>
            {icon && <Icon name={icon} />}
            <span>{text}</span>
          </>
        )}
      </div>
    </div>
  );
}
