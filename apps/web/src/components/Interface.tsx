import { useRef, useEffect, useState, type ReactNode, type FormEvent } from 'react';
import { X, AlertCircle, CheckCircle2, Sun, Moon, Plus, Minus } from 'lucide-react';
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
export function Modal({
  title,
  children,
  onClose,
  dismissOnBackdrop = false,
  dismissOnEscape = false,
  confirmOnDirty = true,
  role,
  className = '',
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  dismissOnBackdrop?: boolean;
  dismissOnEscape?: boolean;
  confirmOnDirty?: boolean;
  role?: 'dialog' | 'alertdialog';
  className?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    previous = useRef<HTMLElement | null>(null);
  const [dirty, setDirty] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  function requestClose() {
    if (confirmOnDirty && dirty) setConfirmDiscard(true);
    else onClose();
  }
  useEffect(() => {
    previous.current = document.activeElement as HTMLElement;
    dialog.current?.showModal();
    return () => {
      dialog.current?.close();
      previous.current?.focus();
    };
  }, []);
  return (
    <>
      <dialog
        ref={dialog}
        className={'modal' + (className ? ' ' + className : '')}
        role={role}
        aria-label={title}
        onCancel={(event) => {
          // O cancelamento de uma confirmação interna não fecha o diálogo de origem.
          event.stopPropagation();
          event.preventDefault();
          if (dismissOnEscape) requestClose();
        }}
        onClick={(e) => {
          if (e.target === dialog.current && dismissOnBackdrop) requestClose();
          if (
            e.target instanceof Element &&
            e.target.closest('dialog') === dialog.current &&
            e.target.closest('[data-form-change]')
          )
            setDirty(true);
        }}
        onInputCapture={(e) => {
          if (
            e.target instanceof Element &&
            e.target.closest('dialog') === dialog.current &&
            !(e.target instanceof HTMLInputElement && e.target.type === 'search')
          )
            setDirty(true);
        }}
        onChangeCapture={(e) => {
          if (
            e.target instanceof Element &&
            e.target.closest('dialog') === dialog.current &&
            !(e.target instanceof HTMLInputElement && e.target.type === 'search')
          )
            setDirty(true);
        }}
      >
        <div className="modal-title">
          <h2>{title}</h2>
          <button aria-label="Fechar" className="icon" onClick={requestClose}>
            <X size={20} />
          </button>
        </div>
        {children}
      </dialog>
      {confirmDiscard && (
        <Modal
          title="Descartar alterações?"
          role="alertdialog"
          confirmOnDirty={false}
          onClose={() => setConfirmDiscard(false)}
        >
          <p>Tem certeza de que deseja fechar? As informações preenchidas serão perdidas.</p>
          <div className="form-actions">
            <button className="secondary" type="button" onClick={() => setConfirmDiscard(false)}>
              Cancelar
            </button>
            <button className="primary" type="button" onClick={onClose}>
              Sim, fechar
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
export function ProtectedModal({
  title,
  children,
  onClose,
  busy = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  busy?: boolean;
}) {
  return (
    <Modal title={title} onClose={() => !busy && onClose()}>
      {children}
    </Modal>
  );
}
export function Form({
  children,
  onSubmit,
  busy,
  submitLabel = 'Salvar',
  disabled = false,
  hideSubmit = false,
  hidden = false,
}: {
  children: ReactNode;
  onSubmit: (data: FormData) => Promise<void>;
  busy: boolean;
  submitLabel?: string;
  disabled?: boolean;
  hideSubmit?: boolean;
  hidden?: boolean;
}) {
  return (
    <form
      hidden={hidden}
      onSubmit={async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        await onSubmit(new FormData(e.currentTarget));
      }}
    >
      {children}
      {!hideSubmit && (
        <div className="form-actions">
          <button className="primary" disabled={busy || disabled}>
            {busy ? 'Salvando…' : submitLabel}
          </button>
        </div>
      )}
    </form>
  );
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
