import { describe, expect, it } from 'vitest';
import { formatDecimal, formatPesos, formatPlain } from './format';

describe('formatDecimal', () => {
  it.each([
    ['0', '0'],
    ['1000', '1.000'],
    ['1190000', '1.190.000'],
    ['12.5', '12,5'],
    ['333333.33333333', '333.333,33'],
    ['-1234567.5', '-1.234.567,5'],
  ])('muestra %s como %s', (value, expected) => {
    expect(formatDecimal(value)).toBe(expected);
  });

  it.each([
    ['2.675', '2,68'],
    ['1.001', '1'],
    ['99999.999', '100.000'],
    ['-0.001', '0'],
  ])('redondea %s a dos decimales como %s', (value, expected) => {
    expect(formatDecimal(value)).toBe(expected);
  });

  it('admite más decimales para la línea de operación', () => {
    expect(formatDecimal('0.12345678', 8)).toBe('0,12345678');
  });

  it('conserva todas las cifras que no caben en un number', () => {
    expect(formatDecimal('123456789012345678901234567891')).toBe(
      '123.456.789.012.345.678.901.234.567.891',
    );
  });
});

describe('formatPesos', () => {
  it.each([
    ['1190000', '$ 1.190.000'],
    ['333333.49', '$ 333.333'],
    ['333333.5', '$ 333.334'],
    ['-127500', '$ -127.500'],
  ])('muestra %s como %s', (value, expected) => {
    expect(formatPesos(value)).toBe(expected);
  });
});

describe('formatPlain', () => {
  it.each([
    ['1190000', '1190000'],
    ['333333.33333333', '333333,33'],
    ['-1234.5', '-1234,5'],
  ])('muestra %s como %s', (value, expected) => {
    expect(formatPlain(value)).toBe(expected);
  });
});
