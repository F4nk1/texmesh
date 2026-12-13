import React, { useEffect, useState } from 'react';
import { Copy, Shield, UserPlus, UserX, X } from 'lucide-react';
import type { PeerRole, ProjectMemberInfo } from '@texmesh/protocol';
import { EdgeApi } from '../../net/api.js';

export interface ShareModalProps {
  edgeUrl: string;
  token: string;
  projectId: string;
  projectName: string;
  myRole: PeerRole;
  onClose: () => void;
}

export const ShareModal: React.FC<ShareModalProps> = ({
  edgeUrl,
  token,
  projectId,
  projectName,
  myRole,
  onClose,
}) => {
  const [members, setMembers] = useState<ProjectMemberInfo[]>([]);
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadMembers = async () => {
    try {
      const res = await EdgeApi.listMembers(edgeUrl, token, projectId);
      setMembers(res.members);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    void loadMembers();
  }, [projectId]);

  const handleInvite = async (role: 'EDITOR' | 'VIEWER') => {
    setError(null);
    try {
      const { invite } = await EdgeApi.createProjectInvite(edgeUrl, token, projectId, role);
      setInviteCode(invite.code);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-white">Compartir: {projectName}</h3>
            <p className="text-xs text-slate-400">Gestión de colaboradores y permisos en Cloudflare D1</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="text-xs bg-rose-950/60 border border-rose-800 text-rose-200 px-3 py-2 rounded-lg">
            {error}
          </div>
        )}

        {myRole === 'OWNER' && (
          <div className="space-y-2 bg-slate-950/60 border border-slate-800 rounded-xl p-3">
            <p className="text-xs font-medium text-slate-300">Generar código de invitación</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void handleInvite('EDITOR')}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" /> Invitar EDITOR
              </button>
              <button
                type="button"
                onClick={() => void handleInvite('VIEWER')}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
              >
                <Shield className="w-3.5 h-3.5" /> Invitar VIEWER
              </button>
            </div>
            {inviteCode && (
              <div className="flex items-center justify-between gap-2 bg-slate-900 border border-sky-700/60 rounded-lg px-3 py-2 text-xs font-mono text-sky-300">
                <span className="truncate">{inviteCode}</span>
                <button
                  type="button"
                  onClick={() => void navigator.clipboard.writeText(inviteCode)}
                  className="inline-flex items-center gap-1 text-slate-300 hover:text-white cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" /> Copiar
                </button>
              </div>
            )}
          </div>
        )}

        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Miembros ({members.length})
          </p>
          <ul className="space-y-1.5 max-h-60 overflow-auto">
            {members.map((m) => (
              <li
                key={m.userId}
                className="flex items-center justify-between gap-2 bg-slate-950/60 border border-slate-800 rounded-lg px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-medium text-slate-200 truncate">{m.alias}</p>
                  <p className="text-[11px] text-slate-500 truncate">{m.email}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {myRole === 'OWNER' && m.role !== 'OWNER' ? (
                    <>
                      <select
                        value={m.role}
                        onChange={async (e) => {
                          await EdgeApi.updateMemberRole(
                            edgeUrl,
                            token,
                            projectId,
                            m.userId,
                            e.target.value as 'EDITOR' | 'VIEWER'
                          );
                          await loadMembers();
                        }}
                        className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs text-slate-200"
                      >
                        <option value="EDITOR">EDITOR</option>
                        <option value="VIEWER">VIEWER</option>
                      </select>
                      <button
                        type="button"
                        onClick={async () => {
                          await EdgeApi.revokeMember(edgeUrl, token, projectId, m.userId);
                          await loadMembers();
                        }}
                        className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-800 cursor-pointer"
                        title="Revocar acceso"
                      >
                        <UserX className="w-3.5 h-3.5" />
                      </button>
                    </>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-mono text-[11px]">
                      {m.role}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
};
