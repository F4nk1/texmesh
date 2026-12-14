import React from 'react';
import classNames from 'classnames';
import type { ProjectTag, UserProfile } from '@texmesh/protocol';
import { MaterialIcon } from '../../../overleaf/MaterialIcon.js';
import type { OverallThemeSetting, OverleafPreferences } from '../../../overleaf/preferences.js';
import { LATEX_TEMPLATES, type LatexStarterTemplate } from '../../../overleaf/templates.js';
import texmeshLogoLight from '../../../overleaf/img/texmesh-brand/texmesh-logo-light.svg';
import texmeshLogoDark from '../../../overleaf/img/texmesh-brand/texmesh-logo-dark.svg';
import { LanguageSelector, useI18n } from '../../../texmesh/i18n/I18nContext.js';

export type FilterView =
  | 'all'
  | 'yours'
  | 'shared'
  | 'archived'
  | 'trashed'
  | 'nodes'
  | 'admin'
  | `tag:${string}`;

export interface ProjectListSidebarProps {
  user: UserProfile;
  resolvedTheme: 'light' | 'dark';
  prefs: OverleafPreferences;
  filter: FilterView;
  tags: ProjectTag[];
  nodesCount: number;
  offlineEdge: boolean;
  showNewMenu: boolean;
  onToggleNewMenu: () => void;
  onCloseNewMenu: () => void;
  onSelectTemplate: (tpl: LatexStarterTemplate, defaultName: string) => void;
  onOpenUploadZip: () => void;
  onOpenJoinInvite: () => void;
  onSelectFilter: (next: FilterView) => void;
  onOpenNewTag: () => void;
  onDeleteTag: (tagId: string) => void;
  onSetTheme: (theme: OverallThemeSetting) => void;
  onOpenLegal: () => void;
  onLogout: () => void;
  onCloseMobile?: () => void;
}

