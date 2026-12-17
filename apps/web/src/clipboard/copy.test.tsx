import type {
  CalculationOutcome,
  CalculationPort,
  CalculationRequest,
} from '@test-app/contracts';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import App from '../App';

const COPY_ERROR = 'No se pudo copiar. Selecciona el número y usa Ctrl + C.';

/** "evaluar 2 + 3": comando y tokens tal como los recibe el puerto. */
const describeRequest = ({ comando, tokens }: CalculationRequest): string =>
  [
    comando,
    ...tokens.map(token => {
      switch (token.tipo) {
        case 'numero':
          return token.valor;
        case 'operador':
          return token.operador;
        case 'porcentaje':
          return '%';
      }
    }),
  ].join(' ');

const ANSWERS: Readonly<Record<string, CalculationOutcome>> = {
  'evaluar 1 / 0': { ok: false, error: { codigo: 'division_por_cero' } },
  'evaluar 1000000 / 3': {
    ok: true,
    resultado: { tipo: 'basica', valor: '333333.33333333', expresion: '1.000.000 ÷ 3' },
  },
  'evaluar 850000 - 15 %': {
    ok: true,
    resultado: {
      tipo: 'dto',
      valor: '722500',
      expresion: '850.000 − 15%',
      desglose: { base: '850000', porcentaje: '15', descuento: '127500', total: '722500' },
    },
  },
  'agregar_iva 1000000': {
    ok: true,
    resultado: {
      tipo: 'iva',
      valor: '1190000',
      expresion: '$ 1.000.000 + IVA 19%',
      desglose: { operacion: 'agregar', neto: '1000000', iva: '190000', total: '1190000' },
    },
  },
};

const port: CalculationPort = {
  calcular: async request => {
    const key = describeRequest(request);
    const outcome = ANSWERS[key];
    if (!outcome) throw new Error(`Petición sin respuesta preparada: ${key}`);
    return outcome;
  },
};

type TextClipboard = Pick<Clipboard, 'writeText'>;

const setClipboard = (clipboard: TextClipboard | undefined) =>
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard });

/** Textos que llegaron al portapapeles, en orden. */
let copied: string[] = [];

const textOf = (selector: string) => document.querySelector(selector)?.textContent ?? '';
const message = () => textOf('#msg');
const showsToast = (text: string) => waitFor(() => expect(textOf('.toast.show')).toBe(text));
const showsResult = (text: string) => waitFor(() => expect(textOf('#res')).toBe(text));

const primaryCopy = () => screen.getByRole<HTMLButtonElement>('button', { name: /^Copiar [$\d]/ });
const plainCopy = () => screen.getByRole<HTMLButtonElement>('button', { name: /plano$/ });
const latestRowCopy = () => {
  const row = document.querySelector<HTMLElement>('.hist li.it');
  if (!row) throw new Error('El historial no tiene filas');
  return within(row).getByRole('button', { name: /copiar/i });
};
/** Nombre accesible del botón de copiar de la última fila. */
const latestRowCopyName = () => latestRowCopy().getAttribute('aria-label');

/** Devuelve `false` si la app reemplazó la acción del navegador. */
const pressCtrlC = () => fireEvent.keyDown(document.body, { key: 'c', ctrlKey: true });
const pressCtrlShiftC = () =>
  fireEvent.keyDown(document.body, { key: 'C', ctrlKey: true, shiftKey: true });

async function openWith(keys: string, result: string) {
  const user = userEvent.setup();
  // user-event instala su propio portapapeles en setup(); este lo reemplaza.
  setClipboard({
    writeText: async text => {
      copied.push(text);
    },
  });
  render(<App port={port} />);
  await user.keyboard(keys);
  await showsResult(result);
  return user;
}

const openWithVat = () => openWith('1000000i', '1.190.000');

beforeEach(() => {
  sessionStorage.clear();
  copied = [];
});

afterEach(() => {
  cleanup();
  window.getSelection()?.removeAllRanges();
  Reflect.deleteProperty(navigator, 'clipboard');
  sessionStorage.clear();
});

describe('copiar el resultado', () => {
  it.each([
    ['1000000i', '1.190.000', '$ 1.190.000', '1190000'],
    ['1000000/3=', '333.333,33', '333.333,33', '333333,33'],
  ])('tras %s copia en formato chileno y plano', async (keys, result, formatted, plain) => {
    const user = await openWith(keys, result);
    // El botón del visor precede a los del historial.
    await user.click(screen.getAllByRole('button', { name: `Copiar ${formatted}` })[0]);
    await showsToast(`Copiado: ${formatted}`);
    await user.click(plainCopy());
    await showsToast(`Copiado: ${plain}`);
    expect(copied).toEqual([formatted, plain]);
  });

  it('el aviso se oculta solo', async () => {
    const user = await openWithVat();
    await user.click(plainCopy());
    await showsToast('Copiado: 1190000');
    await waitFor(() => expect(document.querySelector('.toast.show')).toBeNull(), {
      timeout: 3000,
    });
  });
});

