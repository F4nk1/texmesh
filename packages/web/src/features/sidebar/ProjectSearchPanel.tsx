import React, { useMemo, useState } from 'react';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';

export interface ProjectSearchPanelProps {
  getDocsMap: () => Record<string, string>;
  onJumpToMatch: (filePath: string, line: number) => void;
}

interface SearchHit {
  filePath: string;
  line: number;
  preview: string;
}

export const ProjectSearchPanel: React.FC<ProjectSearchPanelProps> = ({
  getDocsMap,
  onJumpToMatch,
}) => {
  const [query, setQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);

  const results = useMemo<SearchHit[]>(() => {
    const q = query.trim();
    if (q.length < 2) return [];
    const docs = getDocsMap();
    const hits: SearchHit[] = [];
    const needle = caseSensitive ? q : q.toLowerCase();

    for (const [filePath, text] of Object.entries(docs)) {
      const lines = text.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const raw = lines[i]!;
        const hay = caseSensitive ? raw : raw.toLowerCase();
        if (hay.includes(needle)) {
          hits.push({ filePath, line: i + 1, preview: raw.trim().slice(0, 120) });
          if (hits.length >= 200) return hits;
        }
      }
    }
    return hits;
  }, [query, caseSensitive, getDocsMap]);

  return (
    <div className="ide-rail-panel-shell">
      <div className="rail-panel-header border-bottom" style={{ borderColor: 'var(--border-divider-themed)' }}>
        <h2 className="rail-panel-title">Search</h2>
      </div>
      <div className="p-2 border-bottom" style={{ borderColor: 'var(--border-divider-themed)' }}>
        <div className="input-group input-group-sm">
          <input
            type="text"
            className="form-control form-control-sm"
            placeholder="Search in project..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button
            type="button"
            className={`btn btn-sm ${caseSensitive ? 'btn-primary' : 'btn-outline-secondary'}`}
            title="Match case"
            onClick={() => setCaseSensitive((v) => !v)}
          >
            Aa
          </button>
        </div>
      </div>
      <div className="flex-grow-1 overflow-auto p-2">
        {query.trim().length < 2 ? (
          <p className="small text-muted px-2 py-2 mb-0">
            Type at least 2 characters to search across project files.
          </p>
        ) : results.length === 0 ? (
          <p className="small text-muted px-2 py-2 mb-0">No results found.</p>
        ) : (
          <div className="d-flex flex-column gap-1">
            {results.map((hit, idx) => (
              <button
                key={`${hit.filePath}:${hit.line}:${idx}`}
                type="button"
                className="btn btn-sm text-start border-0 p-2 rounded"
                style={{
                  backgroundColor: 'var(--bg-secondary-themed)',
                  color: 'var(--content-primary-themed)',
                }}
                onClick={() => onJumpToMatch(hit.filePath, hit.line)}
              >
                <div className="d-flex align-items-center justify-content-between small fw-semibold mb-1">
                  <span className="text-truncate d-inline-flex align-items-center gap-1">
                    <MaterialIcon type="description" style={{ fontSize: '14px' }} />
                    {hit.filePath}
                  </span>
                  <span className="text-muted">L{hit.line}</span>
                </div>
                <div
                  className="text-truncate"
                  style={{ fontFamily: 'var(--source-font-family, monospace)', fontSize: '11px' }}
                >
                  {hit.preview}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
