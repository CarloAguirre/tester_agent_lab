import { StrictMode } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  parseCalculationRequest,
  parseCalculationResponse,
  type CalculationRequest,
  type CalculationResponse,
} from '@test-app/contracts';
import App from '../App';
import type { CalculationPort } from '../calculator/calculationPort';

/*
 * Historial de la sesión (KC.004: CU-07, CU-08, RN-11, RN-12 y RN-18) ejercido como lo usa una
 * persona: teclas y clics sobre la app, con un puerto de cálculo de prueba que responde valores
 * literales. Recargar la pestaña es desmontar la app y montarla de nuevo con el mismo
 * sessionStorage. Los textos esperados son los de casos-de-uso.md y maqueta.html.
 *
 * Decisiones que estas pruebas fijan donde los documentos no lo dicen:
 * - Una entrada guardada que no es válida se descarta y las demás se conservan.
 * - Sin sessionStorage, el historial sigue funcionando en la pestaña, como en la maqueta.
 * - Un resultado básico decimal se rotula con el formato que se muestra (333.333,33) y Usar
 *   conserva el valor completo, según las discrepancias resueltas en @test-app/contracts.
 * - No se fija la línea de la operación justo después de Usar: la maqueta la deja vacía y el
 *   estado la deriva de la entrada en curso. Lo exigido es que el número quede editable.
 * - El chip Voz depende del dictado (KC.005). Aquí se comprueba que un cálculo manual no lo lleva.
 */

const CLAVE = 'kcalc.historial.v1';
const VACIO = 'Aún no hay cálculosCada resultado queda aquí para que sepas de dónde salió y puedas reutilizarlo.';

const basica = (resultado: string): CalculationResponse => ({ resultado, tipo: 'basica', desglose: null });
const ivaAgregado = (neto: string, iva: string, total: string): CalculationResponse => ({
  resultado: total,
  tipo: 'iva',
  desglose: { operacion: 'agregar', neto, iva, total },
});
const ivaQuitado = (neto: string, iva: string, total: string): CalculationResponse => ({
  resultado: neto,
  tipo: 'iva',
  desglose: { operacion: 'quitar', neto, iva, total },
});
const dto = (porcentaje: string, base: string, descuento: string, total: string): CalculationResponse => ({
  resultado: total,
  tipo: 'dto',
  desglose: { porcentaje, base, descuento, total },
});
const DIVISION_POR_CERO: CalculationResponse = {
  error: { codigo: 'DIVISION_POR_CERO', mensaje: 'No se puede dividir por cero.' },
};
const MONTO_CERO: CalculationResponse = {
  error: { codigo: 'MONTO_CERO', mensaje: 'Ingresa un monto distinto de cero.' },
};

const evaluar = (tokens: string[]): CalculationRequest => ({ operacion: 'evaluar', tokens });
const previsualizar = (tokens: string[]): CalculationRequest => ({ operacion: 'previsualizar', tokens });
const agregarIva = (tokens: string[]): CalculationRequest => ({ operacion: 'agregar_iva', tokens });
const quitarIva = (tokens: string[]): CalculationRequest => ({ operacion: 'quitar_iva', tokens });
const descuento = (tokens: string[], porcentaje: string): CalculationRequest => ({
  operacion: 'descuento',
  tokens,
  porcentaje,
});

type Respuesta = readonly [CalculationRequest, CalculationResponse];

const DOS_MAS_TRES: Respuesta = [evaluar(['2', '+', '3']), basica('5')];
const CUATRO_MAS_CINCO: Respuesta = [evaluar(['4', '+', '5']), basica('9')];
const IVA_UN_MILLON: Respuesta = [agregarIva(['1000000']), ivaAgregado('1000000', '190000', '1190000')];

const OPERADORES: readonly string[] = ['+', '-', '*', '/'];

const clave = (solicitud: CalculationRequest) =>
  JSON.stringify([solicitud.operacion, solicitud.tokens, 'porcentaje' in solicitud ? solicitud.porcentaje : null]);

/**
 * Puerto de prueba: responde desde la tabla y registra cada solicitud. Cada respuesta es un
 * objeto nuevo, como la que llega por la red. Una solicitud fuera del contrato o no prevista
 * vuelve como error con su detalle, que la app muestra y la prueba ve.
 */
