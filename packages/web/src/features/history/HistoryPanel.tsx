import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { SnapshotMeta } from '@texmesh/protocol';
import type { SnapshotRecord } from '../../texmesh/api/index.js';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';
import { ConfirmModal } from '../notifications/Notifications.js';
import { useI18n } from '../../texmesh/i18n/I18nContext.js';

export interface DiffLine {
  kind: 'same' | 'add' | 'del';
  oldLine: number | null;
  newLine: number | null;
  text: string;
}

/**
 * Clean line-by-line LCS diff for Overleaf History Diff Viewer.
 * Falls back gracefully for very large files (> 2500 lines) to stay instant.
 */
export function computeLineDiff(oldText: string, newText: string): DiffLine[] {
  const a = oldText === '' ? [] : oldText.split('\n');
  const b = newText === '' ? [] : newText.split('\n');

  if (a.length * b.length > 1_200_000) {
    // Fast prefix/suffix trim fallback for huge generated files
    const out: DiffLine[] = [];
    const maxLen = Math.max(a.length, b.length);
    for (let i = 0; i < maxLen; i++) {
      if (a[i] === b[i]) {
        out.push({ kind: 'same', oldLine: i + 1, newLine: i + 1, text: a[i]! });
      } else {
        if (i < a.length) out.push({ kind: 'del', oldLine: i + 1, newLine: null, text: a[i]! });
        if (i < b.length) out.push({ kind: 'add', oldLine: null, newLine: i + 1, text: b[i]! });
      }
    }
    return out;
  }

  const m = a.length;
  const n = b.length;
  const dp: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    const row = dp[i]!;
    const nextRow = dp[i + 1]!;
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) row[j] = nextRow[j + 1]! + 1;
      else row[j] = Math.max(nextRow[j]!, row[j + 1]!);
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ kind: 'same', oldLine: i + 1, newLine: j + 1, text: a[i]! });
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      out.push({ kind: 'del', oldLine: i + 1, newLine: null, text: a[i]! });
      i++;
    } else {
      out.push({ kind: 'add', oldLine: null, newLine: j + 1, text: b[j]! });
      j++;
    }
  }
  while (i < m) {
    out.push({ kind: 'del', oldLine: i + 1, newLine: null, text: a[i]! });
    i++;
  }
  while (j < n) {
    out.push({ kind: 'add', oldLine: null, newLine: j + 1, text: b[j]! });
    j++;
  }
  return out;
}

export interface HistoryPanelProps {
  snapshots: SnapshotMeta[];
  currentDocsMap: Record<string, string>;
  canEdit: boolean;
  loading: boolean;
  onLoadSnapshot: (snapId: string) => Promise<SnapshotRecord | null>;
  onCreateSnapshot: (label: string) => Promise<void>;
  onRestoreSnapshot: (snapId: string) => Promise<void>;
  onRestoreSingleFile?: (snapId: string, filePath: string) => Promise<void>;
  getSnapshotZipUrl?: (snapId: string) => string | null;
  onClose: () => void;
}

