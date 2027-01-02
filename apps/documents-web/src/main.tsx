import { nativeStartRedirect } from '@photos/native';
import { mountNativeShell } from '@photos/native/shell';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { api } from './api';
import '@photos/ui/theme.css';
import './documents.css';

const root = document.getElementById('root');
if (!root) throw new Error('Falta el elemento raíz');
if (!nativeStartRedirect()) {
  mountNativeShell('documents', api);
  createRoot(root).render(
    <StrictMode>
      <BrowserRouter basename="/documents">
        <App />
      </BrowserRouter>
    </StrictMode>,
  );
}
