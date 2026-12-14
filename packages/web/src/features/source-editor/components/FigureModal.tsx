import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ProjectManifestEntry } from '@texmesh/protocol';
import { MaterialIcon } from '../../../overleaf/MaterialIcon.js';
import { useI18n } from '../../../texmesh/i18n/I18nContext.js';

export interface FigureModalProps {
  imageFiles: ProjectManifestEntry[];
  getBlobPreviewUrl?: (entry: ProjectManifestEntry) => string | null;
  onUploadImage?: (file: File) => Promise<string | null>;
  onInsert: (latex: string) => void;
  onClose: () => void;
}

export const FigureModal: React.FC<FigureModalProps> = ({
  imageFiles,
  getBlobPreviewUrl,
  onUploadImage,
  onInsert,
  onClose,
}) => {
  const { t } = useI18n();
  const [selectedPath, setSelectedPath] = useState(imageFiles[0]?.path ?? 'assets/figure.png');
  const [caption, setCaption] = useState('');
  const [label, setLabel] = useState('fig:example');
  const [widthRatio, setWidthRatio] = useState(0.8);
  const [placement, setPlacement] = useState('htbp');
  const [centering, setCentering] = useState(true);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [onClose]);

  const handleFilePicked = async (file: File | undefined) => {
    if (!file || !onUploadImage) return;
    setUploading(true);
    try {
      const uploadedPath = await onUploadImage(file);
      if (uploadedPath) {
        setSelectedPath(uploadedPath);
        const base = uploadedPath
          .split('/')
          .pop()
          ?.replace(/\.[^.]+$/, '')
          .replace(/[^a-zA-Z0-9_-]/g, '_');
        if (base) setLabel(`fig:${base}`);
      }
    } finally {
      setUploading(false);
    }
  };

  const generatedLatex = useMemo(() => {
    const lines: string[] = [
      `\\begin{figure}[${placement}]`,
      ...(centering ? ['  \\centering'] : []),
      `  \\includegraphics[width=${widthRatio.toFixed(2)}\\textwidth]{${selectedPath}}`,
    ];
    if (caption.trim()) lines.push(`  \\caption{${caption.trim()}}`);
    if (label.trim()) lines.push(`  \\label{${label.trim()}}`);
    lines.push('\\end{figure}');
    return `\n${lines.join('\n')}\n`;
  }, [placement, centering, widthRatio, selectedPath, caption, label]);

  return (
    <div className="ol-modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-dialog modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-content">
          <div className="modal-header">
            <h3 className="modal-title h5 mb-0 d-flex align-items-center gap-2">
              <MaterialIcon type="image" style={{ fontSize: '20px' }} />
              <span>{t('editor.figureModalTitle')}</span>
            </h3>
            <button type="button" className="btn-close" aria-label={t('common.close')} onClick={onClose} />
          </div>

          <div className="modal-body d-flex flex-column gap-3" style={{ maxHeight: '72vh', overflowY: 'auto' }}>
            <div>
              <div className="d-flex justify-content-between align-items-center mb-2">
                <label className="form-label small fw-semibold mb-0">
                  {t('editor.figureSelectExisting')}
                </label>
                {onUploadImage && (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*,.pdf"
                      className="d-none"
                      onChange={(e) => {
                        void handleFilePicked(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-outline-primary btn-sm d-inline-flex align-items-center gap-1"
                      disabled={uploading}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <MaterialIcon type="upload" style={{ fontSize: '15px' }} />
                      <span>{uploading ? t('common.working') : t('editor.figureUploadNew')}</span>
                    </button>
                  </>
                )}
              </div>

              {imageFiles.length > 0 && (
                <div className="d-flex flex-wrap gap-2 mb-2">
                  {imageFiles.map((img) => {
                    const previewUrl = getBlobPreviewUrl?.(img);
                    const active = selectedPath === img.path;
                    return (
                      <button
                        key={img.fileId}
                        type="button"
                        onClick={() => setSelectedPath(img.path)}
                        className="btn p-1 d-flex flex-column align-items-center text-center"
                        style={{
                          width: '96px',
                          border: active
                            ? '2px solid var(--green-60, #138a07)'
                            : '1px solid var(--border-primary-themed)',
                          backgroundColor: active
                            ? 'var(--bg-accent-03)'
                            : 'var(--bg-secondary-themed)',
                        }}
                      >
                        {previewUrl && !img.path.toLowerCase().endsWith('.pdf') ? (
                          <img
                            src={previewUrl}
                            alt={img.path}
                            style={{ width: '76px', height: '52px', objectFit: 'contain' }}
                          />
                        ) : (
                          <MaterialIcon
                            type={img.path.toLowerCase().endsWith('.pdf') ? 'picture_as_pdf' : 'image'}
                            style={{ fontSize: '36px', opacity: 0.7 }}
                          />
                        )}
                        <span
                          className="text-truncate w-100 mt-1"
                          style={{ fontSize: '10px' }}
                          title={img.path}
                        >
                          {img.path.split('/').pop()}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <input
                type="text"
                className="form-control form-control-sm"
                value={selectedPath}
                onChange={(e) => setSelectedPath(e.target.value)}
                placeholder="figures/diagram.png"
              />
            </div>

            <div className="row g-2">
              <div className="col-md-7">
                <label className="form-label small fw-semibold mb-1">{t('editor.figureCaption')}</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Overview of system architecture"
                />
              </div>
              <div className="col-md-5">
                <label className="form-label small fw-semibold mb-1">{t('editor.figureLabel')}</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="fig:arch"
                />
              </div>
            </div>

            <div className="row g-2 align-items-center">
              <div className="col-md-6">
                <label className="form-label small fw-semibold mb-1">
                  {t('editor.figureWidth')}: <strong>{Math.round(widthRatio * 100)}%</strong>
                </label>
                <input
                  type="range"
                  className="form-range"
                  min={0.15}
                  max={1.0}
                  step={0.05}
                  value={widthRatio}
                  onChange={(e) => setWidthRatio(Number(e.target.value))}
                />
              </div>
              <div className="col-md-3">
                <label className="form-label small fw-semibold mb-1">{t('editor.figurePosition')}</label>
                <select
                  className="form-select form-select-sm"
                  value={placement}
                  onChange={(e) => setPlacement(e.target.value)}
                >
                  <option value="htbp">[htbp] Auto</option>
                  <option value="H">[H] Exact (float)</option>
                  <option value="t">[t] Top</option>
                  <option value="b">[b] Bottom</option>
                </select>
              </div>
              <div className="col-md-3 pt-3">
                <div className="form-check">
                  <input
                    id="fig-centering"
                    type="checkbox"
                    className="form-check-input"
                    checked={centering}
                    onChange={(e) => setCentering(e.target.checked)}
                  />
                  <label htmlFor="fig-centering" className="form-check-label small">
                    {t('editor.figureCentering')}
                  </label>
                </div>
              </div>
            </div>

            <pre
              className="p-2 rounded mb-0 small"
              style={{
                backgroundColor: 'var(--bg-secondary-themed)',
                border: '1px solid var(--border-divider-themed)',
                fontFamily: 'var(--source-font-family, monospace)',
              }}
            >
              {generatedLatex.trim()}
            </pre>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!selectedPath.trim()}
              onClick={() => {
                onInsert(generatedLatex);
                onClose();
              }}
            >
              {t('editor.insertFigure')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
