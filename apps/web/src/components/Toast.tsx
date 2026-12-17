import { Icon } from './Icon';

/** Aviso breve al pie. Sin texto queda oculto, pero presente para que se anuncie al cambiar. */
export const Toast = ({ text }: { text: string | null }) => (
  <div className={text === null ? 'toast' : 'toast show'} role="status" aria-live="polite">
    <Icon name="check" />
    <span>{text}</span>
  </div>
);
