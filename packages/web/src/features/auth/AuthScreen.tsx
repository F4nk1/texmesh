import React, { useState } from 'react';
import type { UserProfile } from '@texmesh/protocol';
import { EdgeApi } from '../../texmesh/api/index.js';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';
import type { OverallTheme } from '../../overleaf/cm6-theme.js';
import texmeshLogoLight from '../../overleaf/img/texmesh-brand/texmesh-logo-light.svg';
import texmeshLogoDark from '../../overleaf/img/texmesh-brand/texmesh-logo-dark.svg';
import { AboutLegalModal } from '../hotkeys-modal/AboutLegalModal.js';
import { NotificationBanner } from '../notifications/Notifications.js';
import { LanguageSelector, useI18n } from '../../texmesh/i18n/I18nContext.js';

export interface AuthScreenProps {
  initialEdgeUrl: string;
  localNodeBanner: string | null;
  pendingJoinCode?: string | null;
  overallTheme: OverallTheme;
  onToggleTheme: () => void;
  onAuthenticated: (edgeUrl: string, token: string, user: UserProfile) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  initialEdgeUrl,
  localNodeBanner,
  pendingJoinCode,
  overallTheme,
  onToggleTheme,
  onAuthenticated,
}) => {
  const { t } = useI18n();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [edgeUrl, setEdgeUrl] = useState(initialEdgeUrl);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [alias, setAlias] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showLegal, setShowLegal] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const cleanEdge = edgeUrl.trim().replace(/\/+$/, '');
      if (mode === 'login') {
        const res = await EdgeApi.login(cleanEdge, { email: email.trim(), password });
        onAuthenticated(cleanEdge, res.token, res.user);
      } else {
        const res = await EdgeApi.register(cleanEdge, {
          email: email.trim(),
          password,
          alias: alias.trim() || email.split('@')[0] || 'User',
          inviteCode: inviteCode.trim() || undefined,
        });
        onAuthenticated(cleanEdge, res.token, res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="min-vh-100 d-flex flex-column"
      style={{
        backgroundColor: 'var(--bg-secondary-themed)',
        color: 'var(--content-primary-themed)',
      }}
    >
      {/* Clean Overleaf Top Bar with Bilingual Language Selector + Theme Switch */}
      <header
        className="d-flex align-items-center justify-content-between px-4 border-bottom"
        style={{
          height: '64px',
          backgroundColor: 'var(--bg-primary-themed)',
          borderColor: 'var(--border-divider-themed)',
        }}
      >
        <img
          src={overallTheme === 'dark' ? texmeshLogoDark : texmeshLogoLight}
          alt="TeXMesh"
          style={{ height: '34px' }}
        />
        <div className="d-flex align-items-center gap-2">
          <LanguageSelector variant="subtle" />
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
            onClick={onToggleTheme}
          >
            <MaterialIcon
              type={overallTheme === 'light' ? 'dark_mode' : 'light_mode'}
              style={{ fontSize: '16px' }}
            />
            <span>
              {overallTheme === 'light' ? t('settings.themeDark') : t('settings.themeLight')}
            </span>
          </button>
        </div>
      </header>

      {/* Centered Overleaf Login / Register Card */}
      <main className="flex-grow-1 d-flex align-items-center justify-content-center p-4">
        <div className="login-register-container w-100 pb-0">
          <div
            className="card shadow-sm"
            style={{
              backgroundColor: 'var(--bg-primary-themed)',
              borderColor: 'var(--border-primary-themed)',
            }}
          >
            <div className="card-body p-4">
              <div className="login-register-header text-center mb-4">
                <h1 className="h3 mb-1">
                  {mode === 'login' ? t('auth.signInTitle') : t('auth.registerTitle')}
                </h1>
                <p className="small text-muted mb-0">{t('auth.subtitle')}</p>
              </div>

              {pendingJoinCode && (
                <NotificationBanner
                  variant="info"
                  message={`Invite link detected (${pendingJoinCode}). Sign in or register to join the project automatically.`}
                  className="mb-3"
                />
              )}

              {localNodeBanner && (
                <NotificationBanner
                  variant="success"
                  message={localNodeBanner}
                  className="mb-3"
                />
              )}

              {error && (
                <NotificationBanner
                  variant="error"
                  message={error}
                  onDismiss={() => setError(null)}
                  className="mb-3"
                />
              )}

              <form onSubmit={handleSubmit} className="d-flex flex-column gap-3">
                <div>
                  <label htmlFor="auth-email" className="form-label small fw-semibold mb-1">
                    {t('auth.email')}
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    className="form-control"
                    placeholder="name@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>

                {mode === 'register' && (
                  <div>
                    <label htmlFor="auth-alias" className="form-label small fw-semibold mb-1">
                      {t('auth.displayName')}
                    </label>
                    <input
                      id="auth-alias"
                      type="text"
                      required
                      className="form-control"
                      placeholder="Ada Lovelace"
                      value={alias}
                      onChange={(e) => setAlias(e.target.value)}
                    />
                  </div>
                )}

                <div>
                  <label htmlFor="auth-password" className="form-label small fw-semibold mb-1">
                    {t('auth.password')}
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={8}
                    className="form-control"
                    placeholder={t('auth.passwordHint')}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>

                {mode === 'register' && (
                  <div>
                    <label htmlFor="auth-invite" className="form-label small fw-semibold mb-1">
                      {t('auth.inviteCode')}{' '}
                      <span className="text-muted fw-normal">{t('auth.inviteOptionalHint')}</span>
                    </label>
                    <input
                      id="auth-invite"
                      type="text"
                      className="form-control font-monospace"
                      placeholder={t('auth.invitePlaceholder')}
                      value={inviteCode}
                      onChange={(e) => setInviteCode(e.target.value)}
                    />
                  </div>
                )}

                <button type="submit" disabled={busy} className="btn btn-primary w-100 mt-1">
                  {busy
                    ? mode === 'login'
                      ? t('auth.loggingIn')
                      : t('auth.registering')
                    : mode === 'login'
                      ? t('auth.loginBtn')
                      : t('auth.registerBtn')}
                </button>
              </form>

              <div
                className="text-center mt-3 pt-3 border-top"
                style={{ borderColor: 'var(--border-divider-themed)' }}
              >
                {mode === 'login' ? (
                  <p className="small mb-2">
                    {t('auth.noAccount')}{' '}
                    <button
                      type="button"
                      className="btn btn-link btn-sm p-0 align-baseline"
                      onClick={() => {
                        setMode('register');
                        setError(null);
                      }}
                    >
                      {t('auth.registerLink')}
                    </button>
                  </p>
                ) : (
                  <p className="small mb-2">
                    {t('auth.hasAccount')}{' '}
                    <button
                      type="button"
                      className="btn btn-link btn-sm p-0 align-baseline"
                      onClick={() => {
                        setMode('login');
                        setError(null);
                      }}
                    >
                      {t('auth.loginLink')}
                    </button>
                  </p>
                )}

                <button
                  type="button"
                  className="btn btn-link btn-sm text-muted p-0 text-decoration-none"
                  style={{ fontSize: '12px' }}
                  onClick={() => setShowAdvanced((v) => !v)}
                >
                  {showAdvanced ? t('auth.edgeSettingsHide') : t('auth.edgeSettingsShow')}
                </button>

                {showAdvanced && (
                  <div className="mt-2 text-start">
                    <label htmlFor="auth-edge" className="form-label small mb-1">
                      {t('auth.edgeUrlLabel')}
                    </label>
                    <input
                      id="auth-edge"
                      type="url"
                      required
                      className="form-control form-control-sm font-monospace"
                      value={edgeUrl}
                      onChange={(e) => setEdgeUrl(e.target.value)}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer
        className="text-center py-3 px-4 border-top small text-muted"
        style={{
          backgroundColor: 'var(--bg-primary-themed)',
          borderColor: 'var(--border-divider-themed)',
          fontSize: '12px',
        }}
      >
        TeXMesh — Independent fork derived from Overleaf CE (GNU AGPLv3) ·{' '}
        <a
          href="https://github.com/F4nk1/texmesh"
          target="_blank"
          rel="noopener noreferrer"
          className="text-decoration-none"
        >
          GitHub
        </a>{' '}
        ·{' '}
        <button
          type="button"
          className="btn btn-link btn-sm p-0 align-baseline text-decoration-none"
          style={{ fontSize: '12px' }}
          onClick={() => setShowLegal(true)}
        >
          {t('dash.aboutLicense')}
        </button>
      </footer>

      {showLegal && <AboutLegalModal onClose={() => setShowLegal(false)} />}
    </div>
  );
};
