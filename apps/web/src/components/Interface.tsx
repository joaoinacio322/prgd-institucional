import { useRef, useEffect, useState, type ReactNode, type FormEvent } from 'react';
import { X, AlertCircle, CheckCircle2, Sun, Moon, Plus, Minus } from 'lucide-react';
export const roleLabel = {
  admin: 'Administrador PRGD',
  grgd: 'Equipe GRGD',
  manager: 'Gestor do órgão',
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
    <header className="government-bar">
      <span>
        <Sun size={16} />
        Governo de Pernambuco
      </span>
      <div className="accessibility">
        <button aria-label="Diminuir tamanho da fonte" onClick={() => font(-5)}>
          <Minus size={12} />A
        </button>
        <button aria-label="Restaurar tamanho da fonte" onClick={() => font(0)}>
          A
        </button>
        <button aria-label="Aumentar tamanho da fonte" onClick={() => font(5)}>
          A<Plus size={12} />
        </button>
        <button
          aria-label="Alternar tema"
          aria-pressed={dark}
          title={dark ? 'Ativar modo claro' : 'Ativar modo noturno'}
          onClick={theme}
        >
          {dark ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
        </button>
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
  dismissOnBackdrop = true,
  dismissOnEscape = true,
  onUserEdit,
  role,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  dismissOnBackdrop?: boolean;
  dismissOnEscape?: boolean;
  onUserEdit?: () => void;
  role?: 'dialog' | 'alertdialog';
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    previous = useRef<HTMLElement | null>(null);
  useEffect(() => {
    previous.current = document.activeElement as HTMLElement;
    dialog.current?.showModal();
    return () => {
      dialog.current?.close();
      previous.current?.focus();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className="modal"
      role={role}
      onCancel={(event) => {
        event.preventDefault();
        if (dismissOnEscape) onClose();
      }}
      onClick={(e) => {
        if (e.target === dialog.current && dismissOnBackdrop) onClose();
        if (e.target instanceof Element && e.target.closest('[data-form-change]')) onUserEdit?.();
      }}
      onInputCapture={(e) => {
        if (!(e.target instanceof HTMLInputElement && e.target.type === 'search')) onUserEdit?.();
      }}
      onChangeCapture={(e) => {
        if (!(e.target instanceof HTMLInputElement && e.target.type === 'search')) onUserEdit?.();
      }}
    >
      <div className="modal-title">
        <h2>{title}</h2>
        <button aria-label="Fechar" className="icon" onClick={onClose}>
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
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
  const [dirty, setDirty] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  function requestClose() {
    if (busy) return;
    if (dirty) setConfirmDiscard(true);
    else onClose();
  }
  return (
    <>
      <Modal
        title={title}
        onClose={requestClose}
        dismissOnBackdrop={false}
        dismissOnEscape={false}
        onUserEdit={() => setDirty(true)}
      >
        {children}
      </Modal>
      {confirmDiscard && (
        <Modal
          title="Descartar alterações?"
          role="alertdialog"
          onClose={() => setConfirmDiscard(false)}
          dismissOnBackdrop={false}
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
export function Form({
  children,
  onSubmit,
  busy,
  submitLabel = 'Salvar',
  disabled = false,
}: {
  children: ReactNode;
  onSubmit: (data: FormData) => Promise<void>;
  busy: boolean;
  submitLabel?: string;
  disabled?: boolean;
}) {
  return (
    <form
      onSubmit={async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        await onSubmit(new FormData(e.currentTarget));
      }}
    >
      {children}
      <div className="form-actions">
        <button className="primary" disabled={busy || disabled}>
          {busy ? 'Salvando…' : submitLabel}
        </button>
      </div>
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
