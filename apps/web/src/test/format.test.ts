import { describe, expect, it } from 'vitest';
import { formatExpression, formatNumber, formatPesos, formatPlain } from '../calculator/format';

/*
 * Presentación chilena (RN-10) de los números del contrato, que viajan con punto decimal.
 * Los casos evitan montos de 4 dígitos: si se agrupan o no depende de los datos de idioma del
 * entorno, y la comparación visual en Chromium es la que decide ese detalle.
 */

describe('formatNumber: cifra del visor', () => {
  it('agrupa miles con punto y usa coma decimal', () => {
    expect(formatNumber('0')).toBe('0');
    expect(formatNumber('1190000')).toBe('1.190.000');
    expect(formatNumber('0.5')).toBe('0,5');
    expect(formatNumber('12345678.9')).toBe('12.345.678,9');
  });

  it('muestra hasta 2 decimales, redondeados', () => {
    expect(formatNumber('333333.33333333')).toBe('333.333,33');
    expect(formatNumber('0.66666667')).toBe('0,67');
    expect(formatNumber('99999.999')).toBe('100.000');
  });
});

describe('formatPesos: monto en pesos', () => {
  it('antepone "$ " con espacio y separa miles', () => {
    expect(formatPesos('0')).toBe('$ 0');
    expect(formatPesos('127500')).toBe('$ 127.500');
    expect(formatPesos('1190000')).toBe('$ 1.190.000');
  });

  it('redondea al peso, con 0,5 hacia arriba', () => {
    expect(formatPesos('850000.5')).toBe('$ 850.001');
    expect(formatPesos('722500.4')).toBe('$ 722.500');
  });
});

describe('formatPlain: número plano', () => {
  it('no lleva símbolo ni separador de miles y usa coma con hasta 2 decimales', () => {
    expect(formatPlain('1190000')).toBe('1190000');
    expect(formatPlain('0.5')).toBe('0,5');
    expect(formatPlain('333333.33333333')).toBe('333333,33');
    expect(formatPlain('12.666')).toBe('12,67');
  });
});

describe('formatExpression: línea de la operación', () => {
  it('muestra los operadores con sus símbolos y el % pegado al número', () => {
    expect(formatExpression(['2', '+', '3', '*', '4'])).toBe('2 + 3 × 4');
    expect(formatExpression(['1000000', '/', '3'])).toBe('1.000.000 ÷ 3');
    expect(formatExpression(['850000', '-', '15', '%'])).toBe('850.000 − 15%');
    expect(formatExpression(['15', '%', '*', '80000'])).toBe('15% × 80.000');
  });

  it('muestra cada número con hasta 8 decimales', () => {
    expect(formatExpression(['12.5', '+', '10', '%'])).toBe('12,5 + 10%');
    expect(formatExpression(['0.123456789', '*', '2'])).toBe('0,12345679 × 2');
  });
});
