import { useEffect, useId, type ReactNode } from 'react';

export default function V4Dialog({
  title,
  subtitle,
  icon,
  tone = 'default',
  size = 'md',
  role = 'dialog',
  dismissOnEscape = true,
  dismissOnBackdrop = false,
  busy = false,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  icon?: string;
  tone?: 'default' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  role?: 'dialog' | 'alertdialog';
  dismissOnEscape?: boolean;
  dismissOnBackdrop?: boolean;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();

  useEffect(() => {
    if (!dismissOnEscape) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dismissOnEscape, busy, onClose]);

  const headerBadgeIcon = icon ?? (tone === 'danger' ? 'warning' : undefined);

  return (
    <div
      className="v4-modal-backdrop"
      role={role}
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={() => {
        if (dismissOnBackdrop && !busy) onClose();
      }}
    >
      <div
        className={`v4-dialog-sheet is-${size}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="v4-st-modal-head">
          <div className="v4-ficha-header-card">
            {headerBadgeIcon && (
              <span
                className={tone === 'danger' ? 'v4-warning-badge' : 'v4-org-avatar'}
                aria-hidden="true"
              >
                <span className="material-symbols-outlined">{headerBadgeIcon}</span>
              </span>
            )}
            <div className="v4-event-info">
              <h2 id={titleId} className="v4-agenda-row-title">
                {title}
              </h2>
              {subtitle && <span className="v4-event-meta">{subtitle}</span>}
            </div>
          </div>
          <button
            type="button"
            className="v4-st-modal-close"
            aria-label="Fechar modal"
            disabled={busy}
            onClick={onClose}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        <div className="v4-dialog-body">{children}</div>
      </div>
    </div>
  );
}
