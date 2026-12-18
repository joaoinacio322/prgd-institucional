import { useState, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
export const roleLabel = {
  admin: 'Administrador PRGD',
  grgd: 'Equipe GRGD',
  manager: 'Gestor de TIC',
};
export function GovernmentBar() {
  const [dark, setDark] = useState(() => localStorage.getItem('prgd-theme') === 'dark');
  function font(delta: number) {
    const current = Number(document.documentElement.dataset.font || '100');
    const size = delta === 0 ? 100 : Math.max(90, Math.min(125, current + delta));
    document.documentElement.dataset.font = String(size);
    document.documentElement.style.fontSize = size + '%';
  }
  function theme() {
    const next = !dark;
    setDark(next);
    document.documentElement.dataset.theme = next ? 'dark' : 'light';
    localStorage.setItem('prgd-theme', next ? 'dark' : 'light');
  }
  return (
    <header className="government-bar v4-govbar">
      <div className="v4-govbar-inner">
        <span className="v4-govbar-brand">
          <span className="material-symbols-outlined" aria-hidden="true">
            wb_sunny
          </span>
          Governo de Pernambuco
        </span>
        <div className="v4-govbar-controls" role="group" aria-label="Controles de acessibilidade">
          <button
            type="button"
            className="v4-govbar-btn"
            aria-label="Diminuir tamanho da fonte"
            onClick={() => font(-5)}
          >
            -A
          </button>
          <button
            type="button"
            className="v4-govbar-btn"
            aria-label="Restaurar tamanho da fonte"
            onClick={() => font(0)}
          >
            A
          </button>
          <button
            type="button"
            className="v4-govbar-btn"
            aria-label="Aumentar tamanho da fonte"
            onClick={() => font(5)}
          >
            A+
          </button>
          <span className="v4-govbar-divider" aria-hidden="true" />
          <button
            type="button"
            className="v4-govbar-btn v4-govbar-btn-icon"
            aria-label="Alternar tema"
            aria-pressed={dark}
            title={dark ? 'Ativar modo claro' : 'Ativar modo noturno'}
            onClick={theme}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              {dark ? 'light_mode' : 'dark_mode'}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
export function ErrorNotice({ message }: { message: string }) {
  return message ? (
    <div className="notice error" role="alert">
      <AlertCircle size={18} />
      <span>{message}</span>
    </div>
  ) : null;
}
export function Success({ message }: { message: string }) {
  return message ? (
    <div className="notice success" role="status">
      <CheckCircle2 size={18} />
      {message}
    </div>
  ) : null;
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
export function inputValue(data: FormData, key: string) {
  return String(data.get(key) || '').trim();
}
export function formatDate(value: string) {
  return new Date(value).toLocaleString('pt-BR', {
    timeZone: 'America/Recife',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
