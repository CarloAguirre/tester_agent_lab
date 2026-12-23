import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  parseCalculationRequest,
  parseCalculationResponse,
  type CalculationRequest,
  type CalculationResponse,
} from '@test-app/contracts';
import App from '../App';
import type { CalculationPort } from '../calculator/calculationPort';

/*
 * Copiar (KC.004: CU-06, RN-08, RN-10 y RN-17) ejercido como lo usa una persona: clics y teclas
 * reales sobre la app. El portapapeles del navegador se reemplaza por uno que guarda lo que la
 * app escribe, o que rechaza la escritura como un navegador sin permiso. Se instala después de
 * userEvent.setup(), que trae su propio portapapeles. Los textos esperados son los de
 * casos-de-uso.md y maqueta.html.
 *
 * Decisiones que estas pruebas fijan donde los documentos no lo dicen:
 * - La fila de descuento del desglose muestra "− $ 127.500" y copia "$ 127.500", igual que la
 *   maqueta (data-cp con el valor absoluto): el signo es solo de presentación.
 * - La fila de historial de un resultado básico decimal copia el formato que muestra
 *   (333.333,33), según las discrepancias resueltas en @test-app/contracts.
 */

const basica = (resultado: string): CalculationResponse => ({ resultado, tipo: 'basica', desglose: null });
const ivaAgregado = (neto: string, iva: string, total: string): CalculationResponse => ({
  resultado: total,
  tipo: 'iva',
  desglose: { operacion: 'agregar', neto, iva, total },
});
const dto = (porcentaje: string, base: string, descuento: string, total: string): CalculationResponse => ({
  resultado: total,
  tipo: 'dto',
  desglose: { porcentaje, base, descuento, total },
});
const DIVISION_POR_CERO: CalculationResponse = {
  error: { codigo: 'DIVISION_POR_CERO', mensaje: 'No se puede dividir por cero.' },
};

const evaluar = (tokens: string[]): CalculationRequest => ({ operacion: 'evaluar', tokens });
const agregarIva = (tokens: string[]): CalculationRequest => ({ operacion: 'agregar_iva', tokens });
const descuento = (tokens: string[], porcentaje: string): CalculationRequest => ({
  operacion: 'descuento',
  tokens,
  porcentaje,
});

type Respuesta = readonly [CalculationRequest, CalculationResponse];

const IVA_UN_MILLON: Respuesta = [agregarIva(['1000000']), ivaAgregado('1000000', '190000', '1190000')];
const DESCUENTO_850000: Respuesta = [descuento(['850000'], '15'), dto('15', '850000', '127500', '722500')];
const UN_MILLON_ENTRE_TRES: Respuesta = [evaluar(['1000000', '/', '3']), basica('333333.33333333')];

const OPERADORES: readonly string[] = ['+', '-', '*', '/'];

const clave = (solicitud: CalculationRequest) =>
  JSON.stringify([solicitud.operacion, solicitud.tokens, 'porcentaje' in solicitud ? solicitud.porcentaje : null]);

/**
 * Puerto de prueba: responde desde la tabla con un objeto nuevo cada vez. Una solicitud fuera
 * del contrato o no prevista vuelve como error con su detalle, que la app muestra y la prueba ve.
 */
function puertoDePrueba(respuestas: readonly Respuesta[]): CalculationPort {
  for (const [, respuesta] of respuestas) {
    if (!parseCalculationResponse(respuesta).ok) {
      throw new Error(`Respuesta de prueba fuera del contrato: ${JSON.stringify(respuesta)}`);
    }
  }
  return async solicitud => {
    if (!parseCalculationRequest(solicitud).ok) {
      return { error: { codigo: 'ENTRADA_INVALIDA', mensaje: `Solicitud fuera del contrato: ${JSON.stringify(solicitud)}` } };
    }
    const conocida = respuestas.find(([prevista]) => clave(prevista) === clave(solicitud));
    if (conocida) return structuredClone(conocida[1]);
    // Un número solo, con o sin operador final, se previsualiza como sí mismo.
    const [numero, operador, ...resto] = solicitud.tokens;
    if (
      solicitud.operacion === 'previsualizar' &&
      numero !== undefined &&
      resto.length === 0 &&
      (operador === undefined || OPERADORES.includes(operador))
    ) {
      return basica(numero);
    }
    return { error: { codigo: 'ENTRADA_INVALIDA', mensaje: `Solicitud no prevista: ${JSON.stringify(solicitud)}` } };
  };
}

