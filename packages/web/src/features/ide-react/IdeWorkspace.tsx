import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Panel,
  PanelGroup,
  PanelResizeHandle,
  type ImperativePanelHandle,
} from 'react-resizable-panels';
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
import {
  extractBibEntries,
  extractBibKeys,
  extractLatexLabels,
  extractProjectOutline,
  type BibEntryMeta,
} from '@texmesh/latex-core';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';
import {
  resolveOverallTheme,
  type IdeLayoutMode,
  type OverleafPreferences,
} from '../../overleaf/preferences.js';
import { EdgeApi, NodeApi } from '../../texmesh/api/index.js';
import { useI18n } from '../../texmesh/i18n/I18nContext.js';
import { ProjectSession, type SessionConnState } from '../../texmesh/sync/project-session.js';
import {
  buildClientZipBlob,
  isTextProjectPath,
  parseZipClient,
} from '../../texmesh/sync/zip-client.js';
import { ChatPanel, type ProjectChatMessage } from '../chat/ChatPanel.js';
import { CommandPaletteModal, type PaletteAction } from '../command-palette/CommandPaletteModal.js';
import { FileTree } from '../file-tree/FileTree.js';
import { HistoryPanel } from '../history/HistoryPanel.js';
import { AboutLegalModal } from '../hotkeys-modal/AboutLegalModal.js';
import { HotkeysModal } from '../hotkeys-modal/HotkeysModal.js';
import { SettingsModal } from '../ide-settings/SettingsModal.js';
import {
  ConfirmModal,
  FloatingToastStack,
  InputModal,
  UploadZipModal,
  type NoticeVariant,
  type ToastItem,
} from '../notifications/Notifications.js';
import { OutlinePanel } from '../outline/OutlinePanel.js';
import { PdfViewer, type PdfViewerHandle } from '../pdf-preview/PdfViewer.js';
import { ProjectSearchPanel } from '../project-search/ProjectSearchPanel.js';
import { CommentsPanel, decodeRelPosOffset } from '../review-panel/CommentsPanel.js';
import { ShareModal } from '../share-project-modal/ShareModal.js';
import { LatexEditor, type LatexEditorHandle } from '../source-editor/LatexEditor.js';
import { WordCountModal } from '../word-count-modal/WordCountModal.js';
import { EditorTabs } from './components/EditorTabs.js';
import { FileView } from './components/FileView.js';
import { IdeRail, type RailTab } from './components/IdeRail.js';
import type { OpenMenu } from './components/MenuBar.js';
import { TopToolbar } from './components/TopToolbar.js';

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
  const { t } = useI18n();
  const [projectToken, setProjectToken] = useState<string>('');
  const [projectName, setProjectName] = useState<string>(project.name);
  const [editingTitle, setEditingTitle] = useState(false);
  const [connState, setConnState] = useState<SessionConnState>('connecting');
  const [activeNodeUrl, setActiveNodeUrl] = useState<string | null>(fixedNodeUrl);
  const [leaderInfo, setLeaderInfo] = useState<LeaderInfo | null>(null);

  const [files, setFiles] = useState<ProjectManifestEntry[]>([]);
  const [openTabIds, setOpenTabIds] = useState<string[]>([]);
  const [tabCtxMenu, setTabCtxMenu] = useState<{ fileId: string; x: number; y: number } | null>(
    null
  );
  const [activeFile, setActiveFile] = useState<ProjectManifestEntry | null>(null);
  const [activeYText, setActiveYText] = useState<Y.Text | null>(null);
  const [activeSourceText, setActiveSourceText] = useState<string>('');
  const [activeCursorLine, setActiveCursorLine] = useState<number>(1);
  const [mainFile, setMainFile] = useState<string>(project.mainFile);
  const [compiler, setCompiler] = useState<LatexCompiler>(project.compiler);

  const [compiling, setCompiling] = useState(false);
  const [hasUncompiledChanges, setHasUncompiledChanges] = useState(false);
  const [compileResult, setCompileResult] = useState<CompileResult | null>(null);
  const [showLogs, setShowLogs] = useState(false);
  const [synctexBoxes, setSynctexBoxes] = useState<SynctexForwardBox[]>([]);
  const [onlinePeers, setOnlinePeers] = useState<Array<{ name: string; color: string }>>([]);

  const [railTab, setRailTab] = useState<RailTab>('file-tree');
  const [railOpen, setRailOpen] = useState(true);
  const [fileTreeCollapsed, setFileTreeCollapsed] = useState(false);
  const [outlineCollapsed, setOutlineCollapsed] = useState(false);
  const [searchSeedQuery, setSearchSeedQuery] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [historyDocsSnapshot, setHistoryDocsSnapshot] = useState<Record<string, string>>({});
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [showShare, setShowShare] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showHotkeys, setShowHotkeys] = useState(false);
  const [showWordCount, setShowWordCount] = useState(false);
  const [showLegal, setShowLegal] = useState(false);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [showUploadZipModal, setShowUploadZipModal] = useState(false);

  const [showNewFileModal, setShowNewFileModal] = useState(false);
  const [renameFileTarget, setRenameFileTarget] = useState<ProjectManifestEntry | null>(null);
  const [renameFolderTarget, setRenameFolderTarget] = useState<string | null>(null);
  const [deleteFileTarget, setDeleteFileTarget] = useState<ProjectManifestEntry | null>(null);
  const [deleteFolderTarget, setDeleteFolderTarget] = useState<string | null>(null);

  const [comments, setComments] = useState<CommentThread[]>([]);
  const [activeCommentThreadId, setActiveCommentThreadId] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<ProjectChatMessage[]>([]);
  const [unreadChat, setUnreadChat] = useState(0);
  const [snapshots, setSnapshots] = useState<SnapshotMeta[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const sessionRef = useRef<ProjectSession | null>(null);
  const editorRef = useRef<LatexEditorHandle>(null);
  const pdfViewerRef = useRef<PdfViewerHandle>(null);
  const editorPanelRef = useRef<ImperativePanelHandle>(null);
  const pdfPanelRef = useRef<ImperativePanelHandle>(null);
  const fileTreePanelRef = useRef<ImperativePanelHandle>(null);
  const outlinePanelRef = useRef<ImperativePanelHandle>(null);
  const autoCompileTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const compileAbortRef = useRef<AbortController | null>(null);
  const railTabRef = useRef(railTab);
  railTabRef.current = railTab;
  const railOpenRef = useRef(railOpen);
  railOpenRef.current = railOpen;
  const autoCompilePrefRef = useRef(prefs.autoCompile);
  autoCompilePrefRef.current = prefs.autoCompile;
  const handleCompileRef = useRef<
    (opts?: { forceFull?: boolean; draft?: boolean; stopOnFirstError?: boolean }) => Promise<void>
  >(async () => {});

  const canEdit = canEditRole(project.role);
  const isFocusMode = prefs.layoutMode === 'focus';
  const showRailAndSidebar = !isFocusMode && !showHistory;
  const resolvedTheme = resolveOverallTheme(prefs.overallTheme);

  const pushToast = useCallback((variant: NoticeVariant, message: string, title?: string) => {
    const id = `toast_${crypto.randomUUID().slice(0, 8)}`;
    setToasts((cur) => [...cur, { id, variant, message, title }]);
    setTimeout(() => {
      setToasts((cur) => cur.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  const selectFile = useCallback((entry: ProjectManifestEntry) => {
    if (entry.kind === 'folder') return;
    setActiveFile(entry);
    setOpenTabIds((prev) => (prev.includes(entry.fileId) ? prev : [...prev, entry.fileId]));
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (
        (mod && e.key.toLowerCase() === 'k') ||
        (mod && e.shiftKey && e.key.toLowerCase() === 'p') ||
        e.key === 'F1'
      ) {
        e.preventDefault();
        setShowCommandPalette((v) => !v);
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        onUpdatePrefs({
          layoutMode: prefs.layoutMode === 'focus' ? 'side-by-side' : 'focus',
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onUpdatePrefs, prefs.layoutMode]);

  useEffect(() => {
    let cancelled = false;
    let session: ProjectSession | null = null;
    let prevChatCount = 0;

    const fetchProjectToken = async (): Promise<string | null> => {
      try {
        const res = await EdgeApi.getProjectToken(edgeUrl, userToken, project.id);
        if (!cancelled) setProjectToken(res.token);
        return res.token;
      } catch {
        return null;
      }
    };

    const init = async () => {
      const freshTok = await fetchProjectToken();
      const pTok = freshTok ?? userToken;
      if (cancelled) return;
      setProjectToken(pTok);

      const userColor = PEER_COLORS[user.id.charCodeAt(user.id.length - 1) % PEER_COLORS.length]!;
      session = new ProjectSession({
        projectId: project.id,
        edgeUrl,
        projectToken: pTok,
        onRefreshToken: fetchProjectToken,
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
            setHasUncompiledChanges(false);
            setCompileResult(payload as CompileResult);
          }
        },
        onLocalDocEdit: () => {
          if (cancelled) return;
          setHasUncompiledChanges(true);
          if (autoCompilePrefRef.current && canEdit) {
            if (autoCompileTimerRef.current) clearTimeout(autoCompileTimerRef.current);
            autoCompileTimerRef.current = setTimeout(() => {
              void handleCompileRef.current();
            }, 1800);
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
        setOpenTabIds((prev) =>
          prev.filter((id) => list.some((f) => f.fileId === id && f.kind !== 'folder'))
        );
        setActiveFile((prev) => {
          if (prev && list.some((f) => f.fileId === prev.fileId && f.kind !== 'folder')) {
            return list.find((f) => f.fileId === prev.fileId) ?? prev;
          }
          const next =
            list.find((f) => f.path === mainFile && f.kind !== 'folder') ??
            list.find((f) => f.kind === 'doc') ??
            list.find((f) => f.kind !== 'folder') ??
            null;
          if (next) {
            setOpenTabIds((tabs) => (tabs.includes(next.fileId) ? tabs : [...tabs, next.fileId]));
          }
          return next;
        });
      };

      const refreshProjectMeta = () => {
        if (!session) return;
        const meta = session.getProjectMetaMap();
        const mFile = meta.get('mainFile');
        const mComp = meta.get('compiler') as LatexCompiler | undefined;
        if (mFile) setMainFile(mFile);
        if (mComp === 'pdflatex' || mComp === 'xelatex' || mComp === 'lualatex') {
          setCompiler(mComp);
        }
      };

      const refreshComments = () => {
        if (!session) return;
        setComments(session.listCommentThreads());
      };

      const refreshChat = () => {
        if (!session) return;
        const msgs = session.getChatArray().toArray();
        if (msgs.length > prevChatCount && !(railOpenRef.current && railTabRef.current === 'chat')) {
          setUnreadChat((n) => n + (msgs.length - prevChatCount));
        }
        prevChatCount = msgs.length;
        setChatMessages(msgs);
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
      session.getProjectMetaMap().observe(refreshProjectMeta);
      session.getCommentThreadsMap().observe(refreshComments);
      session.getCommentsArray().observe(refreshComments);
      session.getChatArray().observe(refreshChat);
      session.awareness.on('change', refreshPeers);

      await session.connect();
      refreshFiles();
      refreshProjectMeta();
      refreshComments();
      refreshChat();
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
      compileAbortRef.current?.abort();
      session?.destroy();
      sessionRef.current = null;
    };
  }, [project.id, edgeUrl, userToken, fixedNodeUrl]);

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
    const docs = sessionRef.current?.getOpenDocsTextMap() ?? {};
    if (activeFile?.kind === 'doc') docs[activeFile.path] = activeSourceText;
    const rootPath = activeFile?.path.toLowerCase().endsWith('.tex') ? activeFile.path : mainFile;
    if (!docs[rootPath]) return [];
    try {
      return extractProjectOutline(docs, rootPath);
    } catch {
      return [];
    }
  }, [activeFile?.path, activeSourceText, mainFile, files]);

  const getAllLabels = useCallback(() => {
    const docs = sessionRef.current?.getOpenDocsTextMap() ?? {};
    const all = new Set<string>();
    for (const [p, content] of Object.entries(docs)) {
      if (p.endsWith('.tex')) for (const l of extractLatexLabels(content)) all.add(l);
    }
    return Array.from(all);
  }, []);

  const getAllBibKeys = useCallback(() => {
    const docs = sessionRef.current?.getOpenDocsTextMap() ?? {};
    const all = new Set<string>();
    for (const [p, content] of Object.entries(docs)) {
      if (p.endsWith('.bib')) for (const k of extractBibKeys(content)) all.add(k);
    }
    return Array.from(all);
  }, []);

  const getAllBibEntries = useCallback((): BibEntryMeta[] => {
    const docs = sessionRef.current?.getOpenDocsTextMap() ?? {};
    const out: BibEntryMeta[] = [];
    for (const [p, content] of Object.entries(docs)) {
      if (p.endsWith('.bib')) out.push(...extractBibEntries(content));
    }
    return out;
  }, []);

  const getProjectFilePaths = useCallback(
    () => files.filter((f) => f.kind !== 'folder').map((f) => f.path),
    [files]
  );

  const loadAllDocsMap = useCallback(async () => {
    if (!sessionRef.current) return {};
    return sessionRef.current.loadAllProjectDocsTextMap();
  }, []);

  const handleCompile = useCallback(
    async (opts?: { forceFull?: boolean; draft?: boolean; stopOnFirstError?: boolean }) => {
      if (!canEdit) {
        pushToast('warning', 'Read-only access: you cannot compile this project.');
        return;
      }
      const token = sessionRef.current?.getProjectToken() || projectToken;
      if (!activeNodeUrl || !token) {
        pushToast(
          'warning',
          'No compile node is currently online. Start a TeXMesh node (npm run start:node) to compile PDFs.',
          t('common.offline')
        );
        return;
      }
      compileAbortRef.current?.abort();
      const ctrl = new AbortController();
      compileAbortRef.current = ctrl;
      setCompiling(true);
      try {
        await sessionRef.current?.flushPendingSync();
        const res = await NodeApi.compile(
          activeNodeUrl,
          token,
          project.id,
          {
            mainFile,
            compiler,
            forceFull: opts?.forceFull ?? false,
            draft: opts?.draft ?? prefs.compileDraft,
            stopOnFirstError: opts?.stopOnFirstError ?? prefs.stopOnFirstError,
          },
          ctrl.signal
        );
        setCompileResult(res);
        setHasUncompiledChanges(false);
        if (res.stopped) pushToast('info', t('logs.compileStopped'));
        else if (res.status === 'error') pushToast('error', t('logs.compileFailedGeneric'));
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          pushToast('error', err instanceof Error ? err.message : 'Compilation failed');
        }
      } finally {
        setCompiling(false);
      }
    },
    [
      canEdit,
      activeNodeUrl,
      projectToken,
      project.id,
      mainFile,
      compiler,
      prefs.compileDraft,
      prefs.stopOnFirstError,
      pushToast,
      t,
    ]
  );
  handleCompileRef.current = handleCompile;

  const handleStopCompile = useCallback(async () => {
    const token = sessionRef.current?.getProjectToken() || projectToken;
    compileAbortRef.current?.abort();
    if (activeNodeUrl && token) {
      try {
        await NodeApi.stopCompile(activeNodeUrl, token, project.id);
      } catch {}
    }
    setCompiling(false);
    pushToast('info', t('logs.compileStopped'));
  }, [activeNodeUrl, projectToken, project.id, pushToast, t]);

  const handleClearCache = useCallback(async () => {
    const token = sessionRef.current?.getProjectToken() || projectToken;
    if (!activeNodeUrl || !token) return;
    try {
      await NodeApi.clearCache(activeNodeUrl, token, project.id);
      pushToast('success', t('logs.clearCache'));
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to clear cache');
    }
  }, [activeNodeUrl, projectToken, project.id, pushToast, t]);

  const jumpToFileAndLine = useCallback(
    (targetFile: string | undefined, line: number) => {
      if (targetFile) {
        const clean = targetFile.replace(/^\.\//, '');
        const match = files.find((f) => f.path === clean || f.path.endsWith('/' + clean));
        if (match && match.fileId !== activeFile?.fileId) {
          selectFile(match);
          setTimeout(() => editorRef.current?.jumpToLine(line), 90);
          return;
        }
      }
      editorRef.current?.jumpToLine(line);
    },
    [files, activeFile?.fileId, selectFile]
  );

  const handleSynctexForward = async () => {
    const token = sessionRef.current?.getProjectToken() || projectToken;
    if (!activeNodeUrl || !token || !activeFile || activeFile.kind !== 'doc') return;
    const { line, column } = editorRef.current?.getCursorLine() ?? { line: 1, column: 0 };
    try {
      const { boxes } = await NodeApi.synctexForward(activeNodeUrl, token, project.id, {
        file: activeFile.path,
        line,
        column,
        mainFile,
      });
      if (boxes.length > 0) setSynctexBoxes(boxes);
      else pushToast('info', 'No SyncTeX match for this line.');
    } catch {}
  };

  const handleSynctexInverse = async (page: number, x: number, y: number) => {
    const token = sessionRef.current?.getProjectToken() || projectToken;
    if (!activeNodeUrl || !token) return;
    try {
      const { locations } = await NodeApi.synctexInverse(activeNodeUrl, token, project.id, {
        page,
        x,
        y,
        mainFile,
      });
      const loc = locations[0];
      if (!loc) {
        pushToast('info', 'No SyncTeX match for this PDF location.');
        return;
      }
      jumpToFileAndLine(loc.file, loc.line);
    } catch {}
  };

  const handleJumpToReviewThread = useCallback(
    (thread: CommentThread) => {
      const session = sessionRef.current;
      if (!session) return;
      const targetEntry =
        files.find((f) => f.docId === thread.docId) ??
        (thread.filePath ? files.find((f) => f.path === thread.filePath) : undefined);
      if (!targetEntry || !targetEntry.docId) return;

      const ydoc = session.openDoc(targetEntry.docId);
      const ytext = ydoc.getText('source');
      const fromOff = decodeRelPosOffset(ytext, thread.anchorFromB64) ?? 0;
      const toOff = decodeRelPosOffset(ytext, thread.anchorToB64) ?? fromOff;

      if (targetEntry.fileId !== activeFile?.fileId) {
        selectFile(targetEntry);
        setTimeout(() => editorRef.current?.jumpToOffset(fromOff, toOff), 110);
      } else {
        editorRef.current?.jumpToOffset(fromOff, toOff);
      }
    },
    [files, activeFile?.fileId, selectFile]
  );

  const handleUploadSingleFile = async (file: File, targetFolder?: string): Promise<string | null> => {
    const session = sessionRef.current;
    if (!session) return null;
    const prefix = targetFolder ? `${targetFolder.replace(/\/+$/, '')}/` : '';

    if (isTextProjectPath(file.name)) {
      const text = await file.text();
      const entry = session.upsertDocFile(`${prefix}${file.name}`, text);
      selectFile(entry);
      pushToast('success', `${t('common.upload')}: "${entry.path}"`);
      return entry.path;
    }

    const token = session.getProjectToken() || projectToken;
    if (!activeNodeUrl || !token) {
      pushToast(
        'warning',
        `Cannot upload binary "${file.name}" while offline. Start or connect to a TeXMesh node first.`
      );
      return null;
    }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const { hash, size } = await NodeApi.uploadBlob(activeNodeUrl, token, bytes, project.id);
      const targetPath = prefix ? `${prefix}${file.name}` : `assets/${file.name}`;
      const entry = session.addBlobFile(
        targetPath,
        hash,
        size,
        file.type || 'application/octet-stream'
      );
      pushToast('success', `${t('common.upload')}: "${entry.path}"`);
      return entry.path;
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : `Failed to upload ${file.name}`);
      return null;
    }
  };

  const handleDownloadSingleFile = (entry: ProjectManifestEntry) => {
    const filename = entry.path.split('/').pop() ?? entry.path;
    if (entry.kind === 'blob' && entry.blobHash && activeNodeUrl) {
      const token = sessionRef.current?.getProjectToken() || projectToken;
      window.open(
        NodeApi.blobUrl(activeNodeUrl, token, entry.blobHash, entry.mimeType, filename, project.id),
        '_blank',
        'noopener'
      );
      return;
    }
    if (entry.kind === 'doc' && entry.docId && sessionRef.current) {
      const ydoc = sessionRef.current.openDoc(entry.docId);
      const blob = new Blob([ydoc.getText('source').toString()], {
        type: 'text/plain;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }
  };

  const handleImportZipInIde = async (file: File) => {
    const session = sessionRef.current;
    if (!session) return;

    const bytes = new Uint8Array(await file.arrayBuffer());
    const parsed = parseZipClient(bytes);
    const token = session.getProjectToken() || projectToken;

    if (activeNodeUrl && token) {
      try {
        const res = await NodeApi.importZip(activeNodeUrl, token, project.id, bytes);
        if (res.detectedMainFile) {
          setMainFile(res.detectedMainFile);
          session.setProjectMeta({ mainFile: res.detectedMainFile });
          void EdgeApi.updateProject(edgeUrl, userToken, project.id, {
            mainFile: res.detectedMainFile,
          }).catch(() => {});
        }
        setShowUploadZipModal(false);
        pushToast(
          'success',
          `Imported ${res.importedDocs} text files and ${res.importedBlobs} binary assets from ZIP.`
        );
        return;
      } catch (err) {
        pushToast(
          'warning',
          `Node import failed (${err instanceof Error ? err.message : 'error'}). Importing text files locally.`
        );
      }
    }

    for (const [p, content] of Object.entries(parsed.docs)) {
      session.upsertDocFile(p, content);
    }
    if (parsed.detectedMainFile) {
      setMainFile(parsed.detectedMainFile);
      session.setProjectMeta({ mainFile: parsed.detectedMainFile });
      void EdgeApi.updateProject(edgeUrl, userToken, project.id, {
        mainFile: parsed.detectedMainFile,
      }).catch(() => {});
    }
    setShowUploadZipModal(false);
    pushToast('success', `Imported ${Object.keys(parsed.docs).length} files from ZIP.`);
  };

  const handleDownloadSourceZip = () => {
    const token = sessionRef.current?.getProjectToken() || projectToken;
    if (activeNodeUrl && token) {
      window.open(NodeApi.exportZipUrl(activeNodeUrl, token, project.id), '_blank', 'noopener');
      return;
    }
    const session = sessionRef.current;
    if (!session) return;
    for (const f of session.listFiles()) {
      if (f.kind === 'doc' && f.docId) session.openDoc(f.docId);
    }
    const blob = buildClientZipBlob(session.getOpenDocsTextMap());
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${projectName.replace(/[^a-z0-9-_]+/gi, '_') || 'project'}.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    pushToast('success', 'Exported local source files as .zip.');
  };

  const loadSnapshots = useCallback(async () => {
    const token = sessionRef.current?.getProjectToken() || projectToken;
    if (sessionRef.current) {
      setHistoryDocsSnapshot(await sessionRef.current.loadAllProjectDocsTextMap());
    }
    if (!activeNodeUrl || !token) return;
    try {
      const { snapshots: list } = await NodeApi.listSnapshots(activeNodeUrl, token, project.id);
      setSnapshots(list);
    } catch {}
  }, [activeNodeUrl, projectToken, project.id]);

  const toggleRailTab = (tab: RailTab) => {
    if (railOpen && railTab === tab) {
      setRailOpen(false);
    } else {
      setRailTab(tab);
      setRailOpen(true);
      if (tab === 'chat') setUnreadChat(0);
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
      pushToast('success', `Renamed project to "${trimmed}".`);
    } catch {
      setProjectName(project.name);
      pushToast('error', 'Unable to rename project.');
    }
  };

  const effectiveToken = sessionRef.current?.getProjectToken() || projectToken;
  const pdfUrl =
    compileResult?.pdfBlobHash && activeNodeUrl && effectiveToken
      ? NodeApi.blobUrl(
          activeNodeUrl,
          effectiveToken,
          compileResult.pdfBlobHash,
          'application/pdf',
          undefined,
          project.id
        )
      : null;

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel(`texmesh-pdf-${project.id}`);
    const payload = {
      type: 'pdf-state',
      projectName,
      pdfUrl,
      compileResult,
      pdfDarkMode: prefs.pdfDarkMode,
    };
    ch.postMessage(payload);
    const onMsg = (ev: MessageEvent) => {
      if (ev.data?.type === 'pdf-request-state') ch.postMessage(payload);
    };
    ch.addEventListener('message', onMsg);
    return () => {
      ch.removeEventListener('message', onMsg);
      ch.close();
    };
  }, [project.id, projectName, pdfUrl, compileResult, prefs.pdfDarkMode]);

  const openDetachedPdfTab = () => {
    setOpenMenu(null);
    onUpdatePrefs({ layoutMode: 'detached-pdf' });
    const url = `${window.location.origin}${window.location.pathname}#/pdf/${encodeURIComponent(project.id)}`;
    window.open(url, `texmesh_pdf_${project.id}`, 'noopener');
  };

  const toggleOverallTheme = () => {
    const next = resolvedTheme === 'light' ? 'dark' : 'light';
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

  const closeTab = (fileId: string) => {
    setOpenTabIds((prev) => {
      const next = prev.filter((id) => id !== fileId);
      if (activeFile?.fileId === fileId) {
        const fallbackId = next[next.length - 1];
        setActiveFile(files.find((f) => f.fileId === fallbackId) ?? null);
      }
      return next;
    });
  };

  const unresolvedCommentsCount = comments.filter((c) => !c.resolved).length;
  const texFiles = files.filter((f) => f.kind === 'doc' && f.path.toLowerCase().endsWith('.tex'));
  const imageFiles = files.filter(
    (f) => f.kind === 'blob' && /\.(png|jpe?g|gif|svg|webp|pdf)$/i.test(f.path)
  );
  const openTabEntries = openTabIds
    .map((id) => files.find((f) => f.fileId === id))
    .filter((f): f is ProjectManifestEntry => Boolean(f));

  const paletteActions = useMemo<PaletteAction[]>(() => {
    const cmds: PaletteAction[] = [
      {
        id: 'cmd-compile',
        label: t('pdf.recompile'),
        category: 'Command',
        shortcut: 'Ctrl+Enter',
        icon: 'refresh',
        run: () => void handleCompile(),
      },
      {
        id: 'cmd-compile-full',
        label: t('pdf.recompileFromScratch'),
        category: 'Command',
        icon: 'restart_alt',
        run: () => void handleCompile({ forceFull: true }),
      },
      {
        id: 'cmd-toggle-visual',
        label:
          prefs.editorMode === 'visual' ? t('editor.codeEditor') : t('editor.visualEditor'),
        category: 'Command',
        icon: 'auto_awesome',
        run: () =>
          onUpdatePrefs({ editorMode: prefs.editorMode === 'visual' ? 'code' : 'visual' }),
      },
      {
        id: 'cmd-focus',
        label: t('ide.layoutFocus'),
        category: 'Command',
        shortcut: 'Ctrl+Shift+M',
        icon: 'center_focus_strong',
        run: () =>
          onUpdatePrefs({
            layoutMode: prefs.layoutMode === 'focus' ? 'side-by-side' : 'focus',
          }),
      },
      {
        id: 'cmd-new-file',
        label: t('tree.newFile'),
        category: 'Command',
        icon: 'note_add',
        run: () => setShowNewFileModal(true),
      },
      {
        id: 'cmd-upload-zip',
        label: t('ide.importZip'),
        category: 'Command',
        icon: 'folder_zip',
        run: () => setShowUploadZipModal(true),
      },
      {
        id: 'cmd-export-zip',
        label: t('ide.downloadSourceZip'),
        category: 'Command',
        icon: 'download',
        run: handleDownloadSourceZip,
      },
      {
        id: 'cmd-logs',
        label: t('pdf.viewLogs'),
        category: 'Command',
        icon: 'article',
        run: () => setShowLogs((v) => !v),
      },
      {
        id: 'cmd-search',
        label: t('ide.railSearch'),
        category: 'Command',
        icon: 'search',
        run: () => {
          setRailTab('search');
          setRailOpen(true);
        },
      },
      {
        id: 'cmd-word-count',
        label: t('ide.wordCount'),
        category: 'Command',
        icon: 'functions',
        run: () => setShowWordCount(true),
      },
      {
        id: 'cmd-history',
        label: t('ide.history'),
        category: 'Command',
        icon: 'history',
        run: () => {
          setShowHistory((v) => {
            const next = !v;
            if (next) void loadSnapshots();
            return next;
          });
        },
      },
      {
        id: 'cmd-settings',
        label: t('ide.settings'),
        category: 'Command',
        icon: 'settings',
        run: () => setShowSettings(true),
      },
    ];

    const fileItems: PaletteAction[] = files
      .filter((f) => f.kind !== 'folder')
      .map((f) => ({
        id: `file-${f.fileId}`,
        label: f.path,
        category: 'File',
        icon: f.kind === 'blob' ? 'image' : 'description',
        run: () => selectFile(f),
      }));

    return [...cmds, ...fileItems];
  }, [files, handleCompile, loadSnapshots, onUpdatePrefs, prefs.editorMode, prefs.layoutMode, selectFile, t]);

  const showEditorPane = prefs.layoutMode !== 'pdf-only';
  const showPdfPane = prefs.layoutMode !== 'editor-only' && prefs.layoutMode !== 'detached-pdf';

  return (
    <div className="ide-redesign-main">
      {(openMenu || tabCtxMenu) && (
        <div
          className="ol-dropdown-backdrop"
          onClick={() => {
            setOpenMenu(null);
            setTabCtxMenu(null);
          }}
        />
      )}

      <TopToolbar
        openMenu={openMenu}
        canEdit={canEdit}
        pdfUrl={pdfUrl}
        prefs={prefs}
        resolvedTheme={resolvedTheme}
        projectName={projectName}
        initialProjectName={project.name}
        editingTitle={editingTitle}
        onlinePeers={onlinePeers}
        connState={connState}
        leaderInfo={leaderInfo}
        activeNodeUrl={activeNodeUrl}
        showHistory={showHistory}
        onSetOpenMenu={setOpenMenu}
        onBack={onBack}
        onNewFile={() => setShowNewFileModal(true)}
        onImportZip={() => setShowUploadZipModal(true)}
        onOpenHistory={() => {
          setShowHistory(true);
          void loadSnapshots();
        }}
        onOpenWordCount={() => setShowWordCount(true)}
        onDownloadSourceZip={handleDownloadSourceZip}
        onOpenSettings={() => setShowSettings(true)}
        onUndo={() => editorRef.current?.execUndo()}
        onRedo={() => editorRef.current?.execRedo()}
        onFind={() => editorRef.current?.execFind()}
        onSelectAll={() => editorRef.current?.execSelectAll()}
        onOpenCommandPalette={() => setShowCommandPalette(true)}
        onToggleEditorMode={() =>
          onUpdatePrefs({ editorMode: prefs.editorMode === 'visual' ? 'code' : 'visual' })
        }
        onToggleSymbolPalette={() =>
          onUpdatePrefs({ showSymbolPalette: !prefs.showSymbolPalette })
        }
        onToggleLogs={() => setShowLogs((v) => !v)}
        onToggleTheme={toggleOverallTheme}
        onOpenHotkeys={() => setShowHotkeys(true)}
        onOpenLegal={() => setShowLegal(true)}
        onStartEditTitle={() => setEditingTitle(true)}
        onCancelEditTitle={() => setEditingTitle(false)}
        onProjectNameChange={setProjectName}
        onSaveProjectTitle={() => void saveProjectTitle()}
        onToggleHistory={() => {
          setShowHistory((v) => {
            const next = !v;
            if (next) void loadSnapshots();
            return next;
          });
        }}
        onSelectLayoutMode={(mode: IdeLayoutMode) => {
          onUpdatePrefs({ layoutMode: mode });
          setOpenMenu(null);
        }}
        onOpenDetachedPdfTab={openDetachedPdfTab}
        onOpenShare={() => setShowShare(true)}
      />

      <div className="ide-redesign-body">
        {showHistory ? (
          <HistoryPanel
            snapshots={snapshots}
            currentDocsMap={historyDocsSnapshot}
            canEdit={canEdit}
            loading={!activeNodeUrl}
            onLoadSnapshot={async (snapId) => {
              if (!activeNodeUrl || !effectiveToken) return null;
              try {
                const { snapshot } = await NodeApi.getSnapshot(
                  activeNodeUrl,
                  effectiveToken,
                  project.id,
                  snapId
                );
                return snapshot;
              } catch {
                return null;
              }
            }}
            onCreateSnapshot={async (label) => {
              if (!activeNodeUrl || !effectiveToken) {
                pushToast('warning', 'Connect to a node to save version snapshots.');
                return;
              }
              await NodeApi.createSnapshot(activeNodeUrl, effectiveToken, project.id, label);
              await loadSnapshots();
              pushToast('success', `${t('common.save')}: "${label}"`);
            }}
            onRestoreSnapshot={async (snapId) => {
              if (!activeNodeUrl || !effectiveToken) return;
              await NodeApi.restoreSnapshot(activeNodeUrl, effectiveToken, project.id, snapId);
              await loadSnapshots();
              pushToast('success', t('common.restore'));
            }}
            onRestoreSingleFile={async (snapId, filePath) => {
              if (!activeNodeUrl || !effectiveToken) return;
              await NodeApi.restoreSnapshotFile(
                activeNodeUrl,
                effectiveToken,
                project.id,
                snapId,
                filePath
              );
              await loadSnapshots();
              pushToast('success', `${t('common.restore')}: ${filePath}`);
            }}
            getSnapshotZipUrl={(snapId) =>
              activeNodeUrl && effectiveToken
                ? NodeApi.snapshotZipUrl(activeNodeUrl, effectiveToken, project.id, snapId)
                : null
            }
            onClose={() => setShowHistory(false)}
          />
        ) : (
          <>
            {showRailAndSidebar && (
              <IdeRail
                railTab={railTab}
                railOpen={railOpen}
                unresolvedCommentsCount={unresolvedCommentsCount}
                unreadChat={unreadChat}
                resolvedTheme={resolvedTheme}
                onToggleRailTab={toggleRailTab}
                onToggleTheme={toggleOverallTheme}
                onOpenHotkeys={() => setShowHotkeys(true)}
                onOpenSettings={() => setShowSettings(true)}
              />
            )}

            <div className="flex-grow-1 min-w-0 h-100 d-flex">
              <PanelGroup
                direction="horizontal"
                autoSaveId="texmesh-ide-horizontal"
                className="panel-group-full"
              >
                {showRailAndSidebar && railOpen && (
                  <>
                    <Panel defaultSize={19} minSize={12} maxSize={38} id="rail-panel" order={1}>
                      {railTab === 'file-tree' && (
                        <div className="ide-rail-panel-shell file-tree-outline-panel-group">
                          <PanelGroup
                            direction="vertical"
                            autoSaveId="texmesh-ide-tree-outline"
                            className="h-100"
                          >
                            <Panel
                              ref={fileTreePanelRef}
                              defaultSize={66}
                              minSize={10}
                              collapsible
                              collapsedSize={6}
                              onCollapse={() => setFileTreeCollapsed(true)}
                              onExpand={() => setFileTreeCollapsed(false)}
                            >
                              <FileTree
                                files={files}
                                activeFileId={activeFile?.fileId ?? null}
                                mainFile={mainFile}
                                canEdit={canEdit}
                                collapsed={fileTreeCollapsed}
                                onToggleCollapsed={() => {
                                  if (fileTreeCollapsed) fileTreePanelRef.current?.expand();
                                  else fileTreePanelRef.current?.collapse();
                                }}
                                onSelect={selectFile}
                                onCreateFile={(filePath) => {
                                  try {
                                    const entry = sessionRef.current?.createDocFile(filePath, '');
                                    if (entry) selectFile(entry);
                                  } catch (err) {
                                    pushToast('error', err instanceof Error ? err.message : 'Error');
                                  }
                                }}
                                onCreateFolder={(folderPath) => {
                                  try {
                                    sessionRef.current?.createFolder(folderPath);
                                  } catch (err) {
                                    pushToast('error', err instanceof Error ? err.message : 'Error');
                                  }
                                }}
                                onUploadFile={async (file, folder) => {
                                  await handleUploadSingleFile(file, folder);
                                }}
                                onOpenZipUpload={() => setShowUploadZipModal(true)}
                                onImportZip={handleImportZipInIde}
                                onRename={setRenameFileTarget}
                                onRenameFolder={setRenameFolderTarget}
                                onMoveFile={(entry, targetFolder) => {
                                  const base = entry.path.split('/').pop() ?? entry.path;
                                  const nextPath = targetFolder ? `${targetFolder}/${base}` : base;
                                  try {
                                    sessionRef.current?.renameFile(entry.fileId, nextPath);
                                  } catch (err) {
                                    pushToast('error', err instanceof Error ? err.message : 'Error');
                                  }
                                }}
                                onDownloadFile={handleDownloadSingleFile}
                                onDelete={setDeleteFileTarget}
                                onDeleteFolder={setDeleteFolderTarget}
                                onSetMainFile={(nextMain) => {
                                  setMainFile(nextMain);
                                  sessionRef.current?.setProjectMeta({ mainFile: nextMain });
                                  void EdgeApi.updateProject(edgeUrl, userToken, project.id, {
                                    mainFile: nextMain,
                                  }).catch(() => {});
                                  pushToast('success', `${t('settings.mainDoc')}: "${nextMain}"`);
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

                            <Panel
                              ref={outlinePanelRef}
                              defaultSize={34}
                              minSize={10}
                              collapsible
                              collapsedSize={6}
                              onCollapse={() => setOutlineCollapsed(true)}
                              onExpand={() => setOutlineCollapsed(false)}
                            >
                              <OutlinePanel
                                items={outlineItems}
                                activeFilePath={activeFile?.path ?? null}
                                activeCursorLine={activeCursorLine}
                                collapsed={outlineCollapsed}
                                onToggleCollapsed={() => {
                                  if (outlineCollapsed) outlinePanelRef.current?.expand();
                                  else outlinePanelRef.current?.collapse();
                                }}
                                onJumpToItem={(item) => jumpToFileAndLine(item.filePath, item.line)}
                                onSyncItemToPdf={(item) => {
                                  jumpToFileAndLine(item.filePath, item.line);
                                  setTimeout(() => void handleSynctexForward(), 100);
                                }}
                              />
                            </Panel>
                          </PanelGroup>
                        </div>
                      )}

                      {railTab === 'search' && (
                        <ProjectSearchPanel
                          loadAllDocsMap={loadAllDocsMap}
                          initialQuery={searchSeedQuery}
                          onJumpToMatch={(filePath, line) => jumpToFileAndLine(filePath, line)}
                        />
                      )}

                      {railTab === 'review' && (
                        <CommentsPanel
                          threads={comments}
                          activeDocId={activeFile?.docId ?? null}
                          activeFilePath={activeFile?.path ?? null}
                          activeYText={activeYText}
                          activeThreadId={activeCommentThreadId}
                          currentUser={{ id: user.id, alias: user.alias }}
                          canEdit={canEdit}
                          getSelection={() =>
                            editorRef.current?.getSelectionRange() ?? { from: 0, to: 0, text: '' }
                          }
                          onSelectThread={setActiveCommentThreadId}
                          onAddThread={(thread) => sessionRef.current?.upsertCommentThread(thread)}
                          onReplyThread={(threadId, body) =>
                            sessionRef.current?.addCommentReply(threadId, body)
                          }
                          onEditMessage={(threadId, msgId, newBody) =>
                            sessionRef.current?.editCommentMessage(threadId, msgId, newBody)
                          }
                          onDeleteThread={(threadId) =>
                            sessionRef.current?.deleteCommentThread(threadId)
                          }
                          onToggleResolve={(threadId) =>
                            sessionRef.current?.toggleCommentResolved(threadId)
                          }
                          onJumpToThread={handleJumpToReviewThread}
                        />
                      )}

                      {railTab === 'chat' && (
                        <ChatPanel
                          messages={chatMessages}
                          currentUserId={user.id}
                          onSendMessage={(body) => sessionRef.current?.sendChatMessage(body, canEdit)}
                        />
                      )}
                    </Panel>
                    <PanelResizeHandle className="rail-resize-handle" />
                  </>
                )}

                {showEditorPane && (
                  <Panel
                    ref={editorPanelRef}
                    defaultSize={!showPdfPane ? 81 : 43}
                    minSize={20}
                    id="editor-panel"
                    order={2}
                  >
                    <div className="ide-redesign-editor-container">
                      {prefs.showEditorTabs && (
                        <EditorTabs
                          openTabEntries={openTabEntries}
                          activeFileId={activeFile?.fileId ?? null}
                          tabCtxMenu={tabCtxMenu}
                          onSelectFile={selectFile}
                          onCloseTab={closeTab}
                          onCloseOthers={(keepId) => {
                            setOpenTabIds([keepId]);
                            const entry = files.find((f) => f.fileId === keepId);
                            if (entry) setActiveFile(entry);
                          }}
                          onSetTabCtxMenu={setTabCtxMenu}
                        />
                      )}

                      {activeFile?.kind === 'blob' &&
                      activeFile.blobHash &&
                      activeNodeUrl &&
                      effectiveToken ? (
                        <FileView
                          file={activeFile}
                          projectId={project.id}
                          nodeUrl={activeNodeUrl}
                          token={effectiveToken}
                        />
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
                          getBibEntries={getAllBibEntries}
                          getProjectFiles={getProjectFilePaths}
                          imageFiles={imageFiles}
                          getBlobPreviewUrl={(entry) =>
                            entry.blobHash && activeNodeUrl && effectiveToken
                              ? NodeApi.blobUrl(
                                  activeNodeUrl,
                                  effectiveToken,
                                  entry.blobHash,
                                  entry.mimeType,
                                  undefined,
                                  project.id
                                )
                              : null
                          }
                          onUploadImage={(file) => handleUploadSingleFile(file, 'assets')}
                          commentThreads={comments}
                          activeCommentThreadId={activeCommentThreadId}
                          onCompileShortcut={() => void handleCompile()}
                          onContentChange={setActiveSourceText}
                          onCursorLineChange={setActiveCursorLine}
                          onAddComment={() => {
                            setRailTab('review');
                            setRailOpen(true);
                          }}
                          onJumpToPdf={() => void handleSynctexForward()}
                          onOpenProjectFile={(targetPath) => {
                            const found = files.find(
                              (f) => f.path === targetPath || f.path.endsWith('/' + targetPath)
                            );
                            if (found) selectFile(found);
                            else pushToast('warning', `File "${targetPath}" not found.`);
                          }}
                          onOpenProjectSearch={(q) => {
                            setSearchSeedQuery(q);
                            setRailTab('search');
                            setRailOpen(true);
                          }}
                          onChangeEditorMode={(editorMode) => onUpdatePrefs({ editorMode })}
                          onToggleSymbolPalette={() =>
                            onUpdatePrefs({ showSymbolPalette: !prefs.showSymbolPalette })
                          }
                        />
                      ) : (
                        <div className="h-100 d-flex flex-column align-items-center justify-content-center text-muted small gap-2 p-4">
                          <p className="mb-1">
                            Select a file from the tree, create a new file, or import a ZIP.
                          </p>
                          {canEdit && (
                            <div className="d-flex gap-2">
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() => setShowNewFileModal(true)}
                              >
                                {t('tree.newFile')}
                              </button>
                              <button
                                type="button"
                                className="btn btn-outline-secondary btn-sm"
                                onClick={() => setShowUploadZipModal(true)}
                              >
                                {t('ide.importZip')}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </Panel>
                )}

                {showEditorPane && showPdfPane && (
                  <PanelResizeHandle
                    id="editor-pdf-resizer"
                    onDoubleClick={() => {
                      editorPanelRef.current?.resize(50);
                      pdfPanelRef.current?.resize(50);
                    }}
                  >
                    <div className="ide-synctex-stack">
                      <button
                        type="button"
                        className="ide-synctex-btn"
                        disabled={!pdfUrl}
                        title={t('ide.synctexToPdf')}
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
                        title={t('ide.synctexToCode')}
                        onClick={(e) => {
                          e.stopPropagation();
                          const loc = pdfViewerRef.current?.getVisiblePdfLocation();
                          if (loc) void handleSynctexInverse(loc.page, loc.x, loc.y);
                        }}
                      >
                        <MaterialIcon type="arrow_left_alt" />
                      </button>
                    </div>
                  </PanelResizeHandle>
                )}

                {showPdfPane && (
                  <Panel
                    ref={pdfPanelRef}
                    defaultSize={!showEditorPane ? 81 : 38}
                    minSize={20}
                    id="pdf-panel"
                    order={3}
                    className="ide-redesign-pdf-container"
                  >
                    <PdfViewer
                      ref={pdfViewerRef}
                      pdfUrl={pdfUrl}
                      compiling={compiling}
                      canEdit={canEdit}
                      autoCompile={prefs.autoCompile}
                      compileDraft={prefs.compileDraft}
                      stopOnFirstError={prefs.stopOnFirstError}
                      hasUncompiledChanges={hasUncompiledChanges}
                      pdfDarkMode={prefs.pdfDarkMode}
                      showLogs={showLogs}
                      compileResult={compileResult}
                      highlightBoxes={synctexBoxes}
                      onCompile={(opts) => void handleCompile(opts)}
                      onStopCompile={() => void handleStopCompile()}
                      onClearCache={handleClearCache}
                      onInsertPackage={(pkg) => {
                        editorRef.current?.insertPreamblePackage(pkg);
                        pushToast('success', `\\usepackage{${pkg}}`);
                      }}
                      getOutputFileUrl={(hash, mime, filename) =>
                        activeNodeUrl && effectiveToken
                          ? NodeApi.blobUrl(
                              activeNodeUrl,
                              effectiveToken,
                              hash,
                              mime,
                              filename,
                              project.id
                            )
                          : null
                      }
                      onToggleAutoCompile={(autoCompile) => onUpdatePrefs({ autoCompile })}
                      onToggleCompileDraft={(compileDraft) => onUpdatePrefs({ compileDraft })}
                      onToggleStopOnFirstError={(stopOnFirstError) =>
                        onUpdatePrefs({ stopOnFirstError })
                      }
                      onTogglePdfDarkMode={() => onUpdatePrefs({ pdfDarkMode: !prefs.pdfDarkMode })}
                      onToggleLogs={() => setShowLogs((v) => !v)}
                      onJumpToLocation={jumpToFileAndLine}
                      onInverseSynctex={(page, x, y) => void handleSynctexInverse(page, x, y)}
                    />
                  </Panel>
                )}
              </PanelGroup>
            </div>
          </>
        )}
      </div>

      {showNewFileModal && (
        <InputModal
          title={t('tree.newFile')}
          label="Path"
          initialValue="sections/intro.tex"
          placeholder="sections/intro.tex"
          confirmLabel={t('common.create')}
          cancelLabel={t('common.cancel')}
          onCancel={() => setShowNewFileModal(false)}
          onSubmit={(filePath) => {
            try {
              const entry = sessionRef.current?.createDocFile(filePath, '');
              if (entry) selectFile(entry);
              setShowNewFileModal(false);
            } catch (err) {
              pushToast('error', err instanceof Error ? err.message : 'Error');
            }
          }}
        />
      )}

      {renameFileTarget && (
        <InputModal
          title={t('common.rename')}
          label="New path"
          initialValue={renameFileTarget.path}
          confirmLabel={t('common.save')}
          cancelLabel={t('common.cancel')}
          onCancel={() => setRenameFileTarget(null)}
          onSubmit={(nextPath) => {
            try {
              sessionRef.current?.renameFile(renameFileTarget.fileId, nextPath);
              setRenameFileTarget(null);
              pushToast('success', `${t('common.rename')}: "${nextPath}"`);
            } catch (err) {
              pushToast('error', err instanceof Error ? err.message : 'Error');
            }
          }}
        />
      )}

      {renameFolderTarget && (
        <InputModal
          title={t('common.rename')}
          label="Folder path"
          initialValue={renameFolderTarget}
          confirmLabel={t('common.save')}
          cancelLabel={t('common.cancel')}
          onCancel={() => setRenameFolderTarget(null)}
          onSubmit={(nextPath) => {
            sessionRef.current?.renameFolder(renameFolderTarget, nextPath);
            setRenameFolderTarget(null);
            pushToast('success', `${t('common.rename')}: "${nextPath}"`);
          }}
        />
      )}

      {deleteFileTarget && (
        <ConfirmModal
          title={t('common.delete')}
          body={`Delete "${deleteFileTarget.path}"?`}
          confirmLabel={t('common.delete')}
          cancelLabel={t('common.cancel')}
          danger
          onCancel={() => setDeleteFileTarget(null)}
          onConfirm={() => {
            const target = deleteFileTarget;
            sessionRef.current?.deleteFile(target.fileId);
            closeTab(target.fileId);
            setDeleteFileTarget(null);
          }}
        />
      )}

      {deleteFolderTarget && (
        <ConfirmModal
          title={t('common.delete')}
          body={`Delete folder "${deleteFolderTarget}" and all files inside it?`}
          confirmLabel={t('common.delete')}
          cancelLabel={t('common.cancel')}
          danger
          onCancel={() => setDeleteFolderTarget(null)}
          onConfirm={() => {
            sessionRef.current?.deleteFolder(deleteFolderTarget);
            setDeleteFolderTarget(null);
          }}
        />
      )}

      {showUploadZipModal && (
        <UploadZipModal
          title={t('ide.importZip')}
          onUpload={handleImportZipInIde}
          onClose={() => setShowUploadZipModal(false)}
        />
      )}

      {showCommandPalette && (
        <CommandPaletteModal
          actions={paletteActions}
          onJumpToLine={(line) => editorRef.current?.jumpToLine(line)}
          onClose={() => setShowCommandPalette(false)}
        />
      )}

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
            sessionRef.current?.setProjectMeta({ compiler: next });
            void EdgeApi.updateProject(edgeUrl, userToken, project.id, { compiler: next }).catch(
              () => {}
            );
          }}
          onChangeMainFile={(nextMain) => {
            setMainFile(nextMain);
            sessionRef.current?.setProjectMeta({ mainFile: nextMain });
            void EdgeApi.updateProject(edgeUrl, userToken, project.id, {
              mainFile: nextMain,
            }).catch(() => {});
          }}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showHotkeys && <HotkeysModal onClose={() => setShowHotkeys(false)} />}
      {showLegal && <AboutLegalModal onClose={() => setShowLegal(false)} />}

      {showWordCount && (
        <WordCountModal
          mainFile={mainFile}
          loadAllDocsMap={loadAllDocsMap}
          fallbackDocsMap={
            sessionRef.current?.getOpenDocsTextMap() ?? { [mainFile]: activeSourceText }
          }
          onClose={() => setShowWordCount(false)}
        />
      )}

      <FloatingToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((cur) => cur.filter((item) => item.id !== id))}
      />
    </div>
  );
};
