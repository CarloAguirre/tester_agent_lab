import {
  MAX_RESULT_DIGITS,
  OPERATOR_SYMBOLS,
  type CalculationRequest,
  type CalculationResponse,
  type CalculationResult,
  type CalculationServiceError,
  type CalculationToken,
  type DecimalText,
  type Operator,
  type VatBreakdown,
} from '@test-app/contracts';
import {
  ZERO,
  add,
  divide,
  multiply,
  negate,
  parseDecimal,
  roundHalfUp,
  toDecimalText,
  type Fraction,
} from './decimal.js';

const HUNDREDTH: Fraction = { num: 1n, den: 100n };
/** RN-02 y RN-03: total = neto × 1,19 y neto = total ÷ 1,19. */
const NET_TO_TOTAL: Fraction = { num: 119n, den: 100n };
const TOTAL_TO_NET: Fraction = { num: 100n, den: 119n };

/** Calcula una petición ya validada por `parseCalculationRequest`. */
export function calculate({ comando, tokens }: CalculationRequest): CalculationResponse {
  const value = evaluate(tokens);
  if (!value) return fail({ codigo: 'division_por_cero' });
  switch (comando) {
    case 'agregar_iva':
      return vatResult(value, 'agregar');
    case 'quitar_iva':
      return vatResult(value, 'quitar');
    case 'evaluar': {
      const discount = matchDiscount(tokens);
      return discount
        ? discountResult(discount, value, formatTokens(tokens))
        : basicResult(value, formatTokens(tokens));
    }
  }
}

/** RN-05 y RN-06. Devuelve `undefined` al dividir por cero. */
function evaluate(tokens: readonly CalculationToken[]): Fraction | undefined {
  let sum = ZERO;
  let term = ZERO;
  let operator: Operator = '+';
  for (const [index, token] of tokens.entries()) {
    if (token.tipo === 'operador') operator = token.operador;
    if (token.tipo !== 'numero') continue;

    const isPercent = tokens[index + 1]?.tipo === 'porcentaje';
    const number = parseDecimal(token.valor);
    const operand = isPercent ? multiply(number, HUNDREDTH) : number;
    switch (operator) {
      case '+':
      case '-': {
        sum = add(sum, term);
        const appliesToSum = isPercent && index > 0 && !isFactorOperator(tokens[index + 2]);
        const addend = appliesToSum ? multiply(sum, operand) : operand;
        term = operator === '-' ? negate(addend) : addend;
        break;
      }
      case '*':
        term = multiply(term, operand);
        break;
      case '/': {
        const quotient = divide(term, operand);
        if (!quotient) return undefined;
        term = quotient;
        break;
      }
    }
  }
  return add(sum, term);
}

/** Un `b%` seguido de × o ÷ es primer factor y vale b/100, también después de + o −. */
function isFactorOperator(token: CalculationToken | undefined): boolean {
  return token?.tipo === 'operador' && (token.operador === '*' || token.operador === '/');
}

type Discount = { base: DecimalText; porcentaje: DecimalText };

/** RN-07: solo `base − p %` exacto es un descuento. */
function matchDiscount(tokens: readonly CalculationToken[]): Discount | undefined {
  if (tokens.length !== 4) return undefined;
  const [base, operator, rate, suffix] = tokens;
  return base.tipo === 'numero' &&
    operator.tipo === 'operador' &&
    operator.operador === '-' &&
    rate.tipo === 'numero' &&
    suffix.tipo === 'porcentaje'
    ? { base: base.valor, porcentaje: rate.valor }
    : undefined;
}

function basicResult(value: Fraction, expresion: string): CalculationResponse {
  const valor = toDecimalText(value);
  return succeed({ tipo: 'basica', valor, expresion }, [valor]);
}

function discountResult(
  { base: baseText, porcentaje }: Discount,
  value: Fraction,
  expresion: string,
): CalculationResponse {
  const roundedBase = roundHalfUp(parseDecimal(baseText));
  const roundedTotal = roundHalfUp(value);
  const base = String(roundedBase);
  const descuento = String(roundedBase - roundedTotal);
  const total = String(roundedTotal);
  return succeed(
    { tipo: 'dto', valor: total, expresion, desglose: { base, porcentaje, descuento, total } },
    [base, descuento, total],
  );
}

function vatResult(amount: Fraction, operacion: VatBreakdown['operacion']): CalculationResponse {
  if (amount.num === 0n) return fail({ codigo: 'monto_cero' });
  const adds = operacion === 'agregar';
  const roundedAmount = roundHalfUp(amount);
  const roundedNet = adds ? roundedAmount : roundHalfUp(multiply(amount, TOTAL_TO_NET));
  const roundedTotal = adds ? roundHalfUp(multiply(amount, NET_TO_TOTAL)) : roundedAmount;
  const neto = String(roundedNet);
  const iva = String(roundedTotal - roundedNet);
  const total = String(roundedTotal);
  return succeed(
    {
      tipo: 'iva',
      valor: adds ? total : neto,
      expresion: `$ ${formatChilean(String(roundedAmount))} ${adds ? '+' : '−'} IVA 19%`,
      desglose: { operacion, neto, iva, total },
    },
    [neto, iva, total],
  );
}

/** El límite vale para toda cifra calculada de la respuesta, incluido el desglose. */
function succeed(resultado: CalculationResult, figures: readonly DecimalText[]): CalculationResponse {
  return figures.some(figure => figure.replace(/[-.]/g, '').length > MAX_RESULT_DIGITS)
    ? fail({ codigo: 'limite_excedido', limite: 'digitos_resultado' })
    : { ok: true, resultado };
}

function fail(error: CalculationServiceError): CalculationResponse {
  return { ok: false, error };
}

function formatTokens(tokens: readonly CalculationToken[]): string {
  return tokens
    .map(token => {
      switch (token.tipo) {
        case 'numero':
          return formatChilean(toDecimalText(parseDecimal(token.valor)));
        case 'operador':
          return ` ${OPERATOR_SYMBOLS[token.operador]} `;
        case 'porcentaje':
          return '%';
      }
    })
    .join('');
}

// Sobre el texto: convertir a `number` para Intl.NumberFormat perdería precisión.
function formatChilean(value: DecimalText): string {
  const [integer, decimals] = value.split('.');
  const grouped = integer.replace(/\B(?=(?:\d{3})+$)/g, '.');
  return decimals === undefined ? grouped : `${grouped},${decimals}`;
}
