import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type {
  CalculationRequest,
  CalculationResponse,
  CalculationResult,
} from '@test-app/contracts';
import App from './App';
import type { CalculationPort } from './services/calculationPort';

// ---------- puerto de prueba ----------

const ok = (result: CalculationResult): CalculationResponse => ({ ok: true, result });
const basic = (value: number, expression = ''): CalculationResponse =>
  ok({ kind: 'basica', expression, value });

const VAT_ADDED = ok({
  kind: 'iva',
  expression: '$ 1.000.000 + IVA 19%',
  value: 1190000,
  breakdown: { direction: 'add', net: 1000000, vat: 190000, total: 1190000 },
});
const VAT_REMOVED = ok({
  kind: 'iva',
  expression: '$ 1.190.000 − IVA 19%',
  value: 1000000,
  breakdown: { direction: 'remove', net: 1000000, vat: 190000, total: 1190000 },
});
const DISCOUNTED = ok({
  kind: 'dto',
  expression: '850.000 − 15%',
  value: 722500,
  breakdown: { base: 850000, percent: 15, discount: 127500, total: 722500 },
});

type Respond = (request: CalculationRequest) => CalculationResponse | Promise<CalculationResponse>;

/** Responde lo indicado al confirmar. La vista previa de un único número es ese número. */
const answering =
  (response: CalculationResponse): Respond =>
  (request) => {
    if (request.operation !== 'preview') return response;
    const numbers = request.tokens.filter((token) => typeof token === 'number');
    return basic(numbers.length === 1 ? numbers[0] : 0);
  };

function renderApp(respond?: Respond) {
  const confirmed: CalculationRequest[] = [];
  const port: CalculationPort | undefined = respond && {
    calculate: async (request) => {
      if (request.operation !== 'preview') confirmed.push(request);
      return respond(request);
    },
  };
  render(
    <StrictMode>
      <App calculationPort={port} />
    </StrictMode>,
  );
  return { confirmed };
}

function deferred() {
  let settle: (response: CalculationResponse) => void = () => {};
  const promise = new Promise<CalculationResponse>((done) => {
    settle = done;
  });
  return { promise, settle };
}

// ---------- interacción y lectura de la pantalla ----------

function query(selector: string): Element {
  const element = document.querySelector(selector);
  if (!element) throw new Error(`Falta ${selector}`);
  return element;
}

const key = (value: string, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(document.body, { key: value, ...init });
const type = (keys: string) => [...keys].forEach((value) => key(value));
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const click = (...names: (string | RegExp)[]) =>
  names.forEach((name) => fireEvent.click(button(name)));

const display = () => query('.res').textContent;
const expression = () => query('.expr').textContent?.trimEnd();
const message = () => query('.msg').textContent;
const breakdownRows = () =>
  [...document.querySelectorAll('.desg-row')].map((row) => ({
    label: row.children[0].textContent,
    amount: row.children[1].textContent,
    highlighted: row.classList.contains('tot'),
  }));

// ---------- maqueta: se analiza como texto, sin ejecutar sus scripts ----------

const SRC = dirname(fileURLToPath(import.meta.url));
const read = (path: string) => readFileSync(resolve(SRC, path), 'utf8');
const MOCKUP_HTML = read('../../../prototipo/design/maqueta.html');
const mockup = new DOMParser().parseFromString(MOCKUP_HTML, 'text/html');

const COMPARED_ATTRIBUTES = [
  'aria-label',
  'aria-live',
  'aria-atomic',
  'aria-hidden',
  'role',
  'title',
  'alt',
  'href',
];

/** Estructura, clases, textos y nombres accesibles, sin ids ni espacios de formato. */
function outline(element: Element | null): unknown {
  if (!element) return null;
  const text = [...element.childNodes]
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent)
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  return {
    tag: element.tagName.toLowerCase(),
    classes: [...element.classList].sort(),
    text,
    attributes: Object.fromEntries(
      COMPARED_ATTRIBUTES.filter((name) => element.hasAttribute(name)).map((name) => [
        name,
        element.getAttribute(name),
      ]),
    ),
    children: [...element.children].map(outline),
  };
}

