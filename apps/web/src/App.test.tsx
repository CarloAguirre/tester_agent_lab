import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  CalculationOutcome,
  CalculationPort,
  CalculationRequest,
} from '@test-app/contracts';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';

const here = dirname(fileURLToPath(import.meta.url));
const parseHtml = (path: string) =>
  new DOMParser().parseFromString(readFileSync(resolve(here, path), 'utf8'), 'text/html');
const prototype = parseHtml('../../../prototipo/design/maqueta.html');

const COMMUNICATION_ERROR = 'No se pudo calcular. Revisa tu conexión e inténtalo de nuevo.';

const basic = (valor: string, expresion: string): CalculationOutcome => ({
  ok: true,
  resultado: { tipo: 'basica', valor, expresion },
});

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
  'evaluar 2 + 3': basic('5', '2 + 3'),
  'evaluar 5 * 4': basic('20', '5 × 4'),
  'evaluar 1.5 * 4': basic('6', '1,5 × 4'),
  'evaluar 1000000 / 3': basic('333333.33333333', '1.000.000 ÷ 3'),
  'evaluar 1 / 0': { ok: false, error: { codigo: 'division_por_cero' } },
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
  'quitar_iva 1190000': {
    ok: true,
    resultado: {
      tipo: 'iva',
      valor: '1000000',
      expresion: '$ 1.190.000 − IVA 19%',
      desglose: { operacion: 'quitar', neto: '1000000', iva: '190000', total: '1190000' },
    },
  },
};

function answerFor(request: CalculationRequest): CalculationOutcome {
  const key = describeRequest(request);
  const outcome = ANSWERS[key];
  if (!outcome) throw new Error(`Petición sin respuesta preparada: ${key}`);
  return outcome;
}

const port: CalculationPort = { calcular: async request => answerFor(request) };

function textOf(id: string): string | null {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Falta #${id}`);
  return element.textContent;
}
const display = () => textOf('res');
const expression = () => textOf('expr');
const message = () => textOf('msg');
const showsResult = (text: string) => waitFor(() => expect(display()).toBe(text));

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const openDialog = () => document.querySelector<HTMLDialogElement>('dialog[open]');

function breakdown() {
  const rows = [...screen.getByLabelText('Desglose').querySelectorAll('.desg-row')];
  const cells = (row: Element) => [...row.querySelectorAll('span')].map(cell => cell.textContent);
  return {
    rows: rows.map(cells),
    highlighted: rows.filter(row => row.classList.contains('tot')).map(cells),
  };
}

// jsdom no abre diálogos modales ni los cierra con Esc. Esto imita solo esa parte del navegador.
function closeOnEscape(event: KeyboardEvent) {
  const dialog = openDialog();
  if (event.key !== 'Escape' || event.defaultPrevented || !dialog) return;
  if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close() {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
  window.addEventListener('keydown', closeOnEscape);
});

afterEach(cleanup);
afterAll(() => window.removeEventListener('keydown', closeOnEscape));

describe('recursos de la maqueta', () => {
  it('muestra el logo con el data URI exacto del prototipo', () => {
    const original = prototype.querySelector('header img')?.getAttribute('src') ?? '';
    expect(original.slice(0, 27)).toBe('data:image/png;base64,iVBOR');

    render(<App port={port} />);
    // Se compara como booleano para no volcar el Base64 completo si falla.
    expect(screen.getByAltText('Kabeli').getAttribute('src') === original).toBe(true);
  });

  it('cada ícono usa el símbolo original', () => {
    render(<App port={port} />);
    const ids = [...document.querySelectorAll('use')].map(use =>
      (use.getAttribute('href') ?? '').slice(1),
    );
    expect(ids).toEqual(expect.arrayContaining(['vol', 'kbd', 'note', 'copy', 'back', 'undo', 'hist']));

    const drawing = (root: Document, id: string) => {
      const symbol = root.querySelector(`symbol[id="${id}"]`);
      return [id, symbol?.getAttribute('viewBox'), symbol?.innerHTML];
    };
    expect(ids.map(id => drawing(document, id))).toEqual(ids.map(id => drawing(prototype, id)));
  });

  it('carga Montserrat desde el mismo recurso que la maqueta', () => {
    const fontUrl = (page: Document) =>
      page.querySelector('link[rel="stylesheet"][href*="Montserrat"]')?.getAttribute('href');
    expect(fontUrl(prototype)).toContain('https://fonts.googleapis.com/');
    expect(fontUrl(parseHtml('../index.html'))).toBe(fontUrl(prototype));
  });
});

