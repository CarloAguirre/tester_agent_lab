import { useState, type ReactNode } from 'react';
import { Dialog } from './ShortcutsDialog';

// Textos de maqueta.html. Las propuestas que se mencionan no están implementadas.

const Source = ({ children }: { children: string }) => (
  <span className="src">[Fuente: {children}]</span>
);
const Assumption = () => <span className="tag">SUPUESTO</span>;
const Proposal = () => <span className="tag">PROPUESTA</span>;

/** En pantallas angostas cada celda muestra su encabezado, que el CSS toma de `data-l`. */
function StackTable({ headers, rows }: { headers: string[]; rows: ReactNode[][] }) {
  return (
    <table className="stack">
      <thead>
        <tr>
          {headers.map((header) => (
            <th key={header}>{header}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((cells, row) => (
          <tr key={row}>
            {cells.map((cell, column) => (
              <td key={column} data-l={headers[column]}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const FEATURES: [string, string, string][] = [
  [
    'Teclado y operaciones',
    'Suma, resta, multiplicación, división, %, borrar (C y retroceso) y deshacer.',
    'Levantamiento §6.1',
  ],
  [
    'Atajos de IVA',
    '+ IVA (neto → total) y − IVA (total → neto) en un paso, con desglose neto, IVA 19% y total.',
    'Levantamiento §6.2 · §8',
  ],
  [
    'Descuento',
    'Monto, Descuento, %, =. Muestra base, descuento y total. También funciona con − y %.',
    'Levantamiento §6.3',
  ],
  [
    'Historial',
    'Lista de la sesión con tipo, hora, operación y resultado. Botón Usar para reutilizarlo.',
    'Levantamiento §6.4 · §7',
  ],
  [
    'Copiar',
    'Un clic: formato chileno ($ 1.190.000) o número plano (1190000). También cada cifra del desglose.',
    'Levantamiento §6.5',
  ],
  [
    'Dictado',
    'Botón de micrófono y tecla D. Entiende las frases de ejemplo y muestra lo que escuchó.',
    'Levantamiento §6.6 · §8',
  ],
  [
    'Lectura en voz alta',
    'Interruptor en el encabezado. Lee el resultado o el desglose del IVA.',
    'Levantamiento §6.7',
  ],
  [
    'Teclado físico',
    'Todas las acciones tienen tecla. Ver Atajos.',
    'Levantamiento §6.8 · §8',
  ],
  ['Acceso directo', 'Sin inicio de sesión ni pantalla previa.', 'Levantamiento §7'],
  [
    'Sin voz en el navegador',
    'El micrófono se muestra deshabilitado con mensaje y todo sigue con teclado y mouse.',
    'Levantamiento §7',
  ],
];

const Scope = () => (
  <>
    <p>
      Todo lo que ves en la maqueta sale del levantamiento del 16-12-2026 (Kalculadora.pdf). Diseño
      con el Kabeli Design System, tema oscuro.
    </p>
    <StackTable
      headers={['Elemento', 'Qué hace en la v1', 'Fuente']}
      rows={FEATURES.map(([element, behavior, source]) => [
        element,
        behavior,
        <Source>{source}</Source>,
      ])}
    />
    <h3>Fuera de alcance</h3>
    <ul>
      <li>
        Usuarios y contraseñas. <Source>Levantamiento §7</Source>
      </li>
      <li>
        Conversión a UF, dólar u otras monedas. <Source>Levantamiento §7</Source>
      </li>
      <li>
        Guardar datos en un servidor. <Source>Levantamiento §7</Source>
      </li>
    </ul>
    <h3>Estados incluidos</h3>
    <ul>
      <li>Vacío: historial sin cálculos.</li>
      <li>
        Error: división por cero, operación incompleta, más de 15 dígitos, dictado no entendido, voz
        no disponible, copia fallida.
      </li>
      <li>Éxito: copiado (aviso abajo), deshacer, valor reutilizado.</li>
      <li>Escuchando: micrófono activo con texto en vivo.</li>
    </ul>
  </>
);

const Assumptions = () => (
  <>
    <h3>Supuestos que usa la v1</h3>
    <ol>
      <li>
        <Assumption /> IVA fijo 19%, sin configuración. <Source>Ficha, supuestos</Source>
      </li>
      <li>
        <Assumption /> El historial vive en la pestaña: aguanta recargar y se borra al cerrarla.
        Máximo 50 cálculos.
      </li>
      <li>
        <Assumption /> IVA y descuentos se redondean al peso. El cálculo interno usa decimales.
      </li>
      <li>
        <Assumption /> La copia principal es formato chileno y la secundaria es número plano.
      </li>
      <li>
        <Assumption /> La lectura en voz alta parte desactivada.
      </li>
      <li>
        <Assumption /> Las teclas coma y punto escriben la coma decimal, como el punto del teclado
        numérico.
      </li>
      <li>
        <Assumption /> El nombre visible es k-Calc. <Source>Levantamiento, encabezado</Source>
      </li>
    </ol>
    <h3>Preguntas para el cliente (no bloqueantes)</h3>
    <ol>
      <li>
        ¿El punto del teclado debe ser coma decimal o separador de miles? Si no hay respuesta: coma
        decimal.
      </li>
      <li>¿El redondeo del IVA es al peso, con 0,5 hacia arriba? Si no hay respuesta: sí.</li>
      <li>
        ¿La lectura en voz alta lee solo el total o también el desglose? Si no hay respuesta:
        desglose en IVA, total en el resto.
      </li>
      <li>
        ¿Se usará también en el celular? Si no hay respuesta: diseño adaptable básico, foco en
        escritorio.
      </li>
      <li>
        ¿El número plano lleva coma decimal (formato Excel chileno) o punto? Si no hay respuesta:
        coma.
      </li>
    </ol>
    <h3>Propuestas (no incluidas, esperan tu decisión)</h3>
    <StackTable
      headers={['Propuesta', 'Por qué', 'Impacto', 'Esfuerzo']}
      rows={[
        [
          <>
            <Proposal /> Nota por cálculo
          </>,
          'Escribir "Cotización Acme" junto a un resultado ataca de raíz el "no sé de dónde salió".',
          'Alto',
          'Bajo',
        ],
        [
          <>
            <Proposal /> Atajo horas × tarifa
          </>,
          'Los jefes de proyecto lo calculan cada semana (§3); hoy se resuelve con ×.',
          'Medio',
          'Bajo',
        ],
        [
          <>
            <Proposal /> Copiar todo el historial
          </>,
          'Pegar en un correo el detalle de cómo se llegó a una cifra.',
          'Medio',
          'Bajo',
        ],
      ]}
    />
  </>
);

const Changes = () => (
  <>
    <StackTable
      headers={['#', 'Versión', 'Origen', 'Ajuste', 'Pantallas', 'Estado']}
      rows={[
        [
          '1',
          'v1',
          'UX',
          'Maqueta inicial desde la ficha de entendimiento y el Kabeli DS, en tema oscuro.',
          'Calculadora, historial, atajos',
          'Validada por Eduardo Aranda, 16-12-2026',
        ],
      ]}
    />
    <p style={{ fontSize: 14, color: 'var(--acero3)' }}>
      Fase A del proceso: iterar hasta que el cliente valide. Después vienen la documentación
      funcional, el WireFlow y el UI Kit.
    </p>
  </>
);

const TABS = [
  { label: 'Alcance y fuentes', Content: Scope },
  { label: 'Supuestos y preguntas', Content: Assumptions },
  { label: 'Registro de ajustes', Content: Changes },
];

export function NotesDialog({ onClose }: { onClose: () => void }) {
  const [selected, setSelected] = useState(0);
  const { Content } = TABS[selected];

  return (
    <Dialog titleId="dNT" title="Notas de la maqueta v1" className="notes" onClose={onClose}>
      <div className="tabs" role="tablist">
        {TABS.map(({ label }, index) => (
          <button
            key={label}
            type="button"
            className="tab"
            role="tab"
            aria-selected={index === selected}
            onClick={() => setSelected(index)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="db">
        <Content />
      </div>
    </Dialog>
  );
}
