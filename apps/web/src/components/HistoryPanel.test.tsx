import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CalculationRequest, CalculationResponse } from '@test-app/contracts';
import App from '../App';

// ---------- respuestas del motor ----------

const SUM: CalculationResponse = {
  ok: true,
  result: { kind: 'basica', expression: '2 + 3', value: 5 },
};
const DIVISION: CalculationResponse = {
  ok: true,
  result: { kind: 'basica', expression: '1.000.000 ÷ 3', value: 333333.33333333 },
};
const VAT: CalculationResponse = {
  ok: true,
  result: {
    kind: 'iva',
    expression: '$ 1.000.000 + IVA 19%',
    value: 1190000,
    breakdown: { direction: 'add', net: 1000000, vat: 190000, total: 1190000 },
  },
};
const DISCOUNT: CalculationResponse = {
  ok: true,
  result: {
    kind: 'dto',
    expression: '850.000 − 15%',
    value: 722500,
    breakdown: { base: 850000, percent: 15, discount: 127500, total: 722500 },
  },
};
const PREVIEW: CalculationResponse = {
  ok: true,
  result: { kind: 'basica', expression: '', value: 0 },
};

/** Responde las confirmaciones en orden; la última se repite. Un Error simula un motor caído. */
function renderApp(...responses: (CalculationResponse | Promise<CalculationResponse> | Error)[]) {
  const confirmed: CalculationRequest[] = [];
  const port = {
    calculate: async (request: CalculationRequest) => {
      if (request.operation === 'preview') return PREVIEW;
      confirmed.push(request);
      const response = responses[Math.min(confirmed.length, responses.length) - 1];
      if (response instanceof Error) throw response;
      return response;
    },
  };
  const { unmount } = render(
    <StrictMode>
      <App calculationPort={port} />
    </StrictMode>,
  );
  return { confirmed, unmount };
}

// ---------- interacción y lectura de la pantalla ----------

const text = (selector: string, root: ParentNode = document) =>
  root.querySelector(selector)?.textContent;
const display = () => text('.res');
const message = () => text('.msg');
const toast = () => text('.toast.show');