describe('fidelidad con maqueta.html', () => {
  it.each(['header', 'h1', '.disp', '.copy', '.iva', '.hist-f', '.toast'])(
    'reproduce la estructura y los textos de %s',
    (selector) => {
      const expected = mockup.querySelector(selector);
      expect(expected).not.toBeNull();
      renderApp();
      expect(outline(document.querySelector(selector))).toEqual(outline(expected));
    },
  );

  it('usa el logo original completo', () => {
    const original = /<img src="(data:image\/png;base64,[^"]+)"/.exec(MOCKUP_HTML)?.[1];
    expect(original).toMatch(/^data:image\/png;base64,/);
    renderApp();
    // Comparación booleana: un fallo no vuelca el Base64 en el log.
    expect(query('header img').getAttribute('src') === original).toBe(true);
  });

  it('usa los símbolos SVG originales', () => {
    renderApp();
    const originals = [...mockup.querySelectorAll('symbol')];
    expect(originals.length).toBeGreaterThan(0);
    const different = originals
      .filter((symbol) => !document.getElementById(symbol.id)?.isEqualNode(symbol))
      .map((symbol) => symbol.id);
    expect(different).toEqual([]);
  });

  it('conserva las reglas CSS, incluidos foco, 860 px, 600 px y movimiento reducido', () => {
    const compact = (css: string) => css.replace(/\/\*.*?\*\//gs, '').replace(/\s+/g, '');
    const styles = compact(read('styles.css'));
    const missing = (mockup.querySelector('style')?.textContent ?? '')
      .split('\n')
      .filter((line) => !styles.includes(compact(line)));
    expect(styles).toContain('@media(max-width:860px)');
    expect(missing).toEqual([]);
  });

  it('carga Montserrat desde el mismo origen', () => {
    const index = new DOMParser().parseFromString(read('../index.html'), 'text/html');
    const font = (page: Document) =>
      page.querySelector('link[rel="stylesheet"][href*="Montserrat"]')?.getAttribute('href');
    expect(font(mockup)).toContain('family=Montserrat');
    expect(font(index)).toBe(font(mockup));
  });

  it('ordena y nombra las 20 teclas', () => {
    renderApp();
    const names = [...document.querySelectorAll('.pad button')].map(
      (element) => element.getAttribute('aria-label') ?? element.textContent,
    );
    expect(names).toEqual([
      'Borrar todo (Esc)',
      'Borrar último (Retroceso)',
      'Porcentaje (%)',
      'Dividir (/)',
      '7',
      '8',
      '9',
      'Multiplicar (*)',
      '4',
      '5',
      '6',
      'Restar (-)',
      '1',
      '2',
      '3',
      'Sumar (+)',
      'Deshacer (Ctrl + Z)',
      '0',
      'Coma decimal (, o .)',
      'Calcular (Enter)',
    ]);
  });

  it('muestra el historial vacío sin la acción Borrar', () => {
    renderApp();
    const panel = screen.getByRole('region', { name: 'Historial' });
    expect(panel.querySelector('.empty')?.textContent).toBe(
      'Aún no hay cálculosCada resultado queda aquí para que sepas de dónde salió y puedas reutilizarlo.',
    );
    expect(within(panel).queryByRole('button', { name: 'Borrar' })).toBeNull();
  });
});

