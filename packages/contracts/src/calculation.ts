// Contratos de cálculo entre web y API. Reglas y discrepancias: calculation-decisions.md

/**
 * Decimal canónico en texto: punto decimal, sin separador de miles, exponente,
 * signo "+", "-0" ni ceros sobrantes. Nunca se convierte a `number`.
 */
export type DecimalText = string;

const OPERATORS = ['+', '-', '*', '/'] as const;
const COMMANDS = ['evaluar', 'agregar_iva', 'quitar_iva'] as const;
const LIMITS = ['digitos_ingresados', 'digitos_resultado', 'tokens'] as const;

export type Operator = (typeof OPERATORS)[number];
export type CalculationCommand = (typeof COMMANDS)[number];
export type CalculationLimit = (typeof LIMITS)[number];

/** RN-09. Cuenta enteros y decimales, incluido el cero inicial de "0.5". */
export const MAX_TYPED_DIGITS = 15;
/** Límite técnico de toda cifra calculada, con sus decimales. */
export const MAX_RESULT_DIGITS = 60;
/** Límite técnico de la cantidad de tokens de una operación. */
export const MAX_TOKENS = 200;

export const OPERATOR_SYMBOLS: Readonly<Record<Operator, string>> = {
  '+': '+',
  '-': '−',
  '*': '×',
  '/': '÷',
};

export type NumberToken = {
  tipo: 'numero';
  /** `resultado`: cifra encadenada o reutilizada; admite signo y más de 15 dígitos. */
  origen: 'ingresado' | 'resultado';
  valor: DecimalText;
};

export type CalculationToken =
  | NumberToken
  | { tipo: 'operador'; operador: Operator }
  | { tipo: 'porcentaje' };

export type CalculationRequest = {
  comando: CalculationCommand;
  tokens: CalculationToken[];
};

export type VatBreakdown = {
  /** `agregar` resalta el total; `quitar` resalta el neto. */
  operacion: 'agregar' | 'quitar';
  neto: DecimalText;
  iva: DecimalText;
  total: DecimalText;
};

export type DiscountBreakdown = {
  base: DecimalText;
  porcentaje: DecimalText;
  /** Monto que se resta a la base; la interfaz antepone el signo "−". */
  descuento: DecimalText;
  total: DecimalText;
};

/** `expresion` es la operación en formato chileno, sin el " =" final. */
export type CalculationResult =
  | { tipo: 'basica'; valor: DecimalText; expresion: string }
  | { tipo: 'iva'; valor: DecimalText; expresion: string; desglose: VatBreakdown }
  | { tipo: 'dto'; valor: DecimalText; expresion: string; desglose: DiscountBreakdown };

/** Errores que la API puede responder. */
export type CalculationServiceError =
  | { codigo: 'division_por_cero' }
  | { codigo: 'monto_cero' }
  | { codigo: 'peticion_invalida' }
  | { codigo: 'limite_excedido'; limite: CalculationLimit }
  | { codigo: 'operacion_incompleta'; motivo: 'sin_numero' | 'sin_monto' }
  | { codigo: 'operacion_incompleta'; motivo: 'falta_numero'; operador: Operator };

/** `falla_comunicacion` nace en el cliente: sin red o con una respuesta ilegible. */
export type CalculationError = CalculationServiceError | { codigo: 'falla_comunicacion' };

type Failure<E> = { ok: false; error: E };

/** Cuerpo de la respuesta HTTP. */
export type CalculationResponse =
  | { ok: true; resultado: CalculationResult }
  | Failure<CalculationServiceError>;

/** Lo que recibe la interfaz. */
export type CalculationOutcome =
  | { ok: true; resultado: CalculationResult }
  | Failure<CalculationError>;

export type ParsedCalculationRequest =
  | { ok: true; peticion: CalculationRequest }
  | Failure<CalculationServiceError>;

/** Puerto de cálculo de la interfaz. Toda falla llega como valor; la promesa no se rechaza. */
export interface CalculationPort {
  calcular(peticion: CalculationRequest): Promise<CalculationOutcome>;
}

const CANONICAL_DECIMAL = /^-?(?:0|[1-9]\d*)(?:\.\d*[1-9])?$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isOneOf = <T extends string>(options: readonly T[], value: unknown): value is T =>
  options.some(option => option === value);

