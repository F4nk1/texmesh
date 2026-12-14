import React from 'react';
import type { ProjectSummary, ProjectTag } from '@texmesh/protocol';
import { MaterialIcon } from '../../../overleaf/MaterialIcon.js';
import { useI18n } from '../../../texmesh/i18n/I18nContext.js';
import { formatRelativeTime } from '../util/format-time.js';
import type { FilterView } from './ProjectListSidebar.js';

export type SortKey = 'name' | 'owner' | 'updatedAt';

export interface ProjectTableProps {
  loading: boolean;
  filter: FilterView;
  sectionTitle: string;
  searchText: string;
  totalActiveCount: number;
  filteredProjects: ProjectSummary[];
  tags: ProjectTag[];
  selectedIds: Set<string>;
  ownedSelected: ProjectSummary[];
  sortKey: SortKey;
  sortAsc: boolean;
  offlineEdge: boolean;
  tagPopoverProjectId: string | null;
  onSearchTextChange: (val: string) => void;
  onToggleSort: (key: SortKey) => void;
  onToggleSelect: (id: string) => void;
  onSelectAll: (ids: string[]) => void;
  onOpenProject: (p: ProjectSummary) => void;
  onToggleTagPopover: (projectId: string | null) => void;
  onToggleTagOnProject: (tagId: string, p: ProjectSummary) => void;
  onRename: (p: ProjectSummary) => void;
  onClone: (p: ProjectSummary) => void;
  onDownloadZip: (p: ProjectSummary) => void;
  onToggleArchive: (p: ProjectSummary) => void;
  onMoveToTrash: (p: ProjectSummary, trashed: boolean) => void;
  onRequestPermanentDelete: (targets: ProjectSummary[]) => void;
  onRequestLeave: (p: ProjectSummary) => void;
  onCreateBlank: () => void;
  onOpenUploadZip: () => void;
}

