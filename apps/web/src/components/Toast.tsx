import { Icon } from './Icon';

/** Aviso oculto de la maqueta; lo muestran las actividades de copia, historial y lectura. */
export function Toast() {
  return (
    <div className="toast" role="status" aria-live="polite">
      <Icon name="check" />
      <span />
    </div>
  );
}