describe('operación básica', () => {
  // 1234567 no es 2 + 3: demuestra que la cifra viene del puerto.
  const RESULT = basic(1234567, '2 + 3');

  it('calcula con los botones y muestra la respuesta del puerto', async () => {
    const { confirmed } = renderApp(answering(RESULT));
    click('2', 'Sumar (+)', '3');
    expect(display()).toBe('3');
    expect(expression()).toBe('2 + 3');

    click('Calcular (Enter)');
    await waitFor(() => expect(display()).toBe('1.234.567'));
    expect(expression()).toBe('2 + 3 =');
    expect(message()).toBe('');
    expect(button('Copiar $ 1.234.567').disabled).toBe(false);
    expect(button(/plano$/).textContent).toBe('1234567plano');
    expect(confirmed).toEqual([{ operation: 'evaluate', tokens: [2, '+', 3] }]);
  });

  it('muestra un resultado con decimales en formato chileno', async () => {
    renderApp(answering(basic(333333.33333333, '1.000.000 ÷ 3')));
    type('1000000/3=');
    await waitFor(() => expect(display()).toBe('333.333,33'));
    expect(button('Copiar 333.333,33').disabled).toBe(false);
    expect(button(/plano$/).textContent).toBe('333333,33plano');
  });

  it('tras un resultado, un operador encadena', async () => {
    const { confirmed } = renderApp(answering(RESULT));
    type('2+3=');
    await waitFor(() => expect(display()).toBe('1.234.567'));
    type('*4');
    expect(expression()).toBe('1.234.567 × 4');
    key('Enter');
    await waitFor(() => expect(confirmed).toHaveLength(2));
    expect(confirmed[1]).toEqual({ operation: 'evaluate', tokens: [1234567, '*', 4] });
  });

  it('tras un resultado, un dígito inicia una operación nueva', async () => {
    renderApp(answering(RESULT));
    type('2+3=');
    await waitFor(() => expect(display()).toBe('1.234.567'));
    key('7');
    expect(display()).toBe('7');
    expect(expression()).toBe('7');
  });

  it('tras un resultado, % pide una operación y retroceso limpia', async () => {
    renderApp(answering(RESULT));
    type('2+3=');
    await waitFor(() => expect(display()).toBe('1.234.567'));
    key('%');
    expect(message()).toBe('Elige una operación antes de %.');
    expect(display()).toBe('1.234.567');
    key('Backspace');
    expect(display()).toBe('0');
    expect(expression()).toBe('');
  });

  it('muestra el resultado parcial del puerto con un operador pendiente', async () => {
    renderApp(() => basic(98765));
    type('2+3+');
    await waitFor(() => expect(display()).toBe('98.765'));
    expect(expression()).toBe('2 + 3 +');
  });

  it('no calcula una operación incompleta', async () => {
    const { confirmed } = renderApp(answering(RESULT));
    type('2*=');
    expect(message()).toBe('Falta un número después de ×.');
    expect(query('.msg').classList.contains('err')).toBe(true);
    expect(query('.msg use').getAttribute('href')).toBe('#alert');

    type('3=');
    await waitFor(() => expect(display()).toBe('1.234.567'));
    expect(confirmed).toEqual([{ operation: 'evaluate', tokens: [2, '*', 3] }]);
  });

  it('la división por cero bloquea la copia hasta corregir', async () => {
    renderApp(answering({ ok: false, error: { code: 'DIVISION_BY_ZERO' } }));
    type('1/0=');
    await waitFor(() => expect(display()).toBe('No se puede dividir por cero.'));
    expect(query('.res').classList.contains('err')).toBe(true);
    expect(message()).toBe('Revisa la operación o presiona C para empezar de nuevo.');
    expect(button(/^Copiar/).disabled).toBe(true);
    expect(button(/plano$/).disabled).toBe(true);

    key('z', { ctrlKey: true });
    expect(display()).toBe('0');
    expect(expression()).toBe('1 ÷ 0');
    expect(button(/^Copiar/).disabled).toBe(false);
  });
});