function abrir(respuestas: readonly Respuesta[] = []) {
  const user = userEvent.setup();
  render(<App port={puertoDePrueba(respuestas)} />);
  return { user };
}

type Portapapeles = 'permite' | 'rechaza' | 'sin API';

/**
 * Portapapeles del navegador. "permite" guarda cada texto escrito, "rechaza" falla como sin
 * permiso y "sin API" es un navegador sin navigator.clipboard (página fuera de HTTPS).
 * Devuelve los textos escritos, en orden.
 */
function instalarPortapapeles(modo: Portapapeles = 'permite'): string[] {
  const escrito: string[] = [];
  const clipboard =
    modo === 'sin API'
      ? undefined
      : {
          async writeText(valor: string) {
            if (modo === 'rechaza') throw new DOMException('Write permission denied.', 'NotAllowedError');
            escrito.push(valor);
          },
          async readText() {
            return escrito.at(-1) ?? '';
          },
        };
  Object.defineProperty(navigator, 'clipboard', { configurable: true, get: () => clipboard });
  return escrito;
}

const calculadora = () => screen.getByRole('region', { name: 'Calculadora' });
const historial = () => screen.getByRole('region', { name: 'Historial' });
const texto = (raiz: Element, selector: string) => raiz.querySelector(selector)?.textContent?.trim() ?? null;

interface Visor {
  operacion: string | null;
  resultado: string | null;
  mensaje: string | null;
}

function visor(): Visor {
  const raiz = calculadora();
  return { operacion: texto(raiz, '.expr'), resultado: texto(raiz, '.res'), mensaje: texto(raiz, '.msg') };
}

async function esperarVisor(esperado: Visor) {
  await waitFor(() => expect(visor()).toEqual(esperado));
}

const VISOR_IVA: Visor = { operacion: '$ 1.000.000 + IVA 19% =', resultado: '1.190.000', mensaje: '' };

function botonesDeCopia() {
  const [formato, plano] = [...calculadora().querySelectorAll<HTMLButtonElement>('.copy button')];
  if (!formato || !plano) throw new Error('No están los dos botones de copia.');
  return { formato, plano };
}

function etiquetas() {
  const { formato, plano } = botonesDeCopia();
  return { formato: formato.textContent, plano: plano.textContent, habilitados: !formato.disabled && !plano.disabled };
}

function aviso() {
  const toast = document.querySelector('.toast');
  return { texto: toast?.textContent ?? null, visible: toast?.classList.contains('show') ?? false };
}

const esperarAviso = (textoAviso: string) =>
  waitFor(() => expect(aviso()).toEqual({ texto: textoAviso, visible: true }));

const atajosAbierto = () =>
  screen.queryByRole('dialog', { name: 'Atajos de teclado', hidden: true })?.hasAttribute('open') ?? false;

afterEach(() => {
  vi.useRealTimers();
  window.getSelection()?.removeAllRanges();
  Reflect.deleteProperty(navigator, 'clipboard');
  Reflect.deleteProperty(document, 'execCommand');
});

