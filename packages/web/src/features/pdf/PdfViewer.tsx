import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { Download, ZoomIn, ZoomOut, FileWarning, Loader2 } from 'lucide-react';
import type { SynctexForwardBox } from '@texmesh/protocol';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfViewerProps {
  pdfUrl: string | null;
  compiling: boolean;
  highlightBox: SynctexForwardBox | null;
  onInverseSynctex?: (page: number, xPt: number, yPt: number) => void;
}

export const PdfViewer: React.FC<PdfViewerProps> = ({
  pdfUrl,
  compiling,
  highlightBox,
  onInverseSynctex,
}) => {
  const [scale, setScale] = useState(1.2);
  const [numPages, setNumPages] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const pageRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  useEffect(() => {
    if (!pdfUrl) {
      setPdfDoc(null);
      setNumPages(0);
      setLoadError(null);
      return;
    }

    let cancelled = false;
    setLoadError(null);
    const loadingTask = pdfjsLib.getDocument({ url: pdfUrl });
    loadingTask.promise
      .then((doc) => {
        if (cancelled) return;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Error cargando PDF');
        }
      });

    return () => {
      cancelled = true;
      void loadingTask.destroy();
    };
  }, [pdfUrl]);

  useEffect(() => {
    if (!highlightBox) return;
    const el = pageRefs.current.get(highlightBox.page);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightBox]);

  return (
    <div className="flex flex-col h-full bg-slate-900/70 border-l border-slate-800">
      <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800 bg-slate-900 text-xs">
        <div className="flex items-center gap-2 text-slate-300">
          <span className="font-semibold">PDF</span>
          {numPages > 0 && <span className="text-slate-500">{numPages} pág.</span>}
          {compiling && (
            <span className="inline-flex items-center gap-1 text-sky-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Compilando...
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setScale((s) => Math.max(0.5, Number((s - 0.15).toFixed(2))))}
            className="p-1.5 rounded hover:bg-slate-800 text-slate-300 cursor-pointer"
            title="Alejar"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="w-11 text-center font-mono text-slate-400">{Math.round(scale * 100)}%</span>
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(2.5, Number((s + 0.15).toFixed(2))))}
            className="p-1.5 rounded hover:bg-slate-800 text-slate-300 cursor-pointer"
            title="Acercar"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          {pdfUrl && (
            <a
              href={pdfUrl}
              download="document.pdf"
              className="p-1.5 rounded hover:bg-slate-800 text-slate-300"
              title="Descargar PDF"
            >
              <Download className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-auto p-4 flex flex-col items-center gap-4 bg-slate-950/60">
        {loadError && (
          <div className="flex items-center gap-2 text-xs text-rose-300 bg-rose-950/60 border border-rose-800 px-3 py-2 rounded-lg">
            <FileWarning className="w-4 h-4 shrink-0" />
            {loadError}
          </div>
        )}

        {!pdfDoc && !loadError && (
          <div className="my-auto text-center text-slate-500 text-sm max-w-xs space-y-2">
            <p className="font-medium text-slate-400">Sin PDF compilado todavía</p>
            <p className="text-xs">
              Pulsa <span className="text-sky-400 font-semibold">Compilar</span> (o{' '}
              <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono">Ctrl+Enter</kbd>)
              para generar el documento. Doble clic en el PDF salta al código (SyncTeX).
            </p>
          </div>
        )}

        {pdfDoc &&
          Array.from({ length: numPages }, (_, idx) => idx + 1).map((pageNum) => (
            <PdfPageCanvas
              key={`${pageNum}-${scale}`}
              pdfDoc={pdfDoc}
              pageNumber={pageNum}
              scale={scale}
              highlightBox={highlightBox?.page === pageNum ? highlightBox : null}
              registerRef={(el) => {
                if (el) pageRefs.current.set(pageNum, el);
                else pageRefs.current.delete(pageNum);
              }}
              onDoubleClickPt={(xPt, yPt) => onInverseSynctex?.(pageNum, xPt, yPt)}
            />
          ))}
      </div>
    </div>
  );
};

interface PdfPageCanvasProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  highlightBox: SynctexForwardBox | null;
  registerRef: (el: HTMLDivElement | null) => void;
  onDoubleClickPt: (xPt: number, yPt: number) => void;
}

const PdfPageCanvas: React.FC<PdfPageCanvasProps> = ({
  pdfDoc,
  pageNumber,
  scale,
  highlightBox,
  registerRef,
  onDoubleClickPt,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [dims, setDims] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

  useEffect(() => {
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    pdfDoc
      .getPage(pageNumber)
      .then((page) => {
        if (cancelled || !canvasRef.current) return;
        const viewport = page.getViewport({ scale });
        const dpr = window.devicePixelRatio || 1;
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;
        setDims({ width: viewport.width, height: viewport.height });

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderTask = page.render({ canvas, canvasContext: ctx, viewport });
        return renderTask.promise;
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdfDoc, pageNumber, scale]);

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const xPt = (e.clientX - rect.left) / scale;
    const yPt = (e.clientY - rect.top) / scale;
    onDoubleClickPt(Number(xPt.toFixed(2)), Number(yPt.toFixed(2)));
  };

  return (
    <div
      ref={registerRef}
      onDoubleClick={handleDoubleClick}
      className="relative shadow-2xl rounded overflow-hidden bg-white select-none cursor-crosshair"
      style={dims.width > 0 ? { width: dims.width, height: dims.height } : undefined}
      title="Doble clic para ir al código fuente (SyncTeX)"
    >
      <canvas ref={canvasRef} />
      {highlightBox && (
        <div
          className="absolute pointer-events-none bg-sky-400/30 border-2 border-sky-500 rounded-sm animate-pulse"
          style={{
            left: Math.max(0, highlightBox.h * scale - 4),
            top: Math.max(0, (highlightBox.v - highlightBox.height) * scale - 2),
            width: Math.max(24, highlightBox.width * scale + 8),
            height: Math.max(14, highlightBox.height * scale + 6),
          }}
        />
      )}
    </div>
  );
};
