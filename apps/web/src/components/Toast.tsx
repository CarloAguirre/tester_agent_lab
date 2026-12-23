import { Icon } from './Icons';

/**
 * Aviso abajo al centro (role="status"): "Copiado: …" e "Historial borrado". La región viva
 * existe desde el inicio para que los lectores de pantalla anuncien cada aviso.
 */
export function Toast({ text, visible }: { text: string; visible: boolean }) {
  return (
    <div className={visible ? 'toast show' : 'toast'} role="status" aria-live="polite">
      <Icon name="check" />
      <span>{text}</span>
    </div>
  );
}