describe('IVA y descuento', () => {
  it('agrega IVA, muestra el desglose y permite deshacerlo', async () => {
    const { confirmed } = renderApp(answering(VAT_ADDED));
    type('1000000');
    click(/^\+ IVA/);
    await waitFor(() => expect(display()).toBe('1.190.000'));
    expect(expression()).toBe('$ 1.000.000 + IVA 19% =');
    expect(query('.desg-h').textContent).toBe(
      'Agregaste IVA a un monto netoClic en una cifra para copiarla',
    );
    expect(breakdownRows()).toEqual([
      { label: 'Neto', amount: '$ 1.000.000', highlighted: false },
      { label: 'IVA 19%', amount: '$ 190.000', highlighted: false },
      { label: 'Total', amount: '$ 1.190.000', highlighted: true },
    ]);
    ['Copiar Neto', 'Copiar IVA 19%', 'Copiar Total'].forEach((name) => button(name));
    expect(confirmed).toEqual([{ operation: 'add-vat', tokens: [1000000] }]);

    click('Deshacer (Ctrl + Z)');
    expect(display()).toBe('1.000.000');
    expect(expression()).toBe('1.000.000');
    expect(breakdownRows()).toEqual([]);
    expect(message()).toBe('Se deshizo el último paso.');
    expect(query('.msg').classList.contains('ok')).toBe(true);
  });

  it('quita IVA y resalta el neto', async () => {
    const { confirmed } = renderApp(answering(VAT_REMOVED));
    type('1190000');
    click(/^− IVA/);
    await waitFor(() => expect(display()).toBe('1.000.000'));
    expect(query('.desg-h').textContent).toContain('Quitaste el IVA a un monto total');
    expect(breakdownRows()).toEqual([
      { label: 'Neto', amount: '$ 1.000.000', highlighted: true },
      { label: 'IVA 19%', amount: '$ 190.000', highlighted: false },
      { label: 'Total', amount: '$ 1.190.000', highlighted: false },
    ]);
    expect(confirmed).toEqual([{ operation: 'remove-vat', tokens: [1190000] }]);
  });

  it('pide un monto completo y distinto de cero', async () => {
    renderApp(answering({ ok: false, error: { code: 'ZERO_AMOUNT' } }));
    key('i');
    expect(message()).toBe('Ingresa un monto antes de usar IVA.');
    type('0i');
    await waitFor(() => expect(message()).toBe('Ingresa un monto distinto de cero.'));
    expect(display()).toBe('0');
  });

  it('guía el descuento, lo marca y muestra su desglose', async () => {
    const { confirmed } = renderApp(answering(DISCOUNTED));
    type('850000');
    click(/^Descuento/);
    await waitFor(() =>
      expect(message()).toBe('Ingresa el % de descuento sobre $ 850.000 y presiona ='),
    );
    expect(button(/^Descuento/).classList.contains('sel')).toBe(true);

    type('15=');
    await waitFor(() => expect(display()).toBe('722.500'));
    expect(button(/^Descuento/).classList.contains('sel')).toBe(false);
    expect(query('.desg-h').textContent).toContain('Descuento 15%');
    expect(breakdownRows()).toEqual([
      { label: 'Monto base', amount: '$ 850.000', highlighted: false },
      { label: 'Descuento 15%', amount: '− $ 127.500', highlighted: false },
      { label: 'Total con descuento', amount: '$ 722.500', highlighted: true },
    ]);
    expect(confirmed).toEqual([{ operation: 'discount', tokens: [850000], percent: 15 }]);
  });

  it('aplica el descuento sobre una operación en curso', async () => {
    renderApp((request) =>
      request.operation === 'discount' || request.tokens.includes('%')
        ? DISCOUNTED
        : basic(850000),
    );
    type('800000+50000');
    click(/^Descuento/);
    await waitFor(() =>
      expect(message()).toBe('Ingresa el % de descuento sobre $ 850.000 y presiona ='),
    );
    type('15=');
    await waitFor(() => expect(display()).toBe('722.500'));
  });

  it('retroceso sobre el operador desmarca el descuento', async () => {
    renderApp(answering(DISCOUNTED));
    type('850000D');
    await waitFor(() => expect(button(/^Descuento/).classList.contains('sel')).toBe(true));
    key('Backspace');
    expect(button(/^Descuento/).classList.contains('sel')).toBe(false);
    expect(display()).toBe('850.000');
  });
});

describe('teclado físico (RN-19)', () => {
  it.each([
    ['2+3', 'Enter', [2, '+', 3]],
    ['9-4', '=', [9, '-', 4]],
    ['6*7', 'Enter', [6, '*', 7]],
    ['6x7', 'Enter', [6, '*', 7]],
    ['8/2', 'Enter', [8, '/', 2]],
    ['1,5+2.5', 'Enter', [1.5, '+', 2.5]],
    ['200+10%', 'Enter', [200, '+', 10, '%']],
  ])('%s y %s envía la operación una sola vez', async (keys, confirm, tokens) => {
    const { confirmed } = renderApp(answering(basic(54321)));
    type(keys);
    key(confirm);
    await waitFor(() => expect(display()).toBe('54.321'));
    expect(confirmed).toEqual([{ operation: 'evaluate', tokens }]);
  });

  it.each([
    ['i', false, 'add-vat', VAT_ADDED, '1.190.000'],
    ['I', true, 'remove-vat', VAT_REMOVED, '1.000.000'],
  ])('%s usa el atajo de IVA', async (shortcut, shiftKey, operation, response, shown) => {
    const { confirmed } = renderApp(answering(response));
    type('50');
    key(shortcut, { shiftKey });
    await waitFor(() => expect(display()).toBe(shown));
    expect(confirmed).toEqual([{ operation, tokens: [50] }]);
  });

  it.each(['Escape', 'Delete'])('%s limpia y Ctrl + Z lo deshace', (clearKey) => {
    renderApp();
    type('12');
    key('Backspace');
    expect(display()).toBe('1');
    key(clearKey);
    expect(display()).toBe('0');
    key('z', { ctrlKey: true });
    expect(display()).toBe('1');
  });

  it('no captura combinaciones del navegador', () => {
    renderApp();
    key('5', { ctrlKey: true });
    key('6', { altKey: true });
    key('7');
    expect(display()).toBe('7');
  });

  it('Enter sobre un botón enfocado no calcula además de pulsarlo', async () => {
    const { confirmed } = renderApp(answering(basic(54321)));
    type('2+3');
    fireEvent.keyDown(button('4'), { key: 'Enter' });
    click('4');
    expect(display()).toBe('34');
    key('Enter');
    await waitFor(() => expect(display()).toBe('54.321'));
    expect(confirmed).toEqual([{ operation: 'evaluate', tokens: [2, '+', 34] }]);
  });

  it('no actúa con un diálogo abierto', () => {
    renderApp();
    key('1');
    const dialog = document.createElement('dialog');
    dialog.setAttribute('open', '');
    document.body.append(dialog);
    key('5');
    key('Escape');
    key('z', { ctrlKey: true });
    expect(display()).toBe('1');

    dialog.remove();
    key('5');
    expect(display()).toBe('15');
  });
});

