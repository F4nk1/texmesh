import React, { useMemo, useState } from 'react';
import type { CompileResult } from '@texmesh/protocol';
import { LatexLogParser } from '@texmesh/latex-core';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';

export interface LogsPanelProps {
  result: CompileResult | null;
  onJumpToLocation: (file: string | undefined, line: number) => void;
  onClose: () => void;
}

export const LogsPanel: React.FC<LogsPanelProps> = ({ result, onJumpToLocation, onClose }) => {
  const [tab, setTab] = useState<'all' | 'errors' | 'warnings' | 'raw'>('all');

  const parsed = useMemo(() => {
    if (!result?.logText) return { errors: [], warnings: [], typesetting: [], all: [] };
    return new LatexLogParser(result.logText, { ignoreDuplicates: true }).parse();
  }, [result?.logText]);

  const errors = parsed.errors;
  const warnings = parsed.warnings;
  const allEntries = [
    ...errors.map((e) => ({ ...e, kind: 'error' as const })),
    ...warnings.map((w) => ({ ...w, kind: 'warning' as const })),
  ];

  const visibleEntries =
    tab === 'errors'
      ? allEntries.filter((e) => e.kind === 'error')
      : tab === 'warnings'
        ? allEntries.filter((e) => e.kind === 'warning')
        : allEntries;

  return (
    <div className="new-logs-pane">
      {/* Overleaf Error Logs Tabs Header */}
      <div
        className="error-logs-tabs border-bottom justify-content-between align-items-center pe-2"
        style={{ borderColor: 'var(--border-divider-themed)' }}
      >
        <div className="d-flex">
          <button
            type="button"
            className="btn border-0 rounded-0 error-logs-tab-header"
            aria-selected={tab === 'all'}
            onClick={() => setTab('all')}
          >
            <span>All</span>
            <span className="error-logs-tab-count">{allEntries.length}</span>
          </button>
          <button
            type="button"
            className="btn border-0 rounded-0 error-logs-tab-header"
            aria-selected={tab === 'errors'}
            onClick={() => setTab('errors')}
          >
            <span>Errors</span>
            <span className="error-logs-tab-count">{errors.length}</span>
          </button>
          <button
            type="button"
            className="btn border-0 rounded-0 error-logs-tab-header"
            aria-selected={tab === 'warnings'}
            onClick={() => setTab('warnings')}
          >
            <span>Warnings</span>
            <span className="error-logs-tab-count">{warnings.length}</span>
          </button>
          <button
            type="button"
            className="btn border-0 rounded-0 error-logs-tab-header"
            aria-selected={tab === 'raw'}
            onClick={() => setTab('raw')}
          >
            <span>Raw logs</span>
          </button>
        </div>

        <button
          type="button"
          className="btn btn-sm btn-link text-decoration-none d-inline-flex align-items-center gap-1"
          onClick={onClose}
        >
          <MaterialIcon type="close" style={{ fontSize: '18px' }} />
        </button>
      </div>

      {/* Body */}
      <div className="error-logs">
        <div className="logs-pane-content">
          {!result ? (
            <div className="log-entry text-center py-4 text-muted small">
              Compile the project to inspect LaTeX errors, warnings, and raw logs.
            </div>
          ) : tab === 'raw' ? (
            <div className="log-entry">
              <div className="d-flex justify-content-between align-items-center mb-2 small text-muted">
                <span>
                  Status: <strong>{result.status}</strong> · Node: <code>{result.executedOnNodeId}</code> ·{' '}
                  {result.durationMs} ms
                </span>
              </div>
              <pre className="log-entry-content-raw" style={{ maxHeight: '70vh', overflow: 'auto' }}>
                {result.logText || '(Empty log)'}
              </pre>
            </div>
          ) : visibleEntries.length === 0 ? (
            <div className="log-entry">
              <div className="d-flex align-items-center gap-2">
                <MaterialIcon
                  type="check_circle"
                  style={{ color: 'var(--content-positive-themed)', fontSize: '20px' }}
                />
                <div>
                  <p className="log-entry-header-text log-entry-header-text-success">
                    No {tab === 'errors' ? 'errors' : tab === 'warnings' ? 'warnings' : 'issues'}!
                  </p>
                  <div className="small text-muted">
                    Compiled cleanly on {result.executedOnNodeId} in {result.durationMs} ms.
                  </div>
                </div>
              </div>
            </div>
          ) : (
            visibleEntries.map((entry, idx) => (
              <div key={idx} className="log-entry">
                <div className="log-entry-header-card">
                  <button
                    type="button"
                    className="log-entry-header-button"
                    onClick={() => {
                      if (entry.line) onJumpToLocation(entry.file, Number(entry.line));
                    }}
                  >
                    <MaterialIcon
                      type={entry.kind === 'error' ? 'error' : 'warning'}
                      style={{
                        color:
                          entry.kind === 'error'
                            ? 'var(--content-danger-themed)'
                            : 'var(--content-warning-themed)',
                        fontSize: '20px',
                      }}
                    />
                    <div className="log-entry-header-content">
                      <p
                        className={`log-entry-header-text ${
                          entry.kind === 'error'
                            ? 'log-entry-header-text-error'
                            : 'log-entry-header-text-warning'
                        }`}
                      >
                        {entry.message}
                      </p>
                      <span className="log-entry-location">
                        {entry.file ?? result.mainFile}
                        {entry.line ? `, line ${entry.line}` : ''}
                      </span>
                    </div>
                  </button>
                </div>
                {entry.content && (
                  <div className="log-entry-content-raw-container">
                    <pre className="log-entry-content-raw">{entry.content}</pre>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
