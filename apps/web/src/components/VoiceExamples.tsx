const EXAMPLES = [
  'dos millones más IVA',
  'quince por ciento de ochenta mil',
  '850 mil menos 15 por ciento',
  'quitar IVA a 1.190.000',
  '120 horas por 45 mil',
  'un millón dividido en tres',
];

export function VoiceExamples({ onPhrase }: { onPhrase: (phrase: string) => void }) {
  return (
    <div className="ejs">
      <span>Frases de ejemplo para probar el dictado:</span>
      {EXAMPLES.map((phrase) => (
        <button key={phrase} className="ej" onClick={() => onPhrase(phrase)}>
          {`«${phrase}»`}
        </button>
      ))}
      <span>Simulan lo que se escucharía.</span>
    </div>
  );
}
