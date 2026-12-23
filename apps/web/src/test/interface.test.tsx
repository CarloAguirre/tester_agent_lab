import { readFileSync } from 'node:fs';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  parseCalculationRequest,
  parseCalculationResponse,
  type CalculationRequest,
  type CalculationResponse,
} from '@test-app/contracts';
import App from '../App';
import type { CalculationPort } from '../calculator/calculationPort';

/*
 * Interfaz de k-Calc (KC.003) ejercida como la usa una persona: clics y teclas reales sobre la
 * app, con un puerto de cálculo de prueba que responde valores literales. Los textos esperados
 * son los de casos-de-uso.md y maqueta.html. La comparación de píxeles la hace ACC en KC.007.
 */

const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const MAQUETA = leer('../../../../prototipo/design/maqueta.html');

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

const OPERADORES: readonly string[] = ['+', '-', '*', '/'];

const clave = (solicitud: CalculationRequest) =>
  JSON.stringify([solicitud.operacion, solicitud.tokens, 'porcentaje' in solicitud ? solicitud.porcentaje : null]);

/**
 * Puerto de prueba: responde desde la tabla y registra cada solicitud. Una solicitud fuera del
 * contrato o no prevista vuelve como error con su detalle, que la app muestra y la prueba ve.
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
    if (conocida) return conocida[1];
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

function abrirCalculadora(respuestas: readonly Respuesta[] = []) {
  const { port, solicitudes } = puertoDePrueba(respuestas);
  const user = userEvent.setup();
  render(<App port={port} />);
  return {
    user,
    /** Solicitudes que calculan; las previsualizaciones quedan fuera. */
    calculos: () => solicitudes.filter(solicitud => solicitud.operacion !== 'previsualizar'),
  };
}

const calculadora = () => screen.getByRole('region', { name: 'Calculadora' });
const tecla = (nombre: string) => within(calculadora()).getByRole('button', { name: nombre });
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

function copia() {
  const [formato, plano] = [...calculadora().querySelectorAll<HTMLButtonElement>('.copy button')];
  return {
    formato: formato?.textContent ?? null,
    plano: plano?.textContent ?? null,
    habilitada: formato?.disabled === false && plano?.disabled === false,
  };
}

function desglose() {
  const panel = screen.queryByLabelText('Desglose');
  if (!panel) return null;
  return {
    encabezado: [...(panel.querySelector('.desg-h')?.children ?? [])].map(nodo => nodo.textContent),
    filas: [...panel.querySelectorAll('.desg-row')].map(fila => [
      fila.children[0]?.textContent,
      fila.children[1]?.textContent,
      fila.classList.contains('tot'),
      fila.querySelector('button')?.getAttribute('aria-label'),
    ]),
  };
}

const dialogo = (nombre: string) => screen.queryByRole('dialog', { name: nombre, hidden: true });
const abierto = (nombre: string) => dialogo(nombre)?.hasAttribute('open') ?? false;
const esperarDialogo = (nombre: string, esperado: boolean) =>
  waitFor(() => expect(abierto(nombre)).toBe(esperado));