function puertoDePrueba(respuestas: readonly Respuesta[]) {
  for (const [, respuesta] of respuestas) {
    if (!parseCalculationResponse(respuesta).ok) {
      throw new Error(`Respuesta de prueba fuera del contrato: ${JSON.stringify(respuesta)}`);
    }
  }
  const solicitudes: CalculationRequest[] = [];

  const port: CalculationPort = async solicitud => {
    solicitudes.push(solicitud);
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

  return { port, solicitudes };
}

interface Opciones {
  /** Monta la app dentro de <StrictMode>, como main.tsx. */
  estricto?: boolean;
  /** Teclas sin pausa entre una y otra, para series largas. */
  sinPausas?: boolean;
}

function abrir(respuestas: readonly Respuesta[] = [], { estricto = false, sinPausas = false }: Opciones = {}) {
  const { port, solicitudes } = puertoDePrueba(respuestas);
  const user = userEvent.setup(sinPausas ? { delay: null } : {});
  const app = () =>
    estricto ? (
      <StrictMode>
        <App port={port} />
      </StrictMode>
    ) : (
      <App port={port} />
    );
  let vista = render(app());
  return {
    user,
    /** Solicitudes que calculan; las previsualizaciones quedan fuera. */
    calculos: () => solicitudes.filter(solicitud => solicitud.operacion !== 'previsualizar'),
    /** Recarga la pestaña: la app se monta de nuevo y sessionStorage se conserva. */
    recargar() {
      vista.unmount();
      vista = render(app());
    },
  };
}

const calculadora = () => screen.getByRole('region', { name: 'Calculadora' });
const historial = () => screen.getByRole('region', { name: 'Historial' });
const texto = (raiz: Element, selector: string) => raiz.querySelector(selector)?.textContent?.trim() ?? null;

interface Visor {
  operacion: string | null;
  resultado: string | null;
  mensaje: string | null;
}

/** Línea de la operación, resultado y mensaje del display, como se leen en pantalla. */
function visor(): Visor {
  const raiz = calculadora();
  return { operacion: texto(raiz, '.expr'), resultado: texto(raiz, '.res'), mensaje: texto(raiz, '.msg') };
}

async function esperarVisor(esperado: Visor) {
  await waitFor(() => expect(visor()).toEqual(esperado));
}

const tonoDelMensaje = (tono: 'ok' | 'err') => calculadora().querySelector('.msg')?.classList.contains(tono) ?? false;

type Chip = readonly [texto: string, clase: string];

interface Fila {
  /** Chips de la fila: su texto y su clase de color (basica, iva, dto, voz). */
  tipos: Chip[];
  hora: string | null;
  operacion: string | null;
  resultado: string | null;
  /** Texto visible y nombre accesible de cada botón. */
  acciones: Array<readonly [texto: string, nombre: string]>;
}

/** Filas del historial, de arriba abajo, como se leen en pantalla. */
function filas(): Fila[] {
  return [...historial().querySelectorAll('li.it')].map(fila => ({
    tipos: [...fila.querySelectorAll('.meta .chip')].map(
      chip => [chip.textContent ?? '', [...chip.classList].filter(clase => clase !== 'chip').join(' ')] as const,
    ),
    hora: texto(fila, '.meta > .num'),
    operacion: texto(fila, '.e'),
    resultado: texto(fila, '.r'),
    acciones: [...fila.querySelectorAll('.acts button')].map(
      boton => [boton.textContent ?? '', boton.getAttribute('aria-label') ?? ''] as const,
    ),
  }));
}

const BASICA: Chip = ['Básica', 'basica'];
const IVA: Chip = ['IVA', 'iva'];
const DESCUENTO: Chip = ['Descuento', 'dto'];

/** Fila esperada de un cálculo manual: un solo chip, sin Voz. */
const fila = (tipo: Chip, operacion: string, resultado: string, hora = '17:26'): Fila => ({
  tipos: [tipo],
  hora,
  operacion,
  resultado,
  acciones: [
    ['Usar', `Usar ${resultado} en la calculadora`],
    ['', `Copiar ${resultado}`],
  ],
});

const nuevas = () => [...historial().querySelectorAll('li.it')].map(item => item.classList.contains('new'));
const contador = () => texto(historial(), '.cnt');
const esperarFilas = (cantidad: number) => waitFor(() => expect(filas()).toHaveLength(cantidad));
const usar = (monto: string) => within(historial()).getByRole('button', { name: `Usar ${monto} en la calculadora` });
const botonBorrar = () => within(historial()).queryByRole('button', { name: 'Borrar' });

function aviso() {
  const toast = document.querySelector('.toast');
  return { texto: toast?.textContent ?? null, visible: toast?.classList.contains('show') ?? false };
}

/** Lista guardada en sessionStorage; vacía si la clave no existe. */
function entradasGuardadas(): unknown[] {
  const crudo = sessionStorage.getItem(CLAVE);
  if (crudo === null) return [];
  const valor: unknown = JSON.parse(crudo);
  if (!Array.isArray(valor)) throw new Error(`${CLAVE} no guarda una lista: ${crudo}`);
  return valor;
}

beforeEach(() => {
  // La hora de las filas queda fija. El reloj no avanza, así que todos los cálculos de una
  // prueba ocurren en el mismo milisegundo.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 23, 17, 26));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('registro de cálculos (RN-12)', () => {
  it('cada resultado de =, + IVA, − IVA y Descuento queda una vez, el más reciente primero', async () => {
    const { user } = abrir([
      DOS_MAS_TRES,
      IVA_UN_MILLON,
      [quitarIva(['1190000']), ivaQuitado('1000000', '190000', '1190000')],
      [descuento(['850000'], '15'), dto('15', '850000', '127500', '722500')],
    ]);
    expect(botonBorrar()).toBeNull();

    await user.keyboard('2+3{Enter}');
    await esperarFilas(1);
    expect(filas()).toEqual([fila(BASICA, '2 + 3', '$ 5')]);
    expect(contador()).toBe('1 cálculo');
    expect(historial().querySelector('.empty')).toBeNull();
    expect(botonBorrar()?.textContent).toBe('Borrar');

    await user.keyboard('1000000i');
    await esperarFilas(2);
    await user.keyboard('1190000{Shift>}I{/Shift}');
    await esperarFilas(3);
    await user.keyboard('850000{Shift>}D{/Shift}15=');
    await esperarFilas(4);

    expect(filas()).toEqual([
      fila(DESCUENTO, '850.000 − 15%', '$ 722.500'),
      fila(IVA, '$ 1.190.000 − IVA 19% · IVA $ 190.000', '$ 1.000.000'),
      fila(IVA, '$ 1.000.000 + IVA 19% · IVA $ 190.000', '$ 1.190.000'),
      fila(BASICA, '2 + 3', '$ 5'),
    ]);
    expect(contador()).toBe('4 cálculos');
    // La fila recién registrada entra con la animación de la maqueta (.it.new); las demás no.
    expect(nuevas()).toEqual([true, false, false, false]);
    expect(entradasGuardadas()).toHaveLength(4);
  });

  it('los errores, los parciales y el monto de Descuento no se registran', async () => {
    const { user } = abrir([
      [evaluar(['1', '/', '0']), DIVISION_POR_CERO],
      [agregarIva(['0']), MONTO_CERO],
      [previsualizar(['5', '+', '3', '+']), basica('8')],
      [previsualizar(['800000', '+', '200000']), basica('1000000')],
      [descuento(['1000000'], '10'), dto('10', '1000000', '100000', '900000')],
    ]);
    await user.keyboard('1/0{Enter}');
    await waitFor(() => expect(visor().resultado).toBe('No se puede dividir por cero.'));
    await user.keyboard('{Escape}0i');
    await waitFor(() => expect(visor().mensaje).toBe('Ingresa un monto distinto de cero.'));
    await user.keyboard('{Escape}9*{Enter}');
    await waitFor(() => expect(visor().mensaje).toBe('Falta un número después de ×.'));
    await user.keyboard('{Escape}5+3+');
    await esperarVisor({ operacion: '5 + 3 +', resultado: '8', mensaje: '' });
    // CU-04 A3: el monto de Descuento es el resultado de la operación en curso.
    await user.keyboard('{Escape}800000+200000{Shift>}D{/Shift}');
    await waitFor(() =>
      expect(visor().mensaje).toBe('Ingresa el % de descuento sobre $ 1.000.000 y presiona ='),
    );

    expect(filas()).toEqual([]);
    expect(texto(historial(), '.empty')).toBe(VACIO);
    expect(contador()).toBe('');
    expect(entradasGuardadas()).toEqual([]);

    await user.keyboard('10=');
    await esperarFilas(1);
    expect(filas()).toEqual([fila(DESCUENTO, '1.000.000 − 10%', '$ 900.000')]);
    // Unas 36 teclas y 6 esperas: con la suite en paralelo no caben en los 5 s por defecto. Un paso
    // que no se cumple sigue fallando con su propio mensaje al segundo, como en todo el archivo.
  }, 15_000);

  it('Deshacer hasta un resultado no lo vuelve a registrar; calcularlo otra vez sí', async () => {
    const { user } = abrir([DOS_MAS_TRES]);
    await user.keyboard('2+3{Enter}');
    await esperarFilas(1);

    await user.keyboard('{Escape}');
    await esperarVisor({ operacion: '', resultado: '0', mensaje: '' });
    await user.keyboard('{Control>}z{/Control}');
    await esperarVisor({ operacion: '2 + 3 =', resultado: '5', mensaje: 'Se deshizo el último paso.' });
    expect(filas()).toEqual([fila(BASICA, '2 + 3', '$ 5')]);

    await user.keyboard('{Control>}z{/Control}');
    await esperarVisor({ operacion: '2 + 3', resultado: '3', mensaje: 'Se deshizo el último paso.' });
    await user.keyboard('{Enter}');
    await esperarFilas(2);
    expect(filas()).toEqual([fila(BASICA, '2 + 3', '$ 5'), fila(BASICA, '2 + 3', '$ 5')]);
  });

  it('con <StrictMode>, como en main.tsx, cada resultado se registra una vez, también al recargar', async () => {
    const { user, recargar } = abrir([DOS_MAS_TRES], { estricto: true });
    await user.keyboard('2+3{Enter}');
    await esperarVisor({ operacion: '2 + 3 =', resultado: '5', mensaje: '' });
    await esperarFilas(1);
    expect(filas()).toEqual([fila(BASICA, '2 + 3', '$ 5')]);
    expect(entradasGuardadas()).toHaveLength(1);

    recargar();
    expect(filas()).toEqual([fila(BASICA, '2 + 3', '$ 5')]);
    expect(entradasGuardadas()).toHaveLength(1);
  });

  it('la hora va en HH:MM de 24 h, también a medianoche, y Usar cita la hora de su fila', async () => {
    const { user } = abrir([DOS_MAS_TRES, CUATRO_MAS_CINCO]);
    vi.setSystemTime(new Date(2026, 11, 23, 0, 5));
    await user.keyboard('2+3{Enter}');
    await esperarFilas(1);
    vi.setSystemTime(new Date(2026, 11, 23, 9, 7));
    await user.keyboard('4+5{Enter}');
    await esperarFilas(2);
    expect(filas().map(({ hora }) => hora)).toEqual(['09:07', '00:05']);

    vi.setSystemTime(new Date(2026, 11, 23, 17, 26));
    await user.click(usar('$ 5'));
    await waitFor(() => expect(visor().mensaje).toBe('Usando $ 5 del historial de las 00:05.'));
  });

  it('guarda hasta 50 cálculos: el 51 descarta el más antiguo', async () => {
    const respuestas = Array.from(
      { length: 51 },
      (_, indice): Respuesta => [evaluar([String(indice + 1), '+', '1']), basica(String(indice + 2))],
    );
    const { user, recargar } = abrir(respuestas, { sinPausas: true });
    for (let n = 1; n <= 51; n++) {
      await user.keyboard(`${n}+1{Enter}`);
      await waitFor(() => expect(filas()[0]?.operacion).toBe(`${n} + 1`));
    }

    const lista = filas();
    expect(lista).toHaveLength(50);
    expect(lista[0]).toEqual(fila(BASICA, '51 + 1', '$ 52'));
    expect(lista[49]).toEqual(fila(BASICA, '2 + 1', '$ 3'));
    expect(lista.map(({ operacion }) => operacion)).not.toContain('1 + 1');
    expect(contador()).toBe('50 cálculos');
    expect(entradasGuardadas()).toHaveLength(50);

    recargar();
    expect(filas()).toHaveLength(50);
    expect(filas()[0]).toEqual(fila(BASICA, '51 + 1', '$ 52'));
    expect(contador()).toBe('50 cálculos');
  }, 30_000);
});

describe('sessionStorage (RN-11)', () => {
  it('al recargar la pestaña recupera la lista de kcalc.historial.v1, sin localStorage, cookies ni red', async () => {
    localStorage.clear();
    const red = vi.fn(() => Promise.reject(new TypeError('La prueba no tiene red.')));
    vi.stubGlobal('fetch', red);
    const { user, recargar } = abrir([DOS_MAS_TRES, IVA_UN_MILLON, CUATRO_MAS_CINCO]);
    await user.keyboard('2+3{Enter}');
    await esperarFilas(1);
    await user.keyboard('1000000i');
    await esperarFilas(2);
    expect(entradasGuardadas()).toHaveLength(2);

    recargar();
    const recuperadas = [
      fila(IVA, '$ 1.000.000 + IVA 19% · IVA $ 190.000', '$ 1.190.000'),
      fila(BASICA, '2 + 3', '$ 5'),
    ];
    expect(visor()).toEqual({ operacion: '', resultado: '0', mensaje: '' });
    expect(filas()).toEqual(recuperadas);
    expect(contador()).toBe('2 cálculos');
    expect(nuevas()).toEqual([false, false]);
    expect(botonBorrar()?.textContent).toBe('Borrar');

    await user.keyboard('4+5{Enter}');
    await esperarFilas(3);
    expect(filas()).toEqual([fila(BASICA, '4 + 5', '$ 9'), ...recuperadas]);
    expect(entradasGuardadas()).toHaveLength(3);

    expect(localStorage.length).toBe(0);
    expect(document.cookie).toBe('');
    expect(red).not.toHaveBeenCalled();
  });

  const CORRUPTOS: Array<[string, string]> = [
    ['JSON inválido', '{{'],
    ['un objeto', '{"length":2}'],
    ['null', 'null'],
    ['un texto', '"historial"'],
    ['una lista de valores sueltos', '[1,"x",null,[],{}]'],
  ];

  it.each(CORRUPTOS)('con %s guardado, la calculadora abre vacía y registra lo siguiente', async (_caso, crudo) => {
    sessionStorage.setItem(CLAVE, crudo);
    const { user } = abrir([DOS_MAS_TRES]);
    expect(visor()).toEqual({ operacion: '', resultado: '0', mensaje: '' });
    expect(filas()).toEqual([]);
    expect(texto(historial(), '.empty')).toBe(VACIO);
    expect(contador()).toBe('');

    await user.keyboard('2+3{Enter}');
    await esperarVisor({ operacion: '2 + 3 =', resultado: '5', mensaje: '' });
    await esperarFilas(1);
    expect(filas()).toEqual([fila(BASICA, '2 + 3', '$ 5')]);
    expect(entradasGuardadas()).toHaveLength(1);
  });

  it('descarta las entradas guardadas que no son válidas y conserva las demás', async () => {
    const { user, recargar } = abrir([DOS_MAS_TRES]);
    await user.keyboard('2+3{Enter}');
    await esperarFilas(1);
    const [valida] = entradasGuardadas();
    // Con los mismos campos que una entrada real, pero cada uno de un tipo que ninguna usa.
    const camposInvalidos = Object.fromEntries(Object.keys(Object(valida)).map(campo => [campo, { invalido: true }]));
    sessionStorage.setItem(CLAVE, JSON.stringify([1, 'x', null, [], {}, camposInvalidos, valida]));

    recargar();
    expect(filas()).toEqual([fila(BASICA, '2 + 3', '$ 5')]);
    expect(contador()).toBe('1 cálculo');
  });

  const SIN_ALMACENAMIENTO: Array<[string, () => void]> = [
    [
      'el navegador bloquea sessionStorage',
      () => {
        vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
          throw new DOMException('El almacenamiento está bloqueado.', 'SecurityError');
        });
      },
    ],
    [
      'leer y escribir en sessionStorage falla',
      () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
          throw new DOMException('Acceso denegado.', 'SecurityError');
        });
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
          throw new DOMException('Se excedió la cuota.', 'QuotaExceededError');
        });
      },
    ],
  ];

  it.each(SIN_ALMACENAMIENTO)('si %s, la calculadora y el historial de la pestaña siguen funcionando', async (_caso, bloquear) => {
    bloquear();
    const { user } = abrir([DOS_MAS_TRES, CUATRO_MAS_CINCO]);
    expect(visor()).toEqual({ operacion: '', resultado: '0', mensaje: '' });

    await user.keyboard('2+3{Enter}');
    await esperarVisor({ operacion: '2 + 3 =', resultado: '5', mensaje: '' });
    await user.keyboard('4+5{Enter}');
    await esperarFilas(2);
    expect(filas()).toEqual([fila(BASICA, '4 + 5', '$ 9'), fila(BASICA, '2 + 3', '$ 5')]);
    vi.restoreAllMocks();
  });
});

