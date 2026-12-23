/**
 * Límite con el portapapeles del navegador (CU-06). Sin la API del portapapeles (fuera de
 * HTTPS) o sin permiso, intenta la copia por selección, como la maqueta. Devuelve si copió.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return copyBySelection(text);
  }
}

function copyBySelection(text: string): boolean {
  const focused = document.activeElement;
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.append(area);
  area.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
    // Seleccionar el texto movió el foco; vuelve a donde estaba.
    if (focused instanceof HTMLElement) focused.focus();
  }
}
