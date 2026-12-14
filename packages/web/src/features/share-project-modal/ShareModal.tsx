import React, { useEffect, useState } from 'react';
import type { PeerRole, ProjectMemberInfo } from '@texmesh/protocol';
import { EdgeApi } from '../../texmesh/api/index.js';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';
import { useI18n } from '../../texmesh/i18n/I18nContext.js';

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
  const { t } = useI18n();
  const [members, setMembers] = useState<ProjectMemberInfo[]>([]);
  const [emailInput, setEmailInput] = useState('');
  const [emailRole, setEmailRole] = useState<'EDITOR' | 'VIEWER'>('EDITOR');
  const [inviteRole, setInviteRole] = useState<'EDITOR' | 'VIEWER'>('EDITOR');
  const [generatedCode, setGeneratedCode] = useState<string | null>(null);
  const [copiedMode, setCopiedMode] = useState<'link' | 'code' | null>(null);
  const [busyEmail, setBusyEmail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const isOwner = myRole === 'OWNER';

  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [onClose]);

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

  const handleInviteByEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailInput.trim()) return;
    setError(null);
    setSuccessMsg(null);
    setBusyEmail(true);
    try {
      const { member } = await EdgeApi.inviteMemberByEmail(
        edgeUrl,
        token,
        projectId,
        emailInput.trim(),
        emailRole
      );
      setEmailInput('');
      setSuccessMsg(`${member.alias} (${member.email}) → ${member.role}`);
      await loadMembers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add collaborator');
    } finally {
      setBusyEmail(false);
    }
  };

  const handleGenerateInvite = async () => {
    setError(null);
    try {
      const { invite } = await EdgeApi.createProjectInvite(edgeUrl, token, projectId, inviteRole);
      setGeneratedCode(invite.code);
      setCopiedMode(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate invite code');
    }
  };

  const shareUrl = generatedCode
    ? `${window.location.origin}${window.location.pathname}#/join/${encodeURIComponent(generatedCode)}`
    : null;

  return (
    <div className="ol-modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-dialog modal-md" onClick={(e) => e.stopPropagation()}>
        <div className="modal-content">
          <div className="modal-header">
            <h3 className="modal-title h5 mb-0">
              {t('share.title')} — “{projectName}”
            </h3>
            <button type="button" className="btn-close" aria-label={t('common.close')} onClick={onClose} />
          </div>

          <div className="modal-body d-flex flex-column gap-3" style={{ maxHeight: '75vh', overflowY: 'auto' }}>
            {error && <div className="alert alert-danger py-2 mb-0 small">{error}</div>}
            {successMsg && <div className="alert alert-success py-2 mb-0 small">{successMsg}</div>}

            {/* 1. Direct Email Invite (Overleaf Share Modal top section) */}
            {isOwner && (
              <form
                onSubmit={handleInviteByEmail}
                className="p-3 rounded border"
                style={{
                  backgroundColor: 'var(--bg-secondary-themed)',
                  borderColor: 'var(--border-primary-themed)',
                }}
              >
                <div className="small fw-semibold mb-2">{t('share.inviteByEmail')}</div>
                <div className="d-flex gap-2">
                  <input
                    type="email"
                    required
                    className="form-control form-control-sm"
                    placeholder="colleague@university.edu"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                  />
                  <select
                    value={emailRole}
                    onChange={(e) => setEmailRole(e.target.value as 'EDITOR' | 'VIEWER')}
                    className="form-select form-select-sm"
                    style={{ width: 'auto' }}
                  >
                    <option value="EDITOR">{t('common.editor')}</option>
                    <option value="VIEWER">{t('common.viewer')}</option>
                  </select>
                  <button
                    type="submit"
                    disabled={busyEmail || !emailInput.trim()}
                    className="btn btn-primary btn-sm text-nowrap"
                  >
                    {t('share.inviteBtn')}
                  </button>
                </div>
              </form>
            )}

            {/* 2. Link Sharing (Overleaf clickable join URL + invite code) */}
            {isOwner && (
              <div
                className="p-3 rounded border"
                style={{
                  backgroundColor: 'var(--bg-secondary-themed)',
                  borderColor: 'var(--border-primary-themed)',
                }}
              >
                <div className="small fw-semibold mb-2">{t('share.linkSharing')}</div>
                <div className="d-flex gap-2">
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as 'EDITOR' | 'VIEWER')}
                    className="form-select form-select-sm"
                  >
                    <option value="EDITOR">{t('common.editor')}</option>
                    <option value="VIEWER">{t('common.viewer')}</option>
                  </select>
                  <button
                    type="button"
                    className="btn btn-outline-primary btn-sm text-nowrap"
                    onClick={() => void handleGenerateInvite()}
                  >
                    {inviteRole === 'EDITOR'
                      ? t('share.generateEditorLink')
                      : t('share.generateViewerLink')}
                  </button>
                </div>

                {shareUrl && generatedCode && (
                  <div className="mt-2 d-flex flex-column gap-2">
                    <div className="input-group input-group-sm">
                      <input
                        type="text"
                        readOnly
                        className="form-control form-control-sm font-monospace"
                        value={shareUrl}
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm d-inline-flex align-items-center gap-1"
                        onClick={() => {
                          void navigator.clipboard.writeText(shareUrl);
                          setCopiedMode('link');
                        }}
                      >
                        <MaterialIcon
                          type={copiedMode === 'link' ? 'check' : 'link'}
                          style={{ fontSize: '15px' }}
                        />
                        {copiedMode === 'link' ? t('common.copied') : t('common.copy')}
                      </button>
                    </div>
                    <div className="d-flex align-items-center justify-content-between small text-muted">
                      <span>
                        Code: <code className="user-select-all">{generatedCode}</code>
                      </span>
                      <button
                        type="button"
                        className="btn btn-link btn-sm p-0 text-decoration-none"
                        onClick={() => {
                          void navigator.clipboard.writeText(generatedCode);
                          setCopiedMode('code');
                        }}
                      >
                        {copiedMode === 'code' ? t('common.copied') : t('common.copy')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 3. Project Members List */}
            <div>
              <div className="small fw-semibold mb-2">
                {t('share.membersHeader')} ({members.length})
              </div>
              <ul
                className="list-group list-group-flush border rounded"
                style={{ borderColor: 'var(--border-primary-themed)' }}
              >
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
                            <option value="EDITOR">{t('common.editor')}</option>
                            <option value="VIEWER">{t('common.viewer')}</option>
                          </select>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-danger"
                            title={t('common.delete')}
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
              {t('common.done')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