const key = (value: string, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(document.body, { key: value, ...init });
const type = (keys: string) => [...keys].forEach((value) => key(value));
const undo = () => key('z', { ctrlKey: true });

const panel = () => within(screen.getByRole('region', { name: 'Historial' }));
const rowElements = () => [...document.querySelectorAll<HTMLElement>('.hist li:not(.empty)')];
const rows = () =>
  rowElements().map((row) => ({
    chips: [...row.querySelectorAll('.chip')].map((chip) => chip.textContent),
    time: text('.meta .num', row),
    expression: text('.e', row),
    result: text('.r', row),
  }));
const results = () => rows().map(({ result }) => result);

const clickInRow = (index: number, name: RegExp) =>
  fireEvent.click(within(rowElements()[index]).getByRole('button', { name }));
const clickInPanel = (name: string) => fireEvent.click(panel().getByRole('button', { name }));

/** Teclea una operación y espera las filas que debe haber después. */
async function calculate(keys: string, expectedRows: number) {
  type(keys);
  await waitFor(() => expect(rowElements()).toHaveLength(expectedRows));
}

const setTime = (hours: number, minutes: number) =>
  vi.setSystemTime(new Date(2026, 11, 17, hours, minutes));

function stubClipboard(writeText: (value: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
}
function recordClipboard() {
  const copied: string[] = [];
  stubClipboard(async (value) => {
    copied.push(value);
  });
  return copied;
}

beforeEach(() => {
  sessionStorage.clear();
  // Solo se fija la fecha: los temporizadores siguen siendo reales.
  vi.useFakeTimers({ toFake: ['Date'] });
  setTime(17, 26);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('registro de cálculos', () => {
  it('lista cada resultado, del más reciente al más antiguo, con tipo, hora, operación y cifra', async () => {
    renderApp(SUM, DIVISION, VAT, DISCOUNT);
    setTime(0, 5);
    await calculate('2+3=', 1);
    expect(text('.hist .cnt')).toBe('1 cálculo');

    setTime(9, 7);
    await calculate('1000000/3=', 2);
    setTime(17, 26);
    await calculate('1000000i', 3);
    setTime(23, 59);
    await calculate('850000-15%=', 4);

    expect(text('.hist .cnt')).toBe('4 cálculos');
    expect(rows()).toEqual([
      { chips: ['Descuento'], time: '23:59', expression: '850.000 − 15%', result: '$ 722.500' },
      {
        chips: ['IVA'],
        time: '17:26',
        expression: '$ 1.000.000 + IVA 19% · IVA $ 190.000',
        result: '$ 1.190.000',
      },
      { chips: ['Básica'], time: '09:07', expression: '1.000.000 ÷ 3', result: '333.333,33' },
      { chips: ['Básica'], time: '00:05', expression: '2 + 3', result: '$ 5' },
    ]);
  });

  it('no registra errores y sí el cálculo siguiente', async () => {
    renderApp(
      { ok: false, error: { code: 'DIVISION_BY_ZERO' } },
      new Error('sin conexión'),
      SUM,
    );
    type('1/0=');
    await waitFor(() => expect(display()).toBe('No se puede dividir por cero.'));
    expect(rows()).toEqual([]);

    key('Escape');
    type('2+3=');
    await waitFor(() => expect(message()).toMatch(/no está disponible/i));
    expect(rows()).toEqual([]);

    await calculate('=', 1);
    expect(results()).toEqual(['$ 5']);
  });

  it('no registra un cálculo descartado con Esc antes de terminar', async () => {
    let settle: (response: CalculationResponse) => void = () => {};
    const late = new Promise<CalculationResponse>((done) => {
      settle = done;
    });
    renderApp(late, SUM);
    type('1000000i');
    key('Escape');
    await act(async () => settle(VAT));
    expect(rows()).toEqual([]);

    await calculate('2+3=', 1);
    expect(results()).toEqual(['$ 5']);
  });

  it('deshacer no quita ni repite filas; volver a calcular agrega una', async () => {
    renderApp(SUM);
    await calculate('2+3=', 1);
    key('Escape');
    undo();
    expect(display()).toBe('5');
    expect(results()).toEqual(['$ 5']);

    undo();
    expect(text('.expr')).toBe('2 + 3');
    expect(results()).toEqual(['$ 5']);
    await calculate('=', 2);
    expect(results()).toEqual(['$ 5', '$ 5']);
  });
});

describe('persistencia en la pestaña', () => {
  it('conserva las filas al recargar, sin localStorage ni cookies', async () => {
    const { unmount } = renderApp(SUM, VAT);
    await calculate('2+3=', 1);
    await calculate('1000000i', 2);
    unmount();

    setTime(20, 0);
    renderApp(SUM);
    expect(display()).toBe('0');
    expect(rows()).toEqual([
      {
        chips: ['IVA'],
        time: '17:26',
        expression: '$ 1.000.000 + IVA 19% · IVA $ 190.000',
        result: '$ 1.190.000',
      },
      { chips: ['Básica'], time: '17:26', expression: '2 + 3', result: '$ 5' },
    ]);
    expect(Object.keys(sessionStorage)).toEqual(['kcalc.historial.v1']);
    expect(Object.keys(localStorage)).toEqual([]);
    expect(document.cookie).toBe('');
  });

  it.each<[string, () => void]>([
    ['contenido corrupto', () => sessionStorage.setItem('kcalc.historial.v1', '[{"id":')],
    [
      'almacenamiento bloqueado',
      () => {
        vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
          throw new DOMException('Acceso denegado', 'SecurityError');
        });
      },
    ],
    [
      'almacenamiento lleno',
      () =>
        vi.stubGlobal('sessionStorage', {
          getItem: () => null,
          setItem: () => {
            throw new DOMException('Sin espacio', 'QuotaExceededError');
          },
        }),
    ],
  ])('con %s la calculadora y el historial siguen funcionando', async (_case, breakStorage) => {
    breakStorage();
    renderApp(SUM);
    await calculate('2+3=', 1);
    expect(display()).toBe('5');
    expect(results()).toEqual(['$ 5']);
  });
});

describe('usar un resultado', () => {
  it('lo lleva al visor como entrada editable y permite seguir calculando', async () => {
    const { confirmed } = renderApp(VAT, SUM);
    setTime(9, 7);
    await calculate('1000000i', 1);
    setTime(17, 26);
    await calculate('2+3=', 2);

    clickInRow(1, /^Usar/);
    expect(display()).toBe('1.190.000');
    expect(text('.expr')).toBe('1.190.000');
    expect(message()).toBe('Usando $ 1.190.000 del historial de las 09:07.');
    expect(document.querySelector('.msg')?.classList.contains('ok')).toBe(true);
    expect(results()).toEqual(['$ 5', '$ 1.190.000']);

    key('Backspace');
    expect(display()).toBe('119.000');
    await calculate('*2=', 3);
    expect(confirmed.at(-1)).toEqual({ operation: 'evaluate', tokens: [119000, '*', 2] });
  });

  it('conserva los decimales que muestra la fila', async () => {
    renderApp(DIVISION);
    await calculate('1000000/3=', 1);
    key('Escape');
    clickInRow(0, /^Usar/);
    expect(display()).toBe('333.333,33');
  });

  it('se puede deshacer', async () => {
    renderApp(SUM);
    await calculate('2+3=', 1);
    type('78');
    clickInRow(0, /^Usar/);
    expect(display()).toBe('5');
    undo();
    expect(display()).toBe('78');
    expect(results()).toEqual(['$ 5']);
  });
});

describe('copiar', () => {
  it('copia de cada fila la cifra que muestra', async () => {
    const copied = recordClipboard();
    renderApp(VAT, DIVISION);
    await calculate('1000000i', 1);
    await calculate('1000000/3=', 2);

    clickInRow(1, /copiar/i);
    await waitFor(() => expect(toast()).toBe('Copiado: $ 1.190.000'));
    clickInRow(0, /copiar/i);
    await waitFor(() => expect(toast()).toBe('Copiado: 333.333,33'));
    expect(copied).toEqual(['$ 1.190.000', '333.333,33']);
  });

  it('el botón plano y Ctrl + Mayús + C copian el número sin símbolo ni miles', async () => {
    const copied = recordClipboard();
    renderApp(DIVISION);
    type('1000000/3=');
    await waitFor(() => expect(display()).toBe('333.333,33'));
    fireEvent.click(screen.getByRole('button', { name: /plano$/ }));
    await waitFor(() => expect(toast()).toBe('Copiado: 333333,33'));
    key('C', { ctrlKey: true, shiftKey: true });
    key('c', { ctrlKey: true });
    await waitFor(() => expect(toast()).toBe('Copiado: 333.333,33'));
    expect(copied).toEqual(['333333,33', '333333,33', '333.333,33']);
  });

  it('con texto seleccionado, Ctrl + C deja actuar al navegador', async () => {
    const copied = recordClipboard();
    renderApp(SUM);
    type('42');
    const selection = vi
      .spyOn(window, 'getSelection')
      .mockReturnValue({ toString: () => 'texto' } as Selection);
    // fireEvent devuelve false si la app cancela la acción nativa.
    expect(key('c', { ctrlKey: true })).toBe(true);

    selection.mockReturnValue({ toString: () => '' } as Selection);
    expect(key('c', { ctrlKey: true })).toBe(false);
    await waitFor(() => expect(toast()).toBe('Copiado: $ 42'));
    expect(copied).toEqual(['$ 42']);
  });

  it('con un error en el visor, el teclado no copia hasta corregir', async () => {
    const copied = recordClipboard();
    renderApp({ ok: false, error: { code: 'DIVISION_BY_ZERO' } });
    type('1/0=');
    await waitFor(() => expect(display()).toBe('No se puede dividir por cero.'));
    key('c', { ctrlKey: true });
    key('C', { ctrlKey: true, shiftKey: true });
    undo();
    key('c', { ctrlKey: true });
    await waitFor(() => expect(toast()).toBe('Copiado: $ 0'));
    expect(copied).toEqual(['$ 0']);
  });

  it.each<[string, () => void]>([
    ['una fila del historial', () => clickInRow(0, /copiar/i)],
    [
      'una cifra del desglose',
      () => fireEvent.click(screen.getByRole('button', { name: 'Copiar IVA 19%' })),
    ],
  ])('avisa si falla la copia de %s', async (_case, copy) => {
    stubClipboard(() => Promise.reject(new Error('denegado')));
    renderApp(VAT);
    await calculate('1000000i', 1);
    copy();
    await waitFor(() =>
      expect(message()).toBe('No se pudo copiar. Selecciona el número y usa Ctrl + C.'),
    );
    expect(toast()).toBeUndefined();
  });
});

describe('borrar el historial', () => {
  async function openConfirmation() {
    const app = renderApp(SUM, VAT);
    await calculate('2+3=', 1);
    await calculate('1000000i', 2);
    clickInPanel('Borrar');
    return app;
  }

  it('pide confirmación con el conteo y el foco en Cancelar; cancelar lo devuelve a Borrar', async () => {
    await openConfirmation();
    const confirmation = panel().getByRole('alertdialog', { name: 'Confirmar borrado' });
    expect(text('span', confirmation)).toBe(
      '¿Borrar los 2 cálculos del historial? No se puede deshacer.',
    );
    expect(document.activeElement).toBe(panel().getByRole('button', { name: 'Cancelar' }));

    clickInPanel('Cancelar');
    expect(panel().queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(panel().getByRole('button', { name: 'Borrar' }));
    expect(results()).toEqual(['$ 1.190.000', '$ 5']);
  });

  it('al confirmar vacía la lista, avisa y ni deshacer ni recargar la restauran', async () => {
    const { unmount } = await openConfirmation();
    clickInPanel('Borrar historial');
    await waitFor(() => expect(toast()).toBe('Historial borrado'));
    expect(rows()).toEqual([]);
    expect(text('.hist .empty b')).toBe('Aún no hay cálculos');
    expect(text('.hist .cnt')).toBe('');
    expect(panel().queryByRole('alertdialog')).toBeNull();
    expect(panel().queryByRole('button', { name: 'Borrar' })).toBeNull();

    undo();
    expect(message()).toBe('Se deshizo el último paso.');
    expect(rows()).toEqual([]);

    unmount();
    renderApp(SUM);
    expect(text('.hist .empty b')).toBe('Aún no hay cálculos');
  });
});