describe('fidelidad con la maqueta', () => {
  it('abre directo en la calculadora con la estructura y los textos de la maqueta', () => {
    abrirCalculadora();
    const encabezado = screen.getByRole('banner');
    expect(encabezado.querySelector('.prod')?.textContent).toBe('k-CalcCalculadora interna');
    // .lbl es lo que el modo compacto (≤ 600 px) oculta; los íconos quedan.
    expect([...encabezado.querySelectorAll('button .lbl')].map(nodo => nodo.textContent)).toEqual([
      'Leer resultado',
      'Atajos',
      'Notas v1',
    ]);
    expect(within(encabezado).getByRole('button', { name: 'Leer resultado' }).getAttribute('aria-pressed')).toBe(
      'false',
    );
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Calcula, agrega o quita IVA y copia el resultado.',
    );

    expect(visor()).toEqual({ operacion: '', resultado: '0', mensaje: '' });
    expect(copia()).toEqual({ formato: 'Copiar $ 0', plano: '0plano', habilitada: true });

    const grupoIva = screen.getByRole('group', { name: 'Atajos de IVA y descuento' });
    expect(within(grupoIva).getAllByRole('button').map(boton => boton.textContent)).toEqual([
      '+ IVAneto → total',
      '− IVAtotal → neto',
      'Descuento% sobre monto',
    ]);

    const teclas = [...(calculadora().querySelector('.pad')?.querySelectorAll('button') ?? [])];
    expect(teclas.map(boton => boton.textContent)).toEqual([
      'C', '', '%', '÷',
      '7', '8', '9', '×',
      '4', '5', '6', '−',
      '1', '2', '3', '+',
      '', '0', ',', '=',
    ]);
    expect(teclas.map(boton => boton.getAttribute('aria-label') ?? boton.textContent)).toEqual([
      'Borrar todo (Esc)', 'Borrar último (Retroceso)', 'Porcentaje (%)', 'Dividir (/)',
      '7', '8', '9', 'Multiplicar (*)',
      '4', '5', '6', 'Restar (-)',
      '1', '2', '3', 'Sumar (+)',
      'Deshacer (Ctrl + Z)', '0', 'Coma decimal (, o .)', 'Calcular (Enter)',
    ]);

    // La maqueta es referencia: la app no la carga ni la incrusta.
    expect(document.querySelectorAll('iframe, frame, object, embed')).toHaveLength(0);
  });

  it('muestra el logo Kabeli idéntico al data URI de la maqueta', () => {
    const origen =
      /<header>\s*<img src="(data:image\/png;base64,[A-Za-z0-9+/]+=*)" alt="Kabeli">/.exec(MAQUETA)?.[1] ?? '';
    // Anclas de la extracción: el data URI completo, de principio a fin.
    expect(origen.startsWith('data:image/png;base64,iVBORw0KGgoAAAANSUhEUg')).toBe(true);
    expect(origen.endsWith('5ErkJggg==')).toBe(true);

    abrirCalculadora();
    const src = within(screen.getByRole('banner')).getByRole('img', { name: 'Kabeli' }).getAttribute('src') ?? '';
    expect(src.length).toBe(origen.length);
    expect(src === origen).toBe(true);
  });

  it('usa literalmente el CSS de la maqueta: colores, Montserrat, foco verde, columnas y movimiento reducido', () => {
    const cssMaqueta = /<style>\n([\s\S]*?)\n<\/style>/.exec(MAQUETA)?.[1] ?? '';
    // Anclas de la extracción: el bloque capturado trae las reglas que pide la aceptación.
    for (const regla of [
      '--verde:#2ce064',
      '--f:"Montserrat"',
      ':focus-visible{outline:2px solid var(--verde);outline-offset:2px}',
      'grid-template-columns:minmax(0,500px) minmax(0,1fr)',
      '@media(max-width:860px){main{grid-template-columns:minmax(0,1fr)}',
      '.prod span,.hdr-r .lbl{display:none}',
      '.k{min-height:52px}',
      '@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}',
    ]) {
      expect(cssMaqueta).toContain(regla);
    }
    expect(leer('../styles.css')).toContain(cssMaqueta);
  });

  it('carga Montserrat con los mismos enlaces de la maqueta y no publica la maqueta', () => {
    const enlaces = MAQUETA.match(/<link [^>]*fonts\.googleapis\.com[^>]*>/g) ?? [];
    expect(enlaces).toHaveLength(2);
    const indice = leer('../../index.html');
    for (const enlace of enlaces) expect(indice).toContain(enlace);
    expect(indice).toContain('<html lang="es">');
    expect(indice.includes('prototipo')).toBe(false);
  });
});

