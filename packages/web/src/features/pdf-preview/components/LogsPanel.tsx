import React, { useMemo, useState } from 'react';
import type { CompileResult } from '@texmesh/protocol';
import {
  BibLogParser,
  LatexLogParser,
  explainLatexLogEntry,
  type LatexLogEntry,
} from '@texmesh/latex-core';
import { MaterialIcon } from '../../../overleaf/MaterialIcon.js';
import { useI18n } from '../../../texmesh/i18n/I18nContext.js';

export interface LogsPanelProps {
  result: CompileResult | null;
  compiling?: boolean;
  canEdit?: boolean;
  onJumpToLocation: (file: string | undefined, line: number) => void;
  onInsertPackage?: (pkg: string) => void;
  onClearCache?: () => void | Promise<void>;
  getOutputFileUrl?: (blobHash: string, mime: string, filename: string) => string | null;
  onClose: () => void;
}

interface UnifiedLogItem {
  id: string;
  level: 'error' | 'warning' | 'typesetting';
  message: string;
  file?: string;
  line?: number;
  content?: string;
  source: 'latex' | 'bibtex';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const LogsPanel: React.FC<LogsPanelProps> = ({
  result,
  compiling = false,
  canEdit = false,
  onJumpToLocation,
  onInsertPackage,
  onClearCache,
  getOutputFileUrl,
  onClose,
}) => {
  const { locale, t } = useI18n();
  const [tab, setTab] = useState<'all' | 'errors' | 'warnings' | 'info'>('all');
  const [showRaw, setShowRaw] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [showOtherFiles, setShowOtherFiles] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);

  const items = useMemo<UnifiedLogItem[]>(() => {
    if (!result) return [];
    const list: UnifiedLogItem[] = [];

    if (result.logText) {
      try {
        const parsed = new LatexLogParser(result.logText, { ignoreDuplicates: true }).parse();
        const pushLatex = (entry: LatexLogEntry, idx: number, level: UnifiedLogItem['level']) => {
          list.push({
            id: `tex_${level}_${idx}`,
            level,
            message: entry.message,
            file: entry.file,
            line: entry.line !== null && entry.line !== undefined ? Number(entry.line) : undefined,
            content: entry.content || entry.raw,
            source: 'latex',
          });
        };
        parsed.errors.forEach((e, i) => pushLatex(e, i, 'error'));
        parsed.warnings.forEach((w, i) => pushLatex(w, i, 'warning'));
        parsed.typesetting.forEach((ts, i) => pushLatex(ts, i, 'typesetting'));
      } catch {}

      try {
        const bibParsed = new BibLogParser(result.logText).parse();
        bibParsed.all.forEach((b, i) => {
          const parsedLine = b.line ? Number(b.line) : undefined;
          list.push({
            id: `bib_${i}`,
            level: b.level === 'error' ? 'error' : b.level === 'warning' ? 'warning' : 'typesetting',
            message: `[BibTeX] ${b.message}`,
            file: b.file || undefined,
            line: parsedLine && !Number.isNaN(parsedLine) ? parsedLine : undefined,
            content: b.raw,
            source: 'bibtex',
          });
        });
      } catch {}
    }

    return list;
  }, [result]);

  const errorItems = useMemo(() => items.filter((i) => i.level === 'error'), [items]);
  const warningItems = useMemo(() => items.filter((i) => i.level === 'warning'), [items]);
  const infoItems = useMemo(() => items.filter((i) => i.level === 'typesetting'), [items]);

  const visibleEntries =
    tab === 'errors'
      ? errorItems
      : tab === 'warnings'
        ? warningItems
        : tab === 'info'
          ? infoItems
          : items;

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleClearCache = async () => {
    if (!onClearCache || clearingCache) return;
    setClearingCache(true);
    try {
      await onClearCache();
    } finally {
      setClearingCache(false);
    }
  };

  const outputFiles = result?.outputFiles ?? [];

