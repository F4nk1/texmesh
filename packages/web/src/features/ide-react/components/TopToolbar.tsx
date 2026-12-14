import React from 'react';
import classNames from 'classnames';
import type { LeaderInfo } from '@texmesh/protocol';
import { MaterialIcon } from '../../../overleaf/MaterialIcon.js';
import type { IdeLayoutMode, OverleafPreferences } from '../../../overleaf/preferences.js';
import { LanguageSelector, useI18n } from '../../../texmesh/i18n/I18nContext.js';
import type { SessionConnState } from '../../../texmesh/sync/project-session.js';
import { MenuBar, type MenuBarProps } from './MenuBar.js';

export interface TopToolbarProps extends MenuBarProps {
  projectName: string;
  initialProjectName: string;
  editingTitle: boolean;
  onlinePeers: Array<{ name: string; color: string }>;
  connState: SessionConnState;
  leaderInfo: LeaderInfo | null;
  activeNodeUrl: string | null;
  showHistory: boolean;
  onBack: () => void;
  onStartEditTitle: () => void;
  onCancelEditTitle: () => void;
  onProjectNameChange: (name: string) => void;
  onSaveProjectTitle: () => void;
  onToggleHistory: () => void;
  onSelectLayoutMode: (mode: IdeLayoutMode) => void;
  onOpenDetachedPdfTab: () => void;
  onOpenShare: () => void;
}

export const TopToolbar: React.FC<TopToolbarProps> = ({
  projectName,
  initialProjectName,
  editingTitle,
  onlinePeers,
  connState,
  leaderInfo,
  activeNodeUrl,
  showHistory,
  onBack,
  onStartEditTitle,
  onCancelEditTitle,
  onProjectNameChange,
  onSaveProjectTitle,
  onToggleHistory,
  onSelectLayoutMode,
  onOpenDetachedPdfTab,
  onOpenShare,
  ...menuProps
}) => {
  const { t } = useI18n();

  return (
    <nav className="ide-redesign-toolbar" aria-label="Project toolbar">
      <div className="ide-redesign-toolbar-menu align-items-center">
        <div className="ide-redesign-toolbar-logos">
          <div className="ide-redesign-toolbar-home-button">
            <button
              type="button"
              className="ide-redesign-toolbar-home-link border-0 bg-transparent p-0"
              title={t('ide.backToProjects')}
              onClick={onBack}
            >
              <span className="toolbar-ol-logo" aria-hidden="true" />
              <MaterialIcon type="home" className="toolbar-ol-home-button" />
            </button>
          </div>
        </div>
        <MenuBar {...menuProps} />
      </div>

      <div className="ide-redesign-toolbar-project-name d-flex align-items-center justify-content-center min-w-0">
        {editingTitle ? (
          <input
            autoFocus
            type="text"
            className="form-control form-control-sm text-center"
            style={{ maxWidth: '280px', height: '26px' }}
            value={projectName}
            onChange={(e) => onProjectNameChange(e.target.value)}
            onBlur={onSaveProjectTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onSaveProjectTitle();
              else if (e.key === 'Escape') {
                onProjectNameChange(initialProjectName);
                onCancelEditTitle();
              }
            }}
          />
        ) : (
          <button
            type="button"
            className="btn btn-sm border-0 bg-transparent fw-semibold text-truncate"
            style={{ color: 'var(--content-primary-themed)', maxWidth: '300px' }}
            title={menuProps.canEdit ? t('common.rename') : projectName}
            onClick={() => menuProps.canEdit && onStartEditTitle()}
          >
            {projectName}
          </button>
        )}
      </div>

      <div className="ide-redesign-toolbar-actions d-flex align-items-center gap-2">
        <div className="d-none d-lg-flex align-items-center gap-1">
          {onlinePeers.slice(0, 4).map((peer, idx) => (
            <span
              key={`${peer.name}-${idx}`}
              className="badge rounded-pill"
              style={{ backgroundColor: peer.color, color: '#fff', fontSize: '10px' }}
              title={peer.name}
            >
              {peer.name.slice(0, 2).toUpperCase()}
            </span>
          ))}
          <span
            className={`badge ${
              connState === 'connected'
                ? 'text-bg-success'
                : connState === 'offline'
                  ? 'text-bg-warning'
                  : 'text-bg-secondary'
            }`}
            style={{ fontSize: '10px' }}
            title={leaderInfo?.leaderNodeId ?? activeNodeUrl ?? t('common.offline')}
          >
            {connState === 'connected' ? t('common.online') : connState}
          </span>
        </div>

        <LanguageSelector variant="subtle" compact />

        <button
          type="button"
          className={classNames(
            'btn ide-redesign-toolbar-button-subdued d-inline-flex align-items-center gap-1',
            { active: showHistory }
          )}
          onClick={onToggleHistory}
        >
          <MaterialIcon type="history" style={{ fontSize: '17px' }} />
          <span className="d-none d-md-inline">{t('ide.history')}</span>
        </button>

        <div className="dropdown position-relative">
          <button
            type="button"
            className="btn ide-redesign-toolbar-button-subdued ide-redesign-toolbar-button-icon"
            title={t('ide.layout')}
            onClick={() => menuProps.onSetOpenMenu((m) => (m === 'layout' ? null : 'layout'))}
          >
            <MaterialIcon type="vertical_split" />
          </button>
          {menuProps.openMenu === 'layout' && (
            <ul
              className="dropdown-menu show shadow"
              style={{ top: '100%', right: 0, left: 'auto', zIndex: 1060, minWidth: '240px' }}
            >
              <li>
                <h6 className="dropdown-header">{t('ide.layout')}</h6>
              </li>
              {(
                [
                  ['side-by-side', t('ide.layoutFull')],
                  ['editor-only', t('ide.layoutEditorOnly')],
                  ['pdf-only', t('ide.layoutPdfOnly')],
                  ['focus', t('ide.layoutFocus')],
                ] as const
              ).map(([mode, label]) => (
                <li key={mode}>
                  <button
                    type="button"
                    className="dropdown-item d-flex justify-content-between align-items-center"
                    onClick={() => onSelectLayoutMode(mode)}
                  >
                    <span>{label}</span>
                    {menuProps.prefs.layoutMode === mode && (
                      <MaterialIcon type="check" style={{ fontSize: '16px' }} />
                    )}
                  </button>
                </li>
              ))}
              <li>
                <hr className="dropdown-divider" />
              </li>
              <li>
                <button
                  type="button"
                  className="dropdown-item d-flex align-items-center gap-2"
                  onClick={onOpenDetachedPdfTab}
                >
                  <MaterialIcon type="open_in_new" style={{ fontSize: '16px' }} />
                  <span>{t('ide.layoutDetachedPdf')}</span>
                </button>
              </li>
            </ul>
          )}
        </div>

        <button
          type="button"
          className="btn btn-primary btn-sm d-inline-flex align-items-center gap-1"
          style={{ height: '28px', padding: '0 12px', fontSize: 'var(--font-size-02)' }}
          onClick={onOpenShare}
        >
          <MaterialIcon type="group_add" style={{ fontSize: '16px' }} />
          <span>{t('ide.share')}</span>
        </button>
      </div>
    </nav>
  );
};
