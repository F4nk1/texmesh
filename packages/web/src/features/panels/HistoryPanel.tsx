import React, { useState } from 'react';
import { History, Plus, RotateCcw } from 'lucide-react';
import type { SnapshotMeta } from '@texmesh/protocol';

export interface HistoryPanelProps {
  snapshots: SnapshotMeta[];
  canEdit: boolean;
  loading: boolean;
  onCreateSnapshot: (label: string) => Promise<void>;
  onRestoreSnapshot: (snapId: string) => Promise<void>;
}

export const HistoryPanel: React.FC<HistoryPanelProps> = ({
  snapshots,
  canEdit,
  loading,
  onCreateSnapshot,
  onRestoreSnapshot,
}) => {
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSave = async () => {
    setBusy(true);
    try {
      await onCreateSnapshot(label.trim() || `Versión ${new Date().toLocaleString()}`);
      setLabel('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-slate-900/80 border-l border-slate-800">
      <div className="px-3 py-2 border-b border-slate-800 text-xs font-semibold text-slate-200 flex items-center gap-1.5">
        <History className="w-3.5 h-3.5 text-indigo-400" /> Historial de Versiones
      </div>

      {canEdit && (
        <div className="p-2.5 border-b border-slate-800 space-y-2 bg-slate-950/50">
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Etiqueta (ej. Envío borrador v1)"
            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
          />
          <button
            type="button"
            disabled={busy || loading}
            onClick={() => void handleSave()}
            className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Guardar Snapshot
          </button>
        </div>
      )}

      <div className="flex-1 overflow-auto p-2.5 space-y-2">
        {snapshots.length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-6">
            Aún no hay snapshots guardados en este proyecto.
          </p>
        ) : (
          snapshots.map((snap) => (
            <div
              key={snap.id}
              className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5 text-xs space-y-1.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-200">{snap.label}</p>
                  <p className="text-[11px] text-slate-400">
                    {snap.authorEmail} · {snap.fileCount} archivos
                  </p>
                  <p className="text-[10px] text-slate-500 font-mono">
                    {new Date(snap.createdAt).toLocaleString()}
                  </p>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(`¿Restaurar el proyecto al snapshot "${snap.label}"?`)) {
                        void onRestoreSnapshot(snap.id);
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800 hover:bg-amber-600 text-slate-200 text-[11px] cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" /> Restaurar
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
