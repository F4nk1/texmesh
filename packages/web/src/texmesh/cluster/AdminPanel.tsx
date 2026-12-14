import React, { useState } from 'react';
import type { UserProfile } from '@texmesh/protocol';
import type { NoticeVariant } from '../../features/notifications/Notifications.js';
import { EdgeApi } from '../api/index.js';
import { useI18n } from '../i18n/I18nContext.js';

export interface AdminPanelProps {
  edgeUrl: string;
  token: string;
  adminUsers: UserProfile[];
  onRefresh: () => Promise<void>;
  onToast: (variant: NoticeVariant, message: string) => void;
}

export const AdminPanel: React.FC<AdminPanelProps> = ({
  edgeUrl,
  token,
  adminUsers,
  onRefresh,
  onToast,
}) => {
  const { t } = useI18n();
  const [regInviteCode, setRegInviteCode] = useState<string | null>(null);
  const [tunnelSlug, setTunnelSlug] = useState('');
  const [provisionedTunnel, setProvisionedTunnel] = useState<{
    hostname: string;
    publicUrl: string;
    tunnelToken: string;
  } | null>(null);

  const handleProvisionTunnel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tunnelSlug.trim()) return;
    try {
      const res = await EdgeApi.provisionTunnel(edgeUrl, token, tunnelSlug.trim());
      setProvisionedTunnel(res);
      setTunnelSlug('');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Error');
    }
  };

  return (
    <div className="d-flex flex-column gap-3">
      <div className="card" style={{ backgroundColor: 'var(--bg-primary-themed)' }}>
        <div className="card-body">
          <h2 className="h5 mb-2">{t('dash.adminInvitesTitle')}</h2>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={async () => {
              try {
                const { invite } = await EdgeApi.createRegisterInvite(edgeUrl, token, 10);
                setRegInviteCode(invite.code);
              } catch (err) {
                onToast('error', err instanceof Error ? err.message : 'Error');
              }
            }}
          >
            {t('dash.generateRegInvite')}
          </button>
          {regInviteCode && (
            <div className="input-group input-group-sm mt-2" style={{ maxWidth: '380px' }}>
              <input type="text" readOnly className="form-control font-monospace" value={regInviteCode} />
              <button
                type="button"
                className="btn btn-outline-secondary"
                onClick={() => {
                  void navigator.clipboard.writeText(regInviteCode);
                  onToast('success', t('common.copied'));
                }}
              >
                {t('common.copy')}
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="card" style={{ backgroundColor: 'var(--bg-primary-themed)' }}>
        <div className="card-body">
          <h2 className="h5 mb-3">{t('dash.adminUsersTitle', { count: adminUsers.length })}</h2>
          <div className="table-responsive">
            <table className="table table-sm align-middle mb-0">
              <thead>
                <tr>
                  <th>Alias</th>
                  <th>Email</th>
                  <th>{t('dash.toggleCanHost')}</th>
                  <th>{t('dash.toggleIsAdmin')}</th>
                </tr>
              </thead>
              <tbody>
                {adminUsers.map((u) => (
                  <tr key={u.id}>
                    <td className="fw-semibold small">{u.alias}</td>
                    <td className="small text-muted">{u.email}</td>
                    <td>
                      <input
                        type="checkbox"
                        className="form-check-input"
                        checked={u.canBeHost}
                        onChange={async (e) => {
                          try {
                            await EdgeApi.updateUserPermissions(edgeUrl, token, u.id, {
                              canBeHost: e.target.checked,
                            });
                            await onRefresh();
                          } catch (err) {
                            onToast('error', err instanceof Error ? err.message : 'Error');
                          }
                        }}
                      />
                    </td>
                    <td>
                      <input
                        type="checkbox"
                        className="form-check-input"
                        checked={u.isAdmin}
                        onChange={async (e) => {
                          try {
                            await EdgeApi.updateUserPermissions(edgeUrl, token, u.id, {
                              isAdmin: e.target.checked,
                            });
                            await onRefresh();
                          } catch (err) {
                            onToast('error', err instanceof Error ? err.message : 'Error');
                          }
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="card" style={{ backgroundColor: 'var(--bg-primary-themed)' }}>
        <div className="card-body">
          <h2 className="h5 mb-2">{t('dash.tunnelTitle')}</h2>
          <form onSubmit={handleProvisionTunnel} className="row g-2">
            <div className="col-sm-8">
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder={t('dash.tunnelSlugPlaceholder')}
                value={tunnelSlug}
                onChange={(e) => setTunnelSlug(e.target.value)}
              />
            </div>
            <div className="col-sm-4">
              <button type="submit" className="btn btn-outline-primary btn-sm w-100">
                {t('dash.provisionTunnelBtn')}
              </button>
            </div>
          </form>
          {provisionedTunnel && (
            <pre className="p-2 rounded mt-3 mb-0 small font-monospace bg-dark text-light user-select-all">
              {`PUBLIC_URL=${provisionedTunnel.publicUrl}\ncloudflared tunnel run --token ${provisionedTunnel.tunnelToken}`}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
};
