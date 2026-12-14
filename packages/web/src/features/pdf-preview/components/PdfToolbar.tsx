import React, { useState } from 'react';
import classNames from 'classnames';
import type { CompileResult } from '@texmesh/protocol';
import { MaterialIcon } from '../../../overleaf/MaterialIcon.js';
import { useI18n } from '../../../texmesh/i18n/I18nContext.js';
import { CompileButton } from './CompileButton.js';

export interface PdfToolbarProps {
  detachedMode: boolean;
  pdfUrl: string | null;
  compiling: boolean;
  canEdit: boolean;
  autoCompile: boolean;
  compileDraft: boolean;
  stopOnFirstError: boolean;
  hasUncompiledChanges: boolean;
  pdfDarkMode: boolean;
  showLogs: boolean;
  compileResult: CompileResult | null;
  errorCount: number;
  warningCount: number;
  numPages: number;
  currentPage: number;
  pageInput: string;
  scaleDisplay: number;
  zoomInput: string;
  isFullscreen: boolean;
  onPageInputChange: (val: string) => void;
  onZoomInputChange: (val: string) => void;
  onJumpToPage: (page: number) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onSetScalePreset: (val: number | 'page-width' | 'page-fit') => void;
  onToggleFullscreen: () => void;
  onCompile: (opts?: { forceFull?: boolean; draft?: boolean; stopOnFirstError?: boolean }) => void;
  onStopCompile?: () => void;
  onToggleAutoCompile: (enabled: boolean) => void;
  onToggleCompileDraft?: (draft: boolean) => void;
  onToggleStopOnFirstError?: (stop: boolean) => void;
  onTogglePdfDarkMode: () => void;
  onToggleLogs: () => void;
}

