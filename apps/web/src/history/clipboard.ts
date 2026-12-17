export interface ClipboardPort {
  /** Se rechaza si el navegador no permite copiar. */
  write: (text: string) => Promise<void>;
  /** Vía de respaldo; devuelve si logró copiar. */
  fallback: (text: string) => boolean;
}

const browserClipboard: ClipboardPort = {
  // Es async para que la falta de navigator.clipboard (página sin HTTPS) también rechace.
  write: async (text) => navigator.clipboard.writeText(text),
  fallback: (text) => {
    const focused = document.activeElement;
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    document.body.append(area);
    try {
      area.select();
      return document.execCommand('copy');
    } finally {
      area.remove();
      if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
    }
  },
};

async function write(text: string, clipboard: ClipboardPort): Promise<boolean> {
  try {
    await clipboard.write(text);
    return true;
  } catch {
    try {
      return clipboard.fallback(text);
    } catch {
      return false;
    }
  }
}

/** Devuelve el aviso de éxito, o null si no se pudo copiar (CU-06). */
export async function copyText(
  text: string,
  clipboard: ClipboardPort = browserClipboard,
): Promise<string | null> {
  return (await write(text, clipboard)) ? `Copiado: ${text}` : null;
}
