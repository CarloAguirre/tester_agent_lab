import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { httpCalculationPort } from './calculator/calculationPort';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App port={httpCalculationPort} />
  </StrictMode>,
);
