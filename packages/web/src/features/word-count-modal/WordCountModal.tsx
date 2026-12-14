import React, { useEffect, useMemo, useState } from 'react';
import { countLatexWords } from '@texmesh/latex-core';
import { useI18n } from '../../texmesh/i18n/I18nContext.js';

export const WordCountModal: React.FC<{
  mainFile: string;
  loadAllDocsMap: () => Promise<Record<string, string>>;
  fallbackDocsMap: Record<string, string>;
  onClose: () => void;
}> = ({ mainFile, loadAllDocsMap, fallbackDocsMap, onClose }) => {
  const { t } = useI18n();
  const [docsMap, setDocsMap] = useState<Record<string, string>>(fallbackDocsMap);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    void loadAllDocsMap()
      .then((all) => {
        if (!cancelled) setDocsMap({ ...fallbackDocsMap, ...all });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [loadAllDocsMap, fallbackDocsMap]);

  const report = useMemo(() => countLatexWords(docsMap, mainFile), [mainFile, docsMap]);

  return (
    <div className="ol-modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-dialog modal-md" onClick={(e) => e.stopPropagation()}>
        <div className="modal-content">
          <div className="modal-header">
            <h3 className="modal-title h5 mb-0">{t('wc.title')}</h3>
            <button type="button" className="btn-close" aria-label={t('common.close')} onClick={onClose} />
          </div>
          <div className="modal-body">
            <p className="small text-muted mb-3">
              {t('settings.mainDoc')}: <code>{mainFile}</code>
              {loading && <span className="ms-2">({t('common.loading')})</span>}
            </p>
            <dl className="row mb-2 small">
              <dt className="col-8">{t('wc.wordsText')}</dt>
              <dd className="col-4 text-end fw-bold">{report.textWords}</dd>
              <dt className="col-8">{t('wc.wordsHeaders')}</dt>
              <dd className="col-4 text-end fw-semibold">{report.headerWords}</dd>
              <dt className="col-8">{t('wc.wordsCaptions')}</dt>
              <dd className="col-4 text-end fw-semibold">{report.captionWords}</dd>
              <dt className="col-8">{t('wc.headersCount')}</dt>
              <dd className="col-4 text-end fw-semibold">{report.headers}</dd>
              <dt className="col-8">{t('wc.floatsCount')}</dt>
              <dd className="col-4 text-end fw-semibold">{report.floats}</dd>
              <dt className="col-8">{t('wc.mathInline')}</dt>
              <dd className="col-4 text-end fw-semibold">{report.mathInline}</dd>
              <dt className="col-8">{t('wc.mathDisplay')}</dt>
              <dd className="col-4 text-end fw-semibold">{report.mathDisplay}</dd>
              <dt className="col-8">Total words</dt>
              <dd className="col-4 text-end fw-bold">{report.totalWords}</dd>
            </dl>
            <div className="small text-muted border-top pt-2" style={{ borderColor: 'var(--border-divider-themed)' }}>
              <strong>{t('wc.filesIncluded')}:</strong>{' '}
              {report.files.map((f) => `${f.path} (${f.words})`).join(', ')}
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
              {t('common.done')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
