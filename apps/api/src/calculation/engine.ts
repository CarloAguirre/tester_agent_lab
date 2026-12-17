import {
  IVA_PERCENT,
  MAX_DIGITS_PER_NUMBER,
  type CalculationErrorCode,
  type CalculationOperator,
  type CalculationRequest,
  type CalculationResponse,
  type CalculationToken,
} from '@test-app/contracts';
import {
  ZERO,
  add,
  divide,
  fromNumber,
  multiply,
  negate,
  roundHalfUp,
  toNumber,
  toSafeInteger,
  type Decimal,
} from './decimal.js';

interface Operand {
  value: Decimal;
  isPercent: boolean;
}

interface Expression {
  first: Operand;
  rest: { operator: CalculationOperator; operand: Operand }[];
}

const HUNDREDTH: Decimal = { num: 1n, den: 100n };
const ADD_IVA: Decimal = { num: BigInt(100 + IVA_PERCENT), den: 100n };
const REMOVE_IVA: Decimal = { num: 100n, den: BigInt(100 + IVA_PERCENT) };

function failure(code: CalculationErrorCode): CalculationResponse {
  return { ok: false, error: { code } };
}

function parseExpression(tokens: CalculationToken[]): Expression | CalculationErrorCode {
  let position = 0;

  const readOperand = (): Operand | CalculationErrorCode => {
    const token = tokens[position++];
    if (typeof token !== 'number') return 'entrada_invalida';
    const value = fromNumber(token, MAX_DIGITS_PER_NUMBER);
    if (!value) return 'limite_excedido';
    const isPercent = tokens[position] === '%';
    if (isPercent) position++;
    return { value, isPercent };
  };

  const first = readOperand();
  if (typeof first === 'string') return first;

  const rest: Expression['rest'] = [];
  while (position < tokens.length) {
    const operator = tokens[position++];
    if (typeof operator === 'number' || operator === '%') return 'entrada_invalida';
    const operand = readOperand();
    if (typeof operand === 'string') return operand;
    rest.push({ operator, operand });
  }
  return { first, rest };
}

/** Devuelve null al dividir por cero. */
function evaluate({ first, rest }: Expression): Decimal | null {
  const asFactor = ({ value, isPercent }: Operand) =>
    isPercent ? multiply(value, HUNDREDTH) : value;

  let sum = ZERO;
  let term = asFactor(first);
  for (const { operator, operand } of rest) {
    const factor = asFactor(operand);
    switch (operator) {
      case '+':
      case '-': {
        sum = add(sum, term);
        const addend = operand.isPercent ? multiply(sum, factor) : factor;
        term = operator === '-' ? negate(addend) : addend;
        break;
      }
      case '*':
        term = multiply(term, factor);
        break;
      case '/': {
        const quotient = divide(term, factor);
        if (!quotient) return null;
        term = quotient;
        break;
      }
    }
  }
  return add(sum, term);
}

function basicResult(value: Decimal): CalculationResponse {
  const resultado = toNumber(value);
  if (resultado === null) return failure('limite_excedido');
  return { ok: true, result: { tipo: 'basica', resultado, desglose: null } };
}

function discountResult(
  baseValue: Decimal,
  porcentaje: number,
  totalValue: Decimal,
): CalculationResponse {
  const roundedBase = roundHalfUp(baseValue);
  const roundedTotal = roundHalfUp(totalValue);
  const base = toSafeInteger(roundedBase);
  const total = toSafeInteger(roundedTotal);
  const descuento = toSafeInteger(roundedBase - roundedTotal);
  if (base === null || total === null || descuento === null) return failure('limite_excedido');
  return {
    ok: true,
    result: { tipo: 'dto', resultado: total, desglose: { base, porcentaje, descuento, total } },
  };
}

function ivaResult(amount: Decimal, operacion: 'agregar_iva' | 'quitar_iva'): CalculationResponse {
  if (amount.num === 0n) return failure('monto_cero');
  const adds = operacion === 'agregar_iva';
  const roundedNeto = roundHalfUp(adds ? amount : multiply(amount, REMOVE_IVA));
  const roundedTotal = roundHalfUp(adds ? multiply(amount, ADD_IVA) : amount);
  const neto = toSafeInteger(roundedNeto);
  const total = toSafeInteger(roundedTotal);
  const iva = toSafeInteger(roundedTotal - roundedNeto);
  if (neto === null || total === null || iva === null) return failure('limite_excedido');
  return {
    ok: true,
    result: { tipo: 'iva', resultado: adds ? total : neto, desglose: { neto, iva, total } },
  };
}

export function calculate({ operacion, tokens }: CalculationRequest): CalculationResponse {
  const expression = parseExpression(tokens);
  if (typeof expression === 'string') return failure(expression);
  const value = evaluate(expression);
  if (!value) return failure('division_por_cero');
  if (operacion !== 'evaluar') return ivaResult(value, operacion);

  const [, operator, percentage, suffix] = tokens;
  const isDiscount =
    tokens.length === 4 && operator === '-' && typeof percentage === 'number' && suffix === '%';
  return isDiscount
    ? discountResult(expression.first.value, percentage, value)
    : basicResult(value);
}
