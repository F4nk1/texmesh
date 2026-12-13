import React from 'react';
import { ListTree } from 'lucide-react';
import type { LatexOutlineItem } from '@texmesh/latex-core';

export interface OutlinePanelProps {
  items: LatexOutlineItem[];
  onJumpToLine: (line: number) => void;
}

export const OutlinePanel: React.FC<OutlinePanelProps> = ({ items, onJumpToLine }) => {
  return (
    <div className="flex flex-col border-t border-slate-800 max-h-60">
      <div className="px-3 py-2 border-b border-slate-800 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
        <ListTree className="w-3.5 h-3.5 text-emerald-400" /> Esquema (Outline)
      </div>
      <div className="overflow-auto p-1.5 space-y-0.5 text-xs">
        {items.length === 0 ? (
          <p className="text-[11px] text-slate-500 px-2 py-2">Sin secciones detectadas</p>
        ) : (
          items.map((item, idx) => (
            <button
              key={`${item.offset}-${idx}`}
              type="button"
              onClick={() => onJumpToLine(item.line)}
              className="w-full text-left px-2 py-1 rounded hover:bg-slate-800 text-slate-300 hover:text-white flex items-center justify-between gap-2 cursor-pointer"
              style={{ paddingLeft: `${Math.max(0, item.level - 2) * 10 + 8}px` }}
            >
              <span className="truncate">{item.title}</span>
              <span className="text-[10px] font-mono text-slate-500 shrink-0">L{item.line}</span>
            </button>
          ))
        )}
      </div>
    </div>
  );
};
