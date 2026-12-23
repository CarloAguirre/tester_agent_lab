import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Sin globals de Vitest, Testing Library no registra su limpieza automática. RN-11 guarda el
// historial en sessionStorage: cada prueba parte como una pestaña nueva.
afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

/*
 * jsdom 26 define HTMLDialogElement, pero sin show/showModal/close ni la petición de cierre
 * con Esc. Esto reproduce solo lo que Chromium hace de forma nativa, para que las pruebas de
 * diálogos (CU-12) ejerzan el mismo camino que en el navegador. No reemplaza lógica de la app:
 * - showModal abre como modal; show abre sin modal; close cierra y emite "close".
 * - Esc, después de que el keydown termina de propagarse y si nadie lo canceló, emite "cancel"
 *   en el modal superior y, si "cancel" no se cancela, lo cierra. Un diálogo no modal no se
 *   cierra con Esc, igual que en el navegador.
 * - El clic fuera no se simula: el navegador lo entrega con target === <dialog>, y eso es lo
 *   que hace userEvent.click(dialog).
 */
const modales = new WeakSet<HTMLDialogElement>();

if (typeof HTMLDialogElement.prototype.showModal !== 'function') {
  Object.defineProperties(HTMLDialogElement.prototype, {
    show: {
      configurable: true,
      writable: true,
      value(this: HTMLDialogElement) {
        if (this.hasAttribute('open')) return;
        this.setAttribute('open', '');
      },
    },
    showModal: {
      configurable: true,
      writable: true,
      value(this: HTMLDialogElement) {
        if (this.hasAttribute('open')) {
          if (modales.has(this)) return;
          throw new DOMException('El diálogo ya está abierto sin modal.', 'InvalidStateError');
        }
        if (!this.isConnected) {
          throw new DOMException('El diálogo no está en el documento.', 'InvalidStateError');
        }
        modales.add(this);
        this.setAttribute('open', '');
      },
    },
    close: {
      configurable: true,
      writable: true,
      value(this: HTMLDialogElement, returnValue?: string) {
        if (!this.hasAttribute('open')) return;
        modales.delete(this);
        this.removeAttribute('open');
        if (returnValue !== undefined) this.returnValue = returnValue;
        this.dispatchEvent(new Event('close'));
      },
    },
  });

  window.addEventListener(
    'keydown',
    event => {
      if (event.key !== 'Escape') return;
      queueMicrotask(() => {
        if (event.defaultPrevented) return;
        const abiertos = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].filter(dialogo =>
          modales.has(dialogo),
        );
        const superior = abiertos[abiertos.length - 1];
        if (superior && superior.dispatchEvent(new Event('cancel', { cancelable: true }))) superior.close();
      });
    },
    true,
  );
}