describe('copiar otras cifras', () => {
  it.each([
    ['1000000i', '1.190.000', 'Copiar Neto', '$ 1.000.000'],
    ['1000000i', '1.190.000', 'Copiar IVA 19%', '$ 190.000'],
    ['1000000i', '1.190.000', 'Copiar Total', '$ 1.190.000'],
    ['850000-15%=', '722.500', 'Copiar Descuento 15%', '$ 127.500'],
  ])('tras %s (%s), "%s" del desglose entrega %s', async (keys, result, name, expected) => {
    const user = await openWith(keys, result);
    await user.click(await screen.findByRole('button', { name }));
    await showsToast(`Copiado: ${expected}`);
    expect(copied).toEqual([expected]);
  });

  it.each([
    ['1000000i', '1.190.000', '$ 1.190.000'],
    ['1000000/3=', '333.333,33', '333.333,33'],
  ])('tras %s, la fila del historial copia la cifra que muestra', async (keys, result, expected) => {
    const user = await openWith(keys, result);
    await user.keyboard('{Escape}');
    expect(latestRowCopyName()).toBe(`Copiar ${expected}`);
    await user.click(latestRowCopy());
    await showsToast(`Copiado: ${expected}`);
    expect(copied).toEqual([expected]);
  });
});

describe('copiar con el teclado', () => {
  it('Ctrl + C copia en formato chileno y Ctrl + Mayús + C copia el plano', async () => {
    await openWithVat();
    expect(pressCtrlC()).toBe(false);
    await showsToast('Copiado: $ 1.190.000');
    expect(pressCtrlShiftC()).toBe(false);
    await showsToast('Copiado: 1190000');
    expect(copied).toEqual(['$ 1.190.000', '1190000']);
  });

  it('con texto seleccionado, Ctrl + C queda para el navegador', async () => {
    await openWithVat();
    window.getSelection()?.selectAllChildren(screen.getByRole('heading', { level: 1 }));
    expect(pressCtrlC()).toBe(true);

    window.getSelection()?.removeAllRanges();
    expect(pressCtrlC()).toBe(false);
    await showsToast('Copiado: $ 1.190.000');
    expect(copied).toEqual(['$ 1.190.000']);
  });

  it('con texto seleccionado, Ctrl + Mayús + C igual copia el plano', async () => {
    await openWithVat();
    window.getSelection()?.selectAllChildren(screen.getByRole('heading', { level: 1 }));
    expect(pressCtrlShiftC()).toBe(false);
    await showsToast('Copiado: 1190000');
    expect(copied).toEqual(['1190000']);
  });

  it('con un diálogo abierto no copia', async () => {
    await openWithVat();
    const dialog = document.querySelector('dialog');
    dialog?.setAttribute('open', '');
    pressCtrlC();
    pressCtrlShiftC();

    dialog?.removeAttribute('open');
    pressCtrlShiftC();
    await showsToast('Copiado: 1190000');
    expect(copied).toEqual(['1190000']);
  });
});

describe('cuando no se puede copiar', () => {
  it('con un error en el visor no copia con botones ni teclado hasta limpiar', async () => {
    const user = await openWith('1/0=', 'No se puede dividir por cero.');
    expect(primaryCopy().disabled).toBe(true);
    expect(plainCopy().disabled).toBe(true);
    pressCtrlC();
    pressCtrlShiftC();

    await user.keyboard('{Escape}');
    expect(primaryCopy().disabled).toBe(false);
    pressCtrlC();
    await showsToast('Copiado: $ 0');
    expect(copied).toEqual(['$ 0']);
  });

  it.each<[string, TextClipboard | undefined]>([
    [
      'el navegador rechaza la copia',
      { writeText: () => Promise.reject(new DOMException('Denegado', 'NotAllowedError')) },
    ],
    ['el navegador no tiene portapapeles', undefined],
  ])('si %s, explica cómo copiar y no avisa éxito', async (_reason, clipboard) => {
    const user = await openWithVat();
    setClipboard(clipboard);
    await user.click(plainCopy());
    await waitFor(() => expect(message()).toBe(COPY_ERROR));
    expect(document.querySelector('#msg.err')).not.toBeNull();
    expect(document.querySelector('.toast.show')).toBeNull();
    expect(textOf('#res')).toBe('1.190.000');
  });
});