export const ProjectListSidebar: React.FC<ProjectListSidebarProps> = ({
  user,
  resolvedTheme,
  prefs,
  filter,
  tags,
  nodesCount,
  offlineEdge,
  showNewMenu,
  onToggleNewMenu,
  onCloseNewMenu,
  onSelectTemplate,
  onOpenUploadZip,
  onOpenJoinInvite,
  onSelectFilter,
  onOpenNewTag,
  onDeleteTag,
  onSetTheme,
  onOpenLegal,
  onLogout,
  onCloseMobile,
}) => {
  const { locale, t } = useI18n();

  return (
    <>
      <div className="ds-nav-page-switcher-logo d-flex align-items-center justify-content-between">
        <img src={resolvedTheme === 'dark' ? texmeshLogoDark : texmeshLogoLight} alt="TeXMesh" />
        {onCloseMobile && (
          <button
            type="button"
            className="btn btn-sm btn-link d-md-none p-0 text-muted"
            onClick={onCloseMobile}
          >
            <MaterialIcon type="close" style={{ fontSize: '20px' }} />
          </button>
        )}
      </div>

      <div className="new-project-dropdown dropdown position-relative">
        <button
          type="button"
          className="btn btn-primary w-100 d-flex align-items-center justify-content-center gap-2"
          onClick={onToggleNewMenu}
        >
          <MaterialIcon type="add" style={{ fontSize: '18px' }} />
          <span>{t('dash.newProject')}</span>
          <MaterialIcon type="expand_more" style={{ fontSize: '16px' }} />
        </button>
        {showNewMenu && (
          <ul
            className="dropdown-menu show shadow"
            style={{
              top: 'calc(100% - 8px)',
              left: 'var(--spacing-05)',
              right: 'var(--spacing-05)',
              zIndex: 1060,
            }}
          >
            <li>
              <button
                type="button"
                className="dropdown-item d-flex align-items-center gap-2"
                onClick={() => {
                  onCloseNewMenu();
                  onSelectTemplate(LATEX_TEMPLATES[0]!, '');
                }}
              >
                <MaterialIcon type="note_add" style={{ fontSize: '18px' }} />
                <span>{t('dash.blankProject')}</span>
              </button>
            </li>
            <li>
              <button
                type="button"
                className="dropdown-item d-flex align-items-center gap-2"
                onClick={() => {
                  onCloseNewMenu();
                  onOpenUploadZip();
                }}
              >
                <MaterialIcon type="upload_file" style={{ fontSize: '18px' }} />
                <span>{t('dash.uploadProjectZip')}</span>
              </button>
            </li>
            <li>
              <button
                type="button"
                className="dropdown-item d-flex align-items-center gap-2"
                onClick={() => {
                  onCloseNewMenu();
                  onOpenJoinInvite();
                }}
              >
                <MaterialIcon type="group_add" style={{ fontSize: '18px' }} />
                <span>{t('dash.joinWithInvite')}</span>
              </button>
            </li>
            <li>
              <hr className="dropdown-divider" />
            </li>
            <li>
              <h6 className="dropdown-header">{t('dash.templatesHeader')}</h6>
            </li>
            {LATEX_TEMPLATES.slice(1).map((tpl) => (
              <li key={tpl.id}>
                <button
                  type="button"
                  className="dropdown-item d-flex align-items-center gap-2"
                  onClick={() => {
                    onCloseNewMenu();
                    onSelectTemplate(tpl, tpl.title[locale]);
                  }}
                >
                  <MaterialIcon type={tpl.icon} style={{ fontSize: '18px' }} />
                  <span className="text-truncate">{tpl.title[locale]}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <nav aria-label="Projects navigation" className="d-flex flex-column flex-grow-1 min-h-0">
        <div className="project-list-sidebar-scroll flex-grow-1 overflow-auto">
          <ul className="project-list-filters list-unstyled">
            {(
              [
                ['all', 'folder', t('dash.allProjects')],
                ['yours', 'person', t('dash.yourProjects')],
                ['shared', 'group', t('dash.sharedWithYou')],
                ['archived', 'inventory_2', t('dash.archivedProjects')],
                ['trashed', 'delete', t('dash.trashedProjects')],
              ] as const
            ).map(([key, icon, label]) => (
              <li key={key} className={classNames({ active: filter === key })}>
                <button
                  type="button"
                  className="sidebar-filter-button sidebar-filter-button-with-icon gap-2"
                  onClick={() => onSelectFilter(key)}
                >
                  <MaterialIcon type={icon} style={{ fontSize: '20px' }} />
                  <span>{label}</span>
                </button>
              </li>
            ))}

            <hr />

            <li className="px-3 py-1 d-flex align-items-center justify-content-between">
              <span className="small fw-semibold text-uppercase text-muted" style={{ fontSize: '11px' }}>
                {t('dash.organizeTags')}
              </span>
              {!offlineEdge && (
                <button
                  type="button"
                  className="btn btn-sm p-0 border-0 bg-transparent text-muted"
                  title={t('dash.newTag')}
                  onClick={onOpenNewTag}
                >
                  <MaterialIcon type="add" style={{ fontSize: '18px' }} />
                </button>
              )}
            </li>
            {tags.length === 0 ? (
              <li className="px-3 py-1 small text-muted" style={{ fontSize: '11px' }}>
                {t('dash.noTagsYet')}
              </li>
            ) : (
              tags.map((tg) => (
                <li
                  key={tg.id}
                  className={classNames('d-flex align-items-center pe-2', {
                    active: filter === `tag:${tg.id}`,
                  })}
                >
                  <button
                    type="button"
                    className="sidebar-filter-button sidebar-filter-button-with-icon gap-2 flex-grow-1 text-truncate"
                    onClick={() => onSelectFilter(`tag:${tg.id}`)}
                  >
                    <span
                      className="rounded-circle flex-shrink-0"
                      style={{ width: '10px', height: '10px', backgroundColor: tg.color }}
                    />
                    <span className="text-truncate">{tg.name}</span>
                  </button>
                  {!offlineEdge && (
                    <button
                      type="button"
                      className="btn btn-sm p-0 border-0 bg-transparent text-muted"
                      title={t('common.delete')}
                      onClick={() => onDeleteTag(tg.id)}
                    >
                      <MaterialIcon type="close" style={{ fontSize: '14px' }} />
                    </button>
                  )}
                </li>
              ))
            )}

            <hr />

            <li className={classNames({ active: filter === 'nodes' })}>
              <button
                type="button"
                className="sidebar-filter-button sidebar-filter-button-with-icon gap-2 justify-content-between"
                onClick={() => onSelectFilter('nodes')}
              >
                <span className="d-inline-flex align-items-center gap-2">
                  <MaterialIcon type="dns" style={{ fontSize: '20px' }} />
                  <span>{t('dash.clusterHosts')}</span>
                </span>
                <span className="badge text-bg-secondary">{nodesCount}</span>
              </button>
            </li>

            {user.isAdmin && (
              <li className={classNames({ active: filter === 'admin' })}>
                <button
                  type="button"
                  className="sidebar-filter-button sidebar-filter-button-with-icon gap-2"
                  onClick={() => onSelectFilter('admin')}
                >
                  <MaterialIcon type="admin_panel_settings" style={{ fontSize: '20px' }} />
                  <span>{t('dash.admin')}</span>
                </button>
              </li>
            )}
          </ul>
        </div>

        <div className="ds-nav-sidebar-lower show-shadow pb-3 d-flex flex-column gap-2">
          <div className="px-2 d-flex align-items-center justify-content-between">
            <LanguageSelector variant="subtle" align="left" />
            <div className="btn-group btn-group-sm" role="group" aria-label="Theme">
              {(
                [
                  ['system', 'contrast', t('settings.themeSystem')],
                  ['light', 'light_mode', t('settings.themeLight')],
                  ['dark', 'dark_mode', t('settings.themeDark')],
                ] as const
              ).map(([thKey, icon, title]) => (
                <button
                  key={thKey}
                  type="button"
                  title={title}
                  className={`btn btn-sm py-0 px-1 ${
                    prefs.overallTheme === thKey ? 'btn-primary' : 'btn-outline-secondary'
                  }`}
                  onClick={() => onSetTheme(thKey)}
                >
                  <MaterialIcon type={icon} style={{ fontSize: '15px' }} />
                </button>
              ))}
            </div>
          </div>

          <button type="button" className="ds-nav-page-switcher-item" onClick={onOpenLegal}>
            <MaterialIcon type="gavel" style={{ fontSize: '20px' }} />
            <span className="ds-nav-page-switcher-item-label">{t('dash.aboutLicense')}</span>
          </button>

          <div className="d-flex align-items-center justify-content-between px-2 pt-1">
            <div className="min-w-0">
              <div
                className="small fw-semibold text-truncate"
                style={{ color: 'var(--content-primary-themed)' }}
              >
                {user.alias}
              </div>
              <div className="text-muted text-truncate" style={{ fontSize: '12px' }}>
                {user.email}
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-link text-decoration-none p-1"
              title={t('dash.logOut')}
              onClick={onLogout}
            >
              <MaterialIcon type="logout" style={{ fontSize: '20px' }} />
            </button>
          </div>
        </div>
      </nav>
    </>
  );
};
