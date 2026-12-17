import { createElement } from 'react';
import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { CalculationResult } from '@test-app/contracts';
import App from '../App';
import { addEntry, createEntry, loadHistory, saveHistory, type HistoryEntry } from './history';

const KEY = 'kcalc.historial.v1';
const AT = new Date(2026, 11, 17, 17, 26);

const basic = (value: number): CalculationResult => ({
  kind: 'basica',
  expression: `${value} + 0`,
  value,
});
const VAT: CalculationResult = {
  kind: 'iva',
  expression: '$ 1.000.000 + IVA 19%',
  value: 1190000,
  breakdown: { direction: 'add', net: 1000000, vat: 190000, total: 1190000 },
};
const DISCOUNT: CalculationResult = {
  kind: 'dto',
  expression: '850.000 − 15%',
  value: 722500,
  breakdown: { base: 850000, percent: 15, discount: 127500, total: 722500 },
};

const values = (entries: HistoryEntry[]) => entries.map(({ result }) => result.value);

beforeEach(() => sessionStorage.clear());

describe('registro de un cálculo (RN-12)', () => {
  it.each([
    [0, 5, '00:05'],
    [9, 7, '09:07'],
    [23, 59, '23:59'],
  ])('a las %d horas y %d minutos guarda la hora %s', (hours, minutes, expected) => {
    expect(createEntry(VAT, new Date(2026, 11, 17, hours, minutes)).time).toBe(expected);
  });

  it('identifica por separado dos cálculos iguales del mismo instante', () => {
    const ids = [createEntry(VAT, AT), createEntry(VAT, AT)].map(({ id }) => id);
    expect(new Set(ids).size).toBe(2);
  });

  it('deja el más reciente primero y al agregar el 51 descarta el más antiguo', () => {
    let entries: HistoryEntry[] = [];
    for (let value = 1; value <= 50; value += 1) {
      entries = addEntry(entries, createEntry(basic(value), AT));
    }
    expect(entries).toHaveLength(50);
    expect(values(entries).at(-1)).toBe(1);

    entries = addEntry(entries, createEntry(basic(51), AT));
    expect(entries).toHaveLength(50);
    expect(values(entries).slice(0, 2)).toEqual([51, 50]);
    expect(values(entries).at(-1)).toBe(2);
  });
});

describe('almacenamiento de la sesión (RN-11)', () => {
  it('recupera los tres tipos con hora, operación, desglose y origen de voz, en orden', () => {
    saveHistory([
      createEntry(VAT, AT, 'un millón más IVA'),
      createEntry(DISCOUNT, AT),
      createEntry(basic(5), AT),
    ]);

    expect(sessionStorage.getItem(KEY)).not.toBeNull();
    expect(loadHistory()).toEqual([
      {
        id: expect.any(String),
        time: '17:26',
        voice: 'un millón más IVA',
        result: {
          kind: 'iva',
          expression: '$ 1.000.000 + IVA 19%',
          value: 1190000,
          breakdown: { direction: 'add', net: 1000000, vat: 190000, total: 1190000 },
        },
      },
      {
        id: expect.any(String),
        time: '17:26',
        voice: null,
        result: {
          kind: 'dto',
          expression: '850.000 − 15%',
          value: 722500,
          breakdown: { base: 850000, percent: 15, discount: 127500, total: 722500 },
        },
      },
      {
        id: expect.any(String),
        time: '17:26',
        voice: null,
        result: { kind: 'basica', expression: '5 + 0', value: 5 },
      },
    ]);
  });

  it('muestra el chip Voz solo en los cálculos dictados', () => {
    saveHistory([createEntry(VAT, AT, 'un millón más IVA'), createEntry(DISCOUNT, AT)]);
    render(createElement(App));
    const chips = [...document.querySelectorAll('.hist li')].map((row) =>
      [...row.querySelectorAll('.chip')].map((chip) => chip.textContent),
    );
    expect(chips).toEqual([['IVA', 'Voz'], ['Descuento']]);
  });

  it.each([
    ['un JSON ilegible', '[{"id":'],
    ['un objeto', '{"0":{}}'],
    ['null', 'null'],
    ['un texto', '"historial"'],
  ])('con %s empieza con el historial vacío', (_case, stored) => {
    sessionStorage.setItem(KEY, stored);
    expect(loadHistory()).toEqual([]);
  });

  it.each<[string, (valid: HistoryEntry) => unknown]>([
    ['null', () => null],
    ['un texto', () => 'cálculo'],
    ['sin id', ({ id: _id, ...rest }) => rest],
    ['con hora imposible', (valid) => ({ ...valid, time: '25:00' })],
    ['con voz que no es texto', (valid) => ({ ...valid, voice: 1 })],
    ['sin resultado', ({ result: _result, ...rest }) => rest],
    ['de tipo desconocido', (valid) => ({ ...valid, result: { ...VAT, kind: 'uf' } })],
    ['con valor no numérico', (valid) => ({ ...valid, result: { ...VAT, value: '1190000' } })],
    ['con operación no textual', (valid) => ({ ...valid, result: { ...VAT, expression: {} } })],
    ['de IVA sin desglose', (valid) => ({ ...valid, result: { ...VAT, breakdown: undefined } })],
    [
      'de IVA con una cifra nula',
      (valid) => ({
        ...valid,
        result: { ...VAT, breakdown: { direction: 'add', net: 1000000, vat: null, total: 1190000 } },
      }),
    ],
    [
      'de descuento con desglose de IVA',
      (valid) => ({
        ...valid,
        result: {
          ...DISCOUNT,
          breakdown: { direction: 'add', net: 1000000, vat: 190000, total: 1190000 },
        },
      }),
    ],
  ])('descarta una entrada %s y conserva las válidas', (_case, damage) => {
    const damaged = damage(createEntry(VAT, AT));
    sessionStorage.setItem(
      KEY,
      JSON.stringify([createEntry(basic(7), AT), damaged, createEntry(DISCOUNT, AT)]),
    );
    expect(values(loadHistory())).toEqual([7, 722500]);
  });

  it('recorta a los 50 primeros un almacenamiento con más entradas', () => {
    const stored = Array.from({ length: 51 }, (_, index) => createEntry(basic(index + 1), AT));
    sessionStorage.setItem(KEY, JSON.stringify(stored));
    const loaded = values(loadHistory());
    expect(loaded).toHaveLength(50);
    expect([loaded[0], loaded.at(-1)]).toEqual([1, 50]);
  });
});
