import type {
  CalculationOutcome,
  CalculationPort,
  CalculationRequest,
} from '@test-app/contracts';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';

const KEY = 'kcalc.historial.v1';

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
  'evaluar 722500 + 1': basic('722501', '722.500 + 1'),
  'evaluar 1000000 / 3': basic('333333.33333333', '1.000.000 ÷ 3'),
  'evaluar 333333.33333333 * 3': basic('999999.99999999', '333.333,33333333 × 3'),
  'evaluar 850000 - 15 %': {
    ok: true,
    resultado: {
      tipo: 'dto',
      valor: '722500',
      expresion: '850.000 − 15%',
      desglose: { base: '850000', porcentaje: '15', descuento: '127500', total: '722500' },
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

const textOf = (selector: string, root: ParentNode = document) =>
  root.querySelector(selector)?.textContent ?? '';
const display = () => textOf('#res');
const message = () => textOf('#msg');
const toast = () => textOf('.toast.show');
const counter = () => textOf('.hist .cnt');
const showsResult = (text: string) => waitFor(() => expect(display()).toBe(text));

const rowElements = () => [...document.querySelectorAll<HTMLElement>('.hist li.it')];
const rows = () =>
  rowElements().map(row => [textOf('.chip', row), textOf('.e', row), textOf('.r', row)]);

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const useButton = (index: number) =>
  within(rowElements()[index]).getByRole('button', { name: /^Usar/ });
const undo = () => fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });

const SUM = ['Básica', '2 + 3', '$ 5'];
const DISCOUNT = ['Descuento', '850.000 − 15%', '$ 722.500'];

/** Deja dos cálculos: el descuento arriba y la suma abajo. */
async function openWithTwoCalculations() {
  const user = userEvent.setup();
  render(<App port={port} />);
  await user.keyboard('2+3=');
  await showsResult('5');
  await user.keyboard('850000-15%=');
  await waitFor(() => expect(rows()).toEqual([DISCOUNT, SUM]));
  return user;
}

beforeEach(() => {
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 16, 17, 26) });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  sessionStorage.clear();
});

describe('lista del historial', () => {
  it('pasa del estado vacío a contar uno y varios cálculos', async () => {
    const user = userEvent.setup();
    render(<App port={port} />);
    expect(textOf('.hist .empty b')).toBe('Aún no hay cálculos');
    expect(textOf('.hist .empty span')).toBe(
      'Cada resultado queda aquí para que sepas de dónde salió y puedas reutilizarlo.',
    );
    expect(counter()).toBe('');
    expect(screen.queryByRole('button', { name: 'Borrar' })).toBeNull();

    await user.keyboard('2+3=');
    await waitFor(() => expect(counter()).toBe('1 cálculo'));
    expect(document.querySelector('.hist .empty')).toBeNull();
    expect(button('Borrar').textContent).toBe('Borrar');

    await user.keyboard('1000000/3=');
    await waitFor(() => expect(counter()).toBe('2 cálculos'));
    expect(rows()).toEqual([['Básica', '1.000.000 ÷ 3', '333.333,33'], SUM]);
  });

  it('deshacer un cálculo no quita ni duplica filas', async () => {
    await openWithTwoCalculations();
    undo();
    expect(message()).toBe('Se deshizo el último paso.');
    expect(textOf('#expr')).toBe('850.000 − 15%');
    await showsResult('722.500');
    expect(rows()).toEqual([DISCOUNT, SUM]);
  });
});

describe('Usar', () => {
  it('lleva el resultado al visor como entrada de la siguiente operación', async () => {
    const user = await openWithTwoCalculations();
    await user.keyboard('{Escape}');
    expect(display()).toBe('0');

    vi.setSystemTime(new Date(2026, 11, 16, 17, 40));
    await user.click(useButton(0));
    expect(display()).toBe('722.500');
    expect(message()).toBe('Usando $ 722.500 del historial de las 17:26.');
    expect(rows()).toEqual([DISCOUNT, SUM]);

    await user.keyboard('+1=');
    await showsResult('722.501');
    expect(rows()).toEqual([['Básica', '722.500 + 1', '$ 722.501'], DISCOUNT, SUM]);
  });

  it('reemplaza la operación en curso y oculta el desglose anterior', async () => {
    const user = await openWithTwoCalculations();
    expect(screen.getByLabelText('Desglose').textContent).toContain('Monto base');
    await user.click(useButton(1));
    expect(display()).toBe('5');
    expect(screen.queryByLabelText('Desglose')).toBeNull();
  });

  it('conserva los decimales que el visor no muestra', async () => {
    const user = userEvent.setup();
    render(<App port={port} />);
    await user.keyboard('1000000/3=');
    await showsResult('333.333,33');
    await user.keyboard('{Escape}');

    await user.click(useButton(0));
    expect(display()).toBe('333.333,33');
    expect(message()).toBe('Usando 333.333,33 del historial de las 17:26.');

    await user.keyboard('*3=');
    await waitFor(() => expect(textOf('#expr')).toBe('333.333,33333333 × 3 ='));
  });

  it('deshacer vuelve a la cifra reutilizada tal como se mostraba', async () => {
    const user = userEvent.setup();
    render(<App port={port} />);
    await user.keyboard('1000000/3=');
    await showsResult('333.333,33');
    await user.click(useButton(0));
    await user.keyboard('+');
    expect(textOf('#expr')).toBe('333.333,33333333 + ');

    undo();
    expect(display()).toBe('333.333,33');
    expect(textOf('#expr')).toBe('');
  });
});

describe('Borrar', () => {
  it('pide confirmación en línea con el foco en Cancelar', async () => {
    const user = await openWithTwoCalculations();
    await user.click(button('Borrar'));

    const confirmation = screen.getByRole('alertdialog', { name: 'Confirmar borrado' });
    expect(textOf('span', confirmation)).toBe(
      '¿Borrar los 2 cálculos del historial? No se puede deshacer.',
    );
    expect(document.activeElement).toBe(button('Cancelar'));
    expect(rows()).toEqual([DISCOUNT, SUM]);
  });

  it('Cancelar conserva las filas y devuelve el foco a Borrar', async () => {
    const user = await openWithTwoCalculations();
    await user.click(button('Borrar'));
    await user.click(button('Cancelar'));

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(button('Borrar'));
    expect(rows()).toEqual([DISCOUNT, SUM]);
  });

  it('confirmar vacía la lista y el almacenamiento, y deshacer no los restaura', async () => {
    const user = await openWithTwoCalculations();
    expect(JSON.parse(sessionStorage.getItem(KEY) ?? '[]')).toHaveLength(2);

    await user.click(button('Borrar'));
    await user.click(button('Borrar historial'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(textOf('.hist .empty b')).toBe('Aún no hay cálculos');
    expect(rows()).toEqual([]);
    expect(toast()).toBe('Historial borrado');
    expect(JSON.parse(sessionStorage.getItem(KEY) ?? '[]')).toEqual([]);

    undo();
    expect(message()).toBe('Se deshizo el último paso.');
    expect(rows()).toEqual([]);

    cleanup();
    render(<App port={port} />);
    expect(textOf('.hist .empty b')).toBe('Aún no hay cálculos');
  });
});
