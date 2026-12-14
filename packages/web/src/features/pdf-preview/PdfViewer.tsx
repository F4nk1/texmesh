import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import classNames from 'classnames';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  EventBus,
  LinkTarget,
  PDFLinkService,
  PDFViewer as PdfjsViewer,
} from 'pdfjs-dist/web/pdf_viewer.mjs';
import 'pdfjs-dist/web/pdf_viewer.css';
import type { CompileResult, SynctexForwardBox } from '@texmesh/protocol';
import { BibLogParser, LatexLogParser } from '@texmesh/latex-core';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';
import { useI18n } from '../../texmesh/i18n/I18nContext.js';
import { LogsPanel } from './components/LogsPanel.js';
import { PdfToolbar } from './components/PdfToolbar.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfViewerHandle {
  getVisiblePdfLocation: () => { page: number; x: number; y: number } | null;
  zoomIn: () => void;
  zoomOut: () => void;
  fitWidth: () => void;
  fitHeight: () => void;
}

export interface PdfViewerProps {
  pdfUrl: string | null;
  compiling: boolean;
  canEdit: boolean;
  autoCompile: boolean;
  compileDraft?: boolean;
  stopOnFirstError?: boolean;
  hasUncompiledChanges?: boolean;
  pdfDarkMode: boolean;
  showLogs: boolean;
  compileResult: CompileResult | null;
  highlightBoxes: SynctexForwardBox[];
  onCompile: (opts?: { forceFull?: boolean; draft?: boolean; stopOnFirstError?: boolean }) => void;
  onStopCompile?: () => void;
  onClearCache?: () => void | Promise<void>;
  onInsertPackage?: (pkg: string) => void;
  getOutputFileUrl?: (blobHash: string, mime: string, filename: string) => string | null;
  onToggleAutoCompile: (enabled: boolean) => void;
  onToggleCompileDraft?: (draft: boolean) => void;
  onToggleStopOnFirstError?: (stop: boolean) => void;
  onTogglePdfDarkMode: () => void;
  onToggleLogs: () => void;
  onJumpToLocation: (file: string | undefined, line: number) => void;
  onInverseSynctex: (page: number, x: number, y: number) => void;
  detachedMode?: boolean;
}

