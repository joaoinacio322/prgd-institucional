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
const PublicEventRegistration = lazy(() => import('./pages/PublicEventRegistration'));
const PublicReceiptPage = lazy(() => import('./pages/PublicReceiptPage'));
const ValidatorPage = lazy(() => import('./pages/ValidatorPage'));
const EventReportPdfPreview = lazy(() => import('./pages/EventReportPdfPreview'));
const reportPdfPath = /^\/relatorios\/eventos\/([^/]+)\/pdf\/?$/.exec(location.pathname);
const validatorPath = !reportPdfPath
  ? /^\/validador\/([^/]+)\/?$/.exec(location.pathname)
  : null;
const publicReceiptPath =
  !reportPdfPath && !validatorPath
    ? /^\/inscricoes\/([^/]+)\/comprovante\/?$/.exec(location.pathname)
    : null;
const publicRegPath =
  !reportPdfPath && !validatorPath && !publicReceiptPath
    ? /^\/eventos\/([^/]+)\/inscricao\/?$/.exec(location.pathname)
    : null;
const publicPath =
  !reportPdfPath && !validatorPath && !publicReceiptPath && !publicRegPath
    ? /^\/eventos\/([^/]+)\/?$/.exec(location.pathname)
    : null;

createRoot(document.getElementById('root')!).render(
  <Suspense
    fallback={
      <p className="loading" role="status">
        Carregando…
      </p>
    }
  >
    {reportPdfPath ? (
      <EventReportPdfPreview eventId={reportPdfPath[1]} />
    ) : validatorPath ? (
      <ValidatorPage eventId={validatorPath[1]} />
    ) : publicReceiptPath ? (
      <PublicReceiptPage id={publicReceiptPath[1]} />
    ) : publicRegPath ? (
      <PublicEventRegistration slug={publicRegPath[1]} />
    ) : publicPath ? (
      <PublicEvent slug={publicPath[1]} />
    ) : (
      <App />
    )}
  </Suspense>,
);
