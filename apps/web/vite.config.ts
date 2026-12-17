import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const PROTOTYPE = fileURLToPath(new URL('../../prototipo/design/maqueta.html', import.meta.url));
const ASSETS_ID = 'virtual:prototype-assets';
const RESOLVED_ASSETS_ID = `\0${ASSETS_ID}`;

/** Expone el logo y los símbolos SVG tal como están en la maqueta, sin copiarlos al código. */
function prototypeAssets(): Plugin {
  return {
    name: 'prototype-assets',
    resolveId(id) {
      return id === ASSETS_ID ? RESOLVED_ASSETS_ID : undefined;
    },
    load(id) {
      if (id !== RESOLVED_ASSETS_ID) return undefined;
      this.addWatchFile(PROTOTYPE);
      const html = readFileSync(PROTOTYPE, 'utf8');
      const extract = (name: string, pattern: RegExp): string => {
        const match = pattern.exec(html);
        if (!match) throw new Error(`No se encontró ${name} en ${PROTOTYPE}`);
        return match[1];
      };
      const logo = extract('el logo', /<img src="(data:image\/png;base64,[^"]+)" alt="Kabeli"/);
      const symbols = extract(
        'los símbolos SVG',
        /<svg width="0" height="0"[^>]*>(\s*<symbol [\s\S]*?)<\/svg>/,
      );
      return [
        `export const logo = ${JSON.stringify(logo)};`,
        `export const symbols = ${JSON.stringify(symbols)};`,
      ].join('\n');
    },
  };
}

export default defineConfig({
  plugins: [react(), prototypeAssets()],
  // El minificador convierte rgba() a hexadecimal y redondea la transparencia de la maqueta.
  build: { cssMinify: false },
  server: {
    host: '127.0.0.1',
    port: 5174,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:3001' },
  },
  test: { environment: 'jsdom' },
});
