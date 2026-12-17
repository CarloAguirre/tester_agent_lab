import { symbols } from 'virtual:prototype-assets';

export type IconName =
  | 'mic'
  | 'copy'
  | 'vol'
  | 'kbd'
  | 'note'
  | 'x'
  | 'back'
  | 'undo'
  | 'hist'
  | 'check'
  | 'alert';

export const Icon = ({ name }: { name: IconName }) => (
  <svg className="i">
    <use href={`#${name}`} />
  </svg>
);

/** Define los símbolos que usa `Icon`. Va una sola vez en la página. */
export const IconSprite = () => (
  <svg
    width="0"
    height="0"
    style={{ position: 'absolute' }}
    aria-hidden="true"
    dangerouslySetInnerHTML={{ __html: symbols }}
  />
);
