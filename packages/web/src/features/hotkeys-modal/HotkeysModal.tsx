import React, { useEffect } from 'react';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';
import { useI18n } from '../../texmesh/i18n/I18nContext.js';

export const HotkeysModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t } = useI18n();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const isMac =
    typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
  const mod = isMac ? '⌘' : 'Ctrl';

  const groups = [
    {
      title: 'Compile & Navigation',
      items: [
        { key: `${mod} + Enter`, desc: t('pdf.recompile') },
        { key: `${mod} + S`, desc: t('pdf.recompile') },
        { key: `${mod} + K`, desc: t('ide.commandPalette') },
        { key: `${mod} + Shift + M`, desc: t('ide.layoutFocus') },
        { key: 'Double-click PDF', desc: 'SyncTeX PDF → LaTeX' },
      ],
    },
    {
      title: 'Editing & Formatting',
      items: [
        { key: `${mod} + B`, desc: t('editor.bold') },
        { key: `${mod} + I`, desc: t('editor.italic') },
        { key: `${mod} + Z`, desc: t('editor.undo') },
        { key: `${mod} + Y`, desc: t('editor.redo') },
        { key: 'Ctrl + Space', desc: 'LaTeX Autocomplete' },
      ],
    },
    {
      title: 'Search & PDF',
      items: [
        { key: `${mod} + F`, desc: t('editor.toggleSearch') },
        { key: `${mod} + H`, desc: t('editor.searchReplace') },
        { key: `${mod} + Wheel`, desc: 'Zoom PDF' },
        { key: 'Esc', desc: t('common.close') },
      ],
    },
  ];

  return (
    <div className="ol-modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-dialog modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-content">
          <div className="modal-header">
            <h3 className="modal-title h5 mb-0 d-flex align-items-center gap-2">
              <MaterialIcon type="keyboard" style={{ fontSize: '20px' }} />
              <span>{t('ide.hotkeys')}</span>
            </h3>
            <button type="button" className="btn-close" aria-label={t('common.close')} onClick={onClose} />
          </div>
          <div className="modal-body">
            <div className="row g-3">
              {groups.map((g) => (
                <div key={g.title} className="col-md-4">
                  <div className="small fw-bold text-uppercase text-muted mb-2">{g.title}</div>
                  <div className="d-flex flex-column gap-2">
                    {g.items.map((item) => (
                      <div key={item.key} className="small">
                        <div>
                          <kbd style={{ fontSize: '11px' }}>{item.key}</kbd>
                        </div>
                        <div className="text-muted" style={{ fontSize: '12px' }}>
                          {item.desc}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
              {t('common.close')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
