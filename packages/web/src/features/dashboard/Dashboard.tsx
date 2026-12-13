import React, { useCallback, useEffect, useMemo, useState } from 'react';
import classNames from 'classnames';
import type { LeaderInfo, NodeDescriptor, ProjectSummary, UserProfile } from '@texmesh/protocol';
import { EdgeApi, NodeApi } from '../../net/api.js';
import {
  createDefaultStarterTex,
  parseZipClient,
  seedOfflineProjectInIndexedDb,
} from '../../net/zip-client.js';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';
import {
  ConfirmModal,
  FloatingToastStack,
  InputModal,
  NotificationBanner,
  UploadZipModal,
  type NoticeVariant,
  type ToastItem,
} from '../../overleaf/Notifications.js';
import type { OverleafPreferences } from '../../overleaf/preferences.js';
import texmeshLogoLight from '../../overleaf/img/texmesh-brand/texmesh-logo-light.svg';
import texmeshLogoDark from '../../overleaf/img/texmesh-brand/texmesh-logo-dark.svg';
import { AboutLegalModal } from '../panels/IdeModals.js';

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

type FilterView = 'all' | 'yours' | 'shared' | 'nodes';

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
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [leader, setLeader] = useState<LeaderInfo | null>(null);
  const [nodes, setNodes] = useState<NodeDescriptor[]>([]);
  const [loading, setLoading] = useState(true);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [filter, setFilter] = useState<FilterView>('all');
  const [searchText, setSearchText] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showNewMenu, setShowNewMenu] = useState(false);

  // Modals
  const [showNewProjectModal, setShowNewProjectModal] = useState(false);
  const [showUploadZipModal, setShowUploadZipModal] = useState(false);
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [renameTarget, setRenameTarget] = useState<ProjectSummary | null>(null);
  const [deleteTargets, setDeleteTargets] = useState<ProjectSummary[] | null>(null);
  const [showInviteUserModal, setShowInviteUserModal] = useState(false);
  const [regInviteCode, setRegInviteCode] = useState<string | null>(null);
  const [showLegal, setShowLegal] = useState(false);

  const pushToast = useCallback((variant: NoticeVariant, message: string, title?: string) => {
    const id = `toast_${crypto.randomUUID().slice(0, 8)}`;
    setToasts((cur) => [...cur, { id, variant, message, title }]);
    setTimeout(() => {
      setToasts((cur) => cur.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const refresh = useCallback(async () => {
    setBannerError(null);
    try {
      const [projRes, leaderRes, nodesRes] = await Promise.all([
        EdgeApi.listProjects(edgeUrl, token),
        EdgeApi.getLeader(edgeUrl).catch(() => null),
        EdgeApi.listNodes(edgeUrl).catch(() => ({ nodes: [] })),
      ]);
      setProjects(projRes.projects);
      setLeader(leaderRes);
      setNodes(nodesRes.nodes);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to load projects');
    } finally {
      setLoading(false);
    }
  }, [edgeUrl, token]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const filteredProjects = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return projects.filter((p) => {
      if (filter === 'yours' && p.role !== 'OWNER') return false;
      if (filter === 'shared' && p.role === 'OWNER') return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [projects, filter, searchText]);

  const activeNodeUrl = fixedNodeUrl || leader?.leaderUrl || null;

  const handleCreateBlankProject = async (name: string) => {
    const { project } = await EdgeApi.createProject(edgeUrl, token, { name });
    if (activeNodeUrl) {
      try {
        const { token: pTok } = await EdgeApi.getProjectToken(edgeUrl, token, project.id);
        await NodeApi.seed(activeNodeUrl, pTok, project.id, project.name);
      } catch {
        await seedOfflineProjectInIndexedDb(project.id, {
          'main.tex': createDefaultStarterTex(project.name),
        });
      }
    } else {
      await seedOfflineProjectInIndexedDb(project.id, {
        'main.tex': createDefaultStarterTex(project.name),
      });
    }
    setShowNewProjectModal(false);
    await refresh();
    onOpenProject(project);
  };

  /**
   * Rock-solid Overleaf-style ZIP upload:
   * 1. Pre-validates and extracts the ZIP locally with fflate BEFORE creating the project.
   * 2. Auto-detects the main .tex file (\documentclass).
   * 3. Uploads to the active Node if online, OR seeds all text files directly into Yjs/IndexedDB
   *    if offline so the project opens immediately with all files intact.
   */
  const handleUploadZipProject = async (file: File) => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const parsed = parseZipClient(bytes); // throws descriptive error if corrupt/empty
    const baseName = file.name.replace(/\.zip$/i, '').trim() || 'Imported Project';
    const mainFile = parsed.detectedMainFile ?? 'main.tex';

    const { project } = await EdgeApi.createProject(edgeUrl, token, {
      name: baseName,
      mainFile,
    });

    if (activeNodeUrl) {
      try {
        const { token: pTok } = await EdgeApi.getProjectToken(edgeUrl, token, project.id);
        await NodeApi.importZip(activeNodeUrl, pTok, project.id, bytes);
        setShowUploadZipModal(false);
        pushToast(
          'success',
          `Imported ${parsed.totalFiles} files into "${project.name}" (main: ${mainFile}).`
        );
        await refresh();
        onOpenProject(project);
        return;
      } catch (err) {
        // Fallback to client-side offline import if node request fails
        await seedOfflineProjectInIndexedDb(project.id, parsed.docs);
        setShowUploadZipModal(false);
        pushToast(
          'warning',
          `Node upload failed (${err instanceof Error ? err.message : 'unreachable'}). Loaded ${
            Object.keys(parsed.docs).length
          } text files locally into IndexedDB.`,
          'Imported locally (Offline fallback)'
        );
        await refresh();
        onOpenProject(project);
        return;
      }
    }

    // No host online: populate Yjs + IndexedDB directly on client
    await seedOfflineProjectInIndexedDb(project.id, parsed.docs);
    setShowUploadZipModal(false);
    const docCount = Object.keys(parsed.docs).length;
    const blobCount = parsed.blobs.length;
    if (blobCount > 0) {
      pushToast(
        'warning',
        `Loaded ${docCount} text files locally. ${blobCount} binary assets (images/PDFs) require a running node to upload and compile.`,
        'Imported in offline mode'
      );
    } else {
      pushToast('success', `Imported ${docCount} files locally into "${project.name}".`);
    }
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
        const zipRes = await fetch(NodeApi.exportZipUrl(activeNodeUrl, srcTok, source.id));
        if (zipRes.ok) {
          const zipBytes = new Uint8Array(await zipRes.arrayBuffer());
          await NodeApi.importZip(activeNodeUrl, dstTok, project.id, zipBytes);
        }
      }

      pushToast('success', `Created copy "${copyName}".`);
      await refresh();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to copy project.');
    }
  };

  const handleDownloadProjectZip = async (p: ProjectSummary) => {
    if (!activeNodeUrl) {
      pushToast(
        'warning',
        'Open the project to export a local ZIP while offline, or start a TeXMesh node.'
      );
      return;
    }
    try {
      const { token: pTok } = await EdgeApi.getProjectToken(edgeUrl, token, p.id);
      window.open(NodeApi.exportZipUrl(activeNodeUrl, pTok, p.id), '_blank', 'noopener');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to download ZIP.');
    }
  };

  const handleJoinByCode = async (code: string) => {
    const { project } = await EdgeApi.acceptProjectInvite(edgeUrl, token, code);
    setShowJoinModal(false);
    pushToast('success', `Joined project "${project.name}".`);
    await refresh();
    onOpenProject(project);
  };

  const handleRenameProject = async (p: ProjectSummary, newName: string) => {
    await EdgeApi.updateProject(edgeUrl, token, p.id, { name: newName });
    setRenameTarget(null);
    pushToast('success', `Renamed project to "${newName}".`);
    await refresh();
  };

  const handleConfirmDelete = async (targets: ProjectSummary[]) => {
    for (const p of targets) {
      if (p.role === 'OWNER') {
        await EdgeApi.deleteProject(edgeUrl, token, p.id);
      }
    }
    setSelectedIds(new Set());
    setDeleteTargets(null);
    pushToast(
      'success',
      targets.length === 1
        ? `Deleted "${targets[0]!.name}".`
        : `Deleted ${targets.length} projects.`
    );
    await refresh();
  };

  const handleGenerateRegisterInvite = async () => {
    try {
      const { invite } = await EdgeApi.createRegisterInvite(edgeUrl, token, 10);
      setRegInviteCode(invite.code);
      setShowInviteUserModal(true);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to generate user invite');
    }
  };

  const setTheme = (theme: 'light' | 'dark') => {
    onUpdatePrefs({
      overallTheme: theme,
      editorThemeId:
        theme === 'dark' && prefs.editorThemeId === 'overleaf'
          ? 'overleaf_dark'
          : theme === 'light' && prefs.editorThemeId === 'overleaf_dark'
            ? 'overleaf'
            : prefs.editorThemeId,
    });
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const ownedSelected = filteredProjects.filter((p) => selectedIds.has(p.id) && p.role === 'OWNER');

  const titleLabel =
    filter === 'all'
      ? 'All projects'
      : filter === 'yours'
        ? 'Your projects'
        : filter === 'shared'
          ? 'Shared with you'
          : 'Cluster nodes';

  return (
    <div className="project-ds-nav-page ds-nav-hides-top-navbar">
      {showNewMenu && <div className="ol-dropdown-backdrop" onClick={() => setShowNewMenu(false)} />}

      <div className="project-list-wrapper">
        {/* Authentic Overleaf Left Sidebar */}
        <aside className="project-list-sidebar-wrapper-react d-none d-md-flex">
          <div className="ds-nav-page-switcher-logo">
            <img
              src={prefs.overallTheme === 'dark' ? texmeshLogoDark : texmeshLogoLight}
              alt="TeXMesh"
            />
          </div>

          <div className="new-project-dropdown dropdown position-relative">
            <button
              type="button"
              className="btn btn-primary w-100 d-flex align-items-center justify-content-center gap-2"
              onClick={() => setShowNewMenu((v) => !v)}
            >
              <MaterialIcon type="add" style={{ fontSize: '18px' }} />
              <span>New project</span>
            </button>
            {showNewMenu && (
              <ul
                className="dropdown-menu show"
                style={{
                  top: 'calc(100% - 8px)',
                  left: 'var(--spacing-05)',
                  right: 'var(--spacing-08)',
                  zIndex: 1000,
                }}
              >
                <li>
                  <button
                    type="button"
                    className="dropdown-item d-flex align-items-center gap-2"
                    onClick={() => {
                      setShowNewMenu(false);
                      setShowNewProjectModal(true);
                    }}
                  >
                    <MaterialIcon type="note_add" style={{ fontSize: '18px' }} />
                    Blank project
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className="dropdown-item d-flex align-items-center gap-2"
                    onClick={() => {
                      setShowNewMenu(false);
                      setShowUploadZipModal(true);
                    }}
                  >
                    <MaterialIcon type="upload_file" style={{ fontSize: '18px' }} />
                    Upload project (.zip)
                  </button>
                </li>
                <li>
                  <hr className="dropdown-divider" />
                </li>
                <li>
                  <button
                    type="button"
                    className="dropdown-item d-flex align-items-center gap-2"
                    onClick={() => {
                      setShowNewMenu(false);
                      setShowJoinModal(true);
                    }}
                  >
                    <MaterialIcon type="group_add" style={{ fontSize: '18px' }} />
                    Join with invite code
                  </button>
                </li>
              </ul>
            )}
          </div>

          <nav aria-label="Projects navigation">
            <div className="project-list-sidebar-scroll">
              <ul className="project-list-filters list-unstyled">
                <li className={classNames({ active: filter === 'all' })}>
                  <button
                    type="button"
                    className="sidebar-filter-button sidebar-filter-button-with-icon gap-2"
                    onClick={() => setFilter('all')}
                  >
                    <MaterialIcon type="folder" style={{ fontSize: '20px' }} />
                    <span>All projects</span>
                  </button>
                </li>
                <li className={classNames({ active: filter === 'yours' })}>
                  <button
                    type="button"
                    className="sidebar-filter-button sidebar-filter-button-with-icon gap-2"
                    onClick={() => setFilter('yours')}
                  >
                    <MaterialIcon type="person" style={{ fontSize: '20px' }} />
                    <span>Your projects</span>
                  </button>
                </li>
                <li className={classNames({ active: filter === 'shared' })}>
                  <button
                    type="button"
                    className="sidebar-filter-button sidebar-filter-button-with-icon gap-2"
                    onClick={() => setFilter('shared')}
                  >
                    <MaterialIcon type="group" style={{ fontSize: '20px' }} />
                    <span>Shared with you</span>
                  </button>
                </li>

                <hr />

                <li className={classNames({ active: filter === 'nodes' })}>
                  <button
                    type="button"
                    className="sidebar-filter-button sidebar-filter-button-with-icon gap-2 justify-content-between"
                    onClick={() => setFilter('nodes')}
                  >
                    <span className="d-inline-flex align-items-center gap-2">
                      <MaterialIcon type="dns" style={{ fontSize: '20px' }} />
                      <span>Cluster nodes</span>
                    </span>
                    <span className="badge text-bg-secondary">{nodes.length}</span>
                  </button>
                </li>
              </ul>
            </div>

            {/* Bottom Account & Theme Controls */}
            <div className="ds-nav-sidebar-lower show-shadow pb-3 d-flex flex-column gap-2">
              <div className="theme-toggle px-2">
                <legend>Theme</legend>
                <div className="theme-toggle-radios">
                  <div className="theme-toggle-radio">
                    <input
                      id="dash-theme-light"
                      type="radio"
                      name="dash-theme"
                      checked={prefs.overallTheme === 'light'}
                      onChange={() => setTheme('light')}
                    />
                    <label htmlFor="dash-theme-light" title="Light theme">
                      <MaterialIcon type="light_mode" />
                    </label>
                  </div>
                  <div className="theme-toggle-radio">
                    <input
                      id="dash-theme-dark"
                      type="radio"
                      name="dash-theme"
                      checked={prefs.overallTheme === 'dark'}
                      onChange={() => setTheme('dark')}
                    />
                    <label htmlFor="dash-theme-dark" title="Dark theme">
                      <MaterialIcon type="dark_mode" />
                    </label>
                  </div>
                </div>
              </div>

              {user.isAdmin && (
                <button
                  type="button"
                  className="ds-nav-page-switcher-item"
                  onClick={() => void handleGenerateRegisterInvite()}
                >
                  <MaterialIcon type="person_add" style={{ fontSize: '20px' }} />
                  <span className="ds-nav-page-switcher-item-label">Invite team member</span>
                </button>
              )}

              <button
                type="button"
                className="ds-nav-page-switcher-item"
                onClick={() => setShowLegal(true)}
              >
                <MaterialIcon type="gavel" style={{ fontSize: '20px' }} />
                <span className="ds-nav-page-switcher-item-label">About &amp; License</span>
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
                  title="Log out"
                  onClick={onLogout}
                >
                  <MaterialIcon type="logout" style={{ fontSize: '20px' }} />
                </button>
              </div>
            </div>
          </nav>
        </aside>

        {/* Main Content Panel */}
        <div className="project-ds-nav-content-and-messages">
          <div className="project-ds-nav-content">
            <div className="project-ds-nav-main">
              <main aria-labelledby="main-content">
                <div className="project-list-header-row d-flex align-items-center justify-content-between mb-3">
                  <h1 id="main-content" className="project-list-title h2 mb-0">
                    {titleLabel}
                  </h1>

                  <div className="d-flex align-items-center gap-2">
                    <span
                      className="small d-inline-flex align-items-center gap-1 px-2 py-1 rounded border"
                      style={{
                        backgroundColor: 'var(--bg-primary-themed)',
                        borderColor: 'var(--border-primary-themed)',
                        color: 'var(--content-secondary-themed)',
                      }}
                      title={
                        fixedNodeUrl
                          ? `Connected via local node (${fixedNodeUrl})`
                          : leader?.leaderUrl
                            ? `Active cluster leader: ${leader.leaderUrl}`
                            : 'No compile node online — local/offline editing is active'
                      }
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
                      <span>
                        {fixedNodeUrl
                          ? 'Local node'
                          : leader?.leaderNodeId
                            ? `Host: ${leader.leaderNodeId}`
                            : 'Offline mode (no host online)'}
                      </span>
                    </span>

                    <button
                      type="button"
                      className="btn btn-sm btn-outline-secondary d-md-none"
                      onClick={() => setShowNewProjectModal(true)}
                    >
                      New project
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-secondary d-md-none"
                      onClick={onLogout}
                    >
                      Log out
                    </button>
                  </div>
                </div>

                {bannerError && (
                  <NotificationBanner
                    variant="error"
                    message={bannerError}
                    onDismiss={() => setBannerError(null)}
                    className="mb-3"
                  />
                )}

                {filter === 'nodes' ? (
                  <div className="card" style={{ backgroundColor: 'var(--bg-primary-themed)' }}>
                    <div className="card-body">
                      <div className="d-flex justify-content-between align-items-center mb-3">
                        <h2 className="h5 mb-0">Active TeXMesh Hosts &amp; Compile Workers</h2>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
                          onClick={() => void refresh()}
                        >
                          <MaterialIcon type="refresh" style={{ fontSize: '16px' }} />
                          Refresh
                        </button>
                      </div>
                      {nodes.length === 0 ? (
                        <NotificationBanner
                          variant="info"
                          title="No active compile hosts connected"
                          message="You can still create, import ZIPs, and edit LaTeX files locally in your browser (IndexedDB). To compile PDFs and sync across peers, start a node with: npm run start:node"
                        />
                      ) : (
                        <div className="table-responsive">
                          <table className="table table-hover mb-0 align-middle">
                            <thead>
                              <tr>
                                <th>Node ID</th>
                                <th>Endpoint</th>
                                <th>Role</th>
                                <th>TeX Live</th>
                                <th>Last Heartbeat</th>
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
                                      <span className="text-muted">No TeX Live</span>
                                    )}
                                  </td>
                                  <td className="small text-muted">
                                    {new Date(n.lastSeenAt).toLocaleTimeString()}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="project-ds-nav-project-list">
                    {/* Search + Bulk Actions / Quick Actions */}
                    <div className="row g-2 align-items-center mb-3">
                      <div className="col-md-7 col-lg-6">
                        <div className="input-group">
                          <span className="input-group-text">
                            <MaterialIcon type="search" style={{ fontSize: '18px' }} />
                          </span>
                          <input
                            type="search"
                            className="form-control"
                            placeholder="Search in all projects..."
                            value={searchText}
                            onChange={(e) => setSearchText(e.target.value)}
                          />
                        </div>
                      </div>
                      <div className="col-md-5 col-lg-6 d-flex justify-content-md-end gap-2 flex-wrap">
                        {ownedSelected.length > 0 && (
                          <button
                            type="button"
                            className="btn btn-outline-danger btn-sm d-inline-flex align-items-center gap-1"
                            onClick={() => setDeleteTargets(ownedSelected)}
                          >
                            <MaterialIcon type="delete" style={{ fontSize: '16px' }} />
                            Delete ({ownedSelected.length})
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-1"
                          onClick={() => setShowUploadZipModal(true)}
                        >
                          <MaterialIcon type="upload_file" style={{ fontSize: '16px' }} />
                          Upload .zip
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-1"
                          onClick={() => setShowJoinModal(true)}
                        >
                          <MaterialIcon type="group_add" style={{ fontSize: '16px' }} />
                          Join code
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm d-inline-flex align-items-center gap-1"
                          onClick={() => setShowNewProjectModal(true)}
                        >
                          <MaterialIcon type="add" style={{ fontSize: '16px' }} />
                          New project
                        </button>
                      </div>
                    </div>

                    {/* Authentic Overleaf Projects Table */}
                    {loading ? (
                      <div className="p-5 text-center text-muted">Loading projects…</div>
                    ) : filteredProjects.length === 0 ? (
                      <div className="project-ds-empty-project-list border">
                        <div className="project-ds-empty-project-list-inner">
                          <div className="project-ds-empty-project-list-icon">
                            <MaterialIcon type="description" />
                          </div>
                          <div className="project-ds-empty-project-list-title">
                            {searchText ? 'No matching projects' : 'No projects yet'}
                          </div>
                          <p className="project-ds-empty-project-list-description text-muted mb-0">
                            Create a blank LaTeX project, upload an existing ZIP archive, or join a
                            collaborator&apos;s project with an invite code.
                          </p>
                          <div className="d-flex justify-content-center gap-2">
                            <button
                              type="button"
                              className="btn btn-primary"
                              onClick={() => setShowNewProjectModal(true)}
                            >
                              Create your first project
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline-secondary"
                              onClick={() => setShowUploadZipModal(true)}
                            >
                              Upload .zip
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div
                        className="table-responsive rounded border"
                        style={{
                          backgroundColor: 'var(--bg-primary-themed)',
                          borderColor: 'var(--border-primary-themed)',
                        }}
                      >
                        <table className="table table-hover project-dash-table mb-0 align-middle">
                          <thead>
                            <tr>
                              <th style={{ width: '36px' }}>
                                <input
                                  type="checkbox"
                                  className="form-check-input"
                                  aria-label="Select all projects"
                                  checked={
                                    filteredProjects.length > 0 &&
                                    filteredProjects.every((p) => selectedIds.has(p.id))
                                  }
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      setSelectedIds(new Set(filteredProjects.map((p) => p.id)));
                                    } else {
                                      setSelectedIds(new Set());
                                    }
                                  }}
                                />
                              </th>
                              <th style={{ width: '42%' }}>Title</th>
                              <th>Owner / Role</th>
                              <th>Last Modified</th>
                              <th className="text-end">Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredProjects.map((p) => (
                              <tr key={p.id}>
                                <td>
                                  <input
                                    type="checkbox"
                                    className="form-check-input"
                                    aria-label={`Select ${p.name}`}
                                    checked={selectedIds.has(p.id)}
                                    onChange={() => toggleSelect(p.id)}
                                  />
                                </td>
                                <td className="dash-cell-name">
                                  <a
                                    href={`#project/${p.id}`}
                                    className="fw-semibold text-decoration-none"
                                    onClick={(e) => {
                                      e.preventDefault();
                                      onOpenProject(p);
                                    }}
                                  >
                                    {p.name}
                                  </a>
                                </td>
                                <td className="small">{p.role === 'OWNER' ? 'You' : p.role}</td>
                                <td className="small text-muted">
                                  {new Date(p.updatedAt).toLocaleString()}
                                </td>
                                <td className="text-end text-nowrap">
                                  <button
                                    type="button"
                                    className="btn btn-link btn-sm"
                                    title="Copy project"
                                    onClick={() => void handleCloneProject(p)}
                                  >
                                    <MaterialIcon type="content_copy" style={{ fontSize: '18px' }} />
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-link btn-sm"
                                    title="Download .zip"
                                    onClick={() => void handleDownloadProjectZip(p)}
                                  >
                                    <MaterialIcon type="download" style={{ fontSize: '18px' }} />
                                  </button>
                                  {p.role === 'OWNER' && (
                                    <>
                                      <button
                                        type="button"
                                        className="btn btn-link btn-sm"
                                        title="Rename project"
                                        onClick={() => setRenameTarget(p)}
                                      >
                                        <MaterialIcon type="edit" style={{ fontSize: '18px' }} />
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-link btn-sm text-danger"
                                        title="Delete project"
                                        onClick={() => setDeleteTargets([p])}
                                      >
                                        <MaterialIcon type="delete" style={{ fontSize: '18px' }} />
                                      </button>
                                    </>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </main>
              <footer
                className="mt-4 pt-3 border-top text-muted"
                style={{ fontSize: '12px', borderColor: 'var(--border-divider-themed)' }}
              >
                TeXMesh (GNU AGPLv3) — Independent community fork derived from Overleaf CE · Not
                affiliated with Overleaf / Digital Science ·{' '}
                <a
                  href="https://github.com/F4nk1/texmesh"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Corresponding Source
                </a>{' '}
                ·{' '}
                <button
                  type="button"
                  className="btn btn-link btn-sm p-0 align-baseline"
                  style={{ fontSize: '12px' }}
                  onClick={() => setShowLegal(true)}
                >
                  Legal &amp; Attribution
                </button>
              </footer>
            </div>
          </div>
        </div>
      </div>

      {/* Modals */}
      {showNewProjectModal && (
        <InputModal
          title="New Project"
          label="Project Name"
          placeholder="e.g. Research Paper 2026"
          confirmLabel="Create"
          onCancel={() => setShowNewProjectModal(false)}
          onSubmit={handleCreateBlankProject}
        />
      )}

      {showUploadZipModal && (
        <UploadZipModal
          onUpload={handleUploadZipProject}
          onClose={() => setShowUploadZipModal(false)}
        />
      )}

      {showJoinModal && (
        <InputModal
          title="Join Project"
          label="Project Invite Code"
          placeholder="Paste invite code"
          confirmLabel="Join"
          onCancel={() => setShowJoinModal(false)}
          onSubmit={handleJoinByCode}
        />
      )}

      {renameTarget && (
        <InputModal
          title="Rename Project"
          label="New Project Name"
          initialValue={renameTarget.name}
          confirmLabel="Rename"
          onCancel={() => setRenameTarget(null)}
          onSubmit={(name) => handleRenameProject(renameTarget, name)}
        />
      )}

      {deleteTargets && (
        <ConfirmModal
          title={deleteTargets.length === 1 ? 'Delete Project' : `Delete ${deleteTargets.length} Projects`}
          body={
            deleteTargets.length === 1
              ? `Permanently delete "${deleteTargets[0]!.name}"? This cannot be undone.`
              : `Permanently delete ${deleteTargets.length} selected projects? This cannot be undone.`
          }
          confirmLabel="Delete"
          danger
          onCancel={() => setDeleteTargets(null)}
          onConfirm={() => handleConfirmDelete(deleteTargets)}
        />
      )}

      {showInviteUserModal && regInviteCode && (
        <div
          className="ol-modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowInviteUserModal(false)}
        >
          <div className="modal-dialog modal-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-content">
              <div className="modal-header">
                <h3 className="modal-title h5 mb-0">Team Registration Invite</h3>
                <button
                  type="button"
                  className="btn-close"
                  aria-label="Close"
                  onClick={() => setShowInviteUserModal(false)}
                />
              </div>
              <div className="modal-body">
                <p className="small text-muted">
                  Share this invite code with teammates so they can register an account (up to 10
                  uses):
                </p>
                <div className="input-group input-group-sm">
                  <input
                    type="text"
                    readOnly
                    className="form-control font-monospace"
                    value={regInviteCode}
                  />
                  <button
                    type="button"
                    className="btn btn-outline-secondary"
                    onClick={() => {
                      void navigator.clipboard.writeText(regInviteCode);
                      pushToast('success', 'Invite code copied to clipboard.');
                    }}
                  >
                    Copy
                  </button>
                </div>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setShowInviteUserModal(false)}
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showLegal && <AboutLegalModal onClose={() => setShowLegal(false)} />}

      <FloatingToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((cur) => cur.filter((t) => t.id !== id))}
      />
    </div>
  );
};
