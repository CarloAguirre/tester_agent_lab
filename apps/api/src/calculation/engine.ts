import {
  IVA_PORCENTAJE,
  MAX_DIGITOS,
  SIMBOLOS_OPERADOR,
  createCalculationError,
  type CalculationError,
  type CalculationErrorCode,
  type CalculationOperator,
  type CalculationRequest,
  type CalculationResponse,
  type CalculationToken,
  type DecimalString,
} from '@test-app/contracts';
import {
  ZERO,
  add,
  divide,
  formatScaled,
  integerDigits,
  isZero,
  multiply,
  parseDecimal,
  roundScaled,
  subtract,
  type Decimal,
} from './decimal.js';

/** Un resultado tiene hasta 8 decimales dentro de MAX_DIGITOS (contrato). */
const MAX_DECIMALES = 8;
const CENTESIMO: Decimal = { num: 1n, den: 100n };
/** RN-02 y RN-03: 1 + 19/100. */
const FACTOR_IVA: Decimal = { num: 100n + BigInt(IVA_PORCENTAJE), den: 100n };

type Failure = { error: CalculationError };
/** El valor normalizado es el que se muestra y sobre el que se aplican IVA y descuento. */
type Evaluation = { valor: Decimal; texto: DecimalString } | Failure;
type Tokens = readonly CalculationToken[];

/** Calcula una solicitud ya validada por parseCalculationRequest. Pura y sin estado. */
export function calculate(request: CalculationRequest): CalculationResponse {
  switch (request.operacion) {
    case 'evaluar':
      // CU-04 A2: base − p% da el mismo resultado y desglose que el botón Descuento.
      return isDiscount(request.tokens)
        ? discount([request.tokens[0]], request.tokens[2])
        : basic(request.tokens);
    case 'previsualizar':
      return basic(withoutTrailingOperator(request.tokens));
    case 'agregar_iva':
      return iva(request.tokens, 'agregar');
    case 'quitar_iva':
      return iva(request.tokens, 'quitar');
    case 'descuento':
      return discount(request.tokens, request.porcentaje);
  }
}

function basic(tokens: Tokens): CalculationResponse {
  const evaluation = evaluate(tokens);
  if ('error' in evaluation) return evaluation;
  return { resultado: evaluation.texto, tipo: 'basica', desglose: null };
}

/** RN-02, RN-03 y RN-04: neto y total se redondean desde el valor exacto; el IVA es la diferencia. */
function iva(tokens: Tokens, operacion: 'agregar' | 'quitar'): CalculationResponse {
  const monto = evaluate(tokens);
  if ('error' in monto) return monto;
  if (isZero(monto.valor)) return fail('MONTO_CERO');

  const agrega = operacion === 'agregar';
  const neto = roundScaled(agrega ? monto.valor : divide(monto.valor, FACTOR_IVA), 0);
  const total = roundScaled(agrega ? multiply(monto.valor, FACTOR_IVA) : monto.valor, 0);
  const desglose = { operacion, neto: String(neto), iva: String(total - neto), total: String(total) };
  if (!fitsDigits(desglose.neto, desglose.iva, desglose.total)) return fail('RESULTADO_FUERA_DE_LIMITE');
  return { resultado: agrega ? desglose.total : desglose.neto, tipo: 'iva', desglose };
}

/** RN-07 y RN-04: total = base − base·p/100; base y total se redondean, el descuento es la diferencia. */
function discount(tokens: Tokens, porcentaje: DecimalString): CalculationResponse {
  const monto = evaluate(tokens);
  if ('error' in monto) return monto;

  const rebaja = multiply(monto.valor, multiply(parseDecimal(porcentaje), CENTESIMO));
  const base = roundScaled(monto.valor, 0);
  const total = roundScaled(subtract(monto.valor, rebaja), 0);
  const desglose = { porcentaje, base: String(base), descuento: String(base - total), total: String(total) };
  if (!fitsDigits(desglose.base, desglose.descuento, desglose.total)) return fail('RESULTADO_FUERA_DE_LIMITE');
  return { resultado: desglose.total, tipo: 'dto', desglose };
}

function evaluate(tokens: Tokens): Evaluation {
  const exact = evaluateExact(tokens);
  if (exact === null) return fail('DIVISION_POR_CERO');
  const texto = resultText(exact);
  return texto === null ? fail('RESULTADO_FUERA_DE_LIMITE') : { valor: parseDecimal(texto), texto };
}

/**
 * RN-05 y RN-06 en una pasada: `sum` acumula los términos cerrados y `term` es el producto en
 * curso. Devuelve null al dividir por cero (RN-08).
 */
function evaluateExact(tokens: Tokens): Decimal | null {
  let sum = ZERO;
  let term = ZERO;
  let sign: '+' | '-' = '+';
  let operator: CalculationOperator = '+';

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (isOperator(token)) {
      if (token === '+' || token === '-') {
        sum = close(sum, term, sign);
        term = ZERO;
        sign = token;
      }
      operator = token;
      continue;
    }

    let operand = parseDecimal(token);
    if (tokens[i + 1] === '%') {
      operand = multiply(operand, CENTESIMO);
      // Tras + o −, b% se aplica sobre todo lo acumulado. Solo, o como factor de × o ÷, vale b/100.
      const afterAdditive = i > 0 && (operator === '+' || operator === '-');
      const startsProduct = tokens[i + 2] === '*' || tokens[i + 2] === '/';
      if (afterAdditive && !startsProduct) operand = multiply(sum, operand);
      i++;
    }

    if (operator === '*') {
      term = multiply(term, operand);
    } else if (operator === '/') {
      if (isZero(operand)) return null;
      term = divide(term, operand);
    } else {
      term = operand;
    }
  }
  return close(sum, term, sign);
}

function close(sum: Decimal, term: Decimal, sign: '+' | '-'): Decimal {
  return sign === '+' ? add(sum, term) : subtract(sum, term);
}

/** Hasta 8 decimales dentro de MAX_DIGITOS; null si la parte entera no cabe, también tras redondear. */
function resultText(value: Decimal): DecimalString | null {
  const scale = Math.min(MAX_DECIMALES, MAX_DIGITOS - integerDigits(value));
  if (scale < 0) return null;
  const text = formatScaled(roundScaled(value, scale), scale);
  return fitsDigits(text) ? text : null;
}

/** RN-09 aplicado a cada cifra de la respuesta: no cuentan el signo ni el punto. */
function fitsDigits(...figures: DecimalString[]): boolean {
  return figures.every(figure => figure.replace(/[-.]/g, '').length <= MAX_DIGITOS);
}

/** RN-07: solo base − p% exacto es un descuento. */
function isDiscount(tokens: Tokens): boolean {
  return tokens.length === 4 && tokens[1] === '-' && tokens[3] === '%';
}

/** Como la maqueta, la vista previa evalúa la operación sin su operador final. */
function withoutTrailingOperator(tokens: Tokens): Tokens {
  return isOperator(tokens[tokens.length - 1]) ? tokens.slice(0, -1) : tokens;
}

function isOperator(token: CalculationToken): token is CalculationOperator {
  return Object.hasOwn(SIMBOLOS_OPERADOR, token);
}

function fail(codigo: CalculationErrorCode): Failure {
  return { error: createCalculationError(codigo) };
}
