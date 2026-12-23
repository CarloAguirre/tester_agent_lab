import { Icon } from './Icons';

/** Panel de historial (P-03) en su estado vacío; Borrar se oculta sin cálculos (CU-07, CU-08). */
export function HistoryPanel() {
  return (
    <section className="card hist" aria-labelledby="hT">
      <div className="hist-h">
        <Icon name="hist" />
        <h2 id="hT">Historial</h2>
        <span className="cnt" />
        <button className="ghost" hidden>
          <Icon name="trash" />
          Borrar
        </button>
      </div>
      <ol>
        <li className="empty">
          <Icon name="hist" />
          <b>Aún no hay cálculos</b>
          <span>Cada resultado queda aquí para que sepas de dónde salió y puedas reutilizarlo.</span>
        </li>
      </ol>
      <div />
      <div className="hist-f">El historial dura mientras esta pestaña esté abierta.</div>
    </section>
  );
}
