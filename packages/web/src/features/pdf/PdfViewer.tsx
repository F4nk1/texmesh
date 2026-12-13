import React, { useEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { CompileResult, SynctexForwardBox } from '@texmesh/protocol';
import { LatexLogParser } from '@texmesh/latex-core';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';
import { LogsPanel } from '../panels/LogsPanel.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfViewerProps {
  pdfUrl: string | null;
  compiling: boolean;
  canEdit: boolean;
  autoCompile: boolean;
  pdfDarkMode: boolean;
  showLogs: boolean;
  compileResult: CompileResult | null;
  highlightBox: SynctexForwardBox | null;
  onCompile: (forceFull?: boolean) => void;
  onToggleAutoCompile: (enabled: boolean) => void;
  onTogglePdfDarkMode: () => void;
  onToggleLogs: () => void;
  onJumpToLocation: (file: string | undefined, line: number) => void;
  onInverseSynctex: (page: number, x: number, y: number) => void;
}

export const PdfViewer: React.FC<PdfViewerProps> = ({
  pdfUrl,
  compiling,
  canEdit,
  autoCompile,
  pdfDarkMode,
  showLogs,
  compileResult,
  highlightBox,
  onCompile,
  onToggleAutoCompile,
  onTogglePdfDarkMode,
  onToggleLogs,
  onJumpToLocation,
  onInverseSynctex,
}) => {
  const [scale, setScale] = useState(1.15);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [error, setError] = useState<string | null>(null);
  const [showCompileMenu, setShowCompileMenu] = useState(false);
  const [showZoomMenu, setShowZoomMenu] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasRefs = useRef<Map<number, HTMLCanvasElement>>(new Map());
  const pageWrapRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);

  const { errorCount, warningCount } = useMemo(() => {
    if (!compileResult?.logText) return { errorCount: 0, warningCount: 0 };
    const parsed = new LatexLogParser(compileResult.logText, { ignoreDuplicates: true }).parse();
    return { errorCount: parsed.errors.length, warningCount: parsed.warnings.length };
  }, [compileResult?.logText]);

  useEffect(() => {
    let cancelled = false;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;

    if (!pdfUrl) {
      setNumPages(0);
      pdfDocRef.current = null;
      return;
    }

    setError(null);
    loadingTask = pdfjsLib.getDocument({ url: pdfUrl });

    loadingTask.promise
      .then((doc) => {
        if (cancelled) return;
        pdfDocRef.current = doc;
        setNumPages(doc.numPages);
        setCurrentPage(1);
        setPageInput('1');
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load PDF');
        }
      });

    return () => {
      cancelled = true;
      void loadingTask?.destroy();
    };
  }, [pdfUrl]);

  useEffect(() => {
    let cancelled = false;
    const doc = pdfDocRef.current;
    if (!doc || numPages === 0) return;

    const renderAll = async () => {
      for (let pageNum = 1; pageNum <= numPages; pageNum++) {
        if (cancelled) return;
        const page = await doc.getPage(pageNum);
        const canvas = canvasRefs.current.get(pageNum);
        if (!canvas || cancelled) continue;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale });
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) continue;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      }
    };

    void renderAll();
    return () => {
      cancelled = true;
    };
  }, [numPages, scale, pdfUrl]);

  useEffect(() => {
    if (!highlightBox) return;
    const el = pageWrapRefs.current.get(highlightBox.page);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setCurrentPage(highlightBox.page);
      setPageInput(String(highlightBox.page));
    }
  }, [highlightBox]);

  const jumpToPage = (p: number) => {
    if (numPages === 0) return;
    const clamped = Math.max(1, Math.min(numPages, p));
    setCurrentPage(clamped);
    setPageInput(String(clamped));
    pageWrapRefs.current.get(clamped)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleDoubleClick = (pageNum: number, e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const xPt = (e.clientX - rect.left) / scale;
    const yPt = (e.clientY - rect.top) / scale;
    onInverseSynctex(pageNum, xPt, yPt);
  };

  const fitWidth = () => {
    const container = scrollRef.current;
    if (!container) return;
    const target = Math.max(0.5, Math.min(2.5, (container.clientWidth - 48) / 612));
    setScale(Number(target.toFixed(2)));
  };

  return (
    <div
      className={classNames('pdf h-100 position-relative d-flex flex-column', {
        'pdf-dark-mode': pdfDarkMode,
      })}
    >
      {/* Overleaf Authentic PDF Toolbar */}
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
          {/* Overleaf Green Pill Split Recompile Button */}
          <div className="btn-group compile-button-group dropdown position-relative">
            <button
              type="button"
              disabled={!canEdit || compiling}
              className="btn btn-primary btn-sm align-items-center py-0 px-3 compile-button d-inline-flex gap-1"
              title="Recompile PDF (Ctrl + Enter)"
              onClick={() => onCompile(false)}
            >
              {compiling ? (
                <>
                  <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true" />
                  <span>Compiling…</span>
                </>
              ) : (
                <>
                  <MaterialIcon type="refresh" style={{ fontSize: '16px' }} />
                  <span>Recompile</span>
                </>
              )}
            </button>
            <button
              type="button"
              disabled={!canEdit}
              className="btn btn-primary btn-sm dropdown-toggle dropdown-toggle-split compile-dropdown-toggle"
              aria-label="Compile options"
              onClick={() => setShowCompileMenu((v) => !v)}
            />
            {showCompileMenu && (
              <>
                <div className="ol-dropdown-backdrop" onClick={() => setShowCompileMenu(false)} />
                <ul
                  className="dropdown-menu show"
                  style={{ top: '100%', left: 0, zIndex: 1000, minWidth: '210px' }}
                >
                  <li>
                    <h6 className="dropdown-header">Auto Compile</h6>
                  </li>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item d-flex justify-content-between align-items-center"
                      onClick={() => {
                        onToggleAutoCompile(true);
                        setShowCompileMenu(false);
                      }}
                    >
                      <span>On</span>
                      {autoCompile && <MaterialIcon type="check" style={{ fontSize: '16px' }} />}
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item d-flex justify-content-between align-items-center"
                      onClick={() => {
                        onToggleAutoCompile(false);
                        setShowCompileMenu(false);
                      }}
                    >
                      <span>Off</span>
                      {!autoCompile && <MaterialIcon type="check" style={{ fontSize: '16px' }} />}
                    </button>
                  </li>
                  <li>
                    <hr className="dropdown-divider" />
                  </li>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item"
                      disabled={compiling}
                      onClick={() => {
                        setShowCompileMenu(false);
                        onCompile(true);
                      }}
                    >
                      Recompile from scratch
                    </button>
                  </li>
                </ul>
              </>
            )}
          </div>

          {/* Logs button with Overleaf error/warning badges */}
          <button
            type="button"
            className={classNames('btn pdf-toolbar-btn log-btn d-inline-flex align-items-center gap-1', {
              active: showLogs,
            })}
            title="Logs and output files"
            onClick={onToggleLogs}
          >
            <MaterialIcon type="article" style={{ fontSize: '18px' }} />
            {errorCount > 0 && (
              <span className="badge text-bg-danger">{errorCount}</span>
            )}
            {errorCount === 0 && warningCount > 0 && (
              <span className="badge text-bg-warning">{warningCount}</span>
            )}
          </button>

          {/* Download PDF */}
          {pdfUrl && (
            <a
              href={pdfUrl}
              download="output.pdf"
              className="btn pdf-toolbar-btn d-inline-flex align-items-center"
              title="Download PDF"
            >
              <MaterialIcon type="download" style={{ fontSize: '18px' }} />
            </a>
          )}

          {compileResult && (
            <span
              className="toolbar-pdf-compile-time d-none d-xl-inline-flex"
              title={`Compiled on ${compileResult.executedOnNodeId}`}
            >
              {compileResult.durationMs} ms
            </span>
          )}
        </div>

        {/* Right PDF controls (hidden when Logs overlay is open, matching Overleaf) */}
        {!showLogs && (
          <div className="toolbar-pdf-right">
            <div className="pdfjs-viewer-controls">
              <button
                type="button"
                className={classNames('btn pdf-toolbar-btn theme-toggle-btn d-inline-flex align-items-center me-2', {
                  active: pdfDarkMode,
                })}
                title="Invert PDF colors (Dark PDF)"
                onClick={onTogglePdfDarkMode}
              >
                <MaterialIcon type={pdfDarkMode ? 'light_mode' : 'dark_mode'} style={{ fontSize: '16px' }} />
              </button>

              {numPages > 0 && (
                <div className="pdfjs-page-number-input">
                  <input
                    type="text"
                    value={pageInput}
                    aria-label="Page number"
                    onChange={(e) => setPageInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        const n = parseInt(pageInput, 10);
                        if (!Number.isNaN(n)) jumpToPage(n);
                      }
                    }}
                    onBlur={() => {
                      const n = parseInt(pageInput, 10);
                      if (!Number.isNaN(n)) jumpToPage(n);
                      else setPageInput(String(currentPage));
                    }}
                  />
                  <span>/ {numPages}</span>
                </div>
              )}

              <div className="pdfjs-zoom-controls align-items-center">
                <div className="pdfjs-toolbar-buttons">
                  <button
                    type="button"
                    className="btn pdf-toolbar-btn pdfjs-toolbar-button"
                    title="Zoom out"
                    onClick={() => setScale((s) => Math.max(0.5, Number((s - 0.15).toFixed(2))))}
                  >
                    <MaterialIcon type="remove" style={{ fontSize: '18px' }} />
                  </button>
                  <button
                    type="button"
                    className="btn pdf-toolbar-btn pdfjs-toolbar-button"
                    title="Zoom in"
                    onClick={() => setScale((s) => Math.min(2.6, Number((s + 0.15).toFixed(2))))}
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
                    <span style={{ fontSize: '12px' }}>{Math.round(scale * 100)}%</span>
                    <MaterialIcon type="arrow_drop_down" style={{ fontSize: '16px' }} />
                  </button>
                  {showZoomMenu && (
                    <>
                      <div className="ol-dropdown-backdrop" onClick={() => setShowZoomMenu(false)} />
                      <ul
                        className="dropdown-menu show"
                        style={{ top: '100%', right: 0, left: 'auto', zIndex: 1000, minWidth: '140px' }}
                      >
                        <li>
                          <button
                            type="button"
                            className="dropdown-item"
                            onClick={() => {
                              fitWidth();
                              setShowZoomMenu(false);
                            }}
                          >
                            Fit to width
                          </button>
                        </li>
                        {[0.75, 1.0, 1.25, 1.5, 2.0].map((val) => (
                          <li key={val}>
                            <button
                              type="button"
                              className="dropdown-item"
                              onClick={() => {
                                setScale(val);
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
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Overleaf Logs & Output Files Overlay */}
      {showLogs && (
        <LogsPanel
          result={compileResult}
          onJumpToLocation={(file, line) => {
            onJumpToLocation(file, line);
          }}
          onClose={onToggleLogs}
        />
      )}

      {/* PDF Canvas Viewport */}
      <div className="pdf-viewer position-relative flex-grow-1" style={{ top: 0 }}>
        <div className="pdfjs-viewer pdfjs-viewer-outer h-100">
          <div ref={scrollRef} className="pdfjs-viewer-inner px-3 py-3">
            {error && (
              <div className="alert alert-danger m-3" role="alert">
                {error}
              </div>
            )}

            {!pdfUrl && !compiling && !error && (
              <div className="h-100 d-flex flex-column align-items-center justify-content-center text-center p-4">
                <MaterialIcon
                  type="picture_as_pdf"
                  style={{ fontSize: '48px', color: 'var(--content-secondary-themed)', marginBottom: '12px' }}
                />
                <p className="mb-1 fw-semibold" style={{ color: 'var(--content-primary-themed)' }}>
                  No PDF compiled yet
                </p>
                <p className="small text-muted mb-3">
                  Click <strong>Recompile</strong> or press <kbd>Ctrl+Enter</kbd> to generate the PDF.
                </p>
                {canEdit && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => onCompile(false)}
                  >
                    Recompile
                  </button>
                )}
              </div>
            )}

            {numPages > 0 && (
              <div className="d-flex flex-column align-items-center">
                {Array.from({ length: numPages }, (_, i) => i + 1).map((pageNum) => (
                  <div
                    key={pageNum}
                    ref={(el) => {
                      if (el) pageWrapRefs.current.set(pageNum, el);
                      else pageWrapRefs.current.delete(pageNum);
                    }}
                    onDoubleClick={(e) => handleDoubleClick(pageNum, e)}
                    title="Double-click to jump to source (SyncTeX)"
                    className="page position-relative"
                    style={{ cursor: 'crosshair', background: '#fff' }}
                  >
                    <canvas
                      ref={(el) => {
                        if (el) canvasRefs.current.set(pageNum, el);
                        else canvasRefs.current.delete(pageNum);
                      }}
                      className="d-block"
                    />
                    {highlightBox && highlightBox.page === pageNum && (
                      <div
                        style={{
                          position: 'absolute',
                          left: `${Math.max(0, highlightBox.h * scale - 4)}px`,
                          top: `${Math.max(0, (highlightBox.v - highlightBox.height) * scale - 2)}px`,
                          width: `${Math.max(40, highlightBox.width * scale + 8)}px`,
                          height: `${Math.max(18, highlightBox.height * scale + 6)}px`,
                          backgroundColor: 'rgba(255, 204, 32, 0.35)',
                          border: '2px solid #f0b800',
                          borderRadius: '3px',
                          pointerEvents: 'none',
                        }}
                      />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
