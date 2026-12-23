import { useState, type ReactNode, type RefObject } from 'react';
import { Icon } from './Icons';

/*
 * Notas de la maqueta v1 (CU-13, P-07): tres pestañas con los textos de maqueta.html. Se
 * conservan por la discrepancia documentada en el contrato de cálculo (KC.001).
 */

function Source({ children }: { children: string }) {
  return <span className="src">[Fuente: {children}]</span>;
}

function Tag({ children }: { children: string }) {
  return <span className="tag">{children}</span>;
}

/** Tabla que en modo compacto apila cada celda con el título de su columna (data-l). */
function StackTable({ headers, rows }: { headers: readonly string[]; rows: ReadonlyArray<readonly ReactNode[]> }) {
  return (
    <table className="stack">
      <thead>
        <tr>
          {headers.map(header => (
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

const SCOPE: ReadonlyArray<readonly [string, string, string]> = [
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

const TABS: ReadonlyArray<{ title: string; body: ReactNode }> = [
  {
    title: 'Alcance y fuentes',
    body: (
      <>
        <p>
          Todo lo que ves en la maqueta sale del levantamiento del 16-12-2026 (Kalculadora.pdf). Diseño con el Kabeli
          Design System, tema oscuro.
        </p>
        <StackTable
          headers={['Elemento', 'Qué hace en la v1', 'Fuente']}
          rows={SCOPE.map(([element, what, source]) => [element, what, <Source>{source}</Source>])}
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
            Error: división por cero, operación incompleta, más de 15 dígitos, dictado no entendido, voz no disponible,
            copia fallida.
          </li>
          <li>Éxito: copiado (aviso abajo), deshacer, valor reutilizado.</li>
          <li>Escuchando: micrófono activo con texto en vivo.</li>
        </ul>
      </>
    ),
  },
  {
    title: 'Supuestos y preguntas',
    body: (
      <>
        <h3>Supuestos que usa la v1</h3>
        <ol>
          <li>
            <Tag>SUPUESTO</Tag> IVA fijo 19%, sin configuración. <Source>Ficha, supuestos</Source>
          </li>
          <li>
            <Tag>SUPUESTO</Tag> El historial vive en la pestaña: aguanta recargar y se borra al cerrarla. Máximo 50
            cálculos.
          </li>
          <li>
            <Tag>SUPUESTO</Tag> IVA y descuentos se redondean al peso. El cálculo interno usa decimales.
          </li>
          <li>
            <Tag>SUPUESTO</Tag> La copia principal es formato chileno y la secundaria es número plano.
          </li>
          <li>
            <Tag>SUPUESTO</Tag> La lectura en voz alta parte desactivada.
          </li>
          <li>
            <Tag>SUPUESTO</Tag> Las teclas coma y punto escriben la coma decimal, como el punto del teclado numérico.
          </li>
          <li>
            <Tag>SUPUESTO</Tag> El nombre visible es k-Calc. <Source>Levantamiento, encabezado</Source>
          </li>
        </ol>
        <h3>Preguntas para el cliente (no bloqueantes)</h3>
        <ol>
          <li>¿El punto del teclado debe ser coma decimal o separador de miles? Si no hay respuesta: coma decimal.</li>
          <li>¿El redondeo del IVA es al peso, con 0,5 hacia arriba? Si no hay respuesta: sí.</li>
          <li>
            ¿La lectura en voz alta lee solo el total o también el desglose? Si no hay respuesta: desglose en IVA, total
            en el resto.
          </li>
          <li>
            ¿Se usará también en el celular? Si no hay respuesta: diseño adaptable básico, foco en escritorio.
          </li>
          <li>
            ¿El número plano lleva coma decimal (formato Excel chileno) o punto? Si no hay respuesta: coma.
          </li>
        </ol>
        <h3>Propuestas (no incluidas, esperan tu decisión)</h3>
        <StackTable
          headers={['Propuesta', 'Por qué', 'Impacto', 'Esfuerzo']}
          rows={[
            [
              <>
                <Tag>PROPUESTA</Tag> Nota por cálculo
              </>,
              'Escribir "Cotización Acme" junto a un resultado ataca de raíz el "no sé de dónde salió".',
              'Alto',
              'Bajo',
            ],
            [
              <>
                <Tag>PROPUESTA</Tag> Atajo horas × tarifa
              </>,
              'Los jefes de proyecto lo calculan cada semana (§3); hoy se resuelve con ×.',
              'Medio',
              'Bajo',
            ],
            [
              <>
                <Tag>PROPUESTA</Tag> Copiar todo el historial
              </>,
              'Pegar en un correo el detalle de cómo se llegó a una cifra.',
              'Medio',
              'Bajo',
            ],
          ]}
        />
      </>
    ),
  },
  {
    title: 'Registro de ajustes',
    body: (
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
          Fase A del proceso: iterar hasta que el cliente valide. Después vienen la documentación funcional, el WireFlow
          y el UI Kit.
        </p>
      </>
    ),
  },
];

/** Diálogo modal con pestañas. Vuelve a la primera al cerrarse, como la maqueta al abrir. */
export function NotesDialog({ dialogRef }: { dialogRef: RefObject<HTMLDialogElement | null> }) {
  const [selected, setSelected] = useState(0);
  return (
    <dialog
      ref={dialogRef}
      className="notes"
      aria-labelledby="dNT"
      onClose={() => setSelected(0)}
      onClick={event => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div className="dh">
        <h2 id="dNT">Notas de la maqueta v1</h2>
        <button className="ic" aria-label="Cerrar" onClick={() => dialogRef.current?.close()}>
          <Icon name="x" />
        </button>
      </div>
      <div className="tabs" role="tablist">
        {TABS.map((tab, index) => (
          <button
            key={tab.title}
            className="tab"
            role="tab"
            aria-selected={index === selected}
            onClick={() => setSelected(index)}
          >
            {tab.title}
          </button>
        ))}
      </div>
      <div className="db">{TABS[selected].body}</div>
    </dialog>
  );
}
