import React, { useEffect, useState } from 'react';
import type { PeerRole, ProjectMemberInfo } from '@texmesh/protocol';
import { EdgeApi } from '../../net/api.js';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';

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
  const [inviteRole, setInviteRole] = useState<'EDITOR' | 'VIEWER'>('EDITOR');
  const [generatedCode, setGeneratedCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isOwner = myRole === 'OWNER';

  const loadMembers = async () => {
    try {
      const { members: list } = await EdgeApi.listMembers(edgeUrl, token, projectId);
      setMembers(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load collaborators');
    }
  };

  useEffect(() => {
    void loadMembers();
  }, [projectId]);

  const handleGenerateInvite = async () => {
    setError(null);
    try {
      const { invite } = await EdgeApi.createProjectInvite(edgeUrl, token, projectId, inviteRole);
      setGeneratedCode(invite.code);
      setCopied(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate invite code');
    }
  };

  return (
    <div className="ol-modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-dialog modal-md" onClick={(e) => e.stopPropagation()}>
        <div className="modal-content">
          <div className="modal-header">
            <h3 className="modal-title h5 mb-0">Share “{projectName}”</h3>
            <button type="button" className="btn-close" aria-label="Close" onClick={onClose} />
          </div>

          <div className="modal-body d-flex flex-column gap-3">
            {error && <div className="alert alert-danger py-2 mb-0 small">{error}</div>}

            {isOwner && (
              <div
                className="p-3 rounded border"
                style={{
                  backgroundColor: 'var(--bg-secondary-themed)',
                  borderColor: 'var(--border-primary-themed)',
                }}
              >
                <div className="small fw-semibold mb-2">Invite collaborators</div>
                <div className="d-flex gap-2">
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as 'EDITOR' | 'VIEWER')}
                    className="form-select form-select-sm"
                  >
                    <option value="EDITOR">Can edit</option>
                    <option value="VIEWER">Read only</option>
                  </select>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm text-nowrap"
                    onClick={() => void handleGenerateInvite()}
                  >
                    Generate invite code
                  </button>
                </div>

                {generatedCode && (
                  <div className="input-group input-group-sm mt-2">
                    <input
                      type="text"
                      readOnly
                      className="form-control form-control-sm font-monospace"
                      value={generatedCode}
                    />
                    <button
                      type="button"
                      className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-1"
                      onClick={() => {
                        void navigator.clipboard.writeText(generatedCode);
                        setCopied(true);
                      }}
                    >
                      <MaterialIcon type={copied ? 'check' : 'content_copy'} style={{ fontSize: '15px' }} />
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                )}
              </div>
            )}

            <div>
              <div className="small fw-semibold mb-2">Project members ({members.length})</div>
              <ul className="list-group list-group-flush border rounded" style={{ borderColor: 'var(--border-primary-themed)' }}>
                {members.map((m) => (
                  <li
                    key={m.userId}
                    className="list-group-item d-flex align-items-center justify-content-between py-2"
                    style={{
                      backgroundColor: 'var(--bg-primary-themed)',
                      color: 'var(--content-primary-themed)',
                      borderColor: 'var(--border-divider-themed)',
                    }}
                  >
                    <div>
                      <div className="fw-semibold small">{m.alias}</div>
                      <div className="text-muted" style={{ fontSize: '12px' }}>
                        {m.email}
                      </div>
                    </div>
                    <div className="d-flex align-items-center gap-2">
                      {isOwner && m.role !== 'OWNER' ? (
                        <>
                          <select
                            value={m.role}
                            className="form-select form-select-sm"
                            style={{ width: 'auto' }}
                            onChange={async (e) => {
                              await EdgeApi.updateMemberRole(
                                edgeUrl,
                                token,
                                projectId,
                                m.userId,
                                e.target.value as 'EDITOR' | 'VIEWER'
                              );
                              void loadMembers();
                            }}
                          >
                            <option value="EDITOR">Can edit</option>
                            <option value="VIEWER">Read only</option>
                          </select>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-danger"
                            title="Revoke access"
                            onClick={async () => {
                              await EdgeApi.revokeMember(edgeUrl, token, projectId, m.userId);
                              void loadMembers();
                            }}
                          >
                            <MaterialIcon type="person_remove" style={{ fontSize: '16px' }} />
                          </button>
                        </>
                      ) : (
                        <span className="badge text-bg-secondary">{m.role}</span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