describe('copiar el resultado (CU-06, RN-10)', () => {
  const RESULTADOS: Array<[string, string, Respuesta[], string, string]> = [
    ['+ IVA', '1000000i', [IVA_UN_MILLON], '$ 1.190.000', '1190000'],
    ['Descuento', '850000{Shift>}D{/Shift}15=', [DESCUENTO_850000], '$ 722.500', '722500'],
    ['básica entera', '2+3{Enter}', [[evaluar(['2', '+', '3']), basica('5')]], '$ 5', '5'],
    ['básica decimal', '1000000/3{Enter}', [UN_MILLON_ENTRE_TRES], '333.333,33', '333333,33'],
  ];

  it.each(RESULTADOS)(
    '%s: Copiar y plano escriben lo que dice su etiqueta y el aviso lo repite',
    async (_caso, teclas, respuestas, formato, plano) => {
      const { user } = abrir(respuestas);
      const escrito = instalarPortapapeles();
      await user.keyboard(teclas);
      await waitFor(() =>
        expect(etiquetas()).toEqual({ formato: `Copiar ${formato}`, plano: `${plano}plano`, habilitados: true }),
      );

      await user.click(botonesDeCopia().formato);
      await esperarAviso(`Copiado: ${formato}`);
      await user.click(botonesDeCopia().plano);
      await esperarAviso(`Copiado: ${plano}`);
      expect(escrito).toEqual([formato, plano]);
    },
  );

  it('Ctrl + C copia en formato chileno y Ctrl + Mayús + C como número plano, sin tocar el display', async () => {
    const { user } = abrir([IVA_UN_MILLON]);
    const escrito = instalarPortapapeles();
    await user.keyboard('1000000i');
    await esperarVisor(VISOR_IVA);

    // C sin Ctrl no es un atajo de copia.
    await user.keyboard('c');
    await user.keyboard('{Control>}c{/Control}');
    await esperarAviso('Copiado: $ 1.190.000');
    await user.keyboard('{Control>}{Shift>}C{/Shift}{/Control}');
    await esperarAviso('Copiado: 1190000');
    expect(escrito).toEqual(['$ 1.190.000', '1190000']);
    expect(visor()).toEqual(VISOR_IVA);
  });

  it('con texto seleccionado, Ctrl + C queda para el navegador (RN-17)', async () => {
    const { user } = abrir([IVA_UN_MILLON]);
    const escrito = instalarPortapapeles();
    await user.keyboard('1000000i');
    await esperarVisor(VISOR_IVA);

    const prevenidas: boolean[] = [];
    // Escucha en window, después del manejador de la app en document.
    const registrar = (evento: KeyboardEvent) => {
      if (evento.key.toLowerCase() === 'c') prevenidas.push(evento.defaultPrevented);
    };
    window.addEventListener('keydown', registrar);
    try {
      const resultado = calculadora().querySelector('.res');
      if (!resultado) throw new Error('Falta el resultado del display.');
      window.getSelection()?.selectAllChildren(resultado);
      expect(String(window.getSelection())).toBe('1.190.000');

      await user.keyboard('{Control>}c{/Control}');
      await user.keyboard('{Control>}{Shift>}C{/Shift}{/Control}');
      expect(prevenidas).toEqual([false, false]);
      expect(aviso().visible).toBe(false);

      window.getSelection()?.removeAllRanges();
      await user.keyboard('{Control>}c{/Control}');
      await esperarAviso('Copiado: $ 1.190.000');
      expect(escrito).toEqual(['$ 1.190.000']);
    } finally {
      window.removeEventListener('keydown', registrar);
    }
  });

  it('con un error en el display no se copia con los botones ni con el teclado (RN-08)', async () => {
    const { user } = abrir([[evaluar(['1', '/', '0']), DIVISION_POR_CERO]]);
    const escrito = instalarPortapapeles();
    await user.keyboard('1/0{Enter}');
    await waitFor(() => expect(visor().resultado).toBe('No se puede dividir por cero.'));
    expect(etiquetas().habilitados).toBe(false);

    await user.keyboard('{Control>}c{/Control}');
    await user.keyboard('{Control>}{Shift>}C{/Shift}{/Control}');
    expect(aviso().visible).toBe(false);

    await user.keyboard('{Escape}');
    await esperarVisor({ operacion: '', resultado: '0', mensaje: '' });
    await user.keyboard('{Control>}c{/Control}');
    await esperarAviso('Copiado: $ 0');
    expect(escrito).toEqual(['$ 0']);
  });

  it('con un diálogo abierto Ctrl + C no copia (RN-19)', async () => {
    const { user } = abrir();
    const escrito = instalarPortapapeles();
    await user.keyboard('5?');
    await waitFor(() => expect(atajosAbierto()).toBe(true));
    await user.keyboard('{Control>}c{/Control}');
    expect(aviso().visible).toBe(false);

    await user.keyboard('{Escape}');
    await waitFor(() => expect(atajosAbierto()).toBe(false));
    await user.keyboard('{Control>}c{/Control}');
    await esperarAviso('Copiado: $ 5');
    expect(escrito).toEqual(['$ 5']);
  });

  const FALLAS: Array<[string, Portapapeles]> = [
    ['el navegador rechaza escribir en el portapapeles', 'rechaza'],
    ['el navegador no ofrece la API del portapapeles', 'sin API'],
  ];

  it.each(FALLAS)('si %s, el display lo explica y Deshacer sigue igual (CU-06 A4)', async (_caso, modo) => {
    const { user } = abrir([IVA_UN_MILLON]);
    instalarPortapapeles(modo);
    // Un navegador real tiene execCommand; aquí también rechaza la copia.
    Object.defineProperty(document, 'execCommand', { configurable: true, value: () => false });
    await user.keyboard('1000000i');
    await esperarVisor(VISOR_IVA);

    await user.click(botonesDeCopia().formato);
    await esperarVisor({ ...VISOR_IVA, mensaje: 'No se pudo copiar. Selecciona el número y usa Ctrl + C.' });
    expect(calculadora().querySelector('.msg')?.classList.contains('err')).toBe(true);
    expect(aviso().visible).toBe(false);

    // El mensaje no es un paso: Deshacer vuelve a la pantalla anterior al IVA.
    await user.keyboard('{Control>}z{/Control}');
    await esperarVisor({ operacion: '1.000.000', resultado: '1.000.000', mensaje: 'Se deshizo el último paso.' });
  });

  it('el aviso Copiado se ve 1,8 s y una copia nueva reinicia el plazo', async () => {
    const { user } = abrir([IVA_UN_MILLON]);
    instalarPortapapeles();
    await user.keyboard('1000000i');
    await esperarVisor(VISOR_IVA);

    // Desde aquí la prueba controla el reloj de los avisos.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const pulsar = (boton: HTMLElement) =>
      act(async () => {
        fireEvent.click(boton);
        await vi.advanceTimersByTimeAsync(0);
      });
    const transcurren = (ms: number) =>
      act(async () => {
        vi.advanceTimersByTime(ms);
      });

    expect(aviso().visible).toBe(false);
    await pulsar(botonesDeCopia().formato);
    expect(aviso()).toEqual({ texto: 'Copiado: $ 1.190.000', visible: true });
    await transcurren(1799);
    expect(aviso().visible).toBe(true);
    await transcurren(1);
    expect(aviso().visible).toBe(false);

    await pulsar(botonesDeCopia().formato);
    await transcurren(1000);
    await pulsar(botonesDeCopia().plano);
    expect(aviso()).toEqual({ texto: 'Copiado: 1190000', visible: true });
    await transcurren(1799);
    expect(aviso().visible).toBe(true);
    await transcurren(1);
    expect(aviso().visible).toBe(false);
  });
});