describe('estado inicial', () => {
  it('abre en cero, con el historial vacío y sin la acción de borrarlo', () => {
    render(<App port={port} />);
    expect(display()).toBe('0');
    expect(button(/^Copiar \$/).textContent).toBe('Copiar $ 0');
    expect(screen.getByText('Aún no hay cálculos')).toBeTruthy();
    expect(
      screen.getByText(
        'Cada resultado queda aquí para que sepas de dónde salió y puedas reutilizarlo.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Borrar' })).toBeNull();
  });

  it('muestra Notas v1 y el pie, pero el botón no abre nada', async () => {
    const user = userEvent.setup();
    render(<App port={port} />);
    expect(
      screen.getByText(
        'Maqueta v1 para validar con Administración y Finanzas. Los montos son de ejemplo.',
      ),
    ).toBeTruthy();

    const notes = button(/Notas v1/);
    expect(notes.getAttribute('aria-disabled')).toBe('true');
    await user.click(notes);
    expect(openDialog()).toBeNull();

    await user.click(button(/Atajos/));
    expect(openDialog()).not.toBeNull();
  });
});

describe('operación manual', () => {
  it('calcula con los botones en pantalla', async () => {
    const user = userEvent.setup();
    render(<App port={port} />);
    for (const name of ['1', 'Coma decimal (, o .)', '5', 'Multiplicar (*)', '4']) {
      await user.click(button(name));
    }
    expect(display()).toBe('4');
    expect(expression()).toBe('1,5 × 4');

    await user.click(button('Calcular (Enter)'));
    await showsResult('6');
    expect(expression()).toBe('1,5 × 4 =');
  });

  it.each(['1,5*4{Enter}', '1.5x4='])('calcula con el teclado físico: %s', async keys => {
    const user = userEvent.setup();
    render(<App port={port} />);
    await user.keyboard(keys);
    await showsResult('6');
    expect(expression()).toBe('1,5 × 4 =');
  });

  it('anuncia el resultado y ofrece copiarlo en los dos formatos', async () => {
    const user = userEvent.setup();
    render(<App port={port} />);
    await user.keyboard('1000000/3=');
    await showsResult('333.333,33');
    expect(document.getElementById('res')?.getAttribute('aria-live')).toBe('polite');
    expect(button(/^Copiar 333/).textContent).toBe('Copiar 333.333,33');
    expect(button(/plano$/).textContent).toBe('333333,33plano');
  });

  it('la división por cero deshabilita la copia hasta limpiar', async () => {
    const user = userEvent.setup();
    render(<App port={port} />);
    await user.keyboard('1/0{Enter}');
    await showsResult('No se puede dividir por cero.');
    expect(message()).toBe('Revisa la operación o presiona C para empezar de nuevo.');
    expect(button(/^Copiar /).disabled).toBe(true);
    expect(button(/plano$/).disabled).toBe(true);

    await user.click(button('Borrar todo (Esc)'));
    expect(display()).toBe('0');
    expect(message()).toBe('');
    expect(button(/^Copiar /).disabled).toBe(false);
  });

  it.each(['{Escape}', '{Delete}'])('%s limpia el visor', async key => {
    const user = userEvent.setup();
    render(<App port={port} />);
    await user.keyboard('12');
    expect(display()).toBe('12');
    await user.keyboard(key);
    expect(display()).toBe('0');
    expect(expression()).toBe('');
  });

  it('retroceso y Ctrl + Z corrigen la entrada', async () => {
    const user = userEvent.setup();
    render(<App port={port} />);
    await user.keyboard('12{Backspace}');
    expect(display()).toBe('1');

    const allowed = fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    expect(allowed).toBe(false);
    expect(display()).toBe('12');
    expect(message()).toBe('Se deshizo el último paso.');

    await user.click(button('Borrar último (Retroceso)'));
    expect(display()).toBe('1');
    await user.click(button('Deshacer (Ctrl + Z)'));
    expect(display()).toBe('12');
  });

  it('deja al navegador las combinaciones que no son suyas', async () => {
    const user = userEvent.setup();
    render(<App port={port} />);
    expect(fireEvent.keyDown(document.body, { key: '5', ctrlKey: true })).toBe(true);
    await user.keyboard('7');
    expect(display()).toBe('7');
  });

  it('Enter sobre un botón enfocado activa ese botón y no calcula', async () => {
    const user = userEvent.setup();
    render(<App port={port} />);
    await user.keyboard('2+3');
    button('7').focus();
    await user.keyboard('{Enter}');
    expect(display()).toBe('37');
    expect(expression()).toBe('2 + 37');
  });

  it('muestra los avisos de una operación incompleta', async () => {
    const user = userEvent.setup();
    render(<App port={port} />);
    await user.keyboard('+');
    expect(message()).toBe('Primero ingresa un número.');
    await user.keyboard('8*=');
    expect(message()).toBe('Falta un número después de ×.');
  });
});

