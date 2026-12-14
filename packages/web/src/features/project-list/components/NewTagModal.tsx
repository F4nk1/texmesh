import React from 'react';
import { useI18n } from '../../../texmesh/i18n/I18nContext.js';

export const TAG_SWATCHES = ['#138a07', '#2563eb', '#d97706', '#dc2626', '#7c3aed', '#0891b2', '#db2777'];

export const NewTagModal: React.FC<{
  name: string;
  color: string;
  onNameChange: (val: string) => void;
  onColorChange: (hex: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}> = ({ name, color, onNameChange, onColorChange, onSubmit, onClose }) => {
  const { t } = useI18n();

  return (
    <div className="ol-modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-dialog modal-sm" onClick={(e) => e.stopPropagation()}>
        <form className="modal-content" onSubmit={onSubmit}>
          <div className="modal-header">
            <h3 className="modal-title h5 mb-0">{t('dash.newTag')}</h3>
            <button type="button" className="btn-close" onClick={onClose} />
          </div>
          <div className="modal-body d-flex flex-column gap-3">
            <div>
              <label className="form-label small fw-semibold mb-1">{t('dash.tagName')}</label>
              <input
                autoFocus
                type="text"
                required
                className="form-control form-control-sm"
                value={name}
                onChange={(e) => onNameChange(e.target.value)}
              />
            </div>
            <div>
              <label className="form-label small fw-semibold mb-1">{t('dash.tagColor')}</label>
              <div className="d-flex gap-2">
                {TAG_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    className="rounded-circle border-0"
                    style={{
                      width: '24px',
                      height: '24px',
                      backgroundColor: hex,
                      outline: color === hex ? '2px solid var(--content-primary-themed)' : 'none',
                      outlineOffset: '2px',
                    }}
                    onClick={() => onColorChange(hex)}
                  />
                ))}
              </div>
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn btn-primary btn-sm">
              {t('common.create')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
