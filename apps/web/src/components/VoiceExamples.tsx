const PHRASES = [
  'dos millones más IVA',
  'quince por ciento de ochenta mil',
  '850 mil menos 15 por ciento',
  'quitar IVA a 1.190.000',
  '120 horas por 45 mil',
  'un millón dividido en tres',
];

export function VoiceExamples({ onSelect }: { onSelect: (phrase: string) => void }) {
  return (
    <div className="ejs">
      <span>Frases de ejemplo para probar el dictado:</span>
      {PHRASES.map((phrase) => (
        <button key={phrase} type="button" className="ej" onClick={() => onSelect(phrase)}>
          {`«${phrase}»`}
        </button>
      ))}
      <span>Simulan lo que se escucharía.</span>
    </div>
  );
}
