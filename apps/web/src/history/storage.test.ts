import type {
  CalculationOutcome,
  CalculationPort,
  CalculationRequest,
} from '@test-app/contracts';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { StrictMode, createElement } from 'react';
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
  'evaluar 2 + 3 + 4': basic('9', '2 + 3 + 4'),
  'evaluar 1 / 0': { ok: false, error: { codigo: 'division_por_cero' } },
  'evaluar 9 + 9': { ok: false, error: { codigo: 'falla_comunicacion' } },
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

const open = (calculationPort = port) =>
  render(createElement(App, { port: calculationPort }));

/** Una recarga desmonta la página y la abre de nuevo con el mismo sessionStorage. */
function reload() {
  cleanup();
  open();
}

const press = (keys: string) => {
  for (const key of keys) fireEvent.keyDown(document.body, { key });
};

const textOf = (selector: string, root: ParentNode = document) =>
  root.querySelector(selector)?.textContent ?? '';

const showsResult = (text: string) => waitFor(() => expect(textOf('#res')).toBe(text));

const rows = () =>
  [...document.querySelectorAll('.hist li.it')].map(row => ({
    tipo: textOf('.chip', row),
    hora: textOf('.meta .num', row),
    operacion: textOf('.e', row),
    resultado: textOf('.r', row),
  }));
const operations = () => rows().map(row => row.operacion);

beforeEach(() => {
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 16, 17, 26) });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  sessionStorage.clear();
});

describe('registro del historial', () => {
  it('pone el cálculo más reciente primero, con tipo, hora, operación y resultado', async () => {
    open();
    press('2+3=');
    await showsResult('5');
    vi.setSystemTime(new Date(2026, 11, 16, 17, 31));
    press('1000000i');
    await showsResult('1.190.000');

    expect(rows()).toEqual([
      {
        tipo: 'IVA',
        hora: '17:31',
        operacion: '$ 1.000.000 + IVA 19% · IVA $ 190.000',
        resultado: '$ 1.190.000',
      },
      { tipo: 'Básica', hora: '17:26', operacion: '2 + 3', resultado: '$ 5' },
    ]);
  });

  it.each([
    [0, 5, '00:05'],
    [9, 5, '09:05'],
    [23, 59, '23:59'],
  ])('a las %i h %i min registra %s', async (hour, minute, expected) => {
    vi.setSystemTime(new Date(2026, 11, 16, hour, minute));
    open();
    press('2+3=');
    await showsResult('5');
    expect(rows().map(row => row.hora)).toEqual([expected]);
  });

  it('no registra errores ni resultados parciales', async () => {
    open();
    press('1/0=');
    await showsResult('No se puede dividir por cero.');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    press('9+9=');
    await waitFor(() =>
      expect(textOf('#msg')).toBe('No se pudo calcular. Revisa tu conexión e inténtalo de nuevo.'),
    );
    fireEvent.keyDown(document.body, { key: 'Escape' });
    press('2+3+');
    await showsResult('5');
    press('4=');
    await showsResult('9');

    expect(operations()).toEqual(['2 + 3 + 4']);
  });

  it('en modo estricto registra cada cálculo una sola vez', async () => {
    render(createElement(StrictMode, null, createElement(App, { port })));
    press('2+3=');
    await showsResult('5');
    press('1000000i');
    await showsResult('1.190.000');
    expect(operations()).toEqual(['$ 1.000.000 + IVA 19% · IVA $ 190.000', '2 + 3']);
  });

  it('conserva los 50 más recientes, con id distintos', { timeout: 30_000 }, async () => {
    open({
      calcular: async ({ tokens }) => {
        const [first] = tokens;
        if (first?.tipo !== 'numero') throw new Error('Se esperaba un número');
        return basic(String(Number(first.valor) + 1), `${first.valor} + 1`);
      },
    });
    for (let n = 1; n <= 51; n += 1) {
      press(`${n}+1=`);
      await showsResult(String(n + 1));
    }

    expect(operations()).toHaveLength(50);
    expect(operations().at(0)).toBe('51 + 1');
    expect(operations().at(-1)).toBe('2 + 1');

    const stored: Array<{ id: unknown }> = JSON.parse(sessionStorage.getItem(KEY) ?? '[]');
    expect(stored).toHaveLength(50);
    expect(new Set(stored.map(entry => entry.id)).size).toBe(50);
  });
});

describe('persistencia en la pestaña', () => {
  it('al recargar recupera las filas completas y sigue agregando arriba', async () => {
    open();
    press('1000000i');
    await showsResult('1.190.000');

    vi.setSystemTime(new Date(2026, 11, 16, 18, 0));
    reload();
    expect(textOf('#res')).toBe('0');
    expect(rows()).toEqual([
      {
        tipo: 'IVA',
        hora: '17:26',
        operacion: '$ 1.000.000 + IVA 19% · IVA $ 190.000',
        resultado: '$ 1.190.000',
      },
    ]);

    press('2+3=');
    await showsResult('5');
    expect(operations()).toEqual(['2 + 3', '$ 1.000.000 + IVA 19% · IVA $ 190.000']);
  });

  it('guarda solo en sessionStorage, no en localStorage ni en cookies', async () => {
    open();
    press('2+3=');
    await showsResult('5');
    expect(Object.keys(sessionStorage)).toEqual([KEY]);
    expect(localStorage.length).toBe(0);
    expect(document.cookie).toBe('');
  });

  it.each(['', '{sin cerrar', 'null', '"texto"', '{}', '[null]', '[{"id":1}]'])(
    'con el contenido dañado %j abre vacío y sigue registrando',
    async content => {
      sessionStorage.setItem(KEY, content);
      open();
      expect(textOf('.hist .empty b')).toBe('Aún no hay cálculos');

      press('2+3=');
      await showsResult('5');
      expect(operations()).toEqual(['2 + 3']);
      reload();
      expect(operations()).toEqual(['2 + 3']);
    },
  );

  it('sin acceso a sessionStorage calcula y muestra el historial en pantalla', async () => {
    const deny = () => {
      throw new DOMException('Acceso denegado', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(deny);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(deny);
    open();
    press('2+3=');
    await showsResult('5');
    expect(operations()).toEqual(['2 + 3']);
  });
});
