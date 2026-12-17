import type { CalculatorView, MessageTone } from '../calculator/state';
import type { DictationStatus } from '../voice/recognition';
import { Icon, type IconName } from './Icon';

const TONE_ICONS: Record<MessageTone, IconName | null> = {
  '': null,
  ok: 'check',
  err: 'alert',
  voz: 'mic',
};

const MIC_LABELS: Record<DictationStatus, string> = {
  available: 'Dictar operación (tecla D)',
  listening: 'Detener dictado',
  unavailable: 'Dictado no disponible',
};

interface DisplayProps {
  view: CalculatorView;
  dictation: DictationStatus;
  onDictate: () => void;
}

export function Display({ view, dictation, onDictate }: DisplayProps) {
  const { text, tone } = view.message;
  const icon = TONE_ICONS[tone];
  return (
    <div className="disp">
      <div className="disp-top">
        {/* aria-disabled, no disabled: al presionarlo explica por qué no está disponible (CU-09 A4). */}
        <button
          className={dictation === 'listening' ? 'mic on' : 'mic'}
          aria-label={MIC_LABELS[dictation]}
          aria-disabled={dictation === 'unavailable'}
          title="Dictar operación (tecla D)"
          onClick={onDictate}
        >
          <Icon name={dictation === 'unavailable' ? 'micoff' : 'mic'} />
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
