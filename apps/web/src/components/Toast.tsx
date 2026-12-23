import { Icon } from './Icons';

/**
 * Aviso abajo al centro (role="status"). La región viva existe desde el inicio para que los
 * lectores de pantalla anuncien los avisos de copia, borrado y lectura cuando se incorporen.
 */
export function Toast() {
  return (
    <div className="toast" role="status" aria-live="polite">
      <Icon name="check" />
      <span />
    </div>
  );
}
