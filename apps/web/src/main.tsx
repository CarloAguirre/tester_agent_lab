import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createCalculationClient } from './api/calculate';
import App from './App';
import './styles.css';

const port = createCalculationClient();

createRoot(document.getElementById('root')!).render(<StrictMode><App port={port} /></StrictMode>);
