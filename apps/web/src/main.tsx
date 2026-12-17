import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createCalculationClient } from './api/calculation';
import App from './App';
import './styles.css';

const calculationClient = createCalculationClient();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App calculationPort={calculationClient} />
  </StrictMode>,
);