describe('Usar (CU-07)', () => {
  it('lleva el resultado al display como número editable y avisa de dónde viene', async () => {
    const { user, calculos } = abrir([
      [descuento(['850000'], '15'), dto('15', '850000', '127500', '722500')],
      [evaluar(['72250', '+', '5']), basica('72255')],
    ]);
    await user.keyboard('850000{Shift>}D{/Shift}15=');
    await esperarFilas(1);
    await user.keyboard('{Escape}');
    await esperarVisor({ operacion: '', resultado: '0', mensaje: '' });

    await user.click(usar('$ 722.500'));
    const usando = 'Usando $ 722.500 del historial de las 17:26.';
    await waitFor(() => expect(visor()).toMatchObject({ resultado: '722.500', mensaje: usando }));
    expect(tonoDelMensaje('ok')).toBe(true);
    expect(filas()).toHaveLength(1);

    // Es el número en curso: Retroceso borra su último dígito y la operación sigue.
    await user.keyboard('{Backspace}');
    await esperarVisor({ operacion: '72.250', resultado: '72.250', mensaje: usando });
    await user.keyboard('+5=');
    await esperarVisor({ operacion: '72.250 + 5 =', resultado: '72.255', mensaje: '' });
    expect(calculos()).toEqual([descuento(['850000'], '15'), evaluar(['72250', '+', '5'])]);
    await esperarFilas(2);
    expect(filas()[0]).toEqual(fila(BASICA, '72.250 + 5', '$ 72.255'));
  });

  it('actúa sobre su propia fila aunque dos cálculos ocurran en el mismo milisegundo', async () => {
    const { user } = abrir([DOS_MAS_TRES, CUATRO_MAS_CINCO]);
    await user.keyboard('2+3{Enter}');
    await esperarFilas(1);
    await user.keyboard('4+5{Enter}');
    await esperarFilas(2);

    await user.click(usar('$ 5'));
    await waitFor(() =>
      expect(visor()).toMatchObject({ resultado: '5', mensaje: 'Usando $ 5 del historial de las 17:26.' }),
    );
    await user.click(usar('$ 9'));
    await waitFor(() =>
      expect(visor()).toMatchObject({ resultado: '9', mensaje: 'Usando $ 9 del historial de las 17:26.' }),
    );
  });

  it('deja el monto listo para − IVA (CU-02, precondición)', async () => {
    const { user, calculos } = abrir([
      IVA_UN_MILLON,
      [quitarIva(['1190000']), ivaQuitado('1000000', '190000', '1190000')],
    ]);
    await user.keyboard('1000000i');
    await esperarFilas(1);
    await user.keyboard('{Escape}');
    await user.click(usar('$ 1.190.000'));
    await user.keyboard('{Shift>}I{/Shift}');
    await esperarVisor({ operacion: '$ 1.190.000 − IVA 19% =', resultado: '1.000.000', mensaje: '' });
    expect(calculos()).toEqual([agregarIva(['1000000']), quitarIva(['1190000'])]);
    await esperarFilas(2);
    expect(filas().map(({ operacion }) => operacion)).toEqual([
      '$ 1.190.000 − IVA 19% · IVA $ 190.000',
      '$ 1.000.000 + IVA 19% · IVA $ 190.000',
    ]);
  });

  it('un decimal se rotula como se muestra y se reutiliza con su valor completo', async () => {
    const { user, calculos } = abrir([
      [evaluar(['1000000', '/', '3']), basica('333333.33333333')],
      [evaluar(['333333.33333333', '*', '3']), basica('999999.99999999')],
    ]);
    await user.keyboard('1000000/3{Enter}');
    await esperarFilas(1);
    expect(filas()).toEqual([fila(BASICA, '1.000.000 ÷ 3', '333.333,33')]);

    await user.click(usar('333.333,33'));
    await user.keyboard('*3=');
    await esperarFilas(2);
    expect(calculos()).toEqual([evaluar(['1000000', '/', '3']), evaluar(['333333.33333333', '*', '3'])]);
  });

  it('lo reutilizado respeta el máximo de 15 dígitos', async () => {
    const { user } = abrir([[evaluar(['123456789012340', '+', '5']), basica('123456789012345')]]);
    await user.keyboard('123456789012340+5{Enter}');
    await esperarFilas(1);
    await user.click(usar('$ 123.456.789.012.345'));
    await user.keyboard('6');
    await waitFor(() =>
      expect(visor()).toMatchObject({ resultado: '123.456.789.012.345', mensaje: 'Máximo 15 dígitos por número.' }),
    );
    expect(tonoDelMensaje('err')).toBe(true);
  });

  it('Deshacer vuelve a la pantalla anterior a Usar y no agrega filas', async () => {
    const { user } = abrir([DOS_MAS_TRES, CUATRO_MAS_CINCO]);
    await user.keyboard('2+3{Enter}');
    await esperarFilas(1);
    await user.keyboard('4+5{Enter}');
    await esperarFilas(2);

    await user.click(usar('$ 5'));
    await waitFor(() => expect(visor().resultado).toBe('5'));
    await user.keyboard('{Control>}z{/Control}');
    await esperarVisor({ operacion: '4 + 5 =', resultado: '9', mensaje: 'Se deshizo el último paso.' });
    expect(filas()).toEqual([fila(BASICA, '4 + 5', '$ 9'), fila(BASICA, '2 + 3', '$ 5')]);
  });
});

