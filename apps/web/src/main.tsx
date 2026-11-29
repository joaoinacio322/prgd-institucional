import { createRoot } from 'react-dom/client';
import { lazy, Suspense } from 'react';
const App = lazy(() => import('./App'));
const PublicEventLanding = lazy(() => import('./pages/PublicEvent'));
import './styles.css';
const eventSlug = /^\/eventos\/([a-z0-9-]{1,100})\/?$/.exec(window.location.pathname)?.[1];
createRoot(document.getElementById('root')!).render(
  <Suspense
    fallback={
      <p className="loading" role="status">
        Carregando…
      </p>
    }
  >
    {eventSlug ? <PublicEventLanding slug={eventSlug} /> : <App />}
  </Suspense>,
);
