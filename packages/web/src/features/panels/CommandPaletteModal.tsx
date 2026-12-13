import React, { useEffect, useMemo, useState } from 'react';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';

export interface PaletteAction {
  id: string;
  label: string;
  category: 'Command' | 'File';
  shortcut?: string;
  icon: string;
  run: () => void;
}

export const CommandPaletteModal: React.FC<{
  actions: PaletteAction[];
  onClose: () => void;
}> = ({ actions, onClose }) => {
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) => a.label.toLowerCase().includes(q) || a.category.toLowerCase().includes(q)
    );
  }, [actions, query]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  const executeSelected = () => {
    const item = filtered[selectedIdx];
    if (!item) return;
    onClose();
    item.run();
  };

  return (
    <div className="ol-modal-overlay align-items-start pt-5" role="dialog" aria-modal="true" onClick={onClose}>
      <div
        className="modal-dialog modal-md"
        style={{ maxWidth: '560px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-content shadow-lg overflow-hidden">
          <div
            className="p-2 border-bottom d-flex align-items-center gap-2"
            style={{ borderColor: 'var(--border-divider-themed)' }}
          >
            <MaterialIcon type="search" style={{ color: 'var(--content-secondary-themed)' }} />
            <input
              autoFocus
              type="text"
              className="form-control form-control-sm border-0 shadow-none"
              style={{
                backgroundColor: 'transparent',
                color: 'var(--content-primary-themed)',
              }}
              placeholder="Type a command or file name…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  onClose();
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setSelectedIdx((i) => Math.min(filtered.length - 1, i + 1));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setSelectedIdx((i) => Math.max(0, i - 1));
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  executeSelected();
                }
              }}
            />
            <kbd style={{ fontSize: '11px' }}>ESC</kbd>
          </div>

          <div style={{ maxHeight: '340px', overflowY: 'auto' }}>
            {filtered.length === 0 ? (
              <div className="p-4 text-center small text-muted">No matching commands or files.</div>
            ) : (
              <ul className="list-unstyled mb-0 p-1">
                {filtered.map((item, idx) => {
                  const active = idx === selectedIdx;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        className="btn btn-sm w-100 d-flex align-items-center justify-content-between text-start border-0 px-2 py-2 rounded"
                        style={{
                          backgroundColor: active ? 'var(--bg-accent-03)' : 'transparent',
                          color: active ? 'var(--green-70)' : 'var(--content-primary-themed)',
                        }}
                        onMouseEnter={() => setSelectedIdx(idx)}
                        onClick={() => {
                          onClose();
                          item.run();
                        }}
                      >
                        <span className="d-inline-flex align-items-center gap-2 min-w-0">
                          <MaterialIcon type={item.icon} style={{ fontSize: '18px' }} />
                          <span className="text-truncate">{item.label}</span>
                        </span>
                        <span className="d-inline-flex align-items-center gap-2 ms-2 flex-shrink-0">
                          {item.shortcut && <kbd style={{ fontSize: '11px' }}>{item.shortcut}</kbd>}
                          <span className="badge text-bg-secondary" style={{ fontSize: '10px' }}>
                            {item.category}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
