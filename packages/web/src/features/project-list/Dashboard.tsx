import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  LeaderInfo,
  NodeDescriptor,
  NodeHostTokenRecord,
  ProjectSummary,
  ProjectTag,
  UserProfile,
} from '@texmesh/protocol';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';
import {
  resolveOverallTheme,
  type OverallThemeSetting,
  type OverleafPreferences,
} from '../../overleaf/preferences.js';
import { LATEX_TEMPLATES, type LatexStarterTemplate } from '../../overleaf/templates.js';
import {
  EdgeApi,
  NodeApi,
  loadCachedProjects,
  loadCachedTags,
  saveCachedProjects,
  saveCachedTags,
} from '../../texmesh/api/index.js';
import { AdminPanel } from '../../texmesh/cluster/AdminPanel.js';
import { ClusterHostsPanel } from '../../texmesh/cluster/ClusterHostsPanel.js';
import { useI18n } from '../../texmesh/i18n/I18nContext.js';
import { parseZipClient, seedOfflineProjectInIndexedDb } from '../../texmesh/sync/zip-client.js';
import { AboutLegalModal } from '../hotkeys-modal/AboutLegalModal.js';
import {
  ConfirmModal,
  FloatingToastStack,
  InputModal,
  NotificationBanner,
  UploadZipModal,
  type NoticeVariant,
  type ToastItem,
} from '../notifications/Notifications.js';
import { NewProjectModal } from './components/NewProjectModal.js';
import { NewTagModal, TAG_SWATCHES } from './components/NewTagModal.js';
import { ProjectListSidebar, type FilterView } from './components/ProjectListSidebar.js';
import { ProjectTable, type SortKey } from './components/ProjectTable.js';

export interface DashboardProps {
  edgeUrl: string;
  token: string;
  user: UserProfile;
  fixedNodeUrl: string | null;
  prefs: OverleafPreferences;
  onUpdatePrefs: (patch: Partial<OverleafPreferences>) => void;
  onOpenProject: (project: ProjectSummary) => void;
  onLogout: () => void;
}

