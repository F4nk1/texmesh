import React from 'react';
import { MaterialIcon } from '../../../overleaf/MaterialIcon.js';
import { useI18n } from '../../../texmesh/i18n/I18nContext.js';

export const TabularContextBar: React.FC<{
  onAddRowAfter: () => void;
  onRemoveRow: () => void;
  onAddColAfter: () => void;
  onRemoveCol: () => void;
}> = ({ onAddRowAfter, onRemoveRow, onAddColAfter, onRemoveCol }) => {
  const { t } = useI18n();

  return (
    <div
      className="d-flex align-items-center gap-2 px-2 py-1 border-bottom small"
      style={{
        backgroundColor: 'var(--bg-accent-03, rgba(19,138,7,0.08))',
        borderColor: 'var(--border-divider-themed)',
        fontSize: '11px',
        flexShrink: 0,
      }}
    >
      <MaterialIcon type="table_chart" style={{ fontSize: '15px' }} />
      <span className="fw-semibold">Tabular:</span>
      <button
        type="button"
        className="btn btn-outline-secondary btn-sm py-0 px-2"
        style={{ fontSize: '11px' }}
        onClick={onAddRowAfter}
      >
        {t('editor.tableCtxAddRowAfter')}
      </button>
      <button
        type="button"
        className="btn btn-outline-secondary btn-sm py-0 px-2"
        style={{ fontSize: '11px' }}
        onClick={onRemoveRow}
      >
        {t('editor.tableCtxRemoveRow')}
      </button>
      <button
        type="button"
        className="btn btn-outline-secondary btn-sm py-0 px-2"
        style={{ fontSize: '11px' }}
        onClick={onAddColAfter}
      >
        {t('editor.tableCtxAddColAfter')}
      </button>
      <button
        type="button"
        className="btn btn-outline-secondary btn-sm py-0 px-2"
        style={{ fontSize: '11px' }}
        onClick={onRemoveCol}
      >
        {t('editor.tableCtxRemoveCol')}
      </button>
    </div>
  );
};
