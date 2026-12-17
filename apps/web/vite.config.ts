import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const MOCKUP = fileURLToPath(new URL('../../prototipo/design/maqueta.html', import.meta.url));

/** Expone el logo de la maqueta byte a byte, sin transcribir su Base64. */
function kabeliLogo(): Plugin {
  const id = 'virtual:kabeli-logo';
  const resolvedId = `\0${id}`;
  return {
    name: 'kabeli-logo',
    resolveId: (source) => (source === id ? resolvedId : undefined),
    load(loadedId) {
      if (loadedId !== resolvedId) return undefined;
      const dataUri = /<img src="(data:image\/png;base64,[^"]+)"/.exec(
        readFileSync(MOCKUP, 'utf8'),
      )?.[1];
      if (!dataUri) throw new Error(`No se encontró el logo en ${MOCKUP}`);
      return `export default ${JSON.stringify(dataUri)};`;
    },
  };
}

export default defineConfig({
  plugins: [react(), kabeliLogo()],
  server: {
    host: '127.0.0.1',
    port: 5174,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:3001' }
  },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts'
  }
});
