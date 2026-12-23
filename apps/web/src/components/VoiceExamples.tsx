/** Frases mínimas del dictado (CU-09, Lev. §6.6), como chips bajo la calculadora. */
const EXAMPLES = [
  'dos millones más IVA',
  'quince por ciento de ochenta mil',
  '850 mil menos 15 por ciento',
  'quitar IVA a 1.190.000',
  '120 horas por 45 mil',
  'un millón dividido en tres',
] as const;

export function VoiceExamples() {
  return (
    <div className="ejs">
      <span>Frases de ejemplo para probar el dictado:</span>
      {EXAMPLES.map(example => (
        <button key={example} className="ej">
          «{example}»
        </button>
      ))}
      <span>Simulan lo que se escucharía.</span>
    </div>
  );
}