describe('ingreso con teclas en pantalla y teclado físico', () => {
  it('las teclas en pantalla ingresan dígitos, coma, operadores y %, y el resultado viene del motor', async () => {
    const { user, calculos } = abrirCalculadora([
      [previsualizar(['1.5', '+', '10', '%']), basica('1.65')],
      [evaluar(['1.5', '+', '10', '%']), basica('1.65')],
    ]);
    for (const nombre of ['1', 'Coma decimal (, o .)', '5']) await user.click(tecla(nombre));
    await esperarVisor({ operacion: '1,5', resultado: '1,5', mensaje: '' });

    await user.click(tecla('Multiplicar (*)'));
    await esperarVisor({ operacion: '1,5 ×', resultado: '1,5', mensaje: '' });
    await user.click(tecla('Sumar (+)'));
    await esperarVisor({ operacion: '1,5 +', resultado: '1,5', mensaje: '' });

    for (const nombre of ['1', '0', 'Porcentaje (%)']) await user.click(tecla(nombre));
    await esperarVisor({ operacion: '1,5 + 10%', resultado: '1,65', mensaje: '' });

    await user.click(tecla('Calcular (Enter)'));
    await esperarVisor({ operacion: '1,5 + 10% =', resultado: '1,65', mensaje: '' });
    expect(calculos()).toEqual([evaluar(['1.5', '+', '10', '%'])]);
    expect(copia()).toEqual({ formato: 'Copiar 1,65', plano: '1,65plano', habilitada: true });
  });

  it('el teclado físico ingresa dígitos con coma o punto decimal', async () => {
    const { user } = abrirCalculadora();
    await user.keyboard('1.5');
    await esperarVisor({ operacion: '1,5', resultado: '1,5', mensaje: '' });
    await user.keyboard('{Escape}2,25');
    await esperarVisor({ operacion: '2,25', resultado: '2,25', mensaje: '' });
  });

  it('el teclado físico ingresa + - * / x y %, y un segundo operador reemplaza al anterior', async () => {
    const { user, calculos } = abrirCalculadora([
      [previsualizar(['8', '+', '2', '%']), basica('8.16')],
      [evaluar(['8', '+', '2', '%']), basica('8.16')],
    ]);
    await user.keyboard('8x');
    await esperarVisor({ operacion: '8 ×', resultado: '8', mensaje: '' });
    await user.keyboard('-');
    await esperarVisor({ operacion: '8 −', resultado: '8', mensaje: '' });
    await user.keyboard('/');
    await esperarVisor({ operacion: '8 ÷', resultado: '8', mensaje: '' });
    await user.keyboard('*');
    await esperarVisor({ operacion: '8 ×', resultado: '8', mensaje: '' });
    await user.keyboard('+2%');
    await esperarVisor({ operacion: '8 + 2%', resultado: '8,16', mensaje: '' });
    await user.keyboard('{Enter}');
    await esperarVisor({ operacion: '8 + 2% =', resultado: '8,16', mensaje: '' });
    expect(calculos()).toEqual([evaluar(['8', '+', '2', '%'])]);
  });

  it('Enter sobre una tecla con foco la activa y no calcula', async () => {
    const { user, calculos } = abrirCalculadora([[evaluar(['2', '+', '7']), basica('9')]]);
    await user.keyboard('2+');
    const siete = tecla('7');
    await user.click(siete);
    expect(document.activeElement).toBe(siete);
    await user.keyboard('{Enter}');
    await esperarVisor({ operacion: '2 + 77', resultado: '77', mensaje: '' });
    expect(calculos()).toEqual([]);
  });
});

