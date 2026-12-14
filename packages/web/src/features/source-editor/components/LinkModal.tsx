import React, { useEffect, useState } from 'react';
import { useI18n } from '../../../texmesh/i18n/I18nContext.js';

export const LinkModal: React.FC<{
  initialText?: string;
  onInsert: (latex: string) => void;
  onClose: () => void;
}> = ({ initialText = '', onInsert, onClose }) => {
  const { t } = useI18n();
  const [url, setUrl] = useState('https://');
  const [text, setText] = useState(initialText);

  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [onClose]);

  return (
    <div className="ol-modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-dialog modal-sm" onClick={(e) => e.stopPropagation()}>
        <form
          className="modal-content"
          onSubmit={(e) => {
            e.preventDefault();
            if (!url.trim()) return;
            const labelText = text.trim() || url.trim();
            onInsert(`\\href{${url.trim()}}{${labelText}}`);
            onClose();
          }}
        >
          <div className="modal-header">
            <h3 className="modal-title h5 mb-0">{t('editor.insertLink')}</h3>
            <button type="button" className="btn-close" aria-label={t('common.close')} onClick={onClose} />
          </div>
          <div className="modal-body d-flex flex-column gap-2">
            <div>
              <label className="form-label small fw-semibold mb-1">URL</label>
              <input
                autoFocus
                type="url"
                required
                className="form-control form-control-sm"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            </div>
            <div>
              <label className="form-label small fw-semibold mb-1">Display text</label>
              <input
                type="text"
                className="form-control form-control-sm"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Link text"
              />
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn btn-primary btn-sm">
              {t('common.confirm')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
