import React, { useState } from 'react';
import type { SnapshotMeta } from '@texmesh/protocol';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';
import { ConfirmModal } from '../../overleaf/Notifications.js';

export interface HistoryPanelProps {
  snapshots: SnapshotMeta[];
  canEdit: boolean;
  loading: boolean;
  onCreateSnapshot: (label: string) => Promise<void>;
  onRestoreSnapshot: (snapId: string) => Promise<void>;
  onClose: () => void;
}

export const HistoryPanel: React.FC<HistoryPanelProps> = ({
  snapshots,
  canEdit,
  loading,
  onCreateSnapshot,
  onRestoreSnapshot,
  onClose,
}) => {
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState<SnapshotMeta | null>(null);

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

  return (
    <div
      className="h-100 d-flex flex-column border-start"
      style={{
        width: '320px',
        backgroundColor: 'var(--bg-primary-themed)',
        borderColor: 'var(--border-divider-themed)',
        color: 'var(--content-primary-themed)',
      }}
    >
      <div
        className="rail-panel-header border-bottom"
        style={{ borderColor: 'var(--border-divider-themed)' }}
      >
        <h2 className="rail-panel-title d-flex align-items-center gap-2">
          <MaterialIcon type="history" style={{ fontSize: '18px' }} />
          History
        </h2>
        <button
          type="button"
          className="btn btn-sm rail-panel-header-button-subdued"
          title="Back to editor"
          onClick={onClose}
        >
          <MaterialIcon type="close" style={{ fontSize: '18px' }} />
        </button>
      </div>

      {canEdit && (
        <form
          onSubmit={handleSave}
          className="p-3 border-bottom"
          style={{ borderColor: 'var(--border-divider-themed)' }}
        >
          <label className="form-label small fw-semibold mb-1">Label this version</label>
          <div className="input-group input-group-sm">
            <input
              type="text"
              className="form-control form-control-sm"
              placeholder="e.g. Submission v1"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
            <button type="submit" disabled={busy || !label.trim()} className="btn btn-primary btn-sm">
              Save
            </button>
          </div>
        </form>
      )}

      <div className="flex-grow-1 overflow-auto p-3 d-flex flex-column gap-2">
        {loading ? (
          <div className="text-muted small">Connect to a node to view saved version snapshots.</div>
        ) : snapshots.length === 0 ? (
          <div className="text-center py-4 small text-muted">
            <MaterialIcon type="bookmark_border" style={{ fontSize: '28px', marginBottom: '6px' }} />
            <p className="mb-0">No labeled versions yet. Label a version above to save a snapshot.</p>
          </div>
        ) : (
          snapshots.map((snap) => (
            <div
              key={snap.id}
              className="card"
              style={{
                backgroundColor: 'var(--bg-secondary-themed)',
                borderColor: 'var(--border-primary-themed)',
              }}
            >
              <div className="card-body p-2">
                <div className="d-flex justify-content-between align-items-start gap-2">
                  <div className="min-w-0">
                    <div className="fw-semibold small text-truncate d-flex align-items-center gap-1">
                      <MaterialIcon
                        type="label"
                        style={{ fontSize: '15px', color: 'var(--green-60)' }}
                      />
                      <span>{snap.label}</span>
                    </div>
                    <div className="text-muted" style={{ fontSize: '11px' }}>
                      {new Date(snap.createdAt).toLocaleString()}
                    </div>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      disabled={busy}
                      className="btn btn-outline-secondary btn-sm py-0 px-2"
                      style={{ fontSize: '11px' }}
                      onClick={() => setConfirmRestore(snap)}
                    >
                      Restore
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {confirmRestore && (
        <ConfirmModal
          title="Restore version"
          body={`Restore version "${confirmRestore.label}"? All project files will be updated in real time for all collaborators.`}
          confirmLabel="Restore"
          onCancel={() => setConfirmRestore(null)}
          onConfirm={async () => {
            const id = confirmRestore.id;
            setConfirmRestore(null);
            await onRestoreSnapshot(id);
          }}
        />
      )}
    </div>
  );
};
