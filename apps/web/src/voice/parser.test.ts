import { describe, expect, it } from 'vitest';
import type { CalculationRequest } from '@test-app/contracts';
import { interpretPhrase } from './parser';

describe('frases que calculan', () => {
  it.each<[string, CalculationRequest]>([
    // Las siete frases mínimas de CU-09.
    ['dos millones más IVA', { operation: 'add-vat', tokens: [2000000] }],
    ['quince por ciento de ochenta mil', { operation: 'evaluate', tokens: [15, '%', '*', 80000] }],
    ['850 mil menos 15 por ciento', { operation: 'evaluate', tokens: [850000, '-', 15, '%'] }],
    [
      '15% de descuento sobre 850.000',
      { operation: 'discount', tokens: [850000], percent: 15 },
    ],
    ['quitar IVA a 1.190.000', { operation: 'remove-vat', tokens: [1190000] }],
    ['120 horas por 45 mil', { operation: 'evaluate', tokens: [120, '*', 45000] }],
    ['un millón dividido en tres', { operation: 'evaluate', tokens: [1000000, '/', 3] }],

    // Expresiones de RN-13.
    ['mil más doscientos', { operation: 'evaluate', tokens: [1000, '+', 200] }],
    ['mil menos doscientos', { operation: 'evaluate', tokens: [1000, '-', 200] }],
    ['tres veces cuatro', { operation: 'evaluate', tokens: [3, '*', 4] }],
    ['cinco multiplicado por seis', { operation: 'evaluate', tokens: [5, '*', 6] }],
    ['diez dividido por dos', { operation: 'evaluate', tokens: [10, '/', 2] }],
    ['diez dividido entre dos', { operation: 'evaluate', tokens: [10, '/', 2] }],
    ['doscientos más diez por ciento', { operation: 'evaluate', tokens: [200, '+', 10, '%'] }],
    ['dos más tres por cuatro', { operation: 'evaluate', tokens: [2, '+', 3, '*', 4] }],
    ['mil con IVA', { operation: 'add-vat', tokens: [1000] }],
    ['agregar IVA a mil', { operation: 'add-vat', tokens: [1000] }],
    ['mil menos IVA', { operation: 'remove-vat', tokens: [1000] }],
    ['mil sin IVA', { operation: 'remove-vat', tokens: [1000] }],
    ['sacar el IVA a mil', { operation: 'remove-vat', tokens: [1000] }],
    ['cien más cincuenta más IVA', { operation: 'add-vat', tokens: [100, '+', 50] }],
    [
      '850 mil con 15 por ciento de descuento',
      { operation: 'discount', tokens: [850000], percent: 15 },
    ],

    [
      'un descuento del 15% a 850 mil',
      { operation: 'discount', tokens: [850000], percent: 15 },
    ],
    [
      '850 mil menos 15% de descuento',
      { operation: 'discount', tokens: [850000], percent: 15 },
    ],

    // Formas en que el navegador puede transcribir lo mismo.
    ['2 millones + IVA.', { operation: 'add-vat', tokens: [2000000] }],
    ['120 x 45.000', { operation: 'evaluate', tokens: [120, '*', 45000] }],
    ['2 millones más iva', { operation: 'add-vat', tokens: [2000000] }],
    ['Dos millones mas I.V.A.', { operation: 'add-vat', tokens: [2000000] }],
    ['$850.000 - 15%', { operation: 'evaluate', tokens: [850000, '-', 15, '%'] }],
    ['¿Cuánto es 1.500,5 + 2?', { operation: 'evaluate', tokens: [1500.5, '+', 2] }],
    ['quinientos pesos más IVA', { operation: 'add-vat', tokens: [500] }],
  ])('«%s»', (phrase, request) => {
    expect(interpretPhrase(phrase)).toEqual({ kind: 'operation', request });
  });
});

describe('frases que son solo un número', () => {
  it.each([
    ['ochenta mil', 80000],
    ['cero', 0],
    ['treinta y cinco', 35],
    ['mil', 1000],
    ['mil quinientos', 1500],
    ['veintiún mil', 21000],
    ['ciento veinte mil', 120000],
    ['dos millones quinientos mil', 2500000],
    ['un millón doscientos treinta y cuatro mil quinientos sesenta y siete', 1234567],
    ['dos mil millones', 2000000000],
    ['2 millones 300 mil', 2300000],
    ['2,5 millones', 2500000],
    ['1,1 millones', 1100000],
    ['un millón de pesos', 1000000],
    ['1.190.000', 1190000],
    ['1.500,5', 1500.5],
  ])('«%s» vale %d y no pide calcular', (phrase, value) => {
    expect(interpretPhrase(phrase)).toEqual({ kind: 'number', value });
  });
});

describe('frases no reconocidas', () => {
  it.each(['hola', '', 'más cinco', 'más IVA', 'quitar IVA', 'por ciento de descuento'])(
    '«%s» no produce una operación',
    (phrase) => {
      expect(interpretPhrase(phrase)).toEqual({ kind: 'unrecognized' });
    },
  );

  // Interpretarlas a medias daría una cifra equivocada.
  it.each([
    'dos tres',
    'cien horas 45 mil',
    'dos más',
    'dos millones y medio',
    'cincuenta lucas más IVA',
    'IVA de mil',
    'mil más IVA más cien',
    'mil más IVA menos IVA',
    '15% de descuento',
  ])('«%s» no se interpreta a medias', (phrase) => {
    expect(interpretPhrase(phrase)).toEqual({ kind: 'unrecognized' });
  });
});
