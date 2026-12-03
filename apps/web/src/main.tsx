import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AppRoutes } from './routes/AppRoutes';
import { SessionProvider } from './store/SessionProvider';
import './styles/global.css';

const container = document.getElementById('root');
if (!container) throw new Error('Falta el elemento raíz');
createRoot(container).render(
  <StrictMode>
    <BrowserRouter>
      <SessionProvider>
        <AppRoutes />
      </SessionProvider>
    </BrowserRouter>
  </StrictMode>,
);
