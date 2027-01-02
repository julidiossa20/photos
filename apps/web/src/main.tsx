import { nativeStartRedirect } from '@photos/native';
import { mountNativeShell } from '@photos/native/shell';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AppRoutes } from './routes/AppRoutes';
import { api } from './services/api';
import { SessionProvider } from './store/SessionProvider';
import './styles/global.css';

const container = document.getElementById('root');
if (!container) throw new Error('Falta el elemento raíz');
if (!nativeStartRedirect()) {
  mountNativeShell('photos', api);
  createRoot(container).render(
    <StrictMode>
      <BrowserRouter>
        <SessionProvider>
          <AppRoutes />
        </SessionProvider>
      </BrowserRouter>
    </StrictMode>,
  );
}