const isDecimalText = (value: unknown): value is DecimalText =>
  typeof value === 'string' && value !== '-0' && CANONICAL_DECIMAL.test(value);

const countDigits = (value: DecimalText): number => value.replace(/[-.]/g, '').length;

const isResultDecimal = (value: unknown): value is DecimalText =>
  isDecimalText(value) && countDigits(value) <= MAX_RESULT_DIGITS;

const isWholePesos = (value: unknown): value is DecimalText =>
  isResultDecimal(value) && !value.includes('.');

const fail = <E extends CalculationError>(error: E): Failure<E> => ({ ok: false, error });

/** Valida en la API una petición de origen desconocido. */
export function parseCalculationRequest(value: unknown): ParsedCalculationRequest {
  if (!isRecord(value)) return fail({ codigo: 'peticion_invalida' });
  const { comando, tokens: rawTokens } = value;
  if (!isOneOf(COMMANDS, comando) || !Array.isArray(rawTokens)) {
    return fail({ codigo: 'peticion_invalida' });
  }
  if (rawTokens.length > MAX_TOKENS) return fail({ codigo: 'limite_excedido', limite: 'tokens' });

  const tokens: CalculationToken[] = [];
  let previous: CalculationToken | undefined;
  for (const rawToken of rawTokens) {
    const parsed = parseToken(rawToken);
    if (!parsed.ok) return parsed;
    if (!canFollow(previous, parsed.token)) return fail({ codigo: 'peticion_invalida' });
    tokens.push(parsed.token);
    previous = parsed.token;
  }

  if (previous === undefined || previous.tipo === 'operador') {
    if (comando !== 'evaluar') return fail({ codigo: 'operacion_incompleta', motivo: 'sin_monto' });
    if (previous === undefined) return fail({ codigo: 'operacion_incompleta', motivo: 'sin_numero' });
    return fail({
      codigo: 'operacion_incompleta',
      motivo: 'falta_numero',
      operador: previous.operador,
    });
  }
  return { ok: true, peticion: { comando, tokens } };
}

function parseToken(
  value: unknown,
): { ok: true; token: CalculationToken } | Failure<CalculationServiceError> {
  if (!isRecord(value)) return fail({ codigo: 'peticion_invalida' });
  const { tipo, origen, valor, operador } = value;
  if (tipo === 'porcentaje') return { ok: true, token: { tipo } };
  if (tipo === 'operador' && isOneOf(OPERATORS, operador)) {
    return { ok: true, token: { tipo, operador } };
  }
  if (tipo !== 'numero' || !isDecimalText(valor)) return fail({ codigo: 'peticion_invalida' });
  if (origen === 'ingresado' && !valor.startsWith('-')) {
    return countDigits(valor) <= MAX_TYPED_DIGITS
      ? { ok: true, token: { tipo, origen, valor } }
      : fail({ codigo: 'limite_excedido', limite: 'digitos_ingresados' });
  }
  if (origen === 'resultado') {
    return isResultDecimal(valor)
      ? { ok: true, token: { tipo, origen, valor } }
      : fail({ codigo: 'limite_excedido', limite: 'digitos_resultado' });
  }
  return fail({ codigo: 'peticion_invalida' });
}

function canFollow(previous: CalculationToken | undefined, token: CalculationToken): boolean {
  switch (token.tipo) {
    case 'numero':
      return previous === undefined || previous.tipo === 'operador';
    case 'operador':
      return previous !== undefined && previous.tipo !== 'operador';
    case 'porcentaje':
      return previous !== undefined && previous.tipo === 'numero';
  }
}

/** Valida en la web el cuerpo de la respuesta. Lo ilegible o incoherente es falla de comunicación. */
export function parseCalculationResponse(value: unknown): CalculationOutcome {
  if (isRecord(value)) {
    if (value.ok === true && !('error' in value)) {
      const resultado = parseResult(value.resultado);
      if (resultado) return { ok: true, resultado };
    }
    if (value.ok === false && !('resultado' in value)) {
      const error = parseServiceError(value.error);
      if (error) return fail(error);
    }
  }
  return fail({ codigo: 'falla_comunicacion' });
}