export const PdfToolbar: React.FC<PdfToolbarProps> = ({
  detachedMode,
  pdfUrl,
  compiling,
  canEdit,
  autoCompile,
  compileDraft,
  stopOnFirstError,
  hasUncompiledChanges,
  pdfDarkMode,
  showLogs,
  compileResult,
  errorCount,
  warningCount,
  numPages,
  currentPage,
  pageInput,
  scaleDisplay,
  zoomInput,
  isFullscreen,
  onPageInputChange,
  onZoomInputChange,
  onJumpToPage,
  onZoomIn,
  onZoomOut,
  onSetScalePreset,
  onToggleFullscreen,
  onCompile,
  onStopCompile,
  onToggleAutoCompile,
  onToggleCompileDraft,
  onToggleStopOnFirstError,
  onTogglePdfDarkMode,
  onToggleLogs,
}) => {
  const { t } = useI18n();
  const [showZoomMenu, setShowZoomMenu] = useState(false);

  return (
    <div
      className="toolbar toolbar-pdf toolbar-pdf-hybrid d-flex align-items-center justify-content-between"
      role="toolbar"
      aria-label="PDF"
      style={{
        height: 'var(--toolbar-small-height, 32px)',
        backgroundColor: 'var(--editor-toolbar-bg, var(--bg-secondary-themed))',
        borderBottom: '1px solid var(--border-divider-themed)',
        paddingRight: 'var(--spacing-03)',
        flexShrink: 0,
      }}
    >
      <div className="toolbar-pdf-left">
        {!detachedMode && (
          <>
            <CompileButton
              compiling={compiling}
              canEdit={canEdit}
              autoCompile={autoCompile}
              compileDraft={compileDraft}
              stopOnFirstError={stopOnFirstError}
              hasUncompiledChanges={hasUncompiledChanges}
              onCompile={onCompile}
              onStopCompile={onStopCompile}
              onToggleAutoCompile={onToggleAutoCompile}
              onToggleCompileDraft={onToggleCompileDraft}
              onToggleStopOnFirstError={onToggleStopOnFirstError}
            />

            <button
              type="button"
              className={classNames(
                'btn pdf-toolbar-btn log-btn d-inline-flex align-items-center gap-1',
                { active: showLogs }
              )}
              title={t('pdf.viewLogs')}
              onClick={onToggleLogs}
            >
              <MaterialIcon type="article" style={{ fontSize: '18px' }} />
              {errorCount > 0 && <span className="badge text-bg-danger">{errorCount}</span>}
              {errorCount === 0 && warningCount > 0 && (
                <span className="badge text-bg-warning">{warningCount}</span>
              )}
            </button>
          </>
        )}

        {pdfUrl && (
          <a
            href={pdfUrl}
            download="output.pdf"
            className="btn pdf-toolbar-btn d-inline-flex align-items-center"
            title={t('ide.downloadPdf')}
          >
            <MaterialIcon type="download" style={{ fontSize: '18px' }} />
          </a>
        )}

        {compileResult && (
          <span
            className="toolbar-pdf-compile-time d-none d-xl-inline-flex align-items-center gap-1"
            title={`${compileResult.executedOnNodeId} (${compileResult.compiler})`}
          >
            {compileDraft && (
              <span className="badge text-bg-secondary" style={{ fontSize: '9px' }}>
                DRAFT
              </span>
            )}
            <span>{compileResult.durationMs} ms</span>
          </span>
        )}
      </div>

      {!showLogs && (
        <div className="toolbar-pdf-right">
          <div className="pdfjs-viewer-controls d-flex align-items-center gap-1">
            <button
              type="button"
              className={classNames(
                'btn pdf-toolbar-btn theme-toggle-btn d-inline-flex align-items-center',
                { active: pdfDarkMode }
              )}
              title={t('settings.pdfDarkMode')}
              onClick={onTogglePdfDarkMode}
            >
              <MaterialIcon
                type={pdfDarkMode ? 'light_mode' : 'dark_mode'}
                style={{ fontSize: '16px' }}
              />
            </button>

            {numPages > 0 && (
              <div className="d-inline-flex align-items-center gap-1">
                <button
                  type="button"
                  className="btn pdf-toolbar-btn d-inline-flex align-items-center"
                  title={t('pdf.prevPage')}
                  disabled={currentPage <= 1}
                  onClick={() => onJumpToPage(currentPage - 1)}
                >
                  <MaterialIcon type="arrow_upward" style={{ fontSize: '16px' }} />
                </button>
                <div className="pdfjs-page-number-input">
                  <input
                    type="text"
                    value={pageInput}
                    aria-label="Page number"
                    onChange={(e) => onPageInputChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        const n = parseInt(pageInput, 10);
                        if (!Number.isNaN(n)) onJumpToPage(n);
                      }
                    }}
                    onBlur={() => {
                      const n = parseInt(pageInput, 10);
                      if (!Number.isNaN(n)) onJumpToPage(n);
                      else onPageInputChange(String(currentPage));
                    }}
                  />
                  <span>/ {numPages}</span>
                </div>
                <button
                  type="button"
                  className="btn pdf-toolbar-btn d-inline-flex align-items-center"
                  title={t('pdf.nextPage')}
                  disabled={currentPage >= numPages}
                  onClick={() => onJumpToPage(currentPage + 1)}
                >
                  <MaterialIcon type="arrow_downward" style={{ fontSize: '16px' }} />
                </button>
              </div>
            )}

            <div className="pdfjs-zoom-controls align-items-center">
              <div className="pdfjs-toolbar-buttons">
                <button
                  type="button"
                  className="btn pdf-toolbar-btn pdfjs-toolbar-button"
                  title={t('pdf.zoomOut')}
                  onClick={onZoomOut}
                >
                  <MaterialIcon type="remove" style={{ fontSize: '18px' }} />
                </button>
                <button
                  type="button"
                  className="btn pdf-toolbar-btn pdfjs-toolbar-button"
                  title={t('pdf.zoomIn')}
                  onClick={onZoomIn}
                >
                  <MaterialIcon type="add" style={{ fontSize: '18px' }} />
                </button>
              </div>

              <div className="dropdown position-relative">
                <button
                  type="button"
                  className="btn pdf-toolbar-btn pdfjs-zoom-dropdown-button d-inline-flex align-items-center justify-content-end"
                  onClick={() => setShowZoomMenu((v) => !v)}
                >
                  <span style={{ fontSize: '12px' }}>{scaleDisplay}%</span>
                  <MaterialIcon type="arrow_drop_down" style={{ fontSize: '16px' }} />
                </button>
                {showZoomMenu && (
                  <>
                    <div className="ol-dropdown-backdrop" onClick={() => setShowZoomMenu(false)} />
                    <ul
                      className="dropdown-menu show shadow"
                      style={{ top: '100%', right: 0, left: 'auto', zIndex: 1060, minWidth: '175px' }}
                    >
                      <li className="px-2 py-1">
                        <form
                          className="d-flex gap-1"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const n = parseFloat(zoomInput.replace('%', ''));
                            if (!Number.isNaN(n) && n >= 25 && n <= 400) {
                              onSetScalePreset(n / 100);
                              setShowZoomMenu(false);
                            }
                          }}
                        >
                          <input
                            type="text"
                            className="form-control form-control-sm"
                            style={{ fontSize: '12px' }}
                            value={zoomInput}
                            onChange={(e) => onZoomInputChange(e.target.value)}
                            aria-label="Custom zoom percentage"
                          />
                          <button type="submit" className="btn btn-primary btn-sm px-2 py-0">
                            OK
                          </button>
                        </form>
                      </li>
                      <li>
                        <hr className="dropdown-divider my-1" />
                      </li>
                      <li>
                        <button
                          type="button"
                          className="dropdown-item"
                          onClick={() => {
                            onSetScalePreset('page-width');
                            setShowZoomMenu(false);
                          }}
                        >
                          {t('pdf.fitWidth')}
                        </button>
                      </li>
                      <li>
                        <button
                          type="button"
                          className="dropdown-item"
                          onClick={() => {
                            onSetScalePreset('page-fit');
                            setShowZoomMenu(false);
                          }}
                        >
                          {t('pdf.fitHeight')}
                        </button>
                      </li>
                      <li>
                        <hr className="dropdown-divider my-1" />
                      </li>
                      {[0.5, 0.75, 1.0, 1.25, 1.5, 2.0].map((val) => (
                        <li key={val}>
                          <button
                            type="button"
                            className="dropdown-item"
                            onClick={() => {
                              onSetScalePreset(val);
                              setShowZoomMenu(false);
                            }}
                          >
                            {Math.round(val * 100)}%
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>

              <button
                type="button"
                className="btn pdf-toolbar-btn d-inline-flex align-items-center"
                title={t('pdf.presentationMode')}
                onClick={onToggleFullscreen}
              >
                <MaterialIcon
                  type={isFullscreen ? 'fullscreen_exit' : 'fullscreen'}
                  style={{ fontSize: '18px' }}
                />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
