import React, { useEffect, useMemo, useState } from 'react';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';
import { useI18n } from '../../texmesh/i18n/I18nContext.js';

export interface ProjectSearchPanelProps {
  loadAllDocsMap: () => Promise<Record<string, string>>;
  initialQuery?: string;
  onJumpToMatch: (filePath: string, line: number) => void;
}

interface SearchHit {
  filePath: string;
  line: number;
  preview: string;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export const ProjectSearchPanel: React.FC<ProjectSearchPanelProps> = ({
  loadAllDocsMap,
  initialQuery = '',
  onJumpToMatch,
}) => {
  const { t } = useI18n();
  const [query, setQuery] = useState(initialQuery);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [docsMap, setDocsMap] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [collapsedFiles, setCollapsedFiles] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (initialQuery) setQuery(initialQuery);
  }, [initialQuery]);

  const refreshDocs = async () => {
    setLoading(true);
    try {
      const map = await loadAllDocsMap();
      setDocsMap(map);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refreshDocs();
  }, [loadAllDocsMap]);

  const { grouped, totalHits, regexError } = useMemo(() => {
    const q = query.trim();
    if (q.length < 2) {
      return { grouped: [] as Array<{ filePath: string; hits: SearchHit[] }>, totalHits: 0, regexError: null as string | null };
    }

    let pattern: RegExp;
    try {
      const core = useRegex ? q : escapeRegExp(q);
      const source = wholeWord ? `\\b(?:${core})\\b` : core;
      pattern = new RegExp(source, caseSensitive ? '' : 'i');
    } catch (err) {
      return {
        grouped: [],
        totalHits: 0,
        regexError: err instanceof Error ? err.message : 'Invalid regex',
      };
    }

    const byFile: Array<{ filePath: string; hits: SearchHit[] }> = [];
    let count = 0;

    for (const [filePath, text] of Object.entries(docsMap).sort(([a], [b]) => a.localeCompare(b))) {
      const lines = text.split('\n');
      const fileHits: SearchHit[] = [];
      for (let i = 0; i < lines.length; i++) {
        const raw = lines[i]!;
        if (pattern.test(raw)) {
          fileHits.push({ filePath, line: i + 1, preview: raw.trim().slice(0, 140) });
          count++;
          if (count >= 400) break;
        }
      }
      if (fileHits.length > 0) {
        byFile.push({ filePath, hits: fileHits });
      }
      if (count >= 400) break;
    }

    return { grouped: byFile, totalHits: count, regexError: null };
  }, [query, caseSensitive, useRegex, wholeWord, docsMap]);

  const toggleFileGroup = (filePath: string) => {
    setCollapsedFiles((prev) => {
      const next = new Set(prev);
      if (next.has(filePath)) next.delete(filePath);
      else next.add(filePath);
      return next;
    });
  };

  return (
    <div className="ide-rail-panel-shell">
      <div
        className="rail-panel-header border-bottom"
        style={{ borderColor: 'var(--border-divider-themed)' }}
      >
        <h2 className="rail-panel-title">{t('search.title')}</h2>
        <button
          type="button"
          className="btn btn-sm rail-panel-header-button-subdued"
          title="Refresh files"
          onClick={() => void refreshDocs()}
        >
          <MaterialIcon type="refresh" style={{ fontSize: '16px' }} />
        </button>
      </div>

      <div className="p-2 border-bottom" style={{ borderColor: 'var(--border-divider-themed)' }}>
        <div className="input-group input-group-sm">
          <input
            autoFocus
            type="text"
            className="form-control form-control-sm"
            placeholder={t('search.placeholder')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button
            type="button"
            className={`btn btn-sm ${caseSensitive ? 'btn-primary' : 'btn-outline-secondary'}`}
            title={t('search.caseSensitive')}
            onClick={() => setCaseSensitive((v) => !v)}
          >
            Aa
          </button>
          <button
            type="button"
            className={`btn btn-sm ${useRegex ? 'btn-primary' : 'btn-outline-secondary'}`}
            title={t('search.regex')}
            onClick={() => setUseRegex((v) => !v)}
          >
            .*
          </button>
          <button
            type="button"
            className={`btn btn-sm ${wholeWord ? 'btn-primary' : 'btn-outline-secondary'}`}
            title={t('search.wholeWord')}
            onClick={() => setWholeWord((v) => !v)}
          >
            W
          </button>
        </div>
        {regexError && <div className="text-danger small mt-1">{regexError}</div>}
        {totalHits > 0 && (
          <div className="text-muted mt-1" style={{ fontSize: '11px' }}>
            {totalHits} · {grouped.length} files
          </div>
        )}
      </div>

      <div className="flex-grow-1 overflow-auto p-2">
        {loading ? (
          <p className="small text-muted px-2 py-2 mb-0">{t('common.loading')}</p>
        ) : query.trim().length < 2 ? (
          <p className="small text-muted px-2 py-2 mb-0">{t('search.placeholder')}</p>
        ) : grouped.length === 0 ? (
          <p className="small text-muted px-2 py-2 mb-0">{t('editor.searchNoMatches')}</p>
        ) : (
          <div className="d-flex flex-column gap-2">
            {grouped.map((group) => {
              const isCollapsed = collapsedFiles.has(group.filePath);
              return (
                <div key={group.filePath} className="border rounded overflow-hidden" style={{ borderColor: 'var(--border-divider-themed)' }}>
                  <button
                    type="button"
                    className="collapsible-file-header w-100 d-flex align-items-center justify-content-between px-2 py-1 border-0 text-start"
                    style={{
                      backgroundColor: 'var(--bg-secondary-themed)',
                      color: 'var(--content-primary-themed)',
                      fontSize: '12px',
                    }}
                    onClick={() => toggleFileGroup(group.filePath)}
                  >
                    <span className="d-inline-flex align-items-center gap-1 text-truncate fw-semibold">
                      <MaterialIcon
                        type={isCollapsed ? 'chevron_right' : 'expand_more'}
                        style={{ fontSize: '16px' }}
                      />
                      <MaterialIcon type="description" style={{ fontSize: '14px' }} />
                      <span className="text-truncate">{group.filePath}</span>
                    </span>
                    <span className="badge text-bg-secondary" style={{ fontSize: '10px' }}>
                      {group.hits.length}
                    </span>
                  </button>

                  {!isCollapsed && (
                    <div className="d-flex flex-column">
                      {group.hits.map((hit, idx) => (
                        <button
                          key={`${hit.line}:${idx}`}
                          type="button"
                          className="btn btn-sm text-start border-0 border-top rounded-0 px-2 py-1 d-flex gap-2"
                          style={{
                            borderColor: 'var(--border-divider-themed)',
                            backgroundColor: 'var(--bg-primary-themed)',
                            color: 'var(--content-primary-themed)',
                          }}
                          onClick={() => onJumpToMatch(hit.filePath, hit.line)}
                        >
                          <span className="text-muted flex-shrink-0" style={{ fontSize: '11px', width: '32px' }}>
                            L{hit.line}
                          </span>
                          <span
                            className="text-truncate"
                            style={{ fontFamily: 'var(--source-font-family, monospace)', fontSize: '11px' }}
                          >
                            {hit.preview}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
