import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';
import type * as Y from 'yjs';
import {
  canEditRole,
  type CommentThread,
  type CompileResult,
  type LatexCompiler,
  type LeaderInfo,
  type ProjectManifestEntry,
  type ProjectSummary,
  type SnapshotMeta,
  type SynctexForwardBox,
  type UserProfile,
} from '@texmesh/protocol';
import { extractBibKeys, extractLatexLabels, extractLatexOutline } from '@texmesh/latex-core';
import { EdgeApi, NodeApi } from '../../net/api.js';
import { ProjectSession, type SessionConnState } from '../../net/project-session.js';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';
import type { IdeLayoutMode, OverleafPreferences } from '../../overleaf/preferences.js';
import { FileTree } from '../sidebar/FileTree.js';
import { OutlinePanel } from '../sidebar/OutlinePanel.js';
import { ProjectSearchPanel } from '../sidebar/ProjectSearchPanel.js';
import { LatexEditor, type LatexEditorHandle } from '../editor/LatexEditor.js';
import { PdfViewer } from '../pdf/PdfViewer.js';
import { CommentsPanel } from '../panels/CommentsPanel.js';
import { HistoryPanel } from '../panels/HistoryPanel.js';
import { ShareModal } from '../panels/ShareModal.js';
import { AboutLegalModal, HotkeysModal, SettingsModal, WordCountModal } from '../panels/IdeModals.js';

export interface IdeWorkspaceProps {
  edgeUrl: string;
  userToken: string;
  user: UserProfile;
  project: ProjectSummary;
  fixedNodeUrl: string | null;
  prefs: OverleafPreferences;
  onUpdatePrefs: (patch: Partial<OverleafPreferences>) => void;
  onBack: () => void;
}

type RailTab = 'file-tree' | 'search' | 'review';
type OpenMenu = null | 'file' | 'edit' | 'insert' | 'view' | 'format' | 'help' | 'layout';

const PEER_COLORS = ['#158954', '#3470a8', '#c3092b', '#ad8500', '#438e88', '#6f42c1'];