describe('mensajes ante entradas inválidas', () => {
  const CASOS: Array<[string, string, Respuesta[], Visor]> = [
    ['CU-01 A1: operación sin un número antes', '+', [], {
      operacion: '', resultado: '0', mensaje: 'Primero ingresa un número.',
    }],
    ['CU-01 A3: = con una operación al final', '9*{Enter}', [], {
      operacion: '9 ×', resultado: '9', mensaje: 'Falta un número después de ×.',
    }],
    ['CU-01 A5: el dígito 16 no se agrega', '1234567890123456', [], {
      operacion: '123.456.789.012.345', resultado: '123.456.789.012.345', mensaje: 'Máximo 15 dígitos por número.',
    }],
    ['CU-02 A1: IVA sin monto (I)', 'i', [], {
      operacion: '', resultado: '0', mensaje: 'Ingresa un monto antes de usar IVA.',
    }],
    ['CU-02 A1: IVA tras un operador (Mayús + I)', '5+{Shift>}I{/Shift}', [], {
      operacion: '5 +', resultado: '5', mensaje: 'Ingresa un monto antes de usar IVA.',
    }],
    ['CU-02 A2: IVA sobre cero', '0i', [[agregarIva(['0']), MONTO_CERO]], {
      operacion: '0', resultado: '0', mensaje: 'Ingresa un monto distinto de cero.',
    }],
    ['CU-04 A1: Descuento sin monto (Mayús + D)', '{Shift>}D{/Shift}', [], {
      operacion: '', resultado: '0', mensaje: 'Ingresa el monto y luego Descuento.',
    }],
    ['CU-05 A2: porcentaje sin número', '%', [], {
      operacion: '', resultado: '0', mensaje: 'Ingresa el porcentaje antes de %.',
    }],
    ['CU-05 A3: porcentaje justo después de un resultado', '2+3{Enter}%', [[evaluar(['2', '+', '3']), basica('5')]], {
      operacion: '2 + 3 =', resultado: '5', mensaje: 'Elige una operación antes de %.',
    }],
    ['CU-05 A4: dígito justo después de %', '15%3', [[previsualizar(['15', '%']), basica('0.15')]], {
      operacion: '15%', resultado: '0,15', mensaje: 'Después de % elige una operación.',
    }],
  ];

  it.each(CASOS)('%s', async (_caso, teclas, respuestas, esperado) => {
    const { user } = abrirCalculadora(respuestas);
    await user.keyboard(teclas);
    await esperarVisor(esperado);
    expect(calculadora().querySelector('.msg')?.classList.contains('err')).toBe(true);
  });

  it('CU-01 A4: dividir por cero muestra el error, deshabilita la copia y C lo limpia', async () => {
    const { user } = abrirCalculadora([[evaluar(['1', '/', '0']), DIVISION_POR_CERO]]);
    await user.keyboard('1/0{Enter}');
    await esperarVisor({
      operacion: '1 ÷ 0',
      resultado: 'No se puede dividir por cero.',
      mensaje: 'Revisa la operación o presiona C para empezar de nuevo.',
    });
    expect(calculadora().querySelector('.res')?.classList.contains('err')).toBe(true);
    expect(copia().habilitada).toBe(false);

    await user.keyboard('{Escape}');
    await esperarVisor({ operacion: '', resultado: '0', mensaje: '' });
    expect(copia().habilitada).toBe(true);
  });
});

describe('IVA y descuento', () => {
  it('CU-02: + IVA calcula en un paso y muestra el desglose de la maqueta', async () => {
    const { user, calculos } = abrirCalculadora([
      [agregarIva(['1000000']), ivaAgregado('1000000', '190000', '1190000')],
    ]);
    await user.keyboard('1000000');
    await user.click(screen.getByRole('button', { name: /^\+ IVA/ }));
    await esperarVisor({ operacion: '$ 1.000.000 + IVA 19% =', resultado: '1.190.000', mensaje: '' });
    expect(calculos()).toEqual([agregarIva(['1000000'])]);
    expect(desglose()).toEqual({
      encabezado: ['Agregaste IVA a un monto neto', 'Clic en una cifra para copiarla'],
      filas: [
        ['Neto', '$ 1.000.000', false, 'Copiar Neto'],
        ['IVA 19%', '$ 190.000', false, 'Copiar IVA 19%'],
        ['Total', '$ 1.190.000', true, 'Copiar Total'],
      ],
    });
    expect(copia()).toEqual({ formato: 'Copiar $ 1.190.000', plano: '1190000plano', habilitada: true });
  });

  it('CU-03: Mayús + I quita el IVA y resalta el neto', async () => {
    const { user, calculos } = abrirCalculadora([
      [quitarIva(['1190000']), ivaQuitado('1000000', '190000', '1190000')],
    ]);
    await user.keyboard('1190000{Shift>}I{/Shift}');
    await esperarVisor({ operacion: '$ 1.190.000 − IVA 19% =', resultado: '1.000.000', mensaje: '' });
    expect(calculos()).toEqual([quitarIva(['1190000'])]);
    expect(desglose()).toEqual({
      encabezado: ['Quitaste el IVA a un monto total', 'Clic en una cifra para copiarla'],
      filas: [
        ['Neto', '$ 1.000.000', true, 'Copiar Neto'],
        ['IVA 19%', '$ 190.000', false, 'Copiar IVA 19%'],
        ['Total', '$ 1.190.000', false, 'Copiar Total'],
      ],
    });
  });

  it('CU-04: Descuento queda marcado con su indicación y = aplica el porcentaje', async () => {
    const { user, calculos } = abrirCalculadora([
      [descuento(['850000'], '15'), dto('15', '850000', '127500', '722500')],
    ]);
    await user.keyboard('850000');
    const botonDescuento = screen.getByRole('button', { name: /^Descuento/ });
    expect(botonDescuento.classList.contains('sel')).toBe(false);

    await user.click(botonDescuento);
    const indicacion = 'Ingresa el % de descuento sobre $ 850.000 y presiona =';
    await esperarVisor({ operacion: '850.000 −', resultado: '850.000', mensaje: indicacion });
    expect(botonDescuento.classList.contains('sel')).toBe(true);

    await user.keyboard('15');
    await esperarVisor({ operacion: '850.000 − 15', resultado: '15', mensaje: indicacion });
    await user.keyboard('=');
    await esperarVisor({ operacion: '850.000 − 15% =', resultado: '722.500', mensaje: '' });
    expect(botonDescuento.classList.contains('sel')).toBe(false);
    expect(calculos()).toEqual([descuento(['850000'], '15')]);
    expect(desglose()).toEqual({
      encabezado: ['Descuento 15%', 'Clic en una cifra para copiarla'],
      filas: [
        ['Monto base', '$ 850.000', false, 'Copiar Monto base'],
        ['Descuento 15%', '− $ 127.500', false, 'Copiar Descuento 15%'],
        ['Total con descuento', '$ 722.500', true, 'Copiar Total con descuento'],
      ],
    });
  });
});