function parseResult(value: unknown): CalculationResult | undefined {
  if (!isRecord(value)) return undefined;
  const { tipo, valor, expresion } = value;
  if (!isResultDecimal(valor) || typeof expresion !== 'string' || expresion === '') return undefined;

  if (tipo === 'basica') return 'desglose' in value ? undefined : { tipo, valor, expresion };
  if (tipo === 'iva') {
    const desglose = parseVatBreakdown(value.desglose);
    if (!desglose) return undefined;
    const highlighted = desglose.operacion === 'agregar' ? desglose.total : desglose.neto;
    return valor === highlighted ? { tipo, valor, expresion, desglose } : undefined;
  }
  if (tipo === 'dto') {
    const desglose = parseDiscountBreakdown(value.desglose);
    return desglose && valor === desglose.total ? { tipo, valor, expresion, desglose } : undefined;
  }
  return undefined;
}

function parseVatBreakdown(value: unknown): VatBreakdown | undefined {
  if (!isRecord(value)) return undefined;
  const { operacion, neto, iva, total } = value;
  if (operacion !== 'agregar' && operacion !== 'quitar') return undefined;
  if (!isWholePesos(neto) || !isWholePesos(iva) || !isWholePesos(total)) return undefined;
  return BigInt(neto) + BigInt(iva) === BigInt(total) ? { operacion, neto, iva, total } : undefined;
}

function parseDiscountBreakdown(value: unknown): DiscountBreakdown | undefined {
  if (!isRecord(value)) return undefined;
  const { base, porcentaje, descuento, total } = value;
  if (!isResultDecimal(porcentaje)) return undefined;
  if (!isWholePesos(base) || !isWholePesos(descuento) || !isWholePesos(total)) return undefined;
  return BigInt(base) - BigInt(descuento) === BigInt(total)
    ? { base, porcentaje, descuento, total }
    : undefined;
}

function parseServiceError(value: unknown): CalculationServiceError | undefined {
  if (!isRecord(value)) return undefined;
  const { codigo, limite, motivo, operador } = value;
  switch (codigo) {
    case 'division_por_cero':
      return { codigo: 'division_por_cero' };
    case 'monto_cero':
      return { codigo: 'monto_cero' };
    case 'peticion_invalida':
      return { codigo: 'peticion_invalida' };
    case 'limite_excedido':
      return isOneOf(LIMITS, limite) ? { codigo: 'limite_excedido', limite } : undefined;
    case 'operacion_incompleta':
      if (motivo === 'sin_numero' || motivo === 'sin_monto') {
        return { codigo: 'operacion_incompleta', motivo };
      }
      return motivo === 'falta_numero' && isOneOf(OPERATORS, operador)
        ? { codigo: 'operacion_incompleta', motivo, operador }
        : undefined;
    default:
      return undefined;
  }
}

const LIMIT_MESSAGES: Readonly<Record<CalculationLimit, string>> = {
  digitos_ingresados: `Máximo ${MAX_TYPED_DIGITS} dígitos por número.`,
  digitos_resultado: 'El resultado es demasiado grande. Usa números más pequeños.',
  tokens: 'La operación es demasiado larga. Divídela en partes.',
};

/** Texto visible de cada error. El origen de cada uno está en calculation-decisions.md. */
export function calculationErrorMessage(error: CalculationError): string {
  switch (error.codigo) {
    case 'division_por_cero':
      return 'No se puede dividir por cero.';
    case 'monto_cero':
      return 'Ingresa un monto distinto de cero.';
    case 'peticion_invalida':
      return 'No se pudo leer la operación. Presiona C para empezar de nuevo.';
    case 'falla_comunicacion':
      return 'No se pudo calcular. Revisa tu conexión e inténtalo de nuevo.';
    case 'limite_excedido':
      return LIMIT_MESSAGES[error.limite];
    case 'operacion_incompleta':
      switch (error.motivo) {
        case 'sin_numero':
          return 'Primero ingresa un número.';
        case 'sin_monto':
          return 'Ingresa un monto antes de usar IVA.';
        case 'falta_numero':
          return `Falta un número después de ${OPERATOR_SYMBOLS[error.operador]}.`;
      }
  }
}