export const ProjectTable: React.FC<ProjectTableProps> = ({
  loading,
  filter,
  sectionTitle,
  searchText,
  totalActiveCount,
  filteredProjects,
  tags,
  selectedIds,
  ownedSelected,
  sortKey,
  sortAsc,
  offlineEdge,
  tagPopoverProjectId,
  onSearchTextChange,
  onToggleSort,
  onToggleSelect,
  onSelectAll,
  onOpenProject,
  onToggleTagPopover,
  onToggleTagOnProject,
  onRename,
  onClone,
  onDownloadZip,
  onToggleArchive,
  onMoveToTrash,
  onRequestPermanentDelete,
  onRequestLeave,
  onCreateBlank,
  onOpenUploadZip,
}) => {
  const { locale, t } = useI18n();

  return (
    <div className="project-ds-nav-project-list">
      <div className="row g-2 align-items-center mb-3">
        <div className="col-md-7">
          <div className="input-group">
            <span className="input-group-text">
              <MaterialIcon type="search" style={{ fontSize: '18px' }} />
            </span>
            <input
              type="search"
              className="form-control"
              placeholder={t('dash.searchPlaceholder', { section: sectionTitle })}
              value={searchText}
              onChange={(e) => onSearchTextChange(e.target.value)}
            />
          </div>
        </div>
        <div className="col-md-5 d-flex justify-content-md-end align-items-center gap-2 flex-wrap">
          <span className="small text-muted">
            {t('dash.showingCount', { shown: filteredProjects.length, total: totalActiveCount })}
          </span>
          {ownedSelected.length > 0 && filter === 'trashed' && (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => onRequestPermanentDelete(ownedSelected)}
            >
              {t('dash.actionDeleteForever')} ({ownedSelected.length})
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="p-5 text-center text-muted">{t('common.loading')}</div>
      ) : filteredProjects.length === 0 ? (
        <div className="project-ds-empty-project-list border">
          <div className="project-ds-empty-project-list-inner">
            <div className="project-ds-empty-project-list-icon">
              <MaterialIcon type={filter === 'trashed' ? 'delete' : 'description'} />
            </div>
            <div className="project-ds-empty-project-list-title">
              {searchText ? t('dash.noProjectsMatch') : t('dash.noProjectsEmpty')}
            </div>
            {filter !== 'trashed' && filter !== 'archived' && (
              <div className="d-flex justify-content-center gap-2 mt-2">
                <button type="button" className="btn btn-primary btn-sm" onClick={onCreateBlank}>
                  {t('dash.blankProject')}
                </button>
                <button
                  type="button"
                  className="btn btn-outline-secondary btn-sm"
                  onClick={onOpenUploadZip}
                >
                  {t('dash.uploadProjectZip')}
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="table-responsive">
          <table className="table table-hover align-middle mb-0">
            <thead>
              <tr>
                <th style={{ width: '36px' }}>
                  <input
                    type="checkbox"
                    className="form-check-input"
                    checked={
                      filteredProjects.length > 0 &&
                      filteredProjects.every((p) => selectedIds.has(p.id))
                    }
                    onChange={(e) =>
                      onSelectAll(e.target.checked ? filteredProjects.map((p) => p.id) : [])
                    }
                  />
                </th>
                <th>
                  <button
                    type="button"
                    className="btn btn-link btn-sm p-0 text-decoration-none fw-semibold text-reset"
                    onClick={() => onToggleSort('name')}
                  >
                    {t('dash.colTitle')} {sortKey === 'name' ? (sortAsc ? '↑' : '↓') : ''}
                  </button>
                </th>
                <th className="d-none d-sm-table-cell">
                  <button
                    type="button"
                    className="btn btn-link btn-sm p-0 text-decoration-none fw-semibold text-reset"
                    onClick={() => onToggleSort('owner')}
                  >
                    {t('dash.colOwner')} {sortKey === 'owner' ? (sortAsc ? '↑' : '↓') : ''}
                  </button>
                </th>
                <th className="d-none d-md-table-cell">
                  <button
                    type="button"
                    className="btn btn-link btn-sm p-0 text-decoration-none fw-semibold text-reset"
                    onClick={() => onToggleSort('updatedAt')}
                  >
                    {t('dash.colLastModified')} {sortKey === 'updatedAt' ? (sortAsc ? '↑' : '↓') : ''}
                  </button>
                </th>
                <th className="text-end">{t('dash.colActions')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredProjects.map((p) => {
                const projectTags = tags.filter((tg) => (p.tagIds ?? []).includes(tg.id));
                return (
                  <tr key={p.id}>
                    <td>
                      <input
                        type="checkbox"
                        className="form-check-input"
                        checked={selectedIds.has(p.id)}
                        onChange={() => onToggleSelect(p.id)}
                      />
                    </td>
                    <td>
                      <div className="d-flex flex-column">
                        <button
                          type="button"
                          className="btn btn-link p-0 text-start text-decoration-none fw-semibold"
                          onClick={() => !p.trashed && onOpenProject(p)}
                        >
                          {p.name}
                        </button>
                        {projectTags.length > 0 && (
                          <div className="d-flex flex-wrap gap-1 mt-1">
                            {projectTags.map((tg) => (
                              <span
                                key={tg.id}
                                className="badge rounded-pill"
                                style={{ backgroundColor: tg.color, color: '#fff', fontSize: '10px' }}
                              >
                                {tg.name}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="d-none d-sm-table-cell small text-muted">
                      {p.role === 'OWNER' ? t('common.you') : p.ownerAlias || p.ownerId}
                    </td>
                    <td className="d-none d-md-table-cell small text-muted">
                      {t('dash.modifiedBy', {
                        time: formatRelativeTime(p.updatedAt, locale),
                        author:
                          p.lastUpdatedBy ||
                          (p.role === 'OWNER' ? t('common.you') : p.ownerAlias || '—'),
                      })}
                    </td>
                    <td className="text-end">
                      <div className="d-inline-flex align-items-center gap-1 position-relative">
                        {filter === 'trashed' ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-outline-primary btn-sm py-0 px-2"
                              onClick={() => onMoveToTrash(p, false)}
                            >
                              {t('dash.actionRestore')}
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline-danger btn-sm py-0 px-2"
                              onClick={() => onRequestPermanentDelete([p])}
                            >
                              {t('dash.actionDeleteForever')}
                            </button>
                          </>
                        ) : (
                          <>
                            {!offlineEdge && tags.length > 0 && (
                              <button
                                type="button"
                                className="btn btn-sm btn-link text-muted p-1"
                                title={t('dash.actionTags')}
                                onClick={() =>
                                  onToggleTagPopover(tagPopoverProjectId === p.id ? null : p.id)
                                }
                              >
                                <MaterialIcon type="label" style={{ fontSize: '18px' }} />
                              </button>
                            )}

                            {tagPopoverProjectId === p.id && (
                              <div
                                className="dropdown-menu show p-2 shadow text-start"
                                style={{
                                  position: 'absolute',
                                  top: '100%',
                                  right: 0,
                                  zIndex: 1060,
                                  minWidth: '180px',
                                }}
                              >
                                {tags.map((tg) => {
                                  const assigned = (p.tagIds ?? []).includes(tg.id);
                                  return (
                                    <button
                                      key={tg.id}
                                      type="button"
                                      className="dropdown-item d-flex align-items-center justify-content-between gap-2 small"
                                      onClick={() => onToggleTagOnProject(tg.id, p)}
                                    >
                                      <span className="d-inline-flex align-items-center gap-2">
                                        <span
                                          className="rounded-circle"
                                          style={{
                                            width: '9px',
                                            height: '9px',
                                            backgroundColor: tg.color,
                                          }}
                                        />
                                        <span>{tg.name}</span>
                                      </span>
                                      {assigned && (
                                        <MaterialIcon type="check" style={{ fontSize: '15px' }} />
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            )}

                            {!offlineEdge && p.role !== 'VIEWER' && (
                              <button
                                type="button"
                                className="btn btn-sm btn-link text-muted p-1"
                                title={t('common.rename')}
                                onClick={() => onRename(p)}
                              >
                                <MaterialIcon type="edit" style={{ fontSize: '18px' }} />
                              </button>
                            )}
                            {!offlineEdge && (
                              <button
                                type="button"
                                className="btn btn-sm btn-link text-muted p-1"
                                title={t('dash.actionCopy')}
                                onClick={() => onClone(p)}
                              >
                                <MaterialIcon type="content_copy" style={{ fontSize: '18px' }} />
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-sm btn-link text-muted p-1"
                              title={t('dash.actionDownloadZip')}
                              onClick={() => onDownloadZip(p)}
                            >
                              <MaterialIcon type="download" style={{ fontSize: '18px' }} />
                            </button>
                            {!offlineEdge && (
                              <button
                                type="button"
                                className="btn btn-sm btn-link text-muted p-1"
                                title={
                                  p.archived ? t('dash.actionUnarchive') : t('dash.actionArchive')
                                }
                                onClick={() => onToggleArchive(p)}
                              >
                                <MaterialIcon
                                  type={p.archived ? 'unarchive' : 'archive'}
                                  style={{ fontSize: '18px' }}
                                />
                              </button>
                            )}
                            {!offlineEdge && p.role === 'OWNER' ? (
                              <button
                                type="button"
                                className="btn btn-sm btn-link text-danger p-1"
                                title={t('dash.actionTrash')}
                                onClick={() => onMoveToTrash(p, true)}
                              >
                                <MaterialIcon type="delete_outline" style={{ fontSize: '18px' }} />
                              </button>
                            ) : !offlineEdge && p.role !== 'OWNER' ? (
                              <button
                                type="button"
                                className="btn btn-sm btn-link text-danger p-1"
                                title={t('dash.actionLeave')}
                                onClick={() => onRequestLeave(p)}
                              >
                                <MaterialIcon type="exit_to_app" style={{ fontSize: '18px' }} />
                              </button>
                            ) : null}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