describe('corregir y deshacer (CU-11)', () => {
  it('Retroceso, con la tecla o el ícono, borra el último dígito u operador', async () => {
    const { user } = abrirCalculadora();
    await user.keyboard('123{Backspace}');
    await esperarVisor({ operacion: '12', resultado: '12', mensaje: '' });
    await user.click(tecla('Borrar último (Retroceso)'));
    await esperarVisor({ operacion: '1', resultado: '1', mensaje: '' });
    await user.keyboard('+');
    await esperarVisor({ operacion: '1 +', resultado: '1', mensaje: '' });
    await user.keyboard('{Backspace}');
    await esperarVisor({ operacion: '1', resultado: '1', mensaje: '' });
  });

  it('C, Esc y Supr dejan el visor en 0 y borran el mensaje', async () => {
    const { user } = abrirCalculadora();
    await user.keyboard('9*{Enter}');
    await esperarVisor({ operacion: '9 ×', resultado: '9', mensaje: 'Falta un número después de ×.' });
    await user.keyboard('{Escape}');
    await esperarVisor({ operacion: '', resultado: '0', mensaje: '' });

    await user.keyboard('4+{Enter}');
    await esperarVisor({ operacion: '4 +', resultado: '4', mensaje: 'Falta un número después de +.' });
    await user.keyboard('{Delete}');
    await esperarVisor({ operacion: '', resultado: '0', mensaje: '' });

    await user.keyboard('8');
    await esperarVisor({ operacion: '8', resultado: '8', mensaje: '' });
    await user.click(tecla('Borrar todo (Esc)'));
    await esperarVisor({ operacion: '', resultado: '0', mensaje: '' });
  });

  it('Deshacer, con el ícono o Ctrl + Z, vuelve al paso anterior a un IVA y avisa cuando no hay pasos', async () => {
    const { user } = abrirCalculadora([[agregarIva(['1000000']), ivaAgregado('1000000', '190000', '1190000')]]);
    await user.click(tecla('Deshacer (Ctrl + Z)'));
    await esperarVisor({ operacion: '', resultado: '0', mensaje: 'No hay nada que deshacer.' });

    await user.keyboard('1000000i');
    await esperarVisor({ operacion: '$ 1.000.000 + IVA 19% =', resultado: '1.190.000', mensaje: '' });
    await user.keyboard('{Control>}z{/Control}');
    await esperarVisor({ operacion: '1.000.000', resultado: '1.000.000', mensaje: 'Se deshizo el último paso.' });
    expect(calculadora().querySelector('.msg')?.classList.contains('ok')).toBe(true);
    expect(desglose()).toBeNull();
  });
});

describe('accesibilidad', () => {
  it('anuncia resultado, mensajes y avisos con aria-live y nombra los botones de solo ícono', () => {
    abrirCalculadora();
    const resultado = calculadora().querySelector('.res');
    expect([resultado?.getAttribute('aria-live'), resultado?.getAttribute('aria-atomic')]).toEqual(['polite', 'true']);
    expect(calculadora().querySelector('.msg')?.getAttribute('aria-live')).toBe('polite');
    expect(screen.getByRole('status').getAttribute('aria-live')).toBe('polite');

    const soloIcono = ['Dictar operación (tecla D)', 'Borrar último (Retroceso)', 'Deshacer (Ctrl + Z)'];
    expect(soloIcono.map(nombre => screen.getByRole('button', { name: nombre }).textContent)).toEqual(['', '', '']);
  });
});

