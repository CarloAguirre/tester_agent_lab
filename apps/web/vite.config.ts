/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const MAQUETA = fileURLToPath(new URL('../../prototipo/design/maqueta.html', import.meta.url));
const MODULE_ID = 'virtual:kabeli-maqueta';
const RESOLVED_ID = `\0${MODULE_ID}`;

const LOGO = /<header>\s*<img src="(data:image\/png;base64,[A-Za-z0-9+/]+=*)" alt="Kabeli">/;
const SPRITE = /<svg width="0" height="0" style="position:absolute" aria-hidden="true">([\s\S]*?)<\/svg>/;

interface MaquetaAssets {
  logo: string;
  iconSprite: string;
}

/**
 * Copia literal, en build, de los recursos gráficos de la maqueta (ACC-VIS-001): el data URI del
 * logo Kabeli y los símbolos SVG. Nada se transcribe a mano y la app no carga ni publica la
 * maqueta: solo estas dos cadenas llegan al bundle. Si no se pueden extraer, el build falla.
 */
function maquetaAssets(): Plugin {
  let assets: MaquetaAssets | undefined;
  const read = () => (assets ??= extractAssets());
  return {
    name: 'kabeli-maqueta-assets',
    buildStart() {
      read();
    },
    resolveId(id) {
      return id === MODULE_ID ? RESOLVED_ID : null;
    },
    load(id) {
      if (id !== RESOLVED_ID) return null;
      const { logo, iconSprite } = read();
      return `export const logo = ${JSON.stringify(logo)};\nexport const iconSprite = ${JSON.stringify(iconSprite)};\n`;
    },
  };
}

function extractAssets(): MaquetaAssets {
  let html: string;
  try {
    html = readFileSync(MAQUETA, 'utf8');
  } catch (error) {
    throw new Error(`No se pudo leer prototipo/design/maqueta.html para extraer el logo Kabeli: ${String(error)}`);
  }
  const logo = LOGO.exec(html)?.[1];
  if (!logo) {
    throw new Error('No se pudo extraer el logo Kabeli (data URI PNG del <header>) de prototipo/design/maqueta.html.');
  }
  const iconSprite = SPRITE.exec(html)?.[1];
  if (!iconSprite?.includes('<symbol id="')) {
    throw new Error('No se pudieron extraer los símbolos SVG de prototipo/design/maqueta.html.');
  }
  return { logo, iconSprite };
}

export default defineConfig({
  plugins: [react(), maquetaAssets()],
  server: {
    host: '127.0.0.1',
    port: 5174,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:3001' }
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/test/**/*.test.{ts,tsx}'],
  },
});