describe('IVA y descuento', () => {
  it.each([
    ['el botón', async (user: ReturnType<typeof userEvent.setup>) => user.click(button(/^\+ IVA/))],
    ['la tecla I', async (user: ReturnType<typeof userEvent.setup>) => user.keyboard('i')],
  ])('agrega IVA con %s y muestra el desglose', async (_source, addVat) => {
    const user = userEvent.setup();
    render(<App port={port} />);
    await user.keyboard('1000000');
    await addVat(user);
    await showsResult('1.190.000');
    expect(button(/^Copiar \$/).textContent).toBe('Copiar $ 1.190.000');
    expect(screen.getByText('Agregaste IVA a un monto neto')).toBeTruthy();
    expect(breakdown()).toEqual({
      rows: [
        ['Neto', '$ 1.000.000'],
        ['IVA 19%', '$ 190.000'],
        ['Total', '$ 1.190.000'],
      ],
      highlighted: [['Total', '$ 1.190.000']],
    });
  });

  it('quita IVA con Mayús + I y resalta el neto', async () => {
    const user = userEvent.setup();
    render(<App port={port} />);
    await user.keyboard('1190000{Shift>}I{/Shift}');
    await showsResult('1.000.000');
    expect(screen.getByText('Quitaste el IVA a un monto total')).toBeTruthy();
    expect(breakdown().highlighted).toEqual([['Neto', '$ 1.000.000']]);
  });

  it('aplica un descuento con Mayús + D', async () => {
    const user = userEvent.setup();
    render(<App port={port} />);
    await user.keyboard('850000{Shift>}D{/Shift}');
    expect(message()).toBe('Ingresa el % de descuento sobre $ 850.000 y presiona =');
    expect(button(/^Descuento/).classList.contains('sel')).toBe(true);

    await user.keyboard('15{Enter}');
    await showsResult('722.500');
    expect(button(/^Descuento/).classList.contains('sel')).toBe(false);
    expect(breakdown()).toEqual({
      rows: [
        ['Monto base', '$ 850.000'],
        ['Descuento 15%', '− $ 127.500'],
        ['Total con descuento', '$ 722.500'],
      ],
      highlighted: [['Total con descuento', '$ 722.500']],
    });
  });

  it('sin un monto, los botones explican qué falta', async () => {
    const user = userEvent.setup();
    render(<App port={port} />);
    await user.click(button(/^− IVA/));
    expect(message()).toBe('Ingresa un monto antes de usar IVA.');
    await user.click(button(/^Descuento/));
    expect(message()).toBe('Ingresa el monto y luego Descuento.');
  });
});

describe('conexión con el cálculo', () => {
  it('sin cálculo conectado conserva la entrada y no inventa un resultado', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.keyboard('2+3=');
    await waitFor(() => expect(message()).toBe(COMMUNICATION_ERROR));
    expect(display()).toBe('3');
    expect(expression()).toBe('2 + 3');
  });

  it('no pierde las teclas presionadas mientras espera la respuesta', async () => {
    const user = userEvent.setup();
    const replies: Array<() => void> = [];
    const slowPort: CalculationPort = {
      calcular: request =>
        new Promise(reply => {
          replies.push(() => reply(answerFor(request)));
        }),
    };
    render(<App port={slowPort} />);
    await user.keyboard('2+3=*4=');
    expect(display()).toBe('3');

    replies.shift()?.();
    await waitFor(() => expect(expression()).toBe('5 × 4'));
    await waitFor(() => expect(replies).toHaveLength(1));
    replies.shift()?.();
    await showsResult('20');
  });
});

describe('diálogo de atajos', () => {
  it('se abre con ? y lista los atajos', async () => {
    const user = userEvent.setup();
    render(<App port={port} />);
    expect(openDialog()).toBeNull();
    await user.keyboard('?');
    const dialog = within(screen.getByRole('dialog', { name: 'Atajos de teclado' }));
    expect(dialog.getByText('Quitar IVA (total → neto)')).toBeTruthy();
    expect(dialog.getByText('Mayús + I')).toBeTruthy();
  });

  it.each([
    ['Esc', async (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
    ['la X', async (user: ReturnType<typeof userEvent.setup>) => user.click(button('Cerrar'))],
    [
      'un clic fuera',
      async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('dialog')),
    ],
  ])('se cierra con %s, conserva la entrada y se puede volver a abrir', async (_way, close) => {
    const user = userEvent.setup();
    render(<App port={port} />);
    await user.keyboard('12');
    await user.click(button(/Atajos/));
    expect(openDialog()).not.toBeNull();

    await close(user);
    expect(openDialog()).toBeNull();
    expect(display()).toBe('12');

    await user.click(button(/Atajos/));
    expect(openDialog()).not.toBeNull();
  });

  it('un clic dentro no lo cierra', async () => {
    const user = userEvent.setup();
    render(<App port={port} />);
    await user.keyboard('?');
    await user.click(screen.getByText('Atajos de teclado'));
    expect(openDialog()).not.toBeNull();
  });

  it('mientras está abierto, las teclas no llegan a la calculadora', async () => {
    const user = userEvent.setup();
    render(<App port={port} />);
    await user.keyboard('12?');
    await user.keyboard('5+{Backspace}{Delete}i');
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    expect(display()).toBe('12');
    expect(expression()).toBe('12');
    expect(message()).toBe('');

    await user.keyboard('{Escape}3');
    expect(display()).toBe('123');
  });
});
