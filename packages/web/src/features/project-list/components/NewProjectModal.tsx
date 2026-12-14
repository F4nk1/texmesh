import React from 'react';
import { MaterialIcon } from '../../../overleaf/MaterialIcon.js';
import { LATEX_TEMPLATES, type LatexStarterTemplate } from '../../../overleaf/templates.js';
import { useI18n } from '../../../texmesh/i18n/I18nContext.js';

export const NewProjectModal: React.FC<{
  selectedTemplate: LatexStarterTemplate;
  name: string;
  membersOnly: boolean;
  busy: boolean;
  onNameChange: (val: string) => void;
  onTemplateChange: (tpl: LatexStarterTemplate) => void;
  onMembersOnlyChange: (val: boolean) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}> = ({
  selectedTemplate,
  name,
  membersOnly,
  busy,
  onNameChange,
  onTemplateChange,
  onMembersOnlyChange,
  onSubmit,
  onClose,
}) => {
  const { locale, t } = useI18n();

  return (
    <div
      className="ol-modal-overlay"
      role="dialog"
      aria-modal="true"
      onClick={() => !busy && onClose()}
    >
      <div className="modal-dialog modal-md" onClick={(e) => e.stopPropagation()}>
        <form className="modal-content" onSubmit={onSubmit}>
          <div className="modal-header">
            <h3 className="modal-title h5 mb-0">{t('dash.createModalTitle')}</h3>
            <button type="button" className="btn-close" disabled={busy} onClick={onClose} />
          </div>
          <div className="modal-body d-flex flex-column gap-3">
            <div>
              <label className="form-label small fw-semibold mb-1">
                {t('dash.projectNameLabel')}
              </label>
              <input
                autoFocus
                type="text"
                required
                className="form-control"
                placeholder="My Research Paper"
                value={name}
                onChange={(e) => onNameChange(e.target.value)}
              />
            </div>
            <div>
              <label className="form-label small fw-semibold mb-1">{t('dash.templateLabel')}</label>
              <div className="d-flex flex-column gap-1">
                {LATEX_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    className="btn btn-sm text-start border p-2 d-flex align-items-start gap-2"
                    style={{
                      borderColor:
                        selectedTemplate.id === tpl.id
                          ? 'var(--green-60, #138a07)'
                          : 'var(--border-primary-themed)',
                      backgroundColor:
                        selectedTemplate.id === tpl.id
                          ? 'var(--bg-accent-03)'
                          : 'var(--bg-secondary-themed)',
                      color: 'var(--content-primary-themed)',
                    }}
                    onClick={() => onTemplateChange(tpl)}
                  >
                    <MaterialIcon type={tpl.icon} style={{ fontSize: '20px' }} />
                    <div>
                      <div className="fw-semibold small">{tpl.title[locale]}</div>
                      <div className="text-muted" style={{ fontSize: '11px' }}>
                        {tpl.description[locale]}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
            <div className="form-check">
              <input
                id="create-members-only"
                type="checkbox"
                className="form-check-input"
                checked={membersOnly}
                onChange={(e) => onMembersOnlyChange(e.target.checked)}
              />
              <label htmlFor="create-members-only" className="form-check-label small">
                {t('dash.membersOnlyReplication')}
              </label>
            </div>
          </div>
          <div className="modal-footer">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busy}
              onClick={onClose}
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={busy || !name.trim()}
            >
              {busy ? t('common.working') : t('common.create')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
