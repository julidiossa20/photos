import { Link } from 'react-router-dom';
import { Panel } from '../core/Panel';

export function NotFoundPage() {
  return (
    <Panel>
      <h1>Página no encontrada</h1>
      <Link to="/">Volver al inicio</Link>
    </Panel>
  );
}
