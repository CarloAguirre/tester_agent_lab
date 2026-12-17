import type { CalculationRequest } from '@test-app/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCalculationClient } from './calculate';

const SUM: CalculationRequest = {
  comando: 'evaluar',
  tokens: [
    { tipo: 'numero', origen: 'ingresado', valor: '2' },
    { tipo: 'operador', operador: '+' },
    { tipo: 'numero', origen: 'ingresado', valor: '3' },
  ],
};
const VAT: CalculationRequest = {
  comando: 'agregar_iva',
  tokens: [{ tipo: 'numero', origen: 'ingresado', valor: '1000' }],
};

const SUM_BODY = { ok: true, resultado: { tipo: 'basica', valor: '5', expresion: '2 + 3' } };
const VAT_BODY = {
  ok: true,
  resultado: {
    tipo: 'iva',
    valor: '1190',
    expresion: '$ 1.000 + IVA 19%',
    desglose: { operacion: 'agregar', neto: '1000', iva: '190', total: '1190' },
  },
};
const COMMUNICATION_FAILURE = { ok: false, error: { codigo: 'falla_comunicacion' } };

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const stubFetch = (fetch: Fetch) => vi.stubGlobal('fetch', fetch);
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

/** Como en el navegador: lo que sigue pendiente se rechaza al abortar la petición. */
const rejectOnAbort = (init: RequestInit, reject: (reason: unknown) => void) =>
  init.signal?.addEventListener('abort', () =>
    reject(new DOMException('La petición se abortó', 'AbortError')),
  );

afterEach(() => vi.unstubAllGlobals());

describe('petición', () => {
  it('envía el comando y los tokens como JSON y entrega el resultado con su desglose', async () => {
    const sent: unknown[] = [];
    stubFetch(async (url, init) => {
      sent.push({
        url,
        method: init.method,
        type: new Headers(init.headers).get('content-type'),
        body: JSON.parse(String(init.body)),
      });
      return json(200, VAT_BODY);
    });

    expect(await createCalculationClient().calcular(VAT)).toEqual(VAT_BODY);
    expect(sent).toEqual([
      {
        url: '/api/calculate',
        method: 'POST',
        type: 'application/json',
        body: {
          comando: 'agregar_iva',
          tokens: [{ tipo: 'numero', origen: 'ingresado', valor: '1000' }],
        },
      },
    ]);
  });

  it.each([
    [422, { codigo: 'division_por_cero' }],
    [422, { codigo: 'monto_cero' }],
    [422, { codigo: 'operacion_incompleta', motivo: 'falta_numero', operador: '*' }],
    [400, { codigo: 'peticion_invalida' }],
  ])('un %i con un error de cálculo conserva su causa: %o', async (status, error) => {
    stubFetch(async () => json(status, { ok: false, error }));
    expect(await createCalculationClient().calcular(SUM)).toEqual({ ok: false, error });
  });

  it('cada petición recibe su respuesta aunque lleguen en orden inverso', async () => {
    const replies: Array<(response: Response) => void> = [];
    stubFetch(() => new Promise(reply => replies.push(reply)));
    const client = createCalculationClient();
    const sum = client.calcular(SUM);
    const vat = client.calcular(VAT);

    replies[1](json(200, VAT_BODY));
    expect(await vat).toEqual(VAT_BODY);
    replies[0](json(200, SUM_BODY));
    expect(await sum).toEqual(SUM_BODY);
  });
});

describe('falla de comunicación', () => {
  it.each<[string, Fetch]>([
    ['no hay red', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['el proxy responde HTML', async () => new Response('<h1>Bad Gateway</h1>', { status: 502 })],
    ['el cuerpo está vacío', async () => new Response('', { status: 200 })],
    ['el JSON llega cortado', async () => new Response('{"ok":true,', { status: 200 })],
    ['la ruta no existe', async () => json(404, { error: 'Not found' })],
    ['falta el resultado', async () => json(200, { ok: true })],
    [
      'el desglose no suma',
      async () =>
        json(200, {
          ok: true,
          resultado: {
            ...VAT_BODY.resultado,
            desglose: { operacion: 'agregar', neto: '1000', iva: '191', total: '1190' },
          },
        }),
    ],
  ])('si %s, la informa como valor y no rechaza', async (_cause, fetch) => {
    stubFetch(fetch);
    expect(await createCalculationClient().calcular(VAT)).toEqual(COMMUNICATION_FAILURE);
  });

  it('se agota el tiempo si el servidor no responde', async () => {
    stubFetch((_url, init) => new Promise((_reply, reject) => rejectOnAbort(init, reject)));
    const client = createCalculationClient({ timeoutMs: 20 });
    expect(await client.calcular(SUM)).toEqual(COMMUNICATION_FAILURE);
  });

  it('se agota el tiempo si la respuesta comienza pero su cuerpo no termina', async () => {
    stubFetch(async (_url, init) => {
      const body = new ReadableStream({
        start: controller => {
          controller.enqueue(new TextEncoder().encode('{"ok":'));
          rejectOnAbort(init, reason => controller.error(reason));
        },
      });
      return new Response(body, { status: 200 });
    });
    const client = createCalculationClient({ timeoutMs: 20 });
    expect(await client.calcular(SUM)).toEqual(COMMUNICATION_FAILURE);
  });
});
