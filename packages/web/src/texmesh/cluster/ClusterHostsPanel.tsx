import React, { useState } from 'react';
import type {
  LeaderInfo,
  NodeDescriptor,
  NodeHostTokenRecord,
  UserProfile,
} from '@texmesh/protocol';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';
import { NotificationBanner, type NoticeVariant } from '../../features/notifications/Notifications.js';
import { formatRelativeTime } from '../../features/project-list/util/format-time.js';
import { EdgeApi } from '../api/index.js';
import { useI18n } from '../i18n/I18nContext.js';

export interface ClusterHostsPanelProps {
  edgeUrl: string;
  token: string;
  user: UserProfile;
  offlineEdge: boolean;
  leader: LeaderInfo | null;
  nodes: NodeDescriptor[];
  hostTokens: NodeHostTokenRecord[];
  onRefresh: () => Promise<void>;
  onToast: (variant: NoticeVariant, message: string) => void;
}

export const ClusterHostsPanel: React.FC<ClusterHostsPanelProps> = ({
  edgeUrl,
  token,
  user,
  offlineEdge,
  leader,
  nodes,
  hostTokens,
  onRefresh,
  onToast,
}) => {
  const { locale, t } = useI18n();
  const [newHostTokenLabel, setNewHostTokenLabel] = useState('');
  const [createdHostToken, setCreatedHostToken] = useState<{ token: string; label: string } | null>(
    null
  );

  const handleCreateHostToken = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await EdgeApi.createNodeToken(edgeUrl, token, {
        label: newHostTokenLabel.trim() || `${user.alias}-host`,
        ttlDays: 365,
      });
      setCreatedHostToken({ token: res.token, label: res.record.label });
      setNewHostTokenLabel('');
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Error');
    }
  };

  const handleRevokeHostToken = async (tokenId: string) => {
    try {
      await EdgeApi.revokeNodeToken(edgeUrl, token, tokenId);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Error');
    }
  };

  return (
    <div className="d-flex flex-column gap-3">
      <div className="card" style={{ backgroundColor: 'var(--bg-primary-themed)' }}>
        <div className="card-body">
          <h2 className="h5 mb-1">{t('dash.hostTokensTitle')}</h2>
          <p className="small text-muted mb-3">{t('dash.hostTokensDesc')}</p>

          <form onSubmit={handleCreateHostToken} className="row g-2 mb-3">
            <div className="col-sm-8">
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder={t('dash.tokenLabelPrompt')}
                value={newHostTokenLabel}
                onChange={(e) => setNewHostTokenLabel(e.target.value)}
              />
            </div>
            <div className="col-sm-4">
              <button
                type="submit"
                disabled={!user.canBeHost || offlineEdge}
                className="btn btn-primary btn-sm w-100"
              >
                {t('dash.generateHostToken')}
              </button>
            </div>
          </form>

          {createdHostToken && (
            <div
              className="p-3 rounded border mb-3"
              style={{
                backgroundColor: 'var(--bg-secondary-themed)',
                borderColor: 'var(--green-60, #138a07)',
              }}
            >
              <div className="d-flex justify-content-between align-items-center mb-2">
                <strong className="small">{t('dash.tokenCreatedTitle')}</strong>
                <button
                  type="button"
                  className="btn btn-primary btn-sm py-0 px-2"
                  onClick={() => {
                    const snippet = `EDGE_URL=${edgeUrl}\nNODE_ID=${createdHostToken.label}\nNODE_AUTH_TOKEN=${createdHostToken.token}\n`;
                    void navigator.clipboard.writeText(snippet);
                    onToast('success', t('common.copied'));
                  }}
                >
                  {t('common.copy')} .env
                </button>
              </div>
              <div className="small text-muted mb-1">{t('dash.tokenEnvSnippet')}</div>
              <pre className="p-2 rounded mb-0 small font-monospace user-select-all bg-dark text-light">
                {`EDGE_URL=${edgeUrl}\nNODE_ID=${createdHostToken.label}\nNODE_AUTH_TOKEN=${createdHostToken.token}`}
              </pre>
            </div>
          )}

          {hostTokens.length === 0 ? (
            <div className="small text-muted">{t('dash.noHostTokens')}</div>
          ) : (
            <div className="table-responsive">
              <table className="table table-sm align-middle mb-0">
                <thead>
                  <tr>
                    <th>Label</th>
                    <th>Expires</th>
                    <th>Last Used</th>
                    <th className="text-end">{t('dash.colActions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {hostTokens.map((tk) => (
                    <tr key={tk.id}>
                      <td className="fw-semibold small">{tk.label}</td>
                      <td className="small text-muted">
                        {new Date(tk.expiresAt).toLocaleDateString()}
                      </td>
                      <td className="small text-muted">
                        {tk.lastUsedAt ? formatRelativeTime(tk.lastUsedAt, locale) : '—'}
                      </td>
                      <td className="text-end">
                        <button
                          type="button"
                          className="btn btn-outline-danger btn-sm py-0 px-2"
                          onClick={() => void handleRevokeHostToken(tk.id)}
                        >
                          {t('dash.revokeToken')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="card" style={{ backgroundColor: 'var(--bg-primary-themed)' }}>
        <div className="card-body">
          <div className="d-flex justify-content-between align-items-center mb-3">
            <h2 className="h5 mb-0">{t('dash.activeNodesTitle', { count: nodes.length })}</h2>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
              onClick={() => void onRefresh()}
            >
              <MaterialIcon type="refresh" style={{ fontSize: '16px' }} />
            </button>
          </div>
          {nodes.length === 0 ? (
            <NotificationBanner variant="info" message={t('dash.noActiveNodes')} />
          ) : (
            <div className="table-responsive">
              <table className="table table-hover mb-0 align-middle">
                <thead>
                  <tr>
                    <th>Node ID</th>
                    <th>Endpoint</th>
                    <th>Role</th>
                    <th>TeX Live</th>
                    <th>Jobs</th>
                    <th>Heartbeat</th>
                  </tr>
                </thead>
                <tbody>
                  {nodes.map((n) => (
                    <tr key={n.nodeId}>
                      <td className="fw-semibold font-monospace small">{n.nodeId}</td>
                      <td className="small text-muted">{n.publicUrl}</td>
                      <td>
                        <span
                          className={`badge ${
                            leader?.leaderNodeId === n.nodeId
                              ? 'text-bg-success'
                              : 'text-bg-secondary'
                          }`}
                        >
                          {leader?.leaderNodeId === n.nodeId
                            ? 'LEADER'
                            : n.canLead
                              ? 'REPLICA'
                              : 'WORKER'}
                        </span>
                      </td>
                      <td className="small">
                        {n.hasTexlive ? (
                          <span className="text-success">Ready</span>
                        ) : (
                          <span className="text-muted">Lite</span>
                        )}
                      </td>
                      <td className="small">{n.activeJobs}</td>
                      <td className="small text-muted">
                        {formatRelativeTime(n.lastSeenAt, locale)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