  return (
    <div className="new-logs-pane">
      {/* Overleaf 4-Tab Error Logs Header */}
      <div
        className="error-logs-tabs border-bottom justify-content-between align-items-center pe-2"
        style={{ borderColor: 'var(--border-divider-themed)', flexShrink: 0 }}
      >
        <div className="d-flex flex-wrap">
          <button
            type="button"
            className="btn border-0 rounded-0 error-logs-tab-header"
            aria-selected={!showRaw && tab === 'all'}
            onClick={() => {
              setShowRaw(false);
              setTab('all');
            }}
          >
            <span>{t('logs.tabAll')}</span>
            <span className="error-logs-tab-count">{items.length}</span>
          </button>
          <button
            type="button"
            className="btn border-0 rounded-0 error-logs-tab-header"
            aria-selected={!showRaw && tab === 'errors'}
            onClick={() => {
              setShowRaw(false);
              setTab('errors');
            }}
          >
            <span>{t('logs.tabErrors')}</span>
            <span
              className="error-logs-tab-count"
              style={
                errorItems.length > 0
                  ? { backgroundColor: 'var(--red-60, #c81e1e)', color: '#fff' }
                  : undefined
              }
            >
              {errorItems.length}
            </span>
          </button>
          <button
            type="button"
            className="btn border-0 rounded-0 error-logs-tab-header"
            aria-selected={!showRaw && tab === 'warnings'}
            onClick={() => {
              setShowRaw(false);
              setTab('warnings');
            }}
          >
            <span>{t('logs.tabWarnings')}</span>
            <span
              className="error-logs-tab-count"
              style={
                warningItems.length > 0
                  ? { backgroundColor: 'var(--yellow-50, #d97706)', color: '#fff' }
                  : undefined
              }
            >
              {warningItems.length}
            </span>
          </button>
          <button
            type="button"
            className="btn border-0 rounded-0 error-logs-tab-header"
            aria-selected={!showRaw && tab === 'info'}
            onClick={() => {
              setShowRaw(false);
              setTab('info');
            }}
          >
            <span>{t('logs.tabInfo')}</span>
            <span className="error-logs-tab-count">{infoItems.length}</span>
          </button>
        </div>

        <div className="d-flex align-items-center gap-1">
          <button
            type="button"
            className={`btn btn-sm ${showRaw ? 'btn-primary' : 'btn-outline-secondary'} py-0 px-2`}
            style={{ fontSize: '12px' }}
            onClick={() => setShowRaw((v) => !v)}
          >
            {showRaw ? t('logs.rawLogHide') : t('logs.rawLogShow')}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-link text-decoration-none d-inline-flex align-items-center"
            title={t('pdf.viewPdf')}
            onClick={onClose}
          >
            <MaterialIcon type="close" style={{ fontSize: '18px' }} />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="error-logs">
        <div className="logs-pane-content">
          {!result ? (
            <div className="log-entry text-center py-4 text-muted small">
              {t('pdf.compileHint')}
            </div>
          ) : showRaw ? (
            <div className="log-entry">
              <div className="d-flex justify-content-between align-items-center mb-2 small text-muted">
                <span>
                  Status: <strong>{result.status}</strong> · Node:{' '}
                  <code>{result.executedOnNodeId}</code> · {result.durationMs} ms
                </span>
              </div>
              <pre
                className="log-entry-content-raw"
                style={{ maxHeight: '68vh', overflow: 'auto', whiteSpace: 'pre-wrap' }}
              >
                {result.logText || '(Empty log)'}
              </pre>
            </div>
          ) : visibleEntries.length === 0 ? (
            <div className="log-entry">
              {result.stopped ? (
                <div className="d-flex align-items-start gap-2">
                  <MaterialIcon
                    type="stop_circle"
                    style={{ color: 'var(--content-warning-themed)', fontSize: '20px' }}
                  />
                  <div>
                    <p className="log-entry-header-text log-entry-header-text-warning">
                      {t('logs.compileStopped')}
                    </p>
                    <div className="small text-muted">
                      {result.executedOnNodeId} · {result.durationMs} ms
                    </div>
                  </div>
                </div>
              ) : result.status === 'error' ? (
                <div className="d-flex flex-column gap-2">
                  <div className="d-flex align-items-start gap-2">
                    <MaterialIcon
                      type="error"
                      style={{ color: 'var(--content-danger-themed)', fontSize: '20px' }}
                    />
                    <div>
                      <p className="log-entry-header-text log-entry-header-text-error">
                        {t('logs.compileFailedGeneric')}
                      </p>
                      <div className="small text-muted">
                        Node: <code>{result.executedOnNodeId}</code> · {result.durationMs} ms
                      </div>
                    </div>
                  </div>
                  {result.logText && (
                    <pre
                      className="log-entry-content-raw mb-0"
                      style={{ maxHeight: '42vh', overflow: 'auto', whiteSpace: 'pre-wrap' }}
                    >
                      {result.logText.slice(-4000)}
                    </pre>
                  )}
                </div>
              ) : (
                <div className="d-flex align-items-center gap-2">
                  <MaterialIcon
                    type="check_circle"
                    style={{ color: 'var(--content-positive-themed)', fontSize: '20px' }}
                  />
                  <div>
                    <p className="log-entry-header-text log-entry-header-text-success">
                      {t('logs.compiledCleanly')}
                    </p>
                    <div className="small text-muted">
                      {result.executedOnNodeId} · {result.durationMs} ms
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            visibleEntries.map((entry) => {
              const hint = explainLatexLogEntry(entry.message, entry.content ?? '', locale);
              const isExpanded = expandedIds.has(entry.id) || entry.level === 'error';
              const locationLabel = `${entry.file ?? result.mainFile}${entry.line ? `, line ${entry.line}` : ''}`;

              return (
                <div key={entry.id} className="log-entry">
                  <div className="log-entry-header-card">
                    <button
                      type="button"
                      className="log-entry-header-button"
                      onClick={() => toggleExpand(entry.id)}
                    >
                      <MaterialIcon
                        type={isExpanded ? 'expand_more' : 'chevron_right'}
                        className="log-entry-expand-icon"
                        style={{ fontSize: '18px', color: 'var(--content-secondary-themed)' }}
                      />
                      <MaterialIcon
                        type={
                          entry.level === 'error'
                            ? 'error'
                            : entry.level === 'warning'
                              ? 'warning'
                              : 'info'
                        }
                        style={{
                          color:
                            entry.level === 'error'
                              ? 'var(--content-danger-themed)'
                              : entry.level === 'warning'
                                ? 'var(--content-warning-themed)'
                                : 'var(--content-info-themed)',
                          fontSize: '20px',
                          flexShrink: 0,
                        }}
                      />
                      <div className="log-entry-header-content">
                        <p
                          className={`log-entry-header-text ${
                            entry.level === 'error'
                              ? 'log-entry-header-text-error'
                              : entry.level === 'warning'
                                ? 'log-entry-header-text-warning'
                                : 'log-entry-header-text-info'
                          }`}
                        >
                          {entry.message}
                        </p>
                        <span className="log-entry-location">
                          <bdi>{`\u202A${locationLabel}\u202C`}</bdi>
                        </span>
                      </div>
                    </button>

                    {entry.line && (
                      <button
                        type="button"
                        className="btn btn-sm icon-button-small d-inline-flex align-items-center"
                        title={t('logs.jumpToLine')}
                        onClick={() => onJumpToLocation(entry.file, Number(entry.line))}
                      >
                        <MaterialIcon type="my_location" style={{ fontSize: '17px' }} />
                      </button>
                    )}
                  </div>

                  {isExpanded && (
                    <div className="mt-2 pt-2 border-top" style={{ borderColor: 'var(--border-divider-themed)' }}>
                      {hint && (
                        <div
                          className="p-2 rounded mb-2 small"
                          style={{
                            backgroundColor: 'var(--bg-secondary-themed)',
                            borderLeft: `3px solid ${
                              entry.level === 'error'
                                ? 'var(--content-danger-themed)'
                                : 'var(--content-warning-themed)'
                            }`,
                          }}
                        >
                          {hint.improvedTitle && (
                            <div className="fw-semibold mb-1">{hint.improvedTitle}</div>
                          )}
                          <div className="mb-1">{hint.explanation}</div>
                          {hint.suggestedCommand && (
                            <div className="text-muted font-monospace" style={{ fontSize: '11px' }}>
                              {hint.suggestedCommand}
                            </div>
                          )}
                          {hint.suggestedPackage && onInsertPackage && canEdit && (
                            <button
                              type="button"
                              className="btn btn-outline-primary btn-sm mt-2 py-0 px-2 d-inline-flex align-items-center gap-1"
                              style={{ fontSize: '12px' }}
                              onClick={() => onInsertPackage(hint.suggestedPackage!)}
                            >
                              <MaterialIcon type="auto_fix_high" style={{ fontSize: '15px' }} />
                              <span>
                                {t('logs.addPackageBtn', { pkg: hint.suggestedPackage })}
                              </span>
                            </button>
                          )}
                        </div>
                      )}
                      {entry.content && (
                        <div className="log-entry-content-raw-container">
                          <pre
                            className="log-entry-content-raw mb-0"
                            style={{ whiteSpace: 'pre-wrap' }}
                          >
                            {entry.content}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Overleaf Bottom Logs Action Bar: Clear Cached Files + Other Logs and Files */}
      <div
        className="d-flex align-items-center justify-content-between px-3 py-2 border-top"
        style={{
          backgroundColor: 'var(--bg-primary-themed)',
          borderColor: 'var(--border-divider-themed)',
          flexShrink: 0,
        }}
      >
        <div className="d-flex align-items-center gap-2">
          {onClearCache && canEdit && (
            <button
              type="button"
              className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-1"
              disabled={compiling || clearingCache}
              onClick={() => void handleClearCache()}
            >
              <MaterialIcon type="delete_sweep" style={{ fontSize: '16px' }} />
              <span>{t('logs.clearCache')}</span>
            </button>
          )}
        </div>

        <div className="dropdown position-relative">
          <button
            type="button"
            className="btn btn-outline-secondary btn-sm dropdown-toggle d-inline-flex align-items-center gap-1"
            disabled={outputFiles.length === 0}
            onClick={() => setShowOtherFiles((v) => !v)}
          >
            <MaterialIcon type="folder_open" style={{ fontSize: '16px' }} />
            <span>
              {t('logs.otherFiles')}
              {outputFiles.length > 0 ? ` (${outputFiles.length})` : ''}
            </span>
          </button>

          {showOtherFiles && outputFiles.length > 0 && (
            <>
              <div className="ol-dropdown-backdrop" onClick={() => setShowOtherFiles(false)} />
              <ul
                className="dropdown-menu show shadow"
                style={{
                  position: 'absolute',
                  bottom: '100%',
                  right: 0,
                  left: 'auto',
                  marginBottom: '4px',
                  zIndex: 1060,
                  minWidth: '230px',
                }}
              >
                {outputFiles.map((f) => {
                  const href = getOutputFileUrl?.(f.blobHash, f.mimeType, f.name) ?? null;
                  return (
                    <li key={f.name}>
                      {href ? (
                        <a
                          href={href}
                          download={f.name}
                          className="dropdown-item d-flex align-items-center justify-content-between gap-2 small"
                          onClick={() => setShowOtherFiles(false)}
                        >
                          <span className="d-inline-flex align-items-center gap-1">
                            <MaterialIcon type="description" style={{ fontSize: '15px' }} />
                            <span>{f.name}</span>
                          </span>
                          <span className="text-muted" style={{ fontSize: '11px' }}>
                            {formatBytes(f.size)}
                          </span>
                        </a>
                      ) : (
                        <span className="dropdown-item disabled small">{f.name}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
