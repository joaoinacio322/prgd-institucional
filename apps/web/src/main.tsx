import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
const App = lazy(() => import('./App'));
const PublicEvent = lazy(() => import('./pages/PublicEvent'));
const publicPath = /^\/eventos\/([^/]+)\/?$/.exec(location.pathname);

createRoot(document.getElementById('root')!).render(
  <Suspense
    fallback={
      <p className="loading" role="status">
        Carregando…
      </p>
    }
  >
    {publicPath ? <PublicEvent slug={publicPath[1]} /> : <App />}
  </Suspense>,
);
