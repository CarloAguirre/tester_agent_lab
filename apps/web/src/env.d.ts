/// <reference types="vite/client" />

/** Recursos gráficos copiados en build desde prototipo/design/maqueta.html (vite.config.ts). */
declare module 'virtual:kabeli-maqueta' {
  /** Data URI PNG del logo Kabeli, idéntico byte a byte al de la maqueta. */
  export const logo: string;
  /** Símbolos SVG de la maqueta (<symbol id="...">), literales. */
  export const iconSprite: string;
}
