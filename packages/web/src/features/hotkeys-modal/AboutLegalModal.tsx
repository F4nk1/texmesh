import React, { useEffect } from 'react';
import { useI18n } from '../../texmesh/i18n/I18nContext.js';

export const AboutLegalModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t } = useI18n();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="ol-modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-dialog modal-md" onClick={(e) => e.stopPropagation()}>
        <div className="modal-content">
          <div className="modal-header">
            <h3 className="modal-title h5 mb-0 d-flex align-items-center gap-2">
              <img src="/favicon.svg" alt="TeXMesh" style={{ width: '22px', height: '22px' }} />
              <span>{t('dash.aboutLicense')}</span>
            </h3>
            <button type="button" className="btn-close" aria-label={t('common.close')} onClick={onClose} />
          </div>
          <div className="modal-body d-flex flex-column gap-3 small">
            <div className="d-flex align-items-center gap-3">
              <img
                src="/texmesh-icon.jpg"
                alt="TeXMesh emblem"
                className="rounded border"
                style={{ width: '64px', height: '64px', objectFit: 'cover' }}
              />
              <div>
                <div className="fw-bold fs-6">TeXMesh</div>
                <div className="text-muted">
                  Local-First Collaborative LaTeX · Dynamic N-Host Pool
                </div>
                <div className="text-muted" style={{ fontSize: '12px' }}>
                  Licensed under GNU Affero General Public License v3.0 (AGPL-3.0)
                </div>
              </div>
            </div>

            <div
              className="p-3 rounded border"
              style={{
                backgroundColor: 'var(--bg-secondary-themed)',
                borderColor: 'var(--border-primary-themed)',
              }}
            >
              <div className="fw-semibold mb-1">Fork &amp; Modification Notice (AGPLv3 §5)</div>
              <p className="mb-0">
                TeXMesh is a modified, independent open-source derivative based on{' '}
                <a
                  href="https://github.com/overleaf/overleaf"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Overleaf Community Edition
                </a>{' '}
                (copyright Overleaf / ShareLaTeX contributors, licensed under GNU AGPL-3.0). Modified
                in 2026 by the TeXMesh maintainers to replace the microservice backend with a
                Local-First Yjs CRDT + SQLite WAL architecture, Cloudflare D1 leader election, and
                sandboxed delegated LaTeX compilation.
              </p>
            </div>

            <div
              className="p-3 rounded border"
              style={{
                backgroundColor: 'var(--bg-secondary-themed)',
                borderColor: 'var(--border-primary-themed)',
              }}
            >
              <div className="fw-semibold mb-1">Corresponding Source Code (AGPLv3 §13)</div>
              <div className="d-flex flex-wrap gap-2 mt-2">
                <a
                  href="https://github.com/F4nk1/texmesh"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-outline-primary btn-sm"
                >
                  Source Repository (GitHub)
                </a>
                <a
                  href="https://github.com/F4nk1/texmesh/blob/main/LICENSE"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-outline-secondary btn-sm"
                >
                  GNU AGPL-3.0 License
                </a>
                <a
                  href="https://github.com/F4nk1/texmesh/blob/main/NOTICE.md"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-outline-secondary btn-sm"
                >
                  NOTICE &amp; Attributions
                </a>
              </div>
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
              {t('common.close')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
