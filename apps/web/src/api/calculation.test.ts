import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CalculationRequest } from '@test-app/contracts';
import { createCalculationClient } from './calculation';

const SUM: CalculationRequest = { operation: 'evaluate', tokens: [2, '+', 3] };
const SUM_RESULT = { kind: 'basica', expression: '2 + 3', value: 5 };
const VAT_RESULT = {
  kind: 'iva',
  expression: '$ 1.000 + IVA 19%',
  value: 1190,
  breakdown: { direction: 'add', net: 1000, vat: 190, total: 1190 },
};
const DISCOUNT_RESULT = {
  kind: 'dto',
  expression: '1.000 − 15%',
  value: 850,
  breakdown: { base: 1000, percent: 15, discount: 150, total: 850 },
};

/** Reemplaza la red. El cliente real procesa la respuesta completa. */
function stubNetwork(respond: (init: RequestInit) => Response | Promise<Response>) {
  const sent: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    sent.push({ url, init });
    return respond(init);
  });
  return sent;
}

const answer = (status: number, body: string) =>
  stubNetwork(() => new Response(body, { status }));

const calculate = (request: CalculationRequest = SUM) =>
  createCalculationClient().calculate(request);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('cliente de POST /api/calculate', () => {
  it('envía la operación como JSON y entrega el resultado', async () => {
    const sent = answer(200, JSON.stringify({ ok: true, result: DISCOUNT_RESULT }));
    const request: CalculationRequest = { operation: 'discount', tokens: [1000], percent: 15 };

    expect(await calculate(request)).toEqual({ ok: true, result: DISCOUNT_RESULT });

    expect(sent).toHaveLength(1);
    const [{ url, init }] = sent;
    expect(url).toBe('/api/calculate');
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('Content-Type')).toMatch(/^application\/json/);
    expect(JSON.parse(String(init.body))).toEqual({
      operation: 'discount',
      tokens: [1000],
      percent: 15,
    });
  });

  it.each([
    ['básico', SUM_RESULT],
    ['de IVA', VAT_RESULT],
  ])('acepta un resultado %s', async (_case, result) => {
    answer(200, JSON.stringify({ ok: true, result }));
    expect(await calculate()).toEqual({ ok: true, result });
  });

  it.each([
    [422, 'DIVISION_BY_ZERO'],
    [422, 'ZERO_AMOUNT'],
    [422, 'RESULT_OUT_OF_RANGE'],
    [400, 'TOO_MANY_DIGITS'],
  ])('un %i con %s es una respuesta tipada, no una falla', async (status, code) => {
    answer(status, JSON.stringify({ ok: false, error: { code } }));
    expect(await calculate()).toEqual({ ok: false, error: { code } });
  });

  it('se rechaza si no hay conexión', async () => {
    stubNetwork(() => Promise.reject(new TypeError('Failed to fetch')));
    await expect(calculate()).rejects.toThrow();
  });

  it.each([
    ['500 con un cuerpo que parece válido', 500, JSON.stringify({ ok: true, result: SUM_RESULT })],
    ['502 con HTML', 502, '<h1>Bad Gateway</h1>'],
    ['404 ajeno al contrato', 404, '{"error":"Not found"}'],
    ['422 con un código desconocido', 422, '{"ok":false,"error":{"code":"OTRO"}}'],
    ['422 sin error', 422, '{"ok":false}'],
    ['200 con HTML', 200, '<!doctype html>'],
    ['200 vacío', 200, ''],
    ['200 con null', 200, 'null'],
    ['200 sin ok', 200, JSON.stringify({ result: SUM_RESULT })],
    ['200 sin resultado', 200, '{"ok":true}'],
    [
      'un tipo desconocido',
      200,
      JSON.stringify({ ok: true, result: { ...SUM_RESULT, kind: 'otro' } }),
    ],
    [
      'un valor que no es número',
      200,
      JSON.stringify({ ok: true, result: { ...SUM_RESULT, value: '5' } }),
    ],
    [
      'un valor no finito',
      200,
      '{"ok":true,"result":{"kind":"basica","expression":"2 + 3","value":1e999}}',
    ],
    [
      'un resultado sin expresión',
      200,
      JSON.stringify({ ok: true, result: { kind: 'basica', value: 5 } }),
    ],
    [
      'IVA sin desglose',
      200,
      JSON.stringify({ ok: true, result: { ...VAT_RESULT, breakdown: undefined } }),
    ],
    [
      'un desglose de IVA incompleto',
      200,
      JSON.stringify({
        ok: true,
        result: { ...VAT_RESULT, breakdown: { direction: 'add', net: 1000, total: 1190 } },
      }),
    ],
    [
      'un descuento con desglose de IVA',
      200,
      JSON.stringify({
        ok: true,
        result: { ...DISCOUNT_RESULT, breakdown: VAT_RESULT.breakdown },
      }),
    ],
  ])('se rechaza ante %s', async (_case, status, body) => {
    answer(status, body);
    await expect(calculate()).rejects.toThrow();
  });
});

describe('límite de espera', () => {
  // Como en el navegador, abortar la señal interrumpe la petición o la lectura del cuerpo.
  const silentServer = (init: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new Error('abortada')));
    });
  const unfinishedBody = (init: RequestInit) =>
    new Response(
      new ReadableStream({
        start(controller) {
          init.signal?.addEventListener('abort', () => controller.error(new Error('abortada')));
        },
      }),
    );

  it.each<[string, (init: RequestInit) => Response | Promise<Response>]>([
    ['el servidor no responde', silentServer],
    ['el cuerpo no termina de llegar', unfinishedBody],
  ])('se rechaza antes de un minuto si %s', async (_case, respond) => {
    vi.useFakeTimers();
    stubNetwork(respond);
    let outcome = 'esperando';
    calculate().then(
      () => (outcome = 'respondió'),
      () => (outcome = 'rechazada'),
    );
    await vi.advanceTimersByTimeAsync(60_000);
    expect(outcome).toBe('rechazada');
  });
});
