import React from 'react';
import classNames from 'classnames';
import { MaterialIcon } from '../../../overleaf/MaterialIcon.js';
import { useI18n } from '../../../texmesh/i18n/I18nContext.js';

export type RailTab = 'file-tree' | 'search' | 'review' | 'chat';

export interface IdeRailProps {
  railTab: RailTab;
  railOpen: boolean;
  unresolvedCommentsCount: number;
  unreadChat: number;
  resolvedTheme: 'light' | 'dark';
  onToggleRailTab: (tab: RailTab) => void;
  onToggleTheme: () => void;
  onOpenHotkeys: () => void;
  onOpenSettings: () => void;
}

export const IdeRail: React.FC<IdeRailProps> = ({
  railTab,
  railOpen,
  unresolvedCommentsCount,
  unreadChat,
  resolvedTheme,
  onToggleRailTab,
  onToggleTheme,
  onOpenHotkeys,
  onOpenSettings,
}) => {
  const { t } = useI18n();

  return (
    <nav className="ide-rail" aria-label="Sidebar">
      <div className="ide-rail-tabs-nav">
        <div className="ide-rail-tabs-wrapper">
          <button
            type="button"
            className={classNames('ide-rail-tab-button ide-rail-tab-link', {
              'open-rail': railOpen && railTab === 'file-tree',
            })}
            title={t('ide.railFiles')}
            onClick={() => onToggleRailTab('file-tree')}
          >
            <MaterialIcon type="description" className="ide-rail-tab-link-icon" />
          </button>

          <button
            type="button"
            className={classNames('ide-rail-tab-button ide-rail-tab-link', {
              'open-rail': railOpen && railTab === 'search',
            })}
            title={t('ide.railSearch')}
            onClick={() => onToggleRailTab('search')}
          >
            <MaterialIcon type="search" className="ide-rail-tab-link-icon" />
          </button>

          <button
            type="button"
            className={classNames('ide-rail-tab-button ide-rail-tab-link', {
              'open-rail': railOpen && railTab === 'review',
            })}
            title={t('ide.railReview')}
            onClick={() => onToggleRailTab('review')}
          >
            <MaterialIcon type="rate_review" className="ide-rail-tab-link-icon" />
            {unresolvedCommentsCount > 0 && (
              <span className="badge text-bg-primary">{unresolvedCommentsCount}</span>
            )}
          </button>

          <button
            type="button"
            className={classNames('ide-rail-tab-button ide-rail-tab-link', {
              'open-rail': railOpen && railTab === 'chat',
            })}
            title={t('ide.railChats')}
            onClick={() => onToggleRailTab('chat')}
          >
            <MaterialIcon type="forum" className="ide-rail-tab-link-icon" />
            {unreadChat > 0 && <span className="badge text-bg-danger">{unreadChat}</span>}
          </button>
        </div>

        <div className="d-flex flex-column gap-1">
          <button
            type="button"
            className="ide-rail-tab-button ide-rail-tab-link"
            title={resolvedTheme === 'light' ? t('settings.themeDark') : t('settings.themeLight')}
            onClick={onToggleTheme}
          >
            <MaterialIcon
              type={resolvedTheme === 'light' ? 'dark_mode' : 'light_mode'}
              className="ide-rail-tab-link-icon"
            />
          </button>

          <button
            type="button"
            className="ide-rail-tab-button ide-rail-tab-link"
            title={t('ide.hotkeys')}
            onClick={onOpenHotkeys}
          >
            <MaterialIcon type="help" className="ide-rail-tab-link-icon" />
          </button>

          <button
            type="button"
            className="ide-rail-tab-button ide-rail-tab-link"
            title={t('ide.settings')}
            onClick={onOpenSettings}
          >
            <MaterialIcon type="settings" className="ide-rail-tab-link-icon" />
          </button>
        </div>
      </div>
    </nav>
  );
};