export const IdeWorkspace: React.FC<IdeWorkspaceProps> = ({
  edgeUrl,
  userToken,
  user,
  project,
  fixedNodeUrl,
  prefs,
  onUpdatePrefs,
  onBack,
}) => {
  const [projectToken, setProjectToken] = useState<string>('');
  const [projectName, setProjectName] = useState<string>(project.name);
  const [editingTitle, setEditingTitle] = useState(false);
  const [connState, setConnState] = useState<SessionConnState>('connecting');
  const [activeNodeUrl, setActiveNodeUrl] = useState<string | null>(fixedNodeUrl);
  const [leaderInfo, setLeaderInfo] = useState<LeaderInfo | null>(null);

  const [files, setFiles] = useState<ProjectManifestEntry[]>([]);
  const [activeFile, setActiveFile] = useState<ProjectManifestEntry | null>(null);
  const [activeYText, setActiveYText] = useState<Y.Text | null>(null);
  const [activeSourceText, setActiveSourceText] = useState<string>('');
  const [mainFile, setMainFile] = useState<string>(project.mainFile);
  const [compiler, setCompiler] = useState<LatexCompiler>(project.compiler);

  const [compiling, setCompiling] = useState(false);
  const [compileResult, setCompileResult] = useState<CompileResult | null>(null);
  const [showLogs, setShowLogs] = useState(false);
  const [synctexBox, setSynctexBox] = useState<SynctexForwardBox | null>(null);
  const [onlinePeers, setOnlinePeers] = useState<Array<{ name: string; color: string }>>([]);

  // Overleaf IDE UI states
  const [railTab, setRailTab] = useState<RailTab>('file-tree');
  const [railOpen, setRailOpen] = useState(true);
  const [showHistory, setShowHistory] = useState(false);
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [showShare, setShowShare] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showHotkeys, setShowHotkeys] = useState(false);
  const [showWordCount, setShowWordCount] = useState(false);
  const [showLegal, setShowLegal] = useState(false);

  const [comments, setComments] = useState<CommentThread[]>([]);
  const [snapshots, setSnapshots] = useState<SnapshotMeta[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  const sessionRef = useRef<ProjectSession | null>(null);
  const editorRef = useRef<LatexEditorHandle>(null);
  const autoCompileTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const canEdit = canEditRole(project.role);

  useEffect(() => {
    let cancelled = false;
    let session: ProjectSession | null = null;

    const init = async () => {
      let pTok = userToken;
      try {
        const res = await EdgeApi.getProjectToken(edgeUrl, userToken, project.id);
        pTok = res.token;
      } catch {
        // Offline fallback with cached user token
      }
      if (cancelled) return;
      setProjectToken(pTok);

      const userColor = PEER_COLORS[user.id.charCodeAt(user.id.length - 1) % PEER_COLORS.length]!;
      session = new ProjectSession({
        projectId: project.id,
        edgeUrl,
        projectToken: pTok,
        fixedNodeUrl,
        user: { id: user.id, alias: user.alias, color: userColor },
        onStateChange: (state, nodeUrl, leader) => {
          if (cancelled) return;
          setConnState(state);
          setActiveNodeUrl(nodeUrl);
          setLeaderInfo(leader);
        },
        onCompileEvent: (topic, payload) => {
          if (cancelled) return;
          if (topic === 'compile:started') {
            setCompiling(true);
          } else if (topic === 'compile:finished') {
            setCompiling(false);
            setCompileResult(payload as CompileResult);
          }
        },
      });
      sessionRef.current = session;

      const refreshFiles = () => {
        if (!session) return;
        const list = session.listFiles();
        setFiles(list);
        for (const f of list) {
          if (f.kind === 'doc' && f.docId && f.path.toLowerCase().endsWith('.bib')) {
            session.openDoc(f.docId);
          }
        }
        setActiveFile((prev) => {
          if (prev && list.some((f) => f.fileId === prev.fileId)) {
            return list.find((f) => f.fileId === prev.fileId) ?? prev;
          }
          return list.find((f) => f.path === mainFile) ?? list.find((f) => f.kind === 'doc') ?? list[0] ?? null;
        });
      };

      const refreshComments = () => {
        if (!session) return;
        setComments(session.getCommentsArray().toArray());
      };

      const refreshPeers = () => {
        if (!session) return;
        const list: Array<{ name: string; color: string }> = [];
        session.awareness.getStates().forEach((st) => {
          const u = (st as { user?: { name?: string; color?: string } }).user;
          if (u?.name) list.push({ name: u.name, color: u.color ?? '#158954' });
        });
        setOnlinePeers(list);
      };

      session.getFilesMap().observe(refreshFiles);
      session.getCommentsArray().observe(refreshComments);
      session.awareness.on('change', refreshPeers);

      await session.connect();
      refreshFiles();
      refreshComments();
      refreshPeers();

      const nodeUrl = session.getActiveNodeUrl();
      if (nodeUrl) {
        NodeApi.latestCompile(nodeUrl, pTok, project.id)
          .then(({ result }) => {
            if (!cancelled && result) setCompileResult(result);
          })
          .catch(() => {});
      }
    };

    void init();

    return () => {
      cancelled = true;
      if (autoCompileTimerRef.current) clearTimeout(autoCompileTimerRef.current);
      session?.destroy();
      sessionRef.current = null;
    };
  }, [project.id, edgeUrl, userToken, fixedNodeUrl]);

  // Open Y.Doc lazily when switching active file
  useEffect(() => {
    const session = sessionRef.current;
    if (!session || !activeFile || activeFile.kind !== 'doc' || !activeFile.docId) {
      setActiveYText(null);
      setActiveSourceText('');
      return;
    }
    const ydoc = session.openDoc(activeFile.docId);
    const ytext = ydoc.getText('source');
    setActiveYText(ytext);
    setActiveSourceText(ytext.toString());
  }, [activeFile?.fileId]);

  const outlineItems = useMemo(() => {
    if (!activeFile?.path.toLowerCase().endsWith('.tex')) return [];
    try {
      return extractLatexOutline(activeSourceText);
    } catch {
      return [];
    }
  }, [activeFile?.path, activeSourceText]);

  const getAllLabels = useCallback(() => {
    const docs = sessionRef.current?.getOpenDocsTextMap() ?? {};
    const all = new Set<string>();
    for (const [p, content] of Object.entries(docs)) {
      if (p.endsWith('.tex')) {
        for (const l of extractLatexLabels(content)) all.add(l);
      }
    }
    return Array.from(all);
  }, []);

  const getAllBibKeys = useCallback(() => {
    const docs = sessionRef.current?.getOpenDocsTextMap() ?? {};
    const all = new Set<string>();
    for (const [p, content] of Object.entries(docs)) {
      if (p.endsWith('.bib')) {
        for (const k of extractBibKeys(content)) all.add(k);
      }
    }
    return Array.from(all);
  }, []);

  const showToastMsg = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3500);
  };

  const handleCompile = useCallback(
    async (forceFull = false) => {
      if (!canEdit || !activeNodeUrl || !projectToken) {
        showToastMsg('No compile node connected right now');
        return;
      }
      setCompiling(true);
      try {
        const res = await NodeApi.compile(activeNodeUrl, projectToken, project.id, {
          mainFile,
          compiler,
          forceFull,
        });
        setCompileResult(res);
      } catch (err) {
        showToastMsg(err instanceof Error ? err.message : 'Compile failed');
      } finally {
        setCompiling(false);
      }
    },
    [canEdit, activeNodeUrl, projectToken, project.id, mainFile, compiler]
  );

  const handleContentChange = useCallback(
    (text: string) => {
      setActiveSourceText(text);
      if (prefs.autoCompile && canEdit && activeNodeUrl) {
        if (autoCompileTimerRef.current) clearTimeout(autoCompileTimerRef.current);
        autoCompileTimerRef.current = setTimeout(() => {
          void handleCompile(false);
        }, 1800);
      }
    },
    [prefs.autoCompile, canEdit, activeNodeUrl, handleCompile]
  );

  const handleSynctexForward = async () => {
    if (!activeNodeUrl || !projectToken || !activeFile || activeFile.kind !== 'doc') return;
    const { line, column } = editorRef.current?.getCursorLine() ?? { line: 1, column: 0 };
    try {
      const { boxes } = await NodeApi.synctexForward(activeNodeUrl, projectToken, project.id, {
        file: activeFile.path,
        line,
        column,
        mainFile,
      });
      if (boxes[0]) {
        setSynctexBox(boxes[0]);
        setTimeout(() => setSynctexBox(null), 3500);
      } else {
        showToastMsg('No SyncTeX match for this line');
      }
    } catch {}
  };

  const handleSynctexInverse = async (page: number, x: number, y: number) => {
    if (!activeNodeUrl || !projectToken) return;
    try {
      const { locations } = await NodeApi.synctexInverse(activeNodeUrl, projectToken, project.id, {
        page,
        x,
        y,
        mainFile,
      });
      const loc = locations[0];
      if (!loc) return;
      jumpToFileAndLine(loc.file, loc.line);
    } catch {}
  };

  const jumpToFileAndLine = (targetFile: string | undefined, line: number) => {
    if (targetFile) {
      const clean = targetFile.replace(/^\.\//, '');
      const match = files.find((f) => f.path === clean || f.path.endsWith('/' + clean));
      if (match && match.fileId !== activeFile?.fileId) {
        setActiveFile(match);
        setTimeout(() => editorRef.current?.jumpToLine(line), 80);
        return;
      }
    }
    editorRef.current?.jumpToLine(line);
  };

  const loadSnapshots = async () => {
    if (!activeNodeUrl || !projectToken) return;
    try {
      const { snapshots: list } = await NodeApi.listSnapshots(activeNodeUrl, projectToken, project.id);
      setSnapshots(list);
    } catch {}
  };

  const toggleRailTab = (tab: RailTab) => {
    if (railOpen && railTab === tab) {
      setRailOpen(false);
    } else {
      setRailTab(tab);
      setRailOpen(true);
    }
  };

  const saveProjectTitle = async () => {
    setEditingTitle(false);
    const trimmed = projectName.trim();
    if (!trimmed || trimmed === project.name) {
      setProjectName(project.name);
      return;
    }
    try {
      await EdgeApi.updateProject(edgeUrl, userToken, project.id, { name: trimmed });
    } catch {
      setProjectName(project.name);
    }
  };

  const pdfUrl =
    compileResult?.pdfBlobHash && activeNodeUrl && projectToken
      ? NodeApi.blobUrl(activeNodeUrl, projectToken, compileResult.pdfBlobHash, 'application/pdf')
      : null;

  const exportZipUrl =
    activeNodeUrl && projectToken ? NodeApi.exportZipUrl(activeNodeUrl, projectToken, project.id) : null;

  const unresolvedCommentsCount = comments.filter((c) => !c.resolved).length;
  const texFiles = files.filter((f) => f.kind === 'doc' && f.path.toLowerCase().endsWith('.tex'));

  const setLayoutMode = (mode: IdeLayoutMode) => {
    onUpdatePrefs({ layoutMode: mode });
    setOpenMenu(null);
  };

  const toggleOverallTheme = () => {
    const next = prefs.overallTheme === 'light' ? 'dark' : 'light';
    onUpdatePrefs({
      overallTheme: next,
      editorThemeId:
        next === 'dark' && prefs.editorThemeId === 'overleaf'
          ? 'overleaf_dark'
          : next === 'light' && prefs.editorThemeId === 'overleaf_dark'
            ? 'overleaf'
            : prefs.editorThemeId,
    });
  };

  return (
    <div className="ide-redesign-main">
      {openMenu && <div className="ol-dropdown-backdrop" onClick={() => setOpenMenu(null)} />}

      {/* Authentic Overleaf Redesign Top Toolbar (40px) */}
      <nav className="ide-redesign-toolbar" aria-label="Project toolbar">
        <div className="ide-redesign-toolbar-menu align-items-center">
          {/* Home button with Overleaf O icon -> switches to Home icon on hover */}
          <div className="ide-redesign-toolbar-logos">
            <div className="ide-redesign-toolbar-home-button">
              <button
                type="button"
                className="ide-redesign-toolbar-home-link border-0 bg-transparent p-0"
                title="Back to your projects"
                onClick={onBack}
              >
                <span className="toolbar-ol-logo" aria-hidden="true" />
                <MaterialIcon type="home" className="toolbar-ol-home-button" />
              </button>
            </div>
          </div>

          {/* Overleaf Top Menu Bar: File | Edit | Insert | View | Format | Help */}
          <div className="ide-redesign-toolbar-menu-bar align-items-center">
            {/* FILE */}
            <div className="dropdown position-relative">
              <button
                type="button"
                className="btn ide-redesign-toolbar-button-subdued ide-redesign-toolbar-dropdown-toggle-subdued"
                onClick={() => setOpenMenu((m) => (m === 'file' ? null : 'file'))}
              >
                File
              </button>
              {openMenu === 'file' && (
                <ul className="dropdown-menu show" style={{ top: '100%', left: 0, zIndex: 1000, minWidth: '210px' }}>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item"
                      disabled={!canEdit}
                      onClick={() => {
                        setOpenMenu(null);
                        const name = window.prompt('New file path:', 'sections/new.tex');
                        if (name?.trim()) {
                          const entry = sessionRef.current?.createDocFile(name.trim(), '');
                          if (entry) setActiveFile(entry);
                        }
                      }}
                    >
                      New file
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item"
                      onClick={() => {
                        setOpenMenu(null);
                        setShowHistory((v) => {
                          const next = !v;
                          if (next) void loadSnapshots();
                          return next;
                        });
                      }}
                    >
                      Version history
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item"
                      onClick={() => {
                        setOpenMenu(null);
                        setShowWordCount(true);
                      }}
                    >
                      Word count
                    </button>
                  </li>
                  <li>
                    <hr className="dropdown-divider" />
                  </li>
                  <li>
                    <h6 className="dropdown-header">Download</h6>
                  </li>
                  {exportZipUrl && (
                    <li>
                      <a
                        className="dropdown-item"
                        href={exportZipUrl}
                        onClick={() => setOpenMenu(null)}
                      >
                        Source (.zip)
                      </a>
                    </li>
                  )}
                  <li>
                    {pdfUrl ? (
                      <a
                        className="dropdown-item"
                        href={pdfUrl}
                        download="output.pdf"
                        onClick={() => setOpenMenu(null)}
                      >
                        PDF
                      </a>
                    ) : (
                      <button type="button" className="dropdown-item" disabled>
                        PDF (compile first)
                      </button>
                    )}
                  </li>
                  <li>
                    <hr className="dropdown-divider" />
                  </li>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item"
                      onClick={() => {
                        setOpenMenu(null);
                        setShowSettings(true);
                      }}
                    >
                      Settings
                    </button>
                  </li>
                </ul>
              )}
            </div>

            {/* EDIT */}
            <div className="dropdown position-relative">
              <button
                type="button"
                className="btn ide-redesign-toolbar-button-subdued ide-redesign-toolbar-dropdown-toggle-subdued"
                onClick={() => setOpenMenu((m) => (m === 'edit' ? null : 'edit'))}
              >
                Edit
              </button>
              {openMenu === 'edit' && (
                <ul className="dropdown-menu show" style={{ top: '100%', left: 0, zIndex: 1000, minWidth: '180px' }}>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item"
                      onClick={() => {
                        setOpenMenu(null);
                        editorRef.current?.execUndo();
                      }}
                    >
                      Undo
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item"
                      onClick={() => {
                        setOpenMenu(null);
                        editorRef.current?.execRedo();
                      }}
                    >
                      Redo
                    </button>
                  </li>
                  <li>
                    <hr className="dropdown-divider" />
                  </li>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item"
                      onClick={() => {
                        setOpenMenu(null);
                        editorRef.current?.execFind();
                      }}
                    >
                      Find and replace
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item"
                      onClick={() => {
                        setOpenMenu(null);
                        editorRef.current?.execSelectAll();
                      }}
                    >
                      Select all
                    </button>
                  </li>
                </ul>
              )}
            </div>

            {/* INSERT */}
            <div className="dropdown position-relative">
              <button
                type="button"
                className="btn ide-redesign-toolbar-button-subdued ide-redesign-toolbar-dropdown-toggle-subdued"
                onClick={() => setOpenMenu((m) => (m === 'insert' ? null : 'insert'))}
              >
                Insert
              </button>
              {openMenu === 'insert' && (
                <ul className="dropdown-menu show" style={{ top: '100%', left: 0, zIndex: 1000, minWidth: '190px' }}>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item"
                      disabled={!canEdit}
                      onClick={() => {
                        setOpenMenu(null);
                        editorRef.current?.insertSnippet('$', '$', 'x');
                      }}
                    >
                      Inline math
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item"
                      disabled={!canEdit}
                      onClick={() => {
                        setOpenMenu(null);
                        editorRef.current?.insertSnippet('\n\\begin{equation}\n  ', '\n\\end{equation}\n', 'E = mc^2');
                      }}
                    >
                      Display equation
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item"
                      disabled={!canEdit}
                      onClick={() => {
                        setOpenMenu(null);
                        editorRef.current?.insertSnippet('\\cite{', '}', 'key');
                      }}
                    >
                      Citation
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item"
                      disabled={!canEdit}
                      onClick={() => {
                        setOpenMenu(null);
                        editorRef.current?.insertSnippet('\\ref{', '}', 'label');
                      }}
                    >
                      Cross-reference
                    </button>
                  </li>
                  <li>
                    <hr className="dropdown-divider" />
                  </li>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item"
                      onClick={() => {
                        setOpenMenu(null);
                        setRailTab('review');
                        setRailOpen(true);
                      }}
                    >
                      Comment
                    </button>
                  </li>
                </ul>
              )}
            </div>

            {/* VIEW */}
            <div className="dropdown position-relative">
              <button
                type="button"
                className="btn ide-redesign-toolbar-button-subdued ide-redesign-toolbar-dropdown-toggle-subdued"
                onClick={() => setOpenMenu((m) => (m === 'view' ? null : 'view'))}
              >
                View
              </button>
              {openMenu === 'view' && (
                <ul className="dropdown-menu show" style={{ top: '100%', left: 0, zIndex: 1000, minWidth: '210px' }}>
                  <li>
                    <h6 className="dropdown-header">Layout</h6>
                  </li>
                  {(
                    [
                      ['side-by-side', 'Editor & PDF'],
                      ['editor-only', 'Editor only'],
                      ['pdf-only', 'PDF only'],
                    ] as const
                  ).map(([mode, label]) => (
                    <li key={mode}>
                      <button
                        type="button"
                        className="dropdown-item d-flex justify-content-between align-items-center"
                        onClick={() => setLayoutMode(mode)}
                      >
                        <span>{label}</span>
                        {prefs.layoutMode === mode && (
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
                      className="dropdown-item d-flex justify-content-between align-items-center"
                      onClick={() => {
                        onUpdatePrefs({ showEditorToolbar: !prefs.showEditorToolbar });
                        setOpenMenu(null);
                      }}
                    >
                      <span>Formatting toolbar</span>
                      {prefs.showEditorToolbar && (
                        <MaterialIcon type="check" style={{ fontSize: '16px' }} />
                      )}
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item d-flex justify-content-between align-items-center"
                      onClick={() => {
                        toggleOverallTheme();
                        setOpenMenu(null);
                      }}
                    >
                      <span>Dark mode</span>
                      {prefs.overallTheme === 'dark' && (
                        <MaterialIcon type="check" style={{ fontSize: '16px' }} />
                      )}
                    </button>
                  </li>
                </ul>
              )}
            </div>

            {/* FORMAT */}
            <div className="dropdown position-relative d-none d-lg-block">
              <button
                type="button"
                className="btn ide-redesign-toolbar-button-subdued ide-redesign-toolbar-dropdown-toggle-subdued"
                onClick={() => setOpenMenu((m) => (m === 'format' ? null : 'format'))}
              >
                Format
              </button>
              {openMenu === 'format' && (
                <ul className="dropdown-menu show" style={{ top: '100%', left: 0, zIndex: 1000, minWidth: '180px' }}>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item"
                      disabled={!canEdit}
                      onClick={() => {
                        setOpenMenu(null);
                        editorRef.current?.insertSnippet('\\textbf{', '}', 'bold');
                      }}
                    >
                      Bold
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item"
                      disabled={!canEdit}
                      onClick={() => {
                        setOpenMenu(null);
                        editorRef.current?.insertSnippet('\\textit{', '}', 'italic');
                      }}
                    >
                      Italic
                    </button>
                  </li>
                  <li>
                    <hr className="dropdown-divider" />
                  </li>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item"
                      disabled={!canEdit}
                      onClick={() => {
                        setOpenMenu(null);
                        editorRef.current?.insertSnippet('\\section{', '}\n', 'Section');
                      }}
                    >
                      Section
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item"
                      disabled={!canEdit}
                      onClick={() => {
                        setOpenMenu(null);
                        editorRef.current?.insertSnippet('\\subsection{', '}\n', 'Subsection');
                      }}
                    >
                      Subsection
                    </button>
                  </li>
                </ul>
              )}
            </div>

            {/* HELP */}
            <div className="dropdown position-relative d-none d-xl-block">
              <button
                type="button"
                className="btn ide-redesign-toolbar-button-subdued ide-redesign-toolbar-dropdown-toggle-subdued"
                onClick={() => setOpenMenu((m) => (m === 'help' ? null : 'help'))}
              >
                Help
              </button>
              {openMenu === 'help' && (
                <ul className="dropdown-menu show" style={{ top: '100%', left: 0, zIndex: 1000, minWidth: '210px' }}>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item"
                      onClick={() => {
                        setOpenMenu(null);
                        setShowHotkeys(true);
                      }}
                    >
                      Keyboard shortcuts
                    </button>
                  </li>
                  <li>
                    <hr className="dropdown-divider" />
                  </li>
                  <li>
                    <a
                      className="dropdown-item"
                      href="https://github.com/F4nk1/texmesh"
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setOpenMenu(null)}
                    >
                      Source code (GitHub)
                    </a>
                  </li>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item"
                      onClick={() => {
                        setOpenMenu(null);
                        setShowLegal(true);
                      }}
                    >
                      About TeXMesh &amp; License
                    </button>
                  </li>
                </ul>
              )}
            </div>
          </div>
        </div>

        {/* Center Project Name (Editable like Overleaf) */}
        <div className="d-flex align-items-center justify-content-center min-w-0 flex-grow-1 px-2">
          {editingTitle && canEdit ? (
            <input
              autoFocus
              type="text"
              className="form-control form-control-sm ide-redesign-toolbar-editable-project-name"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              onBlur={() => void saveProjectTitle()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void saveProjectTitle();
                if (e.key === 'Escape') {
                  setProjectName(project.name);
                  setEditingTitle(false);
                }
              }}
            />
          ) : (
            <button
              type="button"
              className="btn ide-redesign-toolbar-button-subdued ide-redesign-toolbar-dropdown-toggle-subdued ide-redesign-toolbar-project-dropdown-toggle"
              title={canEdit ? 'Click to rename project' : projectName}
              onClick={() => canEdit && setEditingTitle(true)}
            >
              <span className="ide-redesign-toolbar-project-name fw-semibold">{projectName}</span>
            </button>
          )}
        </div>

        {/* Right Actions: Node/Offline Status, Online Users, History, Layout, Share */}
        <div className="ide-redesign-toolbar-actions-wrapper">
          <div
            className="ide-redesign-toolbar-offline-indicator d-none d-md-flex"
            title={
              connState === 'connected'
                ? fixedNodeUrl
                  ? `Connected to local node (${fixedNodeUrl})`
                  : `Connected to cluster leader (${leaderInfo?.leaderNodeId ?? 'online'})`
                : connState === 'offline'
                  ? 'Offline — editing locally in IndexedDB'
                  : 'Reconnecting to cluster…'
            }
          >
            <MaterialIcon
              type={
                connState === 'connected'
                  ? 'cloud_done'
                  : connState === 'offline'
                    ? 'cloud_off'
                    : 'sync'
              }
              style={{
                color:
                  connState === 'connected'
                    ? 'var(--content-positive-themed)'
                    : connState === 'offline'
                      ? 'var(--content-warning-themed)'
                      : 'var(--content-info-themed)',
              }}
            />
            <span className="d-none d-xl-inline">
              {connState === 'connected'
                ? fixedNodeUrl
                  ? 'Local node'
                  : leaderInfo?.leaderNodeId ?? 'Synced'
                : connState === 'offline'
                  ? 'Offline'
                  : 'Reconnecting…'}
            </span>
          </div>

          {/* Overleaf Online Users circles */}
          {onlinePeers.length > 0 && (
            <div className="online-users-row d-none d-sm-flex" aria-label="Online collaborators">
              {onlinePeers.slice(0, 5).map((peer, idx) => (
                <span
                  key={`${peer.name}-${idx}`}
                  className="online-users-row-button"
                  title={peer.name}
                >
                  <span
                    className="online-user-circle online-user-circle-light-font"
                    style={{ backgroundColor: peer.color }}
                  >
                    {peer.name.slice(0, 1)}
                  </span>
                </span>
              ))}
            </div>
          )}

          <div className="ide-redesign-toolbar-actions align-items-center">
            <button
              type="button"
              className="btn ide-redesign-toolbar-button-subdued ide-redesign-toolbar-button-icon"
              title="Version history"
              aria-pressed={showHistory}
              onClick={() => {
                setShowHistory((v) => {
                  const next = !v;
                  if (next) void loadSnapshots();
                  return next;
                });
              }}
            >
              <MaterialIcon type="history" />
            </button>

            <div className="dropdown position-relative">
              <button
                type="button"
                className="btn ide-redesign-toolbar-button-subdued ide-redesign-toolbar-button-icon"
                title="Change layout"
                onClick={() => setOpenMenu((m) => (m === 'layout' ? null : 'layout'))}
              >
                <MaterialIcon type="vertical_split" />
              </button>
              {openMenu === 'layout' && (
                <ul
                  className="dropdown-menu show"
                  style={{ top: '100%', right: 0, left: 'auto', zIndex: 1000, minWidth: '170px' }}
                >
                  <li>
                    <h6 className="dropdown-header">Layout</h6>
                  </li>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item d-flex justify-content-between align-items-center"
                      onClick={() => setLayoutMode('side-by-side')}
                    >
                      <span>Editor & PDF</span>
                      {prefs.layoutMode === 'side-by-side' && (
                        <MaterialIcon type="check" style={{ fontSize: '16px' }} />
                      )}
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item d-flex justify-content-between align-items-center"
                      onClick={() => setLayoutMode('editor-only')}
                    >
                      <span>Editor only</span>
                      {prefs.layoutMode === 'editor-only' && (
                        <MaterialIcon type="check" style={{ fontSize: '16px' }} />
                      )}
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item d-flex justify-content-between align-items-center"
                      onClick={() => setLayoutMode('pdf-only')}
                    >
                      <span>PDF only</span>
                      {prefs.layoutMode === 'pdf-only' && (
                        <MaterialIcon type="check" style={{ fontSize: '16px' }} />
                      )}
                    </button>
                  </li>
                </ul>
              )}
            </div>

            <button
              type="button"
              className="btn btn-primary btn-sm d-inline-flex align-items-center gap-1"
              style={{ height: '28px', padding: '0 12px', fontSize: 'var(--font-size-02)' }}
              onClick={() => setShowShare(true)}
            >
              <MaterialIcon type="group_add" style={{ fontSize: '16px' }} />
              <span>Share</span>
            </button>
          </div>
        </div>
      </nav>

      {/* Toast notification banner */}
      {toast && (
        <div
          className="px-3 py-1 text-center small border-bottom"
          style={{
            backgroundColor: 'var(--bg-secondary-themed)',
            borderColor: 'var(--border-divider-themed)',
            color: 'var(--content-primary-themed)',
          }}
        >
          {toast}
        </div>
      )}

      {/* Authentic Overleaf IDE Body: Left Rail + Resizable Panels */}
      <div className="ide-redesign-body">
        {/* Left Vertical 40px Icon Rail */}
        <nav className="ide-rail" aria-label="Sidebar">
          <div className="ide-rail-tabs-nav">
            <div className="ide-rail-tabs-wrapper">
              <button
                type="button"
                className={classNames('ide-rail-tab-button ide-rail-tab-link', {
                  'open-rail': railOpen && railTab === 'file-tree',
                })}
                title="File tree & outline"
                onClick={() => toggleRailTab('file-tree')}
              >
                <MaterialIcon type="description" className="ide-rail-tab-link-icon" />
              </button>

              <button
                type="button"
                className={classNames('ide-rail-tab-button ide-rail-tab-link', {
                  'open-rail': railOpen && railTab === 'search',
                })}
                title="Project search"
                onClick={() => toggleRailTab('search')}
              >
                <MaterialIcon type="search" className="ide-rail-tab-link-icon" />
              </button>

              <button
                type="button"
                className={classNames('ide-rail-tab-button ide-rail-tab-link', {
                  'open-rail': railOpen && railTab === 'review',
                })}
                title="Review & comments"
                onClick={() => toggleRailTab('review')}
              >
                <MaterialIcon type="rate_review" className="ide-rail-tab-link-icon" />
                {unresolvedCommentsCount > 0 && (
                  <span className="badge text-bg-primary">{unresolvedCommentsCount}</span>
                )}
              </button>
            </div>

            <div className="d-flex flex-column gap-1">
              <button
                type="button"
                className="ide-rail-tab-button ide-rail-tab-link"
                title={prefs.overallTheme === 'light' ? 'Switch to Dark theme' : 'Switch to Light theme'}
                onClick={toggleOverallTheme}
              >
                <MaterialIcon
                  type={prefs.overallTheme === 'light' ? 'dark_mode' : 'light_mode'}
                  className="ide-rail-tab-link-icon"
                />
              </button>

              <button
                type="button"
                className="ide-rail-tab-button ide-rail-tab-link"
                title="Keyboard shortcuts"
                onClick={() => setShowHotkeys(true)}
              >
                <MaterialIcon type="help" className="ide-rail-tab-link-icon" />
              </button>

              <button
                type="button"
                className="ide-rail-tab-button ide-rail-tab-link"
                title="Settings"
                onClick={() => setShowSettings(true)}
              >
                <MaterialIcon type="settings" className="ide-rail-tab-link-icon" />
              </button>
            </div>
          </div>
        </nav>

        {/* Main Resizable Panels (Rail Drawer + Editor + SyncTeX Splitter + PDF) */}
        <div className="flex-grow-1 min-w-0 h-100 d-flex">
          <PanelGroup direction="horizontal" className="panel-group-full">
            {railOpen && (
              <>
                <Panel defaultSize={19} minSize={12} maxSize={38} id="rail-panel" order={1}>
                  {railTab === 'file-tree' && (
                    <div className="ide-rail-panel-shell file-tree-outline-panel-group">
                      <PanelGroup direction="vertical" className="h-100">
                        <Panel defaultSize={66} minSize={25}>
                          <FileTree
                            files={files}
                            activeFileId={activeFile?.fileId ?? null}
                            mainFile={mainFile}
                            canEdit={canEdit}
                            onSelect={setActiveFile}
                            onCreateFile={(filePath) => {
                              const entry = sessionRef.current?.createDocFile(filePath, '');
                              if (entry) setActiveFile(entry);
                            }}
                            onUploadBlob={async (file) => {
                              if (!activeNodeUrl || !projectToken || !sessionRef.current) {
                                showToastMsg('Connect to a node to upload binary files');
                                return;
                              }
                              const bytes = new Uint8Array(await file.arrayBuffer());
                              const { hash, size } = await NodeApi.uploadBlob(
                                activeNodeUrl,
                                projectToken,
                                bytes
                              );
                              const entry = sessionRef.current.addBlobFile(
                                `assets/${file.name}`,
                                hash,
                                size,
                                file.type || 'application/octet-stream'
                              );
                              setActiveFile(entry);
                            }}
                            onImportZip={async (file) => {
                              if (!activeNodeUrl || !projectToken) {
                                showToastMsg('Connect to a node to import ZIP');
                                return;
                              }
                              const bytes = new Uint8Array(await file.arrayBuffer());
                              await NodeApi.importZip(activeNodeUrl, projectToken, project.id, bytes);
                              showToastMsg('ZIP imported into project');
                            }}
                            onRename={(entry) => {
                              const next = window.prompt('Rename file path:', entry.path);
                              if (next && next.trim()) {
                                sessionRef.current?.renameFile(entry.fileId, next.trim());
                              }
                            }}
                            onDelete={(entry) => {
                              if (window.confirm(`Delete "${entry.path}"?`)) {
                                sessionRef.current?.deleteFile(entry.fileId);
                              }
                            }}
                            onSetMainFile={(nextMain) => {
                              setMainFile(nextMain);
                              void EdgeApi.updateProject(edgeUrl, userToken, project.id, {
                                mainFile: nextMain,
                              }).catch(() => {});
                            }}
                          />
                        </Panel>
                        <PanelResizeHandle
                          style={{
                            height: '4px',
                            backgroundColor: 'var(--border-divider-themed)',
                            cursor: 'row-resize',
                          }}
                        />
                        <Panel defaultSize={34} minSize={12}>
                          <OutlinePanel
                            items={outlineItems}
                            onJumpToLine={(line) => editorRef.current?.jumpToLine(line)}
                          />
                        </Panel>
                      </PanelGroup>
                    </div>
                  )}

                  {railTab === 'search' && (
                    <ProjectSearchPanel
                      getDocsMap={() => sessionRef.current?.getOpenDocsTextMap() ?? {}}
                      onJumpToMatch={(filePath, line) => jumpToFileAndLine(filePath, line)}
                    />
                  )}

                  {railTab === 'review' && (
                    <CommentsPanel
                      threads={comments}
                      activeDocId={activeFile?.docId ?? null}
                      activeYText={activeYText}
                      currentUser={{ id: user.id, alias: user.alias }}
                      canEdit={canEdit}
                      getSelection={() =>
                        editorRef.current?.getSelectionRange() ?? { from: 0, to: 0, text: '' }
                      }
                      onAddThread={(thread) => {
                        sessionRef.current?.getCommentsArray().push([thread]);
                      }}
                      onReplyThread={(threadId, body) => {
                        const arr = sessionRef.current?.getCommentsArray();
                        if (!arr) return;
                        const list = arr.toArray();
                        const idx = list.findIndex((t) => t.id === threadId);
                        if (idx === -1) return;
                        const target = list[idx]!;
                        const updated: CommentThread = {
                          ...target,
                          messages: [
                            ...target.messages,
                            {
                              id: `msg_${crypto.randomUUID().slice(0, 8)}`,
                              authorId: user.id,
                              authorAlias: user.alias,
                              body,
                              createdAt: Date.now(),
                            },
                          ],
                        };
                        sessionRef.current?.manifestDoc.transact(() => {
                          arr.delete(idx, 1);
                          arr.insert(idx, [updated]);
                        });
                      }}
                      onToggleResolve={(threadId) => {
                        const arr = sessionRef.current?.getCommentsArray();
                        if (!arr) return;
                        const list = arr.toArray();
                        const idx = list.findIndex((t) => t.id === threadId);
                        if (idx === -1) return;
                        const target = list[idx]!;
                        sessionRef.current?.manifestDoc.transact(() => {
                          arr.delete(idx, 1);
                          arr.insert(idx, [{ ...target, resolved: !target.resolved }]);
                        });
                      }}
                      onJumpToOffset={(docId, offset) => {
                        const targetEntry = files.find((f) => f.docId === docId);
                        if (targetEntry && targetEntry.fileId !== activeFile?.fileId) {
                          setActiveFile(targetEntry);
                        }
                        const line = activeSourceText.slice(0, offset).split('\n').length;
                        setTimeout(() => editorRef.current?.jumpToLine(line), 60);
                      }}
                    />
                  )}
                </Panel>
                <PanelResizeHandle className="rail-resize-handle" />
              </>
            )}

            {/* Editor Panel */}
            {prefs.layoutMode !== 'pdf-only' && (
              <Panel
                defaultSize={prefs.layoutMode === 'editor-only' ? 81 : 43}
                minSize={20}
                id="editor-panel"
                order={2}
              >
                <div className="ide-redesign-editor-container">
                  {activeFile?.kind === 'blob' && activeFile.blobHash && activeNodeUrl && projectToken ? (
                    <div className="h-100 d-flex flex-column align-items-center justify-content-center p-4 gap-3">
                      <div className="small font-monospace text-muted">{activeFile.path}</div>
                      {/\.(png|jpe?g|gif|svg|webp)$/i.test(activeFile.path) ? (
                        <img
                          src={NodeApi.blobUrl(
                            activeNodeUrl,
                            projectToken,
                            activeFile.blobHash,
                            activeFile.mimeType
                          )}
                          alt={activeFile.path}
                          className="img-fluid rounded shadow-sm border"
                          style={{ maxHeight: '72vh' }}
                        />
                      ) : (
                        <a
                          href={NodeApi.blobUrl(
                            activeNodeUrl,
                            projectToken,
                            activeFile.blobHash,
                            activeFile.mimeType
                          )}
                          download={activeFile.path.split('/').pop()}
                          className="btn btn-secondary btn-sm"
                        >
                          Download binary ({activeFile.size ?? 0} bytes)
                        </a>
                      )}
                    </div>
                  ) : activeYText && sessionRef.current && activeFile ? (
                    <LatexEditor
                      ref={editorRef}
                      ytext={activeYText}
                      awareness={sessionRef.current.awareness}
                      filePath={activeFile.path}
                      readOnly={!canEdit}
                      prefs={prefs}
                      getLabels={getAllLabels}
                      getBibKeys={getAllBibKeys}
                      onCompileShortcut={() => void handleCompile(false)}
                      onContentChange={handleContentChange}
                      onAddComment={() => {
                        setRailTab('review');
                        setRailOpen(true);
                      }}
                    />
                  ) : (
                    <div className="h-100 d-flex align-items-center justify-content-center text-muted small">
                      Select or create a file in the file tree.
                    </div>
                  )}
                </div>
              </Panel>
            )}

            {/* Center Overleaf Splitter with SyncTeX Forward & Inverse Buttons */}
            {prefs.layoutMode === 'side-by-side' && (
              <PanelResizeHandle id="editor-pdf-resizer">
                <div className="ide-synctex-stack">
                  <button
                    type="button"
                    className="ide-synctex-btn"
                    disabled={!pdfUrl}
                    title="Go to code location in PDF (SyncTeX)"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleSynctexForward();
                    }}
                  >
                    <MaterialIcon type="arrow_right_alt" />
                  </button>
                  <button
                    type="button"
                    className="ide-synctex-btn"
                    disabled={!pdfUrl}
                    title="Double-click on the PDF to jump to LaTeX code"
                    onClick={(e) => {
                      e.stopPropagation();
                      showToastMsg('Tip: Double-click anywhere on the PDF to jump to that line in code');
                    }}
                  >
                    <MaterialIcon type="arrow_left_alt" />
                  </button>
                </div>
              </PanelResizeHandle>
            )}

            {/* PDF Preview Panel */}
            {prefs.layoutMode !== 'editor-only' && (
              <Panel
                defaultSize={prefs.layoutMode === 'pdf-only' ? 81 : 38}
                minSize={20}
                id="pdf-panel"
                order={3}
                className="ide-redesign-pdf-container"
              >
                <PdfViewer
                  pdfUrl={pdfUrl}
                  compiling={compiling}
                  canEdit={canEdit}
                  autoCompile={prefs.autoCompile}
                  pdfDarkMode={prefs.pdfDarkMode}
                  showLogs={showLogs}
                  compileResult={compileResult}
                  highlightBox={synctexBox}
                  onCompile={(forceFull) => void handleCompile(forceFull)}
                  onToggleAutoCompile={(autoCompile) => onUpdatePrefs({ autoCompile })}
                  onTogglePdfDarkMode={() => onUpdatePrefs({ pdfDarkMode: !prefs.pdfDarkMode })}
                  onToggleLogs={() => setShowLogs((v) => !v)}
                  onJumpToLocation={jumpToFileAndLine}
                  onInverseSynctex={(page, x, y) => void handleSynctexInverse(page, x, y)}
                />
              </Panel>
            )}
          </PanelGroup>

          {/* Optional History Side Drawer */}
          {showHistory && (
            <HistoryPanel
              snapshots={snapshots}
              canEdit={canEdit}
              loading={!activeNodeUrl}
              onCreateSnapshot={async (label) => {
                if (!activeNodeUrl || !projectToken) return;
                await NodeApi.createSnapshot(activeNodeUrl, projectToken, project.id, label);
                await loadSnapshots();
              }}
              onRestoreSnapshot={async (snapId) => {
                if (!activeNodeUrl || !projectToken) return;
                await NodeApi.restoreSnapshot(activeNodeUrl, projectToken, project.id, snapId);
                showToastMsg('Snapshot restored in real time');
              }}
              onClose={() => setShowHistory(false)}
            />
          )}
        </div>
      </div>

      {/* Overleaf Authentic Modals */}
      {showShare && (
        <ShareModal
          edgeUrl={edgeUrl}
          token={userToken}
          projectId={project.id}
          projectName={projectName}
          myRole={project.role}
          onClose={() => setShowShare(false)}
        />
      )}

      {showSettings && (
        <SettingsModal
          prefs={prefs}
          compiler={compiler}
          mainFile={mainFile}
          texFiles={texFiles}
          canEdit={canEdit}
          onUpdatePrefs={onUpdatePrefs}
          onChangeCompiler={(next) => {
            setCompiler(next);
            void EdgeApi.updateProject(edgeUrl, userToken, project.id, { compiler: next }).catch(
              () => {}
            );
          }}
          onChangeMainFile={(nextMain) => {
            setMainFile(nextMain);
            void EdgeApi.updateProject(edgeUrl, userToken, project.id, { mainFile: nextMain }).catch(
              () => {}
            );
          }}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showHotkeys && <HotkeysModal onClose={() => setShowHotkeys(false)} />}

      {showLegal && <AboutLegalModal onClose={() => setShowLegal(false)} />}

      {showWordCount && (
        <WordCountModal
          sourceText={activeSourceText}
          fileName={activeFile?.path ?? mainFile}
          onClose={() => setShowWordCount(false)}
        />
      )}
    </div>
  );
};
