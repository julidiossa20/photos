import { nativeStartRedirect } from '@photos/native';
import { mountNativeShell } from '@photos/native/shell';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { api } from './client';
import '@photos/ui/theme.css';
import './style.css';

const root = document.getElementById('root');
if (!root) throw new Error('Falta el elemento raíz.');
if (!nativeStartRedirect()) {
  mountNativeShell('settings', api);
  createRoot(root).render(
    <BrowserRouter basename="/auth">
      <App />
    </BrowserRouter>,
  );
}
