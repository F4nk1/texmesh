import React, { useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Terminal } from 'lucide-react';
import { LatexLogParser, type LatexLogEntry } from '@texmesh/latex-core';
import type { CompileResult } from '@texmesh/protocol';

export interface LogsPanelProps {
  result: CompileResult | null;
  onJumpToLocation: (file: string | undefined, line: number) => void;
}

export const LogsPanel: React.FC<LogsPanelProps> = ({ result, onJumpToLocation }) => {
  const [tab, setTab] = useState<'parsed' | 'raw'>('parsed');

  const parsed = useMemo(() => {
    if (!result?.logText) {
      return { errors: [] as LatexLogEntry[], warnings: [] as LatexLogEntry[], all: [] as LatexLogEntry[] };
    }
    try {
      return new LatexLogParser(result.logText, { ignoreDuplicates: true }).parse();
    } catch {
      return { errors: [], warnings: [], all: [] };
    }
  }, [result?.logText]);

  if (!result) {
    return (
      <div className="px-3 py-2 text-xs text-slate-500 flex items-center gap-2">
        <Terminal className="w-3.5 h-3.5" /> Listo para compilar.
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-slate-950 border-t border-slate-800">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-slate-800 text-xs bg-slate-900/70">
        <div className="flex items-center gap-3">
          <span
            className={`inline-flex items-center gap-1 font-medium ${
              result.status === 'success' ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {result.status === 'success' ? (
              <CheckCircle2 className="w-3.5 h-3.5" />
            ) : (
              <AlertCircle className="w-3.5 h-3.5" />
            )}
            {result.status === 'success' ? 'Compilado' : 'Error'} ({result.durationMs} ms)
          </span>
          <span className="text-[11px] text-slate-400 font-mono">
            {result.delegated ? `Delegado → ${result.executedOnNodeId}` : `Nodo ${result.executedOnNodeId}`}
          </span>
          <span className="inline-flex items-center gap-1 text-rose-400">
            <AlertCircle className="w-3 h-3" /> {parsed.errors.length}
          </span>
          <span className="inline-flex items-center gap-1 text-amber-400">
            <AlertTriangle className="w-3 h-3" /> {parsed.warnings.length}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTab('parsed')}
            className={`px-2 py-0.5 rounded cursor-pointer ${
              tab === 'parsed' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Resumen
          </button>
          <button
            type="button"
            onClick={() => setTab('raw')}
            className={`px-2 py-0.5 rounded cursor-pointer ${
              tab === 'raw' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Log crudo
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-2.5 text-xs space-y-1.5">
        {tab === 'raw' ? (
          <pre className="font-mono text-[11px] text-slate-300 whitespace-pre-wrap leading-relaxed">
            {result.logText}
          </pre>
        ) : parsed.errors.length === 0 && parsed.warnings.length === 0 ? (
          <p className="text-slate-500 px-1 py-2">
            {result.status === 'success'
              ? 'Sin errores ni advertencias.'
              : result.logText.slice(0, 600)}
          </p>
        ) : (
          [...parsed.errors, ...parsed.warnings].map((entry, idx) => {
            const lineNum = typeof entry.line === 'number' ? entry.line : parseInt(String(entry.line ?? ''), 10);
            const hasLine = Number.isFinite(lineNum) && lineNum > 0;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => hasLine && onJumpToLocation(entry.file, lineNum)}
                className={`w-full text-left p-2 rounded-lg border transition-colors ${
                  entry.level === 'error'
                    ? 'bg-rose-950/40 border-rose-800/60 hover:bg-rose-950/70 text-rose-200'
                    : 'bg-amber-950/30 border-amber-800/50 hover:bg-amber-950/60 text-amber-200'
                } ${hasLine ? 'cursor-pointer' : 'cursor-default'}`}
              >
                <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                  <span className="font-semibold truncate">{entry.message}</span>
                  <span className="text-slate-400 shrink-0">
                    {entry.file ? entry.file.replace(/^\.\//, '') : 'main.tex'}
                    {hasLine ? `:${lineNum}` : ''}
                  </span>
                </div>
                {entry.content && (
                  <pre className="mt-1 text-[10px] text-slate-400 whitespace-pre-wrap line-clamp-2">
                    {entry.content.trim()}
                  </pre>
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