export const HistoryPanel: React.FC<HistoryPanelProps> = ({
  snapshots,
  currentDocsMap,
  canEdit,
  loading,
  onLoadSnapshot,
  onCreateSnapshot,
  onRestoreSnapshot,
  onRestoreSingleFile,
  getSnapshotZipUrl,
  onClose,
}) => {
  const { t } = useI18n();
  const [filterMode, setFilterMode] = useState<'all' | 'labels'>('all');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [selectedSnapId, setSelectedSnapId] = useState<string | null>(snapshots[0]?.id ?? null);
  const [selectedRecord, setSelectedRecord] = useState<SnapshotRecord | null>(null);
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [loadingSnap, setLoadingSnap] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState<SnapshotMeta | null>(null);
  const [confirmRestoreFile, setConfirmRestoreFile] = useState<{ snapId: string; path: string } | null>(null);
  const [changeCursor, setChangeCursor] = useState(0);

  const diffContainerRef = useRef<HTMLDivElement>(null);

  const visibleSnapshots = useMemo(
    () => (filterMode === 'labels' ? snapshots.filter((s) => !s.auto) : snapshots),
    [snapshots, filterMode]
  );

  useEffect(() => {
    if (!selectedSnapId && visibleSnapshots[0]) {
      setSelectedSnapId(visibleSnapshots[0].id);
    }
  }, [visibleSnapshots, selectedSnapId]);

  useEffect(() => {
    if (!selectedSnapId) {
      setSelectedRecord(null);
      return;
    }
    let cancelled = false;
    setLoadingSnap(true);
    void onLoadSnapshot(selectedSnapId)
      .then((rec) => {
        if (cancelled) return;
        setSelectedRecord(rec);
        const firstDoc = rec?.files.find((f) => f.kind === 'doc')?.path ?? null;
        setSelectedFilePath((prev) =>
          prev && rec?.files.some((f) => f.path === prev) ? prev : firstDoc
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingSnap(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedSnapId, onLoadSnapshot]);

  // Compute A/M/D file statuses comparing selected snapshot vs current workspace
  const changedFiles = useMemo(() => {
    if (!selectedRecord) return [];
    const snapMap = new Map<string, string>();
    for (const f of selectedRecord.files) {
      if (f.kind === 'doc') snapMap.set(f.path, f.content ?? '');
    }
    const allPaths = Array.from(new Set([...snapMap.keys(), ...Object.keys(currentDocsMap)])).sort();
    return allPaths.map((p) => {
      const inSnap = snapMap.has(p);
      const inCur = Object.prototype.hasOwnProperty.call(currentDocsMap, p);
      let status: 'A' | 'M' | 'D' | '=' = '=';
      if (inSnap && !inCur) status = 'D';
      else if (!inSnap && inCur) status = 'A';
      else if (snapMap.get(p) !== currentDocsMap[p]) status = 'M';
      return {
        path: p,
        status,
        snapText: snapMap.get(p) ?? '',
        curText: currentDocsMap[p] ?? '',
      };
    });
  }, [selectedRecord, currentDocsMap]);

  const activeFileEntry = useMemo(
    () => changedFiles.find((f) => f.path === selectedFilePath) ?? changedFiles[0] ?? null,
    [changedFiles, selectedFilePath]
  );

  const diffLines = useMemo(() => {
    if (!activeFileEntry) return [];
    return computeLineDiff(activeFileEntry.snapText, activeFileEntry.curText);
  }, [activeFileEntry]);

  const changeIndices = useMemo(
    () =>
      diffLines
        .map((l, idx) => (l.kind !== 'same' ? idx : -1))
        .filter((idx) => idx >= 0),
    [diffLines]
  );

  const jumpToChange = (delta: number) => {
    if (changeIndices.length === 0) return;
    const nextIdx = (changeCursor + delta + changeIndices.length) % changeIndices.length;
    setChangeCursor(nextIdx);
    const lineIdx = changeIndices[nextIdx]!;
    const rowEl = diffContainerRef.current?.querySelector<HTMLElement>(`[data-diff-row="${lineIdx}"]`);
    rowEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;
    setBusy(true);
    try {
      await onCreateSnapshot(label.trim());
      setLabel('');
    } finally {
      setBusy(false);
    }
  };

  const selectedMeta = snapshots.find((s) => s.id === selectedSnapId) ?? null;

  return (
    <div
      className="h-100 w-100 d-flex flex-column"
      style={{
        backgroundColor: 'var(--bg-primary-themed)',
        color: 'var(--content-primary-themed)',
      }}
    >
      {/* Top Overleaf History Header */}
      <div
        className="d-flex align-items-center justify-content-between px-3 py-2 border-bottom"
        style={{
          backgroundColor: 'var(--bg-secondary-themed)',
          borderColor: 'var(--border-divider-themed)',
          flexShrink: 0,
        }}
      >
        <div className="d-flex align-items-center gap-3">
          <button
            type="button"
            className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-1"
            onClick={onClose}
          >
            <MaterialIcon type="arrow_back" style={{ fontSize: '16px' }} />
            <span>{t('ide.backToEditor')}</span>
          </button>
          <span className="fw-semibold d-inline-flex align-items-center gap-1">
            <MaterialIcon type="history" style={{ fontSize: '18px' }} />
            <span>{t('ide.history')}</span>
          </span>
          {selectedMeta && (
            <span className="small text-muted d-none d-md-inline">
              {t('history.diffWithCurrent')}
            </span>
          )}
        </div>

        <div className="d-flex align-items-center gap-2">
          {changeIndices.length > 0 && (
            <div className="btn-group btn-group-sm">
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center"
                title={t('history.prevChange')}
                onClick={() => jumpToChange(-1)}
              >
                <MaterialIcon type="keyboard_arrow_up" style={{ fontSize: '16px' }} />
              </button>
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center"
                title={t('history.nextChange')}
                onClick={() => jumpToChange(1)}
              >
                <MaterialIcon type="keyboard_arrow_down" style={{ fontSize: '16px' }} />
              </button>
            </div>
          )}

          {selectedMeta && getSnapshotZipUrl?.(selectedMeta.id) && (
            <a
              href={getSnapshotZipUrl(selectedMeta.id)!}
              download={`${selectedMeta.id}.zip`}
              className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-1"
            >
              <MaterialIcon type="folder_zip" style={{ fontSize: '16px' }} />
              <span className="d-none d-lg-inline">{t('history.downloadSnapshotZip')}</span>
            </a>
          )}

          {selectedMeta && canEdit && (
            <button
              type="button"
              className="btn btn-primary btn-sm d-inline-flex align-items-center gap-1"
              onClick={() => setConfirmRestore(selectedMeta)}
            >
              <MaterialIcon type="restore" style={{ fontSize: '16px' }} />
              <span>{t('history.restoreFullVersion')}</span>
            </button>
          )}
        </div>
      </div>

      {/* 3-Column Overleaf Full-Width History Body */}
      <div className="d-flex flex-grow-1" style={{ minHeight: 0 }}>
        {/* Left: Changed Files Tree (A / M / D) */}
        <div
          className="border-end d-flex flex-column"
          style={{
            width: '240px',
            flexShrink: 0,
            backgroundColor: 'var(--bg-secondary-themed)',
            borderColor: 'var(--border-divider-themed)',
          }}
        >
          <div
            className="px-3 py-2 border-bottom small fw-semibold"
            style={{ borderColor: 'var(--border-divider-themed)' }}
          >
            {t('history.changedFiles')}
          </div>
          <div className="flex-grow-1 overflow-auto p-2 d-flex flex-column gap-1">
            {changedFiles.length === 0 ? (
              <div className="small text-muted p-2">—</div>
            ) : (
              changedFiles.map((f) => {
                const active = activeFileEntry?.path === f.path;
                return (
                  <button
                    key={f.path}
                    type="button"
                    className="btn btn-sm border-0 text-start d-flex align-items-center justify-content-between px-2 py-1 rounded"
                    style={{
                      backgroundColor: active ? 'var(--bg-accent-03)' : 'transparent',
                      color: active ? 'var(--green-70)' : 'var(--content-primary-themed)',
                    }}
                    onClick={() => setSelectedFilePath(f.path)}
                  >
                    <span className="text-truncate small">{f.path}</span>
                    {f.status !== '=' && (
                      <span
                        className={`badge ${
                          f.status === 'A'
                            ? 'text-bg-success'
                            : f.status === 'D'
                              ? 'text-bg-danger'
                              : 'text-bg-warning'
                        }`}
                        style={{ fontSize: '10px' }}
                      >
                        {f.status}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Center: Line-by-Line Colored Diff Viewer */}
        <div className="flex-grow-1 d-flex flex-column" style={{ minWidth: 0 }}>
          {activeFileEntry && (
            <div
              className="px-3 py-1 border-bottom d-flex align-items-center justify-content-between small"
              style={{
                backgroundColor: 'var(--bg-primary-themed)',
                borderColor: 'var(--border-divider-themed)',
              }}
            >
              <span className="fw-semibold font-monospace">{activeFileEntry.path}</span>
              {canEdit &&
                selectedMeta &&
                onRestoreSingleFile &&
                activeFileEntry.status !== 'A' && (
                  <button
                    type="button"
                    className="btn btn-outline-primary btn-sm py-0 px-2"
                    style={{ fontSize: '11px' }}
                    onClick={() =>
                      setConfirmRestoreFile({ snapId: selectedMeta.id, path: activeFileEntry.path })
                    }
                  >
                    {t('history.restoreThisFile')}
                  </button>
                )}
            </div>
          )}

          <div
            ref={diffContainerRef}
            className="flex-grow-1 overflow-auto"
            style={{
              fontFamily: 'var(--source-font-family, monospace)',
              fontSize: '12.5px',
              lineHeight: 1.55,
            }}
          >
            {loadingSnap ? (
              <div className="p-4 text-muted small">{t('common.loading')}</div>
            ) : !selectedRecord ? (
              <div className="p-5 text-center text-muted small">
                {snapshots.length === 0 ? 'No snapshots saved yet.' : 'Select a version on the right.'}
              </div>
            ) : (
              <table className="w-100" style={{ borderCollapse: 'collapse' }}>
                <tbody>
                  {diffLines.map((dl, idx) => {
                    const bg =
                      dl.kind === 'add'
                        ? 'rgba(34, 197, 94, 0.16)'
                        : dl.kind === 'del'
                          ? 'rgba(239, 68, 68, 0.16)'
                          : 'transparent';
                    const marker = dl.kind === 'add' ? '+' : dl.kind === 'del' ? '−' : ' ';
                    const markerColor =
                      dl.kind === 'add'
                        ? '#15803d'
                        : dl.kind === 'del'
                          ? '#b91c1c'
                          : 'var(--content-secondary-themed)';

                    return (
                      <tr key={idx} data-diff-row={idx} style={{ backgroundColor: bg }}>
                        <td
                          className="text-end px-2 text-muted user-select-none"
                          style={{ width: '42px', fontSize: '11px', opacity: 0.65 }}
                        >
                          {dl.oldLine ?? ''}
                        </td>
                        <td
                          className="text-end px-2 text-muted user-select-none"
                          style={{ width: '42px', fontSize: '11px', opacity: 0.65 }}
                        >
                          {dl.newLine ?? ''}
                        </td>
                        <td
                          className="text-center user-select-none fw-bold"
                          style={{ width: '20px', color: markerColor }}
                        >
                          {marker}
                        </td>
                        <td className="pe-3" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                          {dl.text || ' '}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Right: Version Timeline Sidebar (`All history | Labels` + Label Form) */}
        <div
          className="border-start d-flex flex-column"
          style={{
            width: '300px',
            flexShrink: 0,
            backgroundColor: 'var(--bg-secondary-themed)',
            borderColor: 'var(--border-divider-themed)',
          }}
        >
          <div className="p-2 border-bottom" style={{ borderColor: 'var(--border-divider-themed)' }}>
            <div className="btn-group btn-group-sm w-100 mb-2">
              <button
                type="button"
                className={`btn btn-sm ${filterMode === 'all' ? 'btn-primary' : 'btn-outline-secondary'}`}
                onClick={() => setFilterMode('all')}
              >
                {t('history.allHistory')}
              </button>
              <button
                type="button"
                className={`btn btn-sm ${filterMode === 'labels' ? 'btn-primary' : 'btn-outline-secondary'}`}
                onClick={() => setFilterMode('labels')}
              >
                {t('history.labelsOnly')}
              </button>
            </div>

            {canEdit && (
              <form onSubmit={handleSave} className="input-group input-group-sm">
                <input
                  type="text"
                  className="form-control form-control-sm"
                  placeholder={t('history.addLabel')}
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                />
                <button
                  type="submit"
                  disabled={busy || !label.trim()}
                  className="btn btn-primary btn-sm"
                >
                  {t('common.save')}
                </button>
              </form>
            )}
          </div>

          <div className="flex-grow-1 overflow-auto p-2 d-flex flex-column gap-2">
            {loading ? (
              <div className="text-muted small p-2">{t('common.loading')}</div>
            ) : visibleSnapshots.length === 0 ? (
              <div className="text-center py-4 small text-muted">—</div>
            ) : (
              visibleSnapshots.map((snap) => {
                const active = snap.id === selectedSnapId;
                return (
                  <button
                    key={snap.id}
                    type="button"
                    className="btn text-start p-2 rounded border"
                    style={{
                      backgroundColor: active
                        ? 'var(--bg-accent-03)'
                        : 'var(--bg-primary-themed)',
                      borderColor: active
                        ? 'var(--green-60, #138a07)'
                        : 'var(--border-primary-themed)',
                      color: 'var(--content-primary-themed)',
                    }}
                    onClick={() => setSelectedSnapId(snap.id)}
                  >
                    <div className="d-flex align-items-center gap-1 fw-semibold small">
                      <MaterialIcon
                        type={snap.auto ? 'schedule' : 'label'}
                        style={{
                          fontSize: '15px',
                          color: snap.auto ? 'var(--content-secondary-themed)' : 'var(--green-60)',
                        }}
                      />
                      <span className="text-truncate">
                        {snap.label || t('history.autoCheckpoint')}
                      </span>
                    </div>
                    <div className="text-muted mt-1" style={{ fontSize: '11px' }}>
                      {new Date(snap.createdAt).toLocaleString()} · {snap.authorEmail}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>

      {confirmRestore && (
        <ConfirmModal
          title={t('history.restoreFullVersion')}
          body={`${confirmRestore.label || confirmRestore.id} (${new Date(confirmRestore.createdAt).toLocaleString()})`}
          confirmLabel={t('common.restore')}
          cancelLabel={t('common.cancel')}
          onCancel={() => setConfirmRestore(null)}
          onConfirm={async () => {
            const id = confirmRestore.id;
            setConfirmRestore(null);
            await onRestoreSnapshot(id);
          }}
        />
      )}

      {confirmRestoreFile && onRestoreSingleFile && (
        <ConfirmModal
          title={t('history.restoreThisFile')}
          body={confirmRestoreFile.path}
          confirmLabel={t('common.restore')}
          cancelLabel={t('common.cancel')}
          onCancel={() => setConfirmRestoreFile(null)}
          onConfirm={async () => {
            const { snapId, path } = confirmRestoreFile;
            setConfirmRestoreFile(null);
            await onRestoreSingleFile(snapId, path);
          }}
        />
      )}
    </div>
  );
};