describe('diálogos (CU-12)', () => {
  it('Atajos se abre con su botón o ? y se cierra con la X, Esc o un clic fuera', async () => {
    const { user } = abrirCalculadora();
    expect(abierto('Atajos de teclado')).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Atajos' }));
    await esperarDialogo('Atajos de teclado', true);
    const atajos = dialogo('Atajos de teclado')!;
    const teclasDe = (descripcion: string) =>
      [...(within(atajos).getByText(descripcion).nextElementSibling?.querySelectorAll('kbd') ?? [])].map(
        kbd => kbd.textContent,
      );
    expect(teclasDe('Calcular')).toEqual(['Enter', '=']);
    expect(teclasDe('Copiar como número plano')).toEqual(['Ctrl + Mayús + C']);
    await user.click(within(atajos).getByRole('button', { name: 'Cerrar' }));
    await esperarDialogo('Atajos de teclado', false);

    await user.keyboard('?');
    await esperarDialogo('Atajos de teclado', true);
    await user.keyboard('{Escape}');
    await esperarDialogo('Atajos de teclado', false);

    await user.click(screen.getByRole('button', { name: 'Atajos' }));
    await esperarDialogo('Atajos de teclado', true);
    await user.click(dialogo('Atajos de teclado')!);
    await esperarDialogo('Atajos de teclado', false);
  });

  it('los atajos no actúan con un diálogo abierto', async () => {
    const { user } = abrirCalculadora();
    await user.keyboard('5?');
    await esperarDialogo('Atajos de teclado', true);
    await user.keyboard('8i{Backspace}{Delete}{Shift>}D{/Shift}{Control>}z{/Control}');
    await esperarVisor({ operacion: '5', resultado: '5', mensaje: '' });

    await user.keyboard('{Escape}');
    await esperarDialogo('Atajos de teclado', false);
    await esperarVisor({ operacion: '5', resultado: '5', mensaje: '' });
    await user.keyboard('8');
    await esperarVisor({ operacion: '58', resultado: '58', mensaje: '' });
  });

  it('Notas v1 abre en su primera pestaña, cambia de pestaña y se cierra con Esc', async () => {
    const { user } = abrirCalculadora();
    await user.click(screen.getByRole('button', { name: 'Notas v1' }));
    await esperarDialogo('Notas de la maqueta v1', true);
    const notas = dialogo('Notas de la maqueta v1')!;
    const pestanas = () =>
      within(notas).getAllByRole('tab').map(tab => [tab.textContent, tab.getAttribute('aria-selected')]);
    expect(pestanas()).toEqual([
      ['Alcance y fuentes', 'true'],
      ['Supuestos y preguntas', 'false'],
      ['Registro de ajustes', 'false'],
    ]);

    await user.click(within(notas).getByRole('tab', { name: 'Supuestos y preguntas' }));
    expect(pestanas()).toEqual([
      ['Alcance y fuentes', 'false'],
      ['Supuestos y preguntas', 'true'],
      ['Registro de ajustes', 'false'],
    ]);
    expect(within(notas).getByRole('heading', { name: 'Supuestos que usa la v1' }).tagName).toBe('H3');

    await user.keyboard('{Escape}');
    await esperarDialogo('Notas de la maqueta v1', false);
  });
});

describe('historial', () => {
  it('vacío muestra los textos de la maqueta y oculta Borrar', () => {
    abrirCalculadora();
    const historial = screen.getByRole('region', { name: 'Historial' });
    expect(within(historial).getByRole('heading', { level: 2 }).textContent).toBe('Historial');
    expect(texto(historial, '.empty')).toBe(
      'Aún no hay cálculosCada resultado queda aquí para que sepas de dónde salió y puedas reutilizarlo.',
    );
    expect(texto(historial, '.hist-f')).toBe('El historial dura mientras esta pestaña esté abierta.');
    expect(texto(historial, '.cnt')).toBe('');
    expect(within(historial).queryByRole('button', { name: 'Borrar' })).toBeNull();
  });
});
