import { iconSprite } from 'virtual:kabeli-maqueta';

export type IconName =
  | 'mic'
  | 'micoff'
  | 'copy'
  | 'vol'
  | 'kbd'
  | 'note'
  | 'x'
  | 'back'
  | 'undo'
  | 'hist'
  | 'check'
  | 'alert'
  | 'trash';

/**
 * Símbolos SVG de la maqueta, copiados literalmente en build (vite.config.ts). Es contenido
 * estático del repositorio, no entrada de usuario.
 */
export function IconSprite() {
  return (
    <svg
      width="0"
      height="0"
      style={{ position: 'absolute' }}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: iconSprite }}
    />
  );
}

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="i">
      <use href={`#${name}`} />
    </svg>
  );
}
