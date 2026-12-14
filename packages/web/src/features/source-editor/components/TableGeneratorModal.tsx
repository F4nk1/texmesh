import React, { useEffect, useMemo, useState } from 'react';
import { MaterialIcon } from '../../../overleaf/MaterialIcon.js';
import { useI18n } from '../../../texmesh/i18n/I18nContext.js';

export interface TableGeneratorModalProps {
  initialRows?: number;
  initialCols?: number;
  onInsert: (latex: string) => void;
  onClose: () => void;
}

export const TableGeneratorModal: React.FC<TableGeneratorModalProps> = ({
  initialRows = 3,
  initialCols = 3,
  onInsert,
  onClose,
}) => {
  const { t } = useI18n();
  const [rows, setRows] = useState(initialRows);
  const [cols, setCols] = useState(initialCols);
  const [align, setAlign] = useState<'l' | 'c' | 'r'>('c');
  const [borderStyle, setBorderStyle] = useState<'academic' | 'grid' | 'none'>('academic');
  const [caption, setCaption] = useState('');
  const [label, setLabel] = useState('tab:my_table');
  const [cells, setCells] = useState<string[][]>(() =>
    Array.from({ length: initialRows }, (_, r) =>
      Array.from({ length: initialCols }, (_, c) => (r === 0 ? `Header ${c + 1}` : ''))
    )
  );

  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [onClose]);

  useEffect(() => {
    setCells((prev) =>
      Array.from({ length: rows }, (_, r) =>
        Array.from({ length: cols }, (_, c) =>
          prev[r]?.[c] !== undefined ? prev[r]![c]! : r === 0 ? `Header ${c + 1}` : ''
        )
      )
    );
  }, [rows, cols]);

  const latexCode = useMemo(() => {
    const colSpec =
      borderStyle === 'grid'
        ? `|${Array.from({ length: cols }, () => align).join('|')}|`
        : Array.from({ length: cols }, () => align).join('');

    const bodyLines: string[] = [];
    if (borderStyle === 'grid' || borderStyle === 'academic') {
      bodyLines.push('    \\hline');
    }
    cells.forEach((row, rIdx) => {
      const joined = row.map((v) => v.trim() || ' ').join(' & ');
      bodyLines.push(`    ${joined} \\\\`);
      if (borderStyle === 'grid') {
        bodyLines.push('    \\hline');
      } else if (borderStyle === 'academic' && (rIdx === 0 || rIdx === cells.length - 1)) {
        bodyLines.push('    \\hline');
      }
    });

    const lines = [
      '\\begin{table}[htbp]',
      '  \\centering',
      ...(caption.trim() ? [`  \\caption{${caption.trim()}}`] : []),
      ...(label.trim() ? [`  \\label{${label.trim()}}`] : []),
      `  \\begin{tabular}{${colSpec}}`,
      ...bodyLines,
      '  \\end{tabular}',
      '\\end{table}',
    ];
    return `\n${lines.join('\n')}\n`;
  }, [align, borderStyle, caption, cells, cols, label]);

  return (
    <div className="ol-modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-dialog modal-lg table-generator-width-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-content">
          <div className="modal-header">
            <h3 className="modal-title h5 mb-0 d-flex align-items-center gap-2">
              <MaterialIcon type="table_chart" style={{ fontSize: '20px' }} />
              <span>{t('editor.tableModalTitle')}</span>
            </h3>
            <button type="button" className="btn-close" aria-label={t('common.close')} onClick={onClose} />
          </div>

          <div className="modal-body d-flex flex-column gap-3" style={{ maxHeight: '74vh', overflowY: 'auto' }}>
            <div className="row g-2">
              <div className="col-6 col-md-2">
                <label className="form-label small fw-semibold mb-1">{t('editor.tableRows')}</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  className="form-control form-control-sm"
                  value={rows}
                  onChange={(e) => setRows(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
                />
              </div>
              <div className="col-6 col-md-2">
                <label className="form-label small fw-semibold mb-1">{t('editor.tableCols')}</label>
                <input
                  type="number"
                  min={1}
                  max={12}
                  className="form-control form-control-sm"
                  value={cols}
                  onChange={(e) => setCols(Math.max(1, Math.min(12, Number(e.target.value) || 1)))}
                />
              </div>
              <div className="col-6 col-md-3">
                <label className="form-label small fw-semibold mb-1">{t('editor.tableAlignment')}</label>
                <select
                  className="form-select form-select-sm"
                  value={align}
                  onChange={(e) => setAlign(e.target.value as 'l' | 'c' | 'r')}
                >
                  <option value="l">Left (l)</option>
                  <option value="c">Center (c)</option>
                  <option value="r">Right (r)</option>
                </select>
              </div>
              <div className="col-6 col-md-5">
                <label className="form-label small fw-semibold mb-1">Borders</label>
                <select
                  className="form-select form-select-sm"
                  value={borderStyle}
                  onChange={(e) => setBorderStyle(e.target.value as 'academic' | 'grid' | 'none')}
                >
                  <option value="academic">{t('editor.tableBooktabs')}</option>
                  <option value="grid">{t('editor.tableBorders')}</option>
                  <option value="none">No borders</option>
                </select>
              </div>
            </div>

            <div className="table-responsive border rounded p-2">
              <table className="table table-sm table-bordered mb-0">
                <tbody>
                  {cells.map((row, rIdx) => (
                    <tr key={rIdx} className={rIdx === 0 ? 'table-active' : undefined}>
                      {row.map((val, cIdx) => (
                        <td key={cIdx} className="p-1">
                          <input
                            type="text"
                            className="form-control form-control-sm border-0 bg-transparent"
                            style={{
                              fontWeight: rIdx === 0 ? 600 : 400,
                              textAlign: align === 'l' ? 'left' : align === 'r' ? 'right' : 'center',
                            }}
                            placeholder={rIdx === 0 ? `Col ${cIdx + 1}` : `R${rIdx}C${cIdx + 1}`}
                            value={val}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              setCells((prev) =>
                                prev.map((rw, ri) =>
                                  ri === rIdx ? rw.map((cv, ci) => (ci === cIdx ? nextVal : cv)) : rw
                                )
                              );
                            }}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="row g-2">
              <div className="col-md-7">
                <label className="form-label small fw-semibold mb-1">{t('editor.tableCaption')}</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Summary of results"
                />
              </div>
              <div className="col-md-5">
                <label className="form-label small fw-semibold mb-1">{t('editor.tableLabel')}</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                />
              </div>
            </div>

            <pre
              className="p-2 rounded mb-0 small"
              style={{
                backgroundColor: 'var(--bg-secondary-themed)',
                border: '1px solid var(--border-divider-themed)',
                fontFamily: 'var(--source-font-family, monospace)',
                maxHeight: '160px',
                overflow: 'auto',
              }}
            >
              {latexCode.trim()}
            </pre>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                onInsert(latexCode);
                onClose();
              }}
            >
              {t('editor.insertTable')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
