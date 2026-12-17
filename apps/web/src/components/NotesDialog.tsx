import { useState, type Ref } from 'react';
import { DialogHeader, closeOnBackdrop } from './ShortcutsDialog';

const SCOPE: [element: string, behavior: string, source: string][] = [
  ['Teclado y operaciones', 'Suma, resta, multiplicación, división, %, borrar (C y retroceso) y deshacer.', 'Levantamiento §6.1'],
  ['Atajos de IVA', '+ IVA (neto → total) y − IVA (total → neto) en un paso, con desglose neto, IVA 19% y total.', 'Levantamiento §6.2 · §8'],
  ['Descuento', 'Monto, Descuento, %, =. Muestra base, descuento y total. También funciona con − y %.', 'Levantamiento §6.3'],
  ['Historial', 'Lista de la sesión con tipo, hora, operación y resultado. Botón Usar para reutilizarlo.', 'Levantamiento §6.4 · §7'],
  ['Copiar', 'Un clic: formato chileno ($ 1.190.000) o número plano (1190000). También cada cifra del desglose.', 'Levantamiento §6.5'],
  ['Dictado', 'Botón de micrófono y tecla D. Entiende las frases de ejemplo y muestra lo que escuchó.', 'Levantamiento §6.6 · §8'],
  ['Lectura en voz alta', 'Interruptor en el encabezado. Lee el resultado o el desglose del IVA.', 'Levantamiento §6.7'],
  ['Teclado físico', 'Todas las acciones tienen tecla. Ver Atajos.', 'Levantamiento §6.8 · §8'],
  ['Acceso directo', 'Sin inicio de sesión ni pantalla previa.', 'Levantamiento §7'],
  ['Sin voz en el navegador', 'El micrófono se muestra deshabilitado con mensaje y todo sigue con teclado y mouse.', 'Levantamiento §7'],
];

const ASSUMPTIONS: [text: string, source?: string][] = [
  ['IVA fijo 19%, sin configuración.', 'Ficha, supuestos'],
  ['El historial vive en la pestaña: aguanta recargar y se borra al cerrarla. Máximo 50 cálculos.'],
  ['IVA y descuentos se redondean al peso. El cálculo interno usa decimales.'],
  ['La copia principal es formato chileno y la secundaria es número plano.'],
  ['La lectura en voz alta parte desactivada.'],
  ['Las teclas coma y punto escriben la coma decimal, como el punto del teclado numérico.'],
  ['El nombre visible es k-Calc.', 'Levantamiento, encabezado'],
];

const QUESTIONS = [
  '¿El punto del teclado debe ser coma decimal o separador de miles? Si no hay respuesta: coma decimal.',
  '¿El redondeo del IVA es al peso, con 0,5 hacia arriba? Si no hay respuesta: sí.',
  '¿La lectura en voz alta lee solo el total o también el desglose? Si no hay respuesta: desglose en IVA, total en el resto.',
  '¿Se usará también en el celular? Si no hay respuesta: diseño adaptable básico, foco en escritorio.',
  '¿El número plano lleva coma decimal (formato Excel chileno) o punto? Si no hay respuesta: coma.',
];

const ADJUSTMENT: [column: string, value: string][] = [
  ['#', '1'],
  ['Versión', 'v1'],
  ['Origen', 'UX'],
  ['Ajuste', 'Maqueta inicial desde la ficha de entendimiento y el Kabeli DS, en tema oscuro.'],
  ['Pantallas', 'Calculadora, historial, atajos'],
  ['Estado', 'Validada por Eduardo Aranda, 16-12-2026'],
];

function Source({ name }: { name: string }) {
  return <span className="src">{`[Fuente: ${name}]`}</span>;
}

function ScopeAndSources() {
  return (
    <>
      <p>
        Todo lo que ves en la maqueta sale del levantamiento del 16-12-2026 (Kalculadora.pdf).
        Diseño con el Kabeli Design System, tema oscuro.
      </p>
      <table className="stack">
        <thead>
          <tr>
            <th>Elemento</th>
            <th>Qué hace en la v1</th>
            <th>Fuente</th>
          </tr>
        </thead>
        <tbody>
          {SCOPE.map(([element, behavior, source]) => (
            <tr key={element}>
              <td data-l="Elemento">{element}</td>
              <td data-l="Qué hace en la v1">{behavior}</td>
              <td data-l="Fuente">
                <Source name={source} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Fuera de alcance</h3>
      <ul>
        <li>
          Usuarios y contraseñas. <Source name="Levantamiento §7" />
        </li>
        <li>
          Conversión a UF, dólar u otras monedas. <Source name="Levantamiento §7" />
        </li>
        <li>
          Guardar datos en un servidor. <Source name="Levantamiento §7" />
        </li>
      </ul>
      <h3>Estados incluidos</h3>
      <ul>
        <li>Vacío: historial sin cálculos.</li>
        <li>
          Error: división por cero, operación incompleta, más de 15 dígitos, dictado no entendido,
          voz no disponible, copia fallida.
        </li>
        <li>Éxito: copiado (aviso abajo), deshacer, valor reutilizado.</li>
        <li>Escuchando: micrófono activo con texto en vivo.</li>
      </ul>
    </>
  );
}

function AssumptionsAndQuestions() {
  return (
    <>
      <h3>Supuestos que usa la v1</h3>
      <ol>
        {ASSUMPTIONS.map(([text, source]) => (
          <li key={text}>
            <span className="tag">SUPUESTO</span> {text}
            {source && (
              <>
                {' '}
                <Source name={source} />
              </>
            )}
          </li>
        ))}
      </ol>
      <h3>Preguntas para el cliente (no bloqueantes)</h3>
      <ol>
        {QUESTIONS.map((question) => (
          <li key={question}>{question}</li>
        ))}
      </ol>
    </>
  );
}

function AdjustmentLog() {
  return (
    <>
      <table className="stack">
        <thead>
          <tr>
            {ADJUSTMENT.map(([column]) => (
              <th key={column}>{column}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            {ADJUSTMENT.map(([column, value]) => (
              <td key={column} data-l={column}>
                {value}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
      <p style={{ fontSize: 14, color: 'var(--acero3)' }}>
        Fase A del proceso: iterar hasta que el cliente valide. Después vienen la documentación
        funcional, el WireFlow y el UI Kit.
      </p>
    </>
  );
}

const TABS = [
  { title: 'Alcance y fuentes', Content: ScopeAndSources },
  { title: 'Supuestos y preguntas', Content: AssumptionsAndQuestions },
  { title: 'Registro de ajustes', Content: AdjustmentLog },
];

/** Notas de la maqueta, sin sus ideas no aprobadas. Siempre abre en la primera pestaña. */
export function NotesDialog({ ref }: { ref: Ref<HTMLDialogElement> }) {
  const [selected, setSelected] = useState(0);
  const { Content } = TABS[selected];
  return (
    <dialog
      ref={ref}
      className="notes"
      aria-labelledby="dNT"
      onClick={closeOnBackdrop}
      onClose={() => setSelected(0)}
    >
      <DialogHeader id="dNT" title="Notas de la maqueta v1" />
      <div className="tabs" role="tablist">
        {TABS.map(({ title }, index) => (
          <button
            key={title}
            className="tab"
            role="tab"
            aria-selected={index === selected}
            onClick={() => setSelected(index)}
          >
            {title}
          </button>
        ))}
      </div>
      <div className="db">
        <Content />
      </div>
    </dialog>
  );
}
