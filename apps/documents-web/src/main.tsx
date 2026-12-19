import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import '@photos/ui/theme.css';
import './documents.css';

const root = document.getElementById('root');
if (!root) throw new Error('Falta el elemento raíz');
createRoot(root).render(
  <StrictMode>
    <BrowserRouter basename="/documents">
      <App />
    </BrowserRouter>
  </StrictMode>,
);
