import type {
  CalculationCommand,
  CalculationRequest,
  CalculationToken,
} from '@test-app/contracts';
import { describe, expect, it } from 'vitest';
import { parsePhrase } from './parsePhrase';

function toToken(text: string): CalculationToken {
  switch (text) {
    case '%':
      return { tipo: 'porcentaje' };
    case '+':
    case '-':
    case '*':
    case '/':
      return { tipo: 'operador', operador: text };
    default:
      return { tipo: 'numero', origen: 'ingresado', valor: text };
  }
}

/** Escribe la petición esperada como "850000 - 15 %". */
const calculation = (comando: CalculationCommand, operation: string) => {
  const peticion: CalculationRequest = { comando, tokens: operation.split(' ').map(toToken) };
  return { tipo: 'calculo', peticion };
};

describe('frases mínimas de CU-09', () => {
  it.each<[string, CalculationCommand, string]>([
    ['dos millones más IVA', 'agregar_iva', '2000000'],
    ['quince por ciento de ochenta mil', 'evaluar', '15 % * 80000'],
    ['850 mil menos 15 por ciento', 'evaluar', '850000 - 15 %'],
    ['15% de descuento sobre 850.000', 'evaluar', '850000 - 15 %'],
    ['quitar IVA a 1.190.000', 'quitar_iva', '1190000'],
    ['120 horas por 45 mil', 'evaluar', '120 * 45000'],
    ['un millón dividido en tres', 'evaluar', '1000000 / 3'],
  ])('«%s» → %s %s', (phrase, comando, operation) => {
    expect(parsePhrase(phrase)).toEqual(calculation(comando, operation));
  });
});

describe('una frase con solo un número queda como entrada', () => {
  it.each([
    ['quince', '15'],
    ['veintidós mil', '22000'],
    ['treinta y cinco mil', '35000'],
    ['ochenta mil', '80000'],
    ['ochenta mil pesos', '80000'],
    ['cien mil', '100000'],
    ['mil quinientos', '1500'],
    ['ciento veinte mil trescientos cuarenta y cinco', '120345'],
    ['un millón doscientos mil', '1200000'],
    [
      'novecientos noventa y nueve millones novecientos noventa y nueve mil novecientos noventa y nueve',
      '999999999',
    ],
    ['dos mil millones', '2000000000'],
    ['1.190.000', '1190000'],
    ['$ 850.000', '850000'],
    ['850 mil', '850000'],
    ['2,5', '2.5'],
    ['1,5 millones', '1500000'],
  ])('«%s» → %s', (phrase, valor) => {
    expect(parsePhrase(phrase)).toEqual({ tipo: 'entrada', valor });
  });
});

describe('expresiones de RN-13', () => {
  it.each<[string, string]>([
    ['cinco más tres', '5 + 3'],
    ['cinco menos tres', '5 - 3'],
    ['cinco por tres', '5 * 3'],
    ['cinco veces tres', '5 * 3'],
    ['cinco multiplicado por tres', '5 * 3'],
    ['cien dividido por cuatro', '100 / 4'],
    ['cien dividido en cuatro', '100 / 4'],
    ['cien dividido entre cuatro', '100 / 4'],
    ['dos más tres por cuatro', '2 + 3 * 4'],
    ['doscientos más diez por ciento', '200 + 10 %'],
    ['15% por 80.000', '15 % * 80000'],
    ['quince por ciento de descuento sobre 850.000', '850000 - 15 %'],
    ['850.000 con 15% de descuento', '850000 - 15 %'],
  ])('«%s» evalúa %s', (phrase, operation) => {
    expect(parsePhrase(phrase)).toEqual(calculation('evaluar', operation));
  });

  it.each<[string, CalculationCommand, string]>([
    ['1.000.000 con IVA', 'agregar_iva', '1000000'],
    ['agregar IVA a un millón', 'agregar_iva', '1000000'],
    ['800.000 más 200.000 más IVA', 'agregar_iva', '800000 + 200000'],
    ['1.190.000 menos IVA', 'quitar_iva', '1190000'],
    ['1.190.000 sin IVA', 'quitar_iva', '1190000'],
    ['sacar IVA a 1.190.000', 'quitar_iva', '1190000'],
    ['quitar el IVA a 1.190.000', 'quitar_iva', '1190000'],
  ])('«%s» → %s %s', (phrase, comando, operation) => {
    expect(parsePhrase(phrase)).toEqual(calculation(comando, operation));
  });

  it('no depende de mayúsculas, tildes ni espacios sobrantes', () => {
    expect(parsePhrase('  DOS  MILLONES MAS iva ')).toEqual(calculation('agregar_iva', '2000000'));
  });
});

describe('frases no reconocidas', () => {
  it.each(['', 'hola', 'más cinco', 'por ciento', 'más IVA', 'quitar IVA'])('«%s»', phrase => {
    expect(parsePhrase(phrase)).toEqual({ tipo: 'no_reconocida' });
  });

  it.each([
    'cinco más',
    'cinco tres',
    'dos mil y tres mil',
    'el IVA de un millón',
    '800.000 más IVA más 200.000',
    'descuento sobre 850.000',
  ])('«%s» es ambigua o está incompleta', phrase => {
    expect(parsePhrase(phrase)).toEqual({ tipo: 'no_reconocida' });
  });
});