describe('copiar desde el desglose y el historial (CU-06 A2 y A3)', () => {
  const DESGLOSES: Array<[string, string, Respuesta, Array<[string, string]>]> = [
    [
      '+ IVA',
      '1000000i',
      IVA_UN_MILLON,
      [
        ['Copiar Neto', '$ 1.000.000'],
        ['Copiar IVA 19%', '$ 190.000'],
        ['Copiar Total', '$ 1.190.000'],
      ],
    ],
    [
      'Descuento',
      '850000{Shift>}D{/Shift}15=',
      DESCUENTO_850000,
      [
        ['Copiar Monto base', '$ 850.000'],
        ['Copiar Descuento 15%', '$ 127.500'],
        ['Copiar Total con descuento', '$ 722.500'],
      ],
    ],
  ];

  it.each(DESGLOSES)('%s: cada fila del desglose copia su cifra en pesos', async (_caso, teclas, respuesta, filas) => {
    const { user } = abrir([respuesta]);
    const escrito = instalarPortapapeles();
    await user.keyboard(teclas);
    const panel = await screen.findByLabelText('Desglose');

    for (const [nombre, valor] of filas) {
      await user.click(within(panel).getByRole('button', { name: nombre }));
      await esperarAviso(`Copiado: ${valor}`);
    }
    expect(escrito).toEqual(filas.map(([, valor]) => valor));
  });

  it('cada fila del historial copia su resultado con el formato que muestra', async () => {
    const { user } = abrir([UN_MILLON_ENTRE_TRES, IVA_UN_MILLON]);
    const escrito = instalarPortapapeles();
    const filasDelHistorial = () => historial().querySelectorAll('li.it');
    await user.keyboard('1000000/3{Enter}');
    await waitFor(() => expect(filasDelHistorial()).toHaveLength(1));
    await user.keyboard('1000000i');
    await waitFor(() => expect(filasDelHistorial()).toHaveLength(2));

    await user.click(within(historial()).getByRole('button', { name: 'Copiar 333.333,33' }));
    await esperarAviso('Copiado: 333.333,33');
    await user.click(within(historial()).getByRole('button', { name: 'Copiar $ 1.190.000' }));
    await esperarAviso('Copiado: $ 1.190.000');
    expect(escrito).toEqual(['333.333,33', '$ 1.190.000']);
  });
});