export const Dashboard: React.FC<DashboardProps> = ({
  edgeUrl,
  token,
  user,
  fixedNodeUrl,
  prefs,
  onUpdatePrefs,
  onOpenProject,
  onLogout,
}) => {
  const { t } = useI18n();
  const [projects, setProjects] = useState<ProjectSummary[]>(() => loadCachedProjects(user.id));
  const [tags, setTags] = useState<ProjectTag[]>(() => loadCachedTags(user.id));
  const [leader, setLeader] = useState<LeaderInfo | null>(null);
  const [nodes, setNodes] = useState<NodeDescriptor[]>([]);
  const [hostTokens, setHostTokens] = useState<NodeHostTokenRecord[]>([]);
  const [adminUsers, setAdminUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [offlineEdge, setOfflineEdge] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [filter, setFilter] = useState<FilterView>('all');
  const [searchText, setSearchText] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('updatedAt');
  const [sortAsc, setSortAsc] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showNewMenu, setShowNewMenu] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [tagPopoverProjectId, setTagPopoverProjectId] = useState<string | null>(null);

  const [createTemplateModal, setCreateTemplateModal] = useState<LatexStarterTemplate | null>(null);
  const [createName, setCreateName] = useState('');
  const [createMembersOnly, setCreateMembersOnly] = useState(false);
  const [creatingProject, setCreatingProject] = useState(false);

  const [showUploadZipModal, setShowUploadZipModal] = useState(false);
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [showNewTagModal, setShowNewTagModal] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState(TAG_SWATCHES[0]!);
  const [renameTarget, setRenameTarget] = useState<ProjectSummary | null>(null);
  const [permanentDeleteTargets, setPermanentDeleteTargets] = useState<ProjectSummary[] | null>(null);
  const [leaveTarget, setLeaveTarget] = useState<ProjectSummary | null>(null);
  const [showLegal, setShowLegal] = useState(false);

  const pushToast = useCallback((variant: NoticeVariant, message: string, title?: string) => {
    const id = `toast_${crypto.randomUUID().slice(0, 8)}`;
    setToasts((cur) => [...cur, { id, variant, message, title }]);
    setTimeout(() => {
      setToasts((cur) => cur.filter((item) => item.id !== id));
    }, 5000);
  }, []);

  const refresh = useCallback(async () => {
    setBannerError(null);
    try {
      const [projRes, tagsRes, leaderRes, nodesRes, tokensRes] = await Promise.all([
        EdgeApi.listProjects(edgeUrl, token),
        EdgeApi.listTags(edgeUrl, token).catch(() => ({ tags: loadCachedTags(user.id) })),
        EdgeApi.getLeader(edgeUrl).catch(() => null),
        EdgeApi.listNodes(edgeUrl, token).catch(() => ({ nodes: [] })),
        EdgeApi.listNodeTokens(edgeUrl, token).catch(() => ({ tokens: [] })),
      ]);

      setProjects(projRes.projects);
      saveCachedProjects(projRes.projects, user.id);
      setTags(tagsRes.tags);
      saveCachedTags(tagsRes.tags, user.id);
      setLeader(leaderRes);
      setNodes(nodesRes.nodes);
      setHostTokens(tokensRes.tokens);
      setOfflineEdge(false);

      if (user.isAdmin) {
        EdgeApi.listUsers(edgeUrl, token)
          .then(({ users }) => setAdminUsers(users))
          .catch(() => {});
      }
    } catch {
      setOfflineEdge(true);
      const cached = loadCachedProjects(user.id);
      const merged = new Map<string, ProjectSummary>(cached.map((p) => [p.id, p]));
      if (fixedNodeUrl) {
        try {
          const localRes = await NodeApi.listLocalProjects(fixedNodeUrl, token);
          for (const lp of localRes.projects) {
            if (!merged.has(lp.id)) merged.set(lp.id, lp);
          }
        } catch {}
      }
      setProjects(Array.from(merged.values()));
    } finally {
      setLoading(false);
    }
  }, [edgeUrl, token, user.id, user.isAdmin, fixedNodeUrl]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const activeNodeUrl = fixedNodeUrl || leader?.leaderUrl || null;
  const resolvedTheme = resolveOverallTheme(prefs.overallTheme);

  const filteredProjects = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const list = projects.filter((p) => {
      const isTrashed = Boolean(p.trashed);
      const isArchived = Boolean(p.archived);

      if (filter === 'trashed') {
        if (!isTrashed) return false;
      } else if (filter === 'archived') {
        if (isTrashed || !isArchived) return false;
      } else if (filter.startsWith('tag:')) {
        const tagId = filter.slice(4);
        if (isTrashed || !(p.tagIds ?? []).includes(tagId)) return false;
      } else {
        if (isTrashed || isArchived) return false;
        if (filter === 'yours' && p.role !== 'OWNER') return false;
        if (filter === 'shared' && p.role === 'OWNER') return false;
      }

      if (q && !p.name.toLowerCase().includes(q) && !(p.ownerAlias ?? '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    list.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'name') cmp = a.name.localeCompare(b.name);
      else if (sortKey === 'owner')
        cmp = (a.ownerAlias ?? a.ownerId).localeCompare(b.ownerAlias ?? b.ownerId);
      else cmp = a.updatedAt - b.updatedAt;
      return sortAsc ? cmp : -cmp;
    });

    return list;
  }, [projects, filter, searchText, sortKey, sortAsc]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(key === 'name');
    }
  };

  const handleCreateFromTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createTemplateModal || !createName.trim()) return;
    setCreatingProject(true);
    try {
      const name = createName.trim();
      const docs = createTemplateModal.buildFiles(name, user.alias);
      const activeTagId = filter.startsWith('tag:') ? [filter.slice(4)] : undefined;

      let createdProject: ProjectSummary;
      if (offlineEdge && fixedNodeUrl) {
        const res = await NodeApi.createLocalProject(fixedNodeUrl, token, {
          name,
          mainFile: createTemplateModal.mainFile,
          compiler: createTemplateModal.compiler,
          docs,
        });
        createdProject = res.project;
      } else {
        const { project } = await EdgeApi.createProject(edgeUrl, token, {
          name,
          mainFile: createTemplateModal.mainFile,
          compiler: createTemplateModal.compiler,
          membersOnlyReplication: createMembersOnly,
          tagIds: activeTagId,
        });
        createdProject = project;
        if (activeNodeUrl) {
          try {
            const { token: pTok } = await EdgeApi.getProjectToken(edgeUrl, token, project.id);
            await NodeApi.seed(activeNodeUrl, pTok, project.id, {
              name: project.name,
              mainFile: createTemplateModal.mainFile,
              compiler: createTemplateModal.compiler,
              membersOnlyReplication: createMembersOnly,
              docs,
            });
          } catch {
            await seedOfflineProjectInIndexedDb(project.id, docs);
          }
        } else {
          await seedOfflineProjectInIndexedDb(project.id, docs);
        }
      }

      setCreateTemplateModal(null);
      setCreateName('');
      await refresh();
      onOpenProject(createdProject);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to create project');
    } finally {
      setCreatingProject(false);
    }
  };

  const handleUploadZipProject = async (file: File) => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const parsed = parseZipClient(bytes);
    const baseName = file.name.replace(/\.zip$/i, '').trim() || 'Imported Project';
    const mainFile = parsed.detectedMainFile ?? 'main.tex';

    let project: ProjectSummary;
    if (offlineEdge && fixedNodeUrl) {
      const res = await NodeApi.createLocalProject(fixedNodeUrl, token, {
        name: baseName,
        mainFile,
        docs: parsed.docs,
      });
      project = res.project;
    } else {
      const res = await EdgeApi.createProject(edgeUrl, token, { name: baseName, mainFile });
      project = res.project;
      if (activeNodeUrl) {
        try {
          const { token: pTok } = await EdgeApi.getProjectToken(edgeUrl, token, project.id);
          await NodeApi.importZip(activeNodeUrl, pTok, project.id, bytes);
        } catch {
          await seedOfflineProjectInIndexedDb(project.id, parsed.docs);
        }
      } else {
        await seedOfflineProjectInIndexedDb(project.id, parsed.docs);
      }
    }

    setShowUploadZipModal(false);
    pushToast('success', `${project.name} (${parsed.totalFiles} files)`);
    await refresh();
    onOpenProject(project);
  };

  const handleCloneProject = async (source: ProjectSummary) => {
    try {
      const copyName = `${source.name} (Copy)`;
      const { project } = await EdgeApi.createProject(edgeUrl, token, {
        name: copyName,
        mainFile: source.mainFile,
        compiler: source.compiler,
      });

      if (activeNodeUrl) {
        const [{ token: srcTok }, { token: dstTok }] = await Promise.all([
          EdgeApi.getProjectToken(edgeUrl, token, source.id),
          EdgeApi.getProjectToken(edgeUrl, token, project.id),
        ]);
        await NodeApi.duplicateProject(activeNodeUrl, srcTok, source.id, {
          targetProjectId: project.id,
          targetProjectToken: dstTok,
          name: copyName,
        });
      }
      pushToast('success', copyName);
      await refresh();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to copy project');
    }
  };

  const handleDownloadProjectZip = async (p: ProjectSummary) => {
    if (!activeNodeUrl) {
      pushToast('warning', t('dash.noLeaderOnline'));
      return;
    }
    try {
      const pTok = offlineEdge
        ? token
        : (await EdgeApi.getProjectToken(edgeUrl, token, p.id)).token;
      window.open(NodeApi.exportZipUrl(activeNodeUrl, pTok, p.id), '_blank', 'noopener');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to download ZIP');
    }
  };

  const handleToggleArchive = async (p: ProjectSummary) => {
    try {
      await EdgeApi.updateProject(edgeUrl, token, p.id, { archived: !p.archived });
      await refresh();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Error');
    }
  };

  const handleMoveToTrash = async (p: ProjectSummary, trashed: boolean) => {
    try {
      await EdgeApi.updateProject(edgeUrl, token, p.id, { trashed });
      await refresh();
      pushToast(
        'info',
        trashed ? `${t('dash.actionTrash')}: ${p.name}` : `${t('dash.actionRestore')}: ${p.name}`
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Error');
    }
  };

  const handlePermanentDelete = async (targets: ProjectSummary[]) => {
    for (const p of targets) {
      if (activeNodeUrl) {
        try {
          const pTok = offlineEdge
            ? token
            : (await EdgeApi.getProjectToken(edgeUrl, token, p.id)).token;
          await NodeApi.purgeProject(activeNodeUrl, pTok, p.id);
        } catch {}
      }
      if (!offlineEdge) {
        await EdgeApi.deleteProject(edgeUrl, token, p.id);
      }
    }
    setSelectedIds(new Set());
    setPermanentDeleteTargets(null);
    await refresh();
  };

  const handleLeaveProject = async (p: ProjectSummary) => {
    await EdgeApi.leaveProject(edgeUrl, token, p.id);
    setLeaveTarget(null);
    await refresh();
  };

  const handleToggleTagOnProject = async (tagId: string, p: ProjectSummary) => {
    const has = (p.tagIds ?? []).includes(tagId);
    try {
      if (has) await EdgeApi.removeProjectTag(edgeUrl, token, tagId, p.id);
      else await EdgeApi.assignProjectTag(edgeUrl, token, tagId, p.id);
      await refresh();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Error');
    }
  };

  const handleCreateTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTagName.trim()) return;
    try {
      await EdgeApi.createTag(edgeUrl, token, { name: newTagName.trim(), color: newTagColor });
      setNewTagName('');
      setShowNewTagModal(false);
      await refresh();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Error');
    }
  };

  const handleDeleteTag = async (tagId: string) => {
    try {
      await EdgeApi.deleteTag(edgeUrl, token, tagId);
      if (filter === `tag:${tagId}`) setFilter('all');
      await refresh();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Error');
    }
  };

  const setTheme = (theme: OverallThemeSetting) => {
    const res = resolveOverallTheme(theme);
    onUpdatePrefs({
      overallTheme: theme,
      editorThemeId:
        res === 'dark' && prefs.editorThemeId === 'overleaf'
          ? 'overleaf_dark'
          : res === 'light' && prefs.editorThemeId === 'overleaf_dark'
            ? 'overleaf'
            : prefs.editorThemeId,
    });
  };

  const sectionTitle = useMemo(() => {
    if (filter === 'all') return t('dash.allProjects');
    if (filter === 'yours') return t('dash.yourProjects');
    if (filter === 'shared') return t('dash.sharedWithYou');
    if (filter === 'archived') return t('dash.archivedProjects');
    if (filter === 'trashed') return t('dash.trashedProjects');
    if (filter === 'nodes') return t('dash.clusterHosts');
    if (filter === 'admin') return t('dash.admin');
    if (filter.startsWith('tag:')) {
      const found = tags.find((tg) => tg.id === filter.slice(4));
      return found ? `# ${found.name}` : t('dash.allProjects');
    }
    return t('dash.allProjects');
  }, [filter, tags, t]);

  const ownedSelected = filteredProjects.filter((p) => selectedIds.has(p.id) && p.role === 'OWNER');

  const sidebarProps = {
    user,
    resolvedTheme,
    prefs,
    filter,
    tags,
    nodesCount: nodes.length,
    offlineEdge,
    showNewMenu,
    onToggleNewMenu: () => setShowNewMenu((v) => !v),
    onCloseNewMenu: () => setShowNewMenu(false),
    onSelectTemplate: (tpl: LatexStarterTemplate, defaultName: string) => {
      setCreateTemplateModal(tpl);
      setCreateName(defaultName);
    },
    onOpenUploadZip: () => setShowUploadZipModal(true),
    onOpenJoinInvite: () => setShowJoinModal(true),
    onSelectFilter: (next: FilterView) => {
      setFilter(next);
      setSelectedIds(new Set());
      setMobileMenuOpen(false);
    },
    onOpenNewTag: () => setShowNewTagModal(true),
    onDeleteTag: (id: string) => void handleDeleteTag(id),
    onSetTheme: setTheme,
    onOpenLegal: () => setShowLegal(true),
    onLogout,
  };

  return (
    <div className="project-ds-nav-page ds-nav-hides-top-navbar">
      {(showNewMenu || tagPopoverProjectId) && (
        <div
          className="ol-dropdown-backdrop"
          onClick={() => {
            setShowNewMenu(false);
            setTagPopoverProjectId(null);
          }}
        />
      )}

      {mobileMenuOpen && (
        <div
          className="d-md-none position-fixed inset-0"
          style={{ zIndex: 1070, backgroundColor: 'rgba(0,0,0,0.45)', inset: 0 }}
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="project-list-sidebar-wrapper-react d-flex h-100"
            style={{ width: '280px', maxWidth: '85vw' }}
            onClick={(e) => e.stopPropagation()}
          >
            <ProjectListSidebar {...sidebarProps} onCloseMobile={() => setMobileMenuOpen(false)} />
          </aside>
        </div>
      )}

      <div className="project-list-wrapper">
        <aside className="project-list-sidebar-wrapper-react d-none d-md-flex">
          <ProjectListSidebar {...sidebarProps} />
        </aside>

        <div className="project-ds-nav-content-and-messages">
          <div className="project-ds-nav-content">
            <div className="project-ds-nav-main">
              <main aria-labelledby="main-content">
                <div className="project-list-header-row d-flex align-items-center justify-content-between mb-3 gap-2">
                  <div className="d-flex align-items-center gap-2 min-w-0">
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-secondary d-md-none d-inline-flex align-items-center"
                      aria-label="Menu"
                      onClick={() => setMobileMenuOpen(true)}
                    >
                      <MaterialIcon type="menu" style={{ fontSize: '20px' }} />
                    </button>
                    <h1 id="main-content" className="project-list-title h2 mb-0 text-truncate">
                      {sectionTitle}
                    </h1>
                  </div>

                  <div className="d-flex align-items-center gap-2 flex-shrink-0">
                    <span
                      className="small d-inline-flex align-items-center gap-1 px-2 py-1 rounded border"
                      style={{
                        backgroundColor: 'var(--bg-primary-themed)',
                        borderColor: 'var(--border-primary-themed)',
                        color: 'var(--content-secondary-themed)',
                      }}
                    >
                      <MaterialIcon
                        type={activeNodeUrl ? 'cloud_done' : 'cloud_off'}
                        style={{
                          fontSize: '16px',
                          color: activeNodeUrl
                            ? 'var(--content-positive-themed)'
                            : 'var(--content-warning-themed)',
                        }}
                      />
                      <span className="d-none sm-inline d-sm-inline">
                        {fixedNodeUrl
                          ? t('dash.localNode')
                          : leader?.leaderNodeId
                            ? `${t('dash.leader')}: ${leader.leaderNodeId}`
                            : t('common.offline')}
                      </span>
                    </span>
                  </div>
                </div>

                {offlineEdge && (
                  <NotificationBanner variant="warning" message={t('dash.offlineBanner')} className="mb-3" />
                )}

                {bannerError && (
                  <NotificationBanner
                    variant="error"
                    message={bannerError}
                    onDismiss={() => setBannerError(null)}
                    className="mb-3"
                  />
                )}

                {filter === 'nodes' ? (
                  <ClusterHostsPanel
                    edgeUrl={edgeUrl}
                    token={token}
                    user={user}
                    offlineEdge={offlineEdge}
                    leader={leader}
                    nodes={nodes}
                    hostTokens={hostTokens}
                    onRefresh={refresh}
                    onToast={pushToast}
                  />
                ) : filter === 'admin' && user.isAdmin ? (
                  <AdminPanel
                    edgeUrl={edgeUrl}
                    token={token}
                    adminUsers={adminUsers}
                    onRefresh={refresh}
                    onToast={pushToast}
                  />
                ) : (
                  <ProjectTable
                    loading={loading}
                    filter={filter}
                    sectionTitle={sectionTitle}
                    searchText={searchText}
                    totalActiveCount={projects.filter((p) => !p.trashed).length}
                    filteredProjects={filteredProjects}
                    tags={tags}
                    selectedIds={selectedIds}
                    ownedSelected={ownedSelected}
                    sortKey={sortKey}
                    sortAsc={sortAsc}
                    offlineEdge={offlineEdge}
                    tagPopoverProjectId={tagPopoverProjectId}
                    onSearchTextChange={setSearchText}
                    onToggleSort={toggleSort}
                    onToggleSelect={(id) =>
                      setSelectedIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(id)) next.delete(id);
                        else next.add(id);
                        return next;
                      })
                    }
                    onSelectAll={(ids) => setSelectedIds(new Set(ids))}
                    onOpenProject={onOpenProject}
                    onToggleTagPopover={setTagPopoverProjectId}
                    onToggleTagOnProject={(tagId, p) => void handleToggleTagOnProject(tagId, p)}
                    onRename={setRenameTarget}
                    onClone={(p) => void handleCloneProject(p)}
                    onDownloadZip={(p) => void handleDownloadProjectZip(p)}
                    onToggleArchive={(p) => void handleToggleArchive(p)}
                    onMoveToTrash={(p, trashed) => void handleMoveToTrash(p, trashed)}
                    onRequestPermanentDelete={setPermanentDeleteTargets}
                    onRequestLeave={setLeaveTarget}
                    onCreateBlank={() => {
                      setCreateTemplateModal(LATEX_TEMPLATES[0]!);
                      setCreateName('');
                    }}
                    onOpenUploadZip={() => setShowUploadZipModal(true)}
                  />
                )}
              </main>
            </div>
          </div>
        </div>
      </div>

      {createTemplateModal && (
        <NewProjectModal
          selectedTemplate={createTemplateModal}
          name={createName}
          membersOnly={createMembersOnly}
          busy={creatingProject}
          onNameChange={setCreateName}
          onTemplateChange={setCreateTemplateModal}
          onMembersOnlyChange={setCreateMembersOnly}
          onSubmit={handleCreateFromTemplate}
          onClose={() => setCreateTemplateModal(null)}
        />
      )}

      {showNewTagModal && (
        <NewTagModal
          name={newTagName}
          color={newTagColor}
          onNameChange={setNewTagName}
          onColorChange={setNewTagColor}
          onSubmit={handleCreateTag}
          onClose={() => setShowNewTagModal(false)}
        />
      )}

      {showUploadZipModal && (
        <UploadZipModal
          title={t('dash.uploadProjectZip')}
          onUpload={handleUploadZipProject}
          onClose={() => setShowUploadZipModal(false)}
        />
      )}

      {showJoinModal && (
        <InputModal
          title={t('dash.joinWithInvite')}
          label={t('auth.inviteCode')}
          placeholder="prj_..."
          confirmLabel={t('common.confirm')}
          cancelLabel={t('common.cancel')}
          onCancel={() => setShowJoinModal(false)}
          onSubmit={async (code) => {
            const { project } = await EdgeApi.acceptProjectInvite(edgeUrl, token, code);
            setShowJoinModal(false);
            await refresh();
            onOpenProject(project);
          }}
        />
      )}

      {renameTarget && (
        <InputModal
          title={t('common.rename')}
          label={t('dash.projectNameLabel')}
          initialValue={renameTarget.name}
          confirmLabel={t('common.save')}
          cancelLabel={t('common.cancel')}
          onCancel={() => setRenameTarget(null)}
          onSubmit={async (newName) => {
            await EdgeApi.updateProject(edgeUrl, token, renameTarget.id, { name: newName });
            setRenameTarget(null);
            await refresh();
          }}
        />
      )}

      {permanentDeleteTargets && (
        <ConfirmModal
          title={t('dash.actionDeleteForever')}
          body={
            permanentDeleteTargets.length === 1
              ? `Permanently delete "${permanentDeleteTargets[0]!.name}"? This cannot be undone.`
              : `Permanently delete ${permanentDeleteTargets.length} projects? This cannot be undone.`
          }
          confirmLabel={t('dash.actionDeleteForever')}
          cancelLabel={t('common.cancel')}
          danger
          onCancel={() => setPermanentDeleteTargets(null)}
          onConfirm={() => handlePermanentDelete(permanentDeleteTargets)}
        />
      )}

      {leaveTarget && (
        <ConfirmModal
          title={t('dash.actionLeave')}
          body={`Leave "${leaveTarget.name}"?`}
          confirmLabel={t('dash.actionLeave')}
          cancelLabel={t('common.cancel')}
          danger
          onCancel={() => setLeaveTarget(null)}
          onConfirm={() => handleLeaveProject(leaveTarget)}
        />
      )}

      {showLegal && <AboutLegalModal onClose={() => setShowLegal(false)} />}

      <FloatingToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((cur) => cur.filter((item) => item.id !== id))}
      />
    </div>
  );
};
