import { describe, expect, it } from 'vitest';
import { formatCLP, formatNumber, formatPlain } from './format';

describe('formatNumber', () => {
  it.each([
    [0, '0'],
    [1190000, '1.190.000'],
    [87.5, '87,5'],
    [333333.33333333, '333.333,33'],
    [0.1 + 0.2, '0,3'],
  ])('muestra %d como %s', (value, expected) => {
    expect(formatNumber(value)).toBe(expected);
  });

  it('admite más decimales para la línea de operación', () => {
    expect(formatNumber(12345.678, 8)).toBe('12.345,678');
  });
});

describe('formatCLP', () => {
  it.each([
    [0, '$ 0'],
    [850000, '$ 850.000'],
    [722500.5, '$ 722.501'],
    [722500.49, '$ 722.500'],
  ])('muestra %d como %s, con espacio normal y en pesos enteros', (value, expected) => {
    expect(formatCLP(value)).toBe(expected);
  });
});

describe('formatPlain (RN-10)', () => {
  it.each([
    [1190000, '1190000'],
    [333333.33333333, '333333,33'],
    [-12345.5, '-12345,5'],
  ])('muestra %d como %s, sin símbolo ni miles', (value, expected) => {
    expect(formatPlain(value)).toBe(expected);
  });
});