describe('copiar', () => {
  function stubClipboard(writeText: (text: string) => Promise<void>) {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  }

  it('copia el valor del visor y cada cifra del desglose', async () => {
    const copied: string[] = [];
    stubClipboard(async (text) => {
      copied.push(text);
    });
    renderApp(answering(VAT_ADDED));
    type('1000000i');
    await waitFor(() => expect(display()).toBe('1.190.000'));

    click('Copiar $ 1.190.000');
    await waitFor(() => expect(query('.toast.show').textContent).toBe('Copiado: $ 1.190.000'));
    click('Copiar IVA 19%');
    key('C', { ctrlKey: true, shiftKey: true });
    await waitFor(() => expect(query('.toast.show').textContent).toBe('Copiado: 1190000'));
    expect(copied).toEqual(['$ 1.190.000', '$ 190.000', '1190000']);
  });

  it('avisa si el navegador no permite copiar', async () => {
    stubClipboard(() => Promise.reject(new Error('denegado')));
    renderApp();
    key('c', { ctrlKey: true });
    await waitFor(() =>
      expect(message()).toBe('No se pudo copiar. Selecciona el número y usa Ctrl + C.'),
    );
    expect(document.querySelector('.toast.show')).toBeNull();
  });
});

describe('puerto asíncrono', () => {
  it('lo tecleado mientras se calcula se aplica sobre el resultado', async () => {
    const pending = deferred();
    renderApp((request) => (request.operation === 'preview' ? basic(0) : pending.promise));
    type('2+3=*4');
    await act(async () => pending.settle(basic(1234567, '2 + 3')));
    expect(display()).toBe('4');
    expect(expression()).toBe('1.234.567 × 4');
  });

  it('un resultado tardío no pisa lo que se limpió', async () => {
    const pending = deferred();
    renderApp((request) => (request.operation === 'preview' ? basic(0) : pending.promise));
    type('2+3=');
    key('Escape');
    await act(async () => pending.settle(basic(54321, '2 + 3')));
    expect(display()).toBe('0');
    expect(expression()).toBe('');
  });

  it('una vista previa tardía no pisa el número en edición', async () => {
    const pending = deferred();
    renderApp(() => pending.promise);
    type('2+3+4');
    await act(async () => pending.settle(basic(54321)));
    expect(display()).toBe('4');
    expect(expression()).toBe('2 + 3 + 4');
  });

  it.each<[string, Respond | undefined]>([
    ['sin motor conectado', undefined],
    ['si el motor falla', () => Promise.reject(new Error('sin conexión'))],
  ])('%s informa y no inventa resultados', async (_case, respond) => {
    renderApp(respond);
    type('2+3=');
    await waitFor(() => expect(message()).toMatch(/no está disponible/i));
    expect(display()).toBe('3');
    expect(expression()).toBe('2 + 3');

    key('Escape');
    expect(message()).toBe('');
    type('1000000i');
    await waitFor(() => expect(message()).toMatch(/no está disponible/i));
    expect(display()).toBe('1.000.000');
    expect(breakdownRows()).toEqual([]);
  });
});
