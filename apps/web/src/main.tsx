import '@fontsource/instrument-sans/400.css';
import '@fontsource/instrument-sans/500.css';
import '@fontsource/instrument-sans/600.css';
import '@fontsource/instrument-sans/700.css';
import '@fontsource/wix-madefor-display/600.css';
import '@fontsource/wix-madefor-display/700.css';
import '@fontsource/red-hat-mono/500.css';
import 'material-symbols/outlined.css';
import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import './styles/workspace-v4.css';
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
