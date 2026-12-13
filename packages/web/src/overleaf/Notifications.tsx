import React, { useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import { MaterialIcon } from './MaterialIcon.js';

export type NoticeVariant = 'info' | 'success' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  variant: NoticeVariant;
  message: string;
  title?: string;
}

const VARIANT_ICON: Record<NoticeVariant, string> = {
  info: 'info',
  success: 'check_circle',
  warning: 'warning',
  error: 'error',
};

const VARIANT_CLASS: Record<NoticeVariant, string> = {
  info: 'notification-info',
  success: 'notification-success',
  warning: 'notification-warning',
  error: 'notification-error',
};

/**
 * Overleaf-authentic inline Notification banner using Overleaf's real `.notification` SCSS classes.
 */
export const NotificationBanner: React.FC<{
  variant: NoticeVariant;
  title?: string;
  message: string;
  onDismiss?: () => void;
  className?: string;
}> = ({ variant, title, message, onDismiss, className }) => {
  return (
    <div
      role="alert"
      className={classNames(
        'notification align-items-start gap-2 py-2 px-3',
        VARIANT_CLASS[variant],
        className
      )}
      style={{
        backgroundColor: `var(--notification-bg-${variant})`,
        border: `1px solid var(--notification-border-${variant})`,
        color: 'var(--notification-content-primary)',
        borderRadius: 'var(--border-radius-base)',
      }}
    >
      <MaterialIcon
        type={VARIANT_ICON[variant]}
        style={{
          color: `var(--notification-icon-${variant})`,
          fontSize: '20px',
          marginTop: '1px',
          flexShrink: 0,
        }}
      />
      <div className="flex-grow-1 small" style={{ lineHeight: 1.45 }}>
        {title && <div className="fw-semibold mb-1">{title}</div>}
        <div>{message}</div>
      </div>
      {onDismiss && (
        <button
          type="button"
          className="btn btn-sm p-0 border-0 bg-transparent d-inline-flex align-items-center"
          style={{ color: 'var(--notification-content-secondary)' }}
          aria-label="Dismiss"
          onClick={onDismiss}
        >
          <MaterialIcon type="close" style={{ fontSize: '18px' }} />
        </button>
      )}
    </div>
  );
};

/**
 * Overleaf-authentic floating Global Toasts stack (never shifts IDE layout).
 */
export const FloatingToastStack: React.FC<{
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div
      className="toast-container global-toasts"
      style={{ zIndex: 1090, maxWidth: '460px', width: 'calc(100vw - 32px)' }}
    >
      {toasts.map((t) => (
        <div key={t.id} className="toast-content shadow-lg rounded">
          <NotificationBanner
            variant={t.variant}
            title={t.title}
            message={t.message}
            onDismiss={() => onDismiss(t.id)}
          />
        </div>
      ))}
    </div>
  );
};

/**
 * Overleaf-styled confirmation dialog (replaces ugly native window.confirm).
 */