describe('Borrar el historial (CU-08)', () => {
  it('confirma con el conteo, Cancelar devuelve el foco y confirmar vacía la lista sin que Deshacer la restaure', async () => {
    const { user, recargar } = abrir([DOS_MAS_TRES, CUATRO_MAS_CINCO]);
    await user.keyboard('2+3{Enter}');
    await esperarFilas(1);
    await user.keyboard('4+5{Enter}');
    await esperarFilas(2);

    await user.click(within(historial()).getByRole('button', { name: 'Borrar' }));
    const confirmacion = within(historial()).getByRole('alertdialog', { name: 'Confirmar borrado' });
    expect(texto(confirmacion, 'span')).toBe('¿Borrar los 2 cálculos del historial? No se puede deshacer.');
    expect(within(confirmacion).getAllByRole('button').map(boton => boton.textContent)).toEqual([
      'Borrar historial',
      'Cancelar',
    ]);
    const cancelar = within(confirmacion).getByRole('button', { name: 'Cancelar' });
    await waitFor(() => expect(document.activeElement).toBe(cancelar));

    await user.click(cancelar);
    expect(within(historial()).queryByRole('alertdialog')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(botonBorrar()));
    expect(filas()).toHaveLength(2);
    expect(entradasGuardadas()).toHaveLength(2);

    await user.click(within(historial()).getByRole('button', { name: 'Borrar' }));
    await user.click(within(historial()).getByRole('button', { name: 'Borrar historial' }));
    expect(within(historial()).queryByRole('alertdialog')).toBeNull();
    expect(filas()).toEqual([]);
    expect(texto(historial(), '.empty')).toBe(VACIO);
    expect(contador()).toBe('');
    expect(botonBorrar()).toBeNull();
    await waitFor(() => expect(aviso()).toEqual({ texto: 'Historial borrado', visible: true }));
    expect(entradasGuardadas()).toEqual([]);

    // RN-18: Deshacer vuelve al paso anterior de la calculadora, no al historial borrado.
    await user.keyboard('{Control>}z{/Control}');
    await esperarVisor({ operacion: '4 + 5', resultado: '5', mensaje: 'Se deshizo el último paso.' });
    expect(filas()).toEqual([]);

    recargar();
    expect(filas()).toEqual([]);
    expect(texto(historial(), '.empty')).toBe(VACIO);
  });
});