export const PdfViewer = forwardRef<PdfViewerHandle, PdfViewerProps>(function PdfViewer(
  {
    pdfUrl,
    compiling,
    canEdit,
    autoCompile,
    compileDraft = false,
    stopOnFirstError = false,
    hasUncompiledChanges = false,
    pdfDarkMode,
    showLogs,
    compileResult,
    highlightBoxes,
    onCompile,
    onStopCompile,
    onClearCache,
    onInsertPackage,
    getOutputFileUrl,
    onToggleAutoCompile,
    onToggleCompileDraft,
    onToggleStopOnFirstError,
    onTogglePdfDarkMode,
    onToggleLogs,
    onJumpToLocation,
    onInverseSynctex,
    detachedMode = false,
  },
  ref
) {
  const { t } = useI18n();
  const [scaleDisplay, setScaleDisplay] = useState(100);
  const [zoomInput, setZoomInput] = useState('100%');
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [error, setError] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerDivRef = useRef<HTMLDivElement>(null);
  const eventBusRef = useRef<EventBus | null>(null);
  const linkServiceRef = useRef<PDFLinkService | null>(null);
  const pdfViewerRef = useRef<PdfjsViewer | null>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const savedScrollRef = useRef<{
    scrollTop: number;
    scrollLeft: number;
    scaleValue: string;
  } | null>(null);
  const highlightTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const { errorCount, warningCount } = useMemo(() => {
    if (!compileResult) return { errorCount: 0, warningCount: 0 };
    let latexErrors = 0;
    let latexWarnings = 0;
    let bibErrors = 0;
    let bibWarnings = 0;
    if (compileResult.logText) {
      try {
        const parsed = new LatexLogParser(compileResult.logText, { ignoreDuplicates: true }).parse();
        latexErrors = parsed.errors.length;
        latexWarnings = parsed.warnings.length;
      } catch {}
      try {
        const bib = new BibLogParser(compileResult.logText).parse();
        bibErrors = bib.errors.length;
        bibWarnings = bib.warnings.length;
      } catch {}
    }
    const rawErrorCount = latexErrors + bibErrors;
    return {
      errorCount:
        rawErrorCount === 0 && compileResult.status === 'error' && !compileResult.stopped
          ? 1
          : rawErrorCount,
      warningCount: latexWarnings + bibWarnings,
    };
  }, [compileResult]);

  useEffect(() => {
    const container = containerRef.current;
    const viewerDiv = viewerDivRef.current;
    if (!container || !viewerDiv) return;

    const eventBus = new EventBus();
    const linkService = new PDFLinkService({
      eventBus,
      externalLinkTarget: LinkTarget.BLANK,
      externalLinkRel: 'noopener noreferrer',
    });

    const viewer = new PdfjsViewer({
      container,
      viewer: viewerDiv,
      eventBus,
      linkService,
      textLayerMode: 1,
      annotationMode: 2,
      removePageBorders: false,
    });
    linkService.setViewer(viewer);

    eventBus.on('pagesinit', () => {
      const saved = savedScrollRef.current;
      if (saved) {
        try {
          viewer.currentScaleValue = saved.scaleValue || 'page-width';
        } catch {
          viewer.currentScaleValue = 'page-width';
        }
        requestAnimationFrame(() => {
          if (containerRef.current) {
            containerRef.current.scrollTop = saved.scrollTop;
            containerRef.current.scrollLeft = saved.scrollLeft;
          }
          if (viewerDivRef.current) viewerDivRef.current.style.minHeight = '';
        });
      } else {
        viewer.currentScaleValue = 'page-width';
      }
      const pct = Math.round((viewer.currentScale || 1) * 100);
      setScaleDisplay(pct);
      setZoomInput(`${pct}%`);
    });

    eventBus.on('pagechanging', (evt: { pageNumber: number }) => {
      setCurrentPage(evt.pageNumber);
      setPageInput(String(evt.pageNumber));
    });

    eventBus.on('scalechanging', (evt: { scale: number }) => {
      const pct = Math.round(evt.scale * 100);
      setScaleDisplay(pct);
      setZoomInput(`${pct}%`);
    });

    eventBusRef.current = eventBus;
    linkServiceRef.current = linkService;
    pdfViewerRef.current = viewer;

    const onFullscreenChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFullscreenChange);

    const ro = new ResizeObserver(() => {
      const v = pdfViewerRef.current;
      if (!v || !pdfDocRef.current) return;
      const curVal = v.currentScaleValue;
      if (curVal === 'page-width' || curVal === 'page-fit' || curVal === 'auto') {
        v.currentScaleValue = curVal;
      }
    });
    ro.observe(container);

    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      ro.disconnect();
      viewer.cleanup();
      pdfViewerRef.current = null;
      linkServiceRef.current = null;
      eventBusRef.current = null;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    const viewer = pdfViewerRef.current;
    const linkService = linkServiceRef.current;

    if (!pdfUrl) {
      setNumPages(0);
      pdfDocRef.current = null;
      if (viewer) viewer.setDocument(null as unknown as pdfjsLib.PDFDocumentProxy);
      if (linkService) linkService.setDocument(null, null);
      return;
    }

    if (containerRef.current && viewer && pdfDocRef.current) {
      savedScrollRef.current = {
        scrollTop: containerRef.current.scrollTop,
        scrollLeft: containerRef.current.scrollLeft,
        scaleValue: viewer.currentScaleValue || String(viewer.currentScale || 1),
      };
      if (viewerDivRef.current) {
        viewerDivRef.current.style.minHeight = `${viewerDivRef.current.scrollHeight}px`;
      }
    }

    setError(null);
    loadingTask = pdfjsLib.getDocument({ url: pdfUrl });

    loadingTask.promise
      .then((doc) => {
        if (cancelled) {
          void doc.cleanup();
          return;
        }
        const prevDoc = pdfDocRef.current;
        pdfDocRef.current = doc;
        setNumPages(doc.numPages);
        if (viewer) viewer.setDocument(doc);
        if (linkService) linkService.setDocument(doc, null);
        if (prevDoc && prevDoc !== doc) void prevDoc.cleanup();
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load PDF');
          if (viewerDivRef.current) viewerDivRef.current.style.minHeight = '';
        }
      });

    return () => {
      cancelled = true;
      void loadingTask?.destroy();
    };
  }, [pdfUrl]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const viewer = pdfViewerRef.current;
      if (!viewer) return;
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      const next = Math.max(0.25, Math.min(4.0, (viewer.currentScale || 1) * factor));
      viewer.currentScale = Number(next.toFixed(2));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => {
    for (const timer of highlightTimersRef.current) clearTimeout(timer);
    highlightTimersRef.current = [];
    const viewer = pdfViewerRef.current;
    if (!viewer || highlightBoxes.length === 0) return;

    const firstBox = highlightBoxes[0]!;
    if (firstBox.page >= 1 && firstBox.page <= viewer.pagesCount) {
      viewer.currentPageNumber = firstBox.page;
    }

    const mountHighlights = () => {
      const createdEls: HTMLElement[] = [];
      for (const box of highlightBoxes) {
        const pageView = viewer.getPageView(box.page - 1);
        if (!pageView || !pageView.div) continue;
        const scale = pageView.viewport.scale;
        const hl = document.createElement('div');
        hl.className = 'texmesh-synctex-highlight';
        hl.style.position = 'absolute';
        hl.style.left = `${Math.max(0, box.h * scale - 4)}px`;
        hl.style.top = `${Math.max(0, (box.v - box.height) * scale - 2)}px`;
        hl.style.width = `${Math.max(36, box.width * scale + 8)}px`;
        hl.style.height = `${Math.max(16, box.height * scale + 6)}px`;
        hl.style.backgroundColor = 'rgba(255, 204, 32, 0.42)';
        hl.style.border = '2px solid #eab308';
        hl.style.borderRadius = '3px';
        hl.style.pointerEvents = 'none';
        hl.style.zIndex = '15';
        hl.style.transition = 'opacity 0.6s ease';
        pageView.div.appendChild(hl);
        createdEls.push(hl);
      }

      if (createdEls[0]) {
        createdEls[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
      }

      const fadeTimer = setTimeout(() => {
        for (const el of createdEls) el.style.opacity = '0';
      }, 2200);
      const removeTimer = setTimeout(() => {
        for (const el of createdEls) el.remove();
      }, 2900);
      highlightTimersRef.current.push(fadeTimer, removeTimer);
    };

    const rafTimer = setTimeout(mountHighlights, 60);
    highlightTimersRef.current.push(rafTimer);

    return () => {
      for (const timer of highlightTimersRef.current) clearTimeout(timer);
      highlightTimersRef.current = [];
      viewerDivRef.current
        ?.querySelectorAll('.texmesh-synctex-highlight')
        .forEach((el) => el.remove());
    };
  }, [highlightBoxes]);

  const jumpToPage = useCallback((p: number) => {
    const viewer = pdfViewerRef.current;
    if (!viewer || viewer.pagesCount === 0) return;
    const clamped = Math.max(1, Math.min(viewer.pagesCount, p));
    viewer.currentPageNumber = clamped;
    setCurrentPage(clamped);
    setPageInput(String(clamped));
  }, []);

  const setScalePreset = useCallback((val: number | 'page-width' | 'page-fit') => {
    const viewer = pdfViewerRef.current;
    if (!viewer) return;
    if (typeof val === 'number') {
      viewer.currentScale = Math.max(0.25, Math.min(4.0, val));
    } else {
      viewer.currentScaleValue = val;
    }
  }, []);

  const zoomIn = useCallback(() => {
    const viewer = pdfViewerRef.current;
    if (!viewer) return;
    viewer.currentScale = Math.min(4.0, Number(((viewer.currentScale || 1) + 0.15).toFixed(2)));
  }, []);

  const zoomOut = useCallback(() => {
    const viewer = pdfViewerRef.current;
    if (!viewer) return;
    viewer.currentScale = Math.max(0.25, Number(((viewer.currentScale || 1) - 0.15).toFixed(2)));
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      getVisiblePdfLocation: () => {
        const viewer = pdfViewerRef.current;
        const container = containerRef.current;
        if (!viewer || !container || viewer.pagesCount === 0) return null;
        const pageNum = viewer.currentPageNumber || 1;
        const pageView = viewer.getPageView(pageNum - 1);
        if (!pageView || !pageView.div) return null;

        const containerRect = container.getBoundingClientRect();
        const pageRect = pageView.div.getBoundingClientRect();
        const targetClientX = pageRect.left + pageRect.width * 0.35;
        const visibleTop = Math.max(pageRect.top + 36, containerRect.top + containerRect.height * 0.25);
        const targetClientY = Math.min(pageRect.bottom - 20, visibleTop);

        const scale = pageView.viewport.scale || 1;
        return {
          page: pageNum,
          x: Math.max(0, (targetClientX - pageRect.left) / scale),
          y: Math.max(0, (targetClientY - pageRect.top) / scale),
        };
      },
      zoomIn,
      zoomOut,
      fitWidth: () => setScalePreset('page-width'),
      fitHeight: () => setScalePreset('page-fit'),
    }),
    [setScalePreset, zoomIn, zoomOut]
  );

  const handleViewerDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const viewer = pdfViewerRef.current;
    if (!viewer) return;
    const pageEl = (e.target as HTMLElement | null)?.closest<HTMLElement>('.page[data-page-number]');
    if (!pageEl) return;
    const pageNum = Number(pageEl.dataset.pageNumber);
    if (!pageNum) return;
    const pageView = viewer.getPageView(pageNum - 1);
    const rect = pageEl.getBoundingClientRect();
    const scale = pageView?.viewport?.scale || viewer.currentScale || 1;
    onInverseSynctex(pageNum, (e.clientX - rect.left) / scale, (e.clientY - rect.top) / scale);
  };

  const togglePresentationMode = async () => {
    const el = rootRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await el.requestFullscreen();
    } catch {}
  };

  return (
    <div
      ref={rootRef}
      className={classNames('pdf h-100 position-relative d-flex flex-column', {
        'pdf-dark-mode': pdfDarkMode,
      })}
    >
      <PdfToolbar
        detachedMode={detachedMode}
        pdfUrl={pdfUrl}
        compiling={compiling}
        canEdit={canEdit}
        autoCompile={autoCompile}
        compileDraft={compileDraft}
        stopOnFirstError={stopOnFirstError}
        hasUncompiledChanges={hasUncompiledChanges}
        pdfDarkMode={pdfDarkMode}
        showLogs={showLogs}
        compileResult={compileResult}
        errorCount={errorCount}
        warningCount={warningCount}
        numPages={numPages}
        currentPage={currentPage}
        pageInput={pageInput}
        scaleDisplay={scaleDisplay}
        zoomInput={zoomInput}
        isFullscreen={isFullscreen}
        onPageInputChange={setPageInput}
        onZoomInputChange={setZoomInput}
        onJumpToPage={jumpToPage}
        onZoomIn={zoomIn}
        onZoomOut={zoomOut}
        onSetScalePreset={setScalePreset}
        onToggleFullscreen={() => void togglePresentationMode()}
        onCompile={onCompile}
        onStopCompile={onStopCompile}
        onToggleAutoCompile={onToggleAutoCompile}
        onToggleCompileDraft={onToggleCompileDraft}
        onToggleStopOnFirstError={onToggleStopOnFirstError}
        onTogglePdfDarkMode={onTogglePdfDarkMode}
        onToggleLogs={onToggleLogs}
      />

      {showLogs && (
        <LogsPanel
          result={compileResult}
          compiling={compiling}
          canEdit={canEdit}
          onJumpToLocation={onJumpToLocation}
          onInsertPackage={onInsertPackage}
          onClearCache={onClearCache}
          getOutputFileUrl={getOutputFileUrl}
          onClose={onToggleLogs}
        />
      )}

      <div className="pdf-viewer position-relative flex-grow-1" style={{ top: 0 }}>
        <div className="pdfjs-viewer pdfjs-viewer-outer h-100 position-relative">
          <div
            ref={containerRef}
            className="pdfjs-viewer-inner"
            style={{ position: 'absolute', inset: 0, overflow: 'auto' }}
            onDoubleClick={handleViewerDoubleClick}
          >
            {error && (
              <div className="alert alert-danger m-3" role="alert">
                {error}
              </div>
            )}

            {!pdfUrl && !compiling && !error && (
              <div className="h-100 d-flex flex-column align-items-center justify-content-center text-center p-4">
                <MaterialIcon
                  type="picture_as_pdf"
                  style={{
                    fontSize: '48px',
                    color: 'var(--content-secondary-themed)',
                    marginBottom: '12px',
                  }}
                />
                <p className="mb-1 fw-semibold" style={{ color: 'var(--content-primary-themed)' }}>
                  {t('pdf.noCompiledPdf')}
                </p>
                <p className="small text-muted mb-3">{t('pdf.compileHint')}</p>
                {canEdit && !detachedMode && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() =>
                      onCompile({ forceFull: false, draft: compileDraft, stopOnFirstError })
                    }
                  >
                    {t('pdf.recompile')}
                  </button>
                )}
              </div>
            )}

            <div
              ref={viewerDivRef}
              className="pdfViewer"
              style={{ display: pdfUrl ? 'block' : 'none', paddingBottom: '24px' }}
            />
          </div>
        </div>
      </div>
    </div>
  );
});