export const ConfirmModal: React.FC<{
  title: string;
  body: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}> = ({ title, body, confirmLabel = 'Confirm', danger = false, onConfirm, onCancel }) => {
  const [busy, setBusy] = useState(false);

  return (
    <div className="ol-modal-overlay" role="dialog" aria-modal="true" onClick={onCancel}>
      <div className="modal-dialog modal-sm" onClick={(e) => e.stopPropagation()}>
        <div className="modal-content">
          <div className="modal-header">
            <h3 className="modal-title h5 mb-0">{title}</h3>
            <button type="button" className="btn-close" aria-label="Close" onClick={onCancel} />
          </div>
          <div className="modal-body small">{body}</div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel} disabled={busy}>
              Cancel
            </button>
            <button
              type="button"
              className={`btn btn-sm ${danger ? 'btn-danger' : 'btn-primary'}`}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onConfirm();
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? 'Working…' : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/**
 * Overleaf-styled text prompt dialog (replaces ugly native window.prompt).
 */
export const InputModal: React.FC<{
  title: string;
  label: string;
  initialValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  onSubmit: (value: string) => void | Promise<void>;
  onCancel: () => void;
}> = ({
  title,
  label,
  initialValue = '',
  placeholder = '',
  confirmLabel = 'Save',
  onSubmit,
  onCancel,
}) => {
  const [value, setValue] = useState(initialValue);
  const [busy, setBusy] = useState(false);

  return (
    <div className="ol-modal-overlay" role="dialog" aria-modal="true" onClick={onCancel}>
      <div className="modal-dialog modal-sm" onClick={(e) => e.stopPropagation()}>
        <form
          className="modal-content"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!value.trim()) return;
            setBusy(true);
            try {
              await onSubmit(value.trim());
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="modal-header">
            <h3 className="modal-title h5 mb-0">{title}</h3>
            <button type="button" className="btn-close" aria-label="Close" onClick={onCancel} />
          </div>
          <div className="modal-body">
            <label className="form-label small fw-semibold">{label}</label>
            <input
              autoFocus
              type="text"
              required
              className="form-control"
              placeholder={placeholder}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !value.trim()}>
              {busy ? 'Saving…' : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/**
 * Overleaf-styled Upload Project (.zip) Modal with drag-and-drop, pre-validation & progress.
 */
export const UploadZipModal: React.FC<{
  title?: string;
  description?: string;
  onUpload: (file: File) => Promise<void>;
  onClose: () => void;
}> = ({
  title = 'Upload Project (.zip)',
  description = 'Drop a .zip archive containing your LaTeX project (from Overleaf or your computer). TeXMesh automatically detects the main .tex file and works even offline.',
  onUpload,
  onClose,
}) => {
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [busy, onClose]);

  const processFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.zip')) {
      setError('Please select a valid .zip file.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await onUpload(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload ZIP archive.');
      setBusy(false);
    }
  };

  return (
    <div className="ol-modal-overlay" role="dialog" aria-modal="true" onClick={() => !busy && onClose()}>
      <div className="modal-dialog modal-md" onClick={(e) => e.stopPropagation()}>
        <div className="modal-content">
          <div className="modal-header">
            <h3 className="modal-title h5 mb-0">{title}</h3>
            <button
              type="button"
              className="btn-close"
              aria-label="Close"
              disabled={busy}
              onClick={onClose}
            />
          </div>
          <div className="modal-body d-flex flex-column gap-3">
            <p className="small text-muted mb-0">{description}</p>

            {error && <NotificationBanner variant="error" message={error} onDismiss={() => setError(null)} />}

            <div
              className="rounded p-4 text-center"
              style={{
                border: `2px dashed ${dragging ? 'var(--green-60)' : 'var(--border-primary-themed)'}`,
                backgroundColor: dragging ? 'var(--bg-accent-03)' : 'var(--bg-secondary-themed)',
                cursor: busy ? 'wait' : 'pointer',
                transition: 'all 0.15s ease',
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                if (!busy) void processFile(e.dataTransfer.files?.[0]);
              }}
              onClick={() => !busy && inputRef.current?.click()}
            >
              <input
                ref={inputRef}
                type="file"
                accept=".zip,application/zip,application/x-zip-compressed"
                className="d-none"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  void processFile(file);
                }}
              />
              {busy ? (
                <div className="py-3 d-flex flex-column align-items-center gap-2">
                  <div className="spinner-border text-primary" role="status" />
                  <div className="small fw-semibold">Extracting and importing project files…</div>
                </div>
              ) : (
                <div className="py-2 d-flex flex-column align-items-center gap-2">
                  <MaterialIcon
                    type="folder_zip"
                    style={{ fontSize: '40px', color: 'var(--green-60)' }}
                  />
                  <div className="fw-semibold small">
                    Drag &amp; drop your .zip file here, or click to select
                  </div>
                  <button type="button" className="btn btn-primary btn-sm mt-1">
                    Select a .zip file
                  </button>
                </div>
              )}
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={onClose}>
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
