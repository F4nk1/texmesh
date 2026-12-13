import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type * as Y from 'yjs';
import {
  ArrowLeft,
  Play,
  Download,
  Share2,
  MessageSquare,
  History,
  Crosshair,
  Wifi,
  WifiOff,
  Loader2,
  Users,
} from 'lucide-react';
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
import { FileTree } from '../sidebar/FileTree.js';
import { OutlinePanel } from '../sidebar/OutlinePanel.js';
import { LatexEditor, type LatexEditorHandle } from '../editor/LatexEditor.js';
import { PdfViewer } from '../pdf/PdfViewer.js';
import { LogsPanel } from '../panels/LogsPanel.js';
import { CommentsPanel } from '../panels/CommentsPanel.js';
import { HistoryPanel } from '../panels/HistoryPanel.js';
import { ShareModal } from '../panels/ShareModal.js';

export interface IdeWorkspaceProps {
  edgeUrl: string;
  userToken: string;
  user: UserProfile;
  project: ProjectSummary;
  fixedNodeUrl: string | null;
  onBack: () => void;
}

const PEER_COLORS = ['#38bdf8', '#34d399', '#f472b6', '#fbbf24', '#a78bfa', '#fb923c'];

export const IdeWorkspace: React.FC<IdeWorkspaceProps> = ({
  edgeUrl,
  userToken,
  user,
  project,
  fixedNodeUrl,
  onBack,
}) => {
  const [projectToken, setProjectToken] = useState<string>('');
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
  const [synctexBox, setSynctexBox] = useState<SynctexForwardBox | null>(null);
  const [onlinePeers, setOnlinePeers] = useState<Array<{ name: string; color: string }>>([]);

  const [rightDrawer, setRightDrawer] = useState<'none' | 'comments' | 'history'>('none');
  const [comments, setComments] = useState<CommentThread[]>([]);
  const [snapshots, setSnapshots] = useState<SnapshotMeta[]>([]);
  const [showShare, setShowShare] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const sessionRef = useRef<ProjectSession | null>(null);
  const editorRef = useRef<LatexEditorHandle>(null);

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
        // Fallback offline con userToken cacheado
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
        // Precargar archivos .bib para que autocompletado \cite{} funcione inmediatamente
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
          if (u?.name) list.push({ name: u.name, color: u.color ?? '#38bdf8' });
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
      session?.destroy();
      sessionRef.current = null;
    };
  }, [project.id, edgeUrl, userToken, fixedNodeUrl]);

  // Abrir Y.Doc perezosamente al cambiar de archivo activo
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

  const handleCompile = useCallback(async () => {
    if (!canEdit || !activeNodeUrl || !projectToken) {
      showToastMsg('No hay nodo conectado para compilar');
      return;
    }
    setCompiling(true);
    try {
      const res = await NodeApi.compile(activeNodeUrl, projectToken, project.id, {
        mainFile,
        compiler,
      });
      setCompileResult(res);
    } catch (err) {
      showToastMsg(err instanceof Error ? err.message : 'Error al compilar');
    } finally {
      setCompiling(false);
    }
  }, [canEdit, activeNodeUrl, projectToken, project.id, mainFile, compiler]);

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
        showToastMsg('Sin correspondencia SyncTeX para esta línea');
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

  const pdfUrl =
    compileResult?.pdfBlobHash && activeNodeUrl && projectToken
      ? NodeApi.blobUrl(activeNodeUrl, projectToken, compileResult.pdfBlobHash, 'application/pdf')
      : null;

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-950 text-slate-100 overflow-hidden">
      {/* Barra superior del IDE */}
      <header className="h-12 px-3 border-b border-slate-800 bg-slate-900 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300 cursor-pointer"
            title="Volver a proyectos"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <span className="font-semibold text-sm text-white truncate">{project.name}</span>
          <span
            className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border shrink-0 ${
              connState === 'connected'
                ? 'bg-emerald-950/70 border-emerald-700/60 text-emerald-300'
                : connState === 'offline'
                  ? 'bg-amber-950/70 border-amber-700/60 text-amber-300'
                  : 'bg-sky-950/70 border-sky-700/60 text-sky-300'
            }`}
          >
            {connState === 'connected' ? (
              <Wifi className="w-3 h-3" />
            ) : connState === 'offline' ? (
              <WifiOff className="w-3 h-3" />
            ) : (
              <Loader2 className="w-3 h-3 animate-spin" />
            )}
            {connState === 'connected'
              ? fixedNodeUrl
                ? 'Local'
                : leaderInfo?.leaderNodeId ?? 'Online'
              : connState === 'offline'
                ? 'Offline (IndexedDB)'
                : 'Reconectando...'}
          </span>
        </div>

        {/* Controles de compilación y SyncTeX */}
        <div className="flex items-center gap-2">
          <select
            value={compiler}
            disabled={!canEdit}
            onChange={(e) => {
              const next = e.target.value as LatexCompiler;
              setCompiler(next);
              void EdgeApi.updateProject(edgeUrl, userToken, project.id, { compiler: next }).catch(() => {});
            }}
            className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-200"
          >
            <option value="pdflatex">pdfLaTeX</option>
            <option value="xelatex">XeLaTeX</option>
            <option value="lualatex">LuaLaTeX</option>
          </select>

          <button
            type="button"
            disabled={!canEdit || compiling}
            onClick={() => void handleCompile()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
          >
            {compiling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            Compilar
          </button>

          <button
            type="button"
            disabled={!pdfUrl}
            onClick={() => void handleSynctexForward()}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 cursor-pointer"
            title="SyncTeX: saltar de la línea actual al PDF"
          >
            <Crosshair className="w-4 h-4" />
          </button>
        </div>

        {/* Colaboradores y herramientas derechas */}
        <div className="flex items-center gap-1.5">
          <div className="hidden md:flex items-center gap-1 mr-1 text-xs text-slate-400">
            <Users className="w-3.5 h-3.5 text-sky-400" />
            <span>{onlinePeers.length}</span>
          </div>

          <button
            type="button"
            onClick={() => setRightDrawer((d) => (d === 'comments' ? 'none' : 'comments'))}
            className={`p-1.5 rounded-lg cursor-pointer ${
              rightDrawer === 'comments' ? 'bg-sky-600 text-white' : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
            }`}
            title="Comentarios"
          >
            <MessageSquare className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              const next = rightDrawer === 'history' ? 'none' : 'history';
              setRightDrawer(next);
              if (next === 'history') void loadSnapshots();
            }}
            className={`p-1.5 rounded-lg cursor-pointer ${
              rightDrawer === 'history' ? 'bg-indigo-600 text-white' : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
            }`}
            title="Historial de versiones"
          >
            <History className="w-4 h-4" />
          </button>

          {activeNodeUrl && projectToken && (
            <a
              href={NodeApi.exportZipUrl(activeNodeUrl, projectToken, project.id)}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
              title="Exportar proyecto (.zip)"
            >
              <Download className="w-4 h-4" />
            </a>
          )}

          <button
            type="button"
            onClick={() => setShowShare(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" /> Compartir
          </button>
        </div>
      </header>

      {toast && (
        <div className="bg-sky-950/90 border-b border-sky-800 px-4 py-1.5 text-xs text-sky-200 text-center">
          {toast}
        </div>
      )}

      {/* Cuerpo 3 paneles estilo Overleaf */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Panel Izquierdo: Árbol de archivos + Outline */}
        <aside className="w-60 shrink-0 border-r border-slate-800 bg-slate-900/60 flex flex-col min-h-0">
          <div className="flex-1 min-h-0">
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
                  showToastMsg('Conecta con un nodo para subir archivos binarios');
                  return;
                }
                const bytes = new Uint8Array(await file.arrayBuffer());
                const { hash, size } = await NodeApi.uploadBlob(activeNodeUrl, projectToken, bytes);
                const entry = sessionRef.current.addBlobFile(
                  `assets/${file.name}`,
                  hash,
                  size,
                  file.type || 'application/octet-stream'
                );
                setActiveFile(entry);
              }}
              onRename={(entry) => {
                const next = window.prompt('Nueva ruta:', entry.path);
                if (next && next.trim()) {
                  sessionRef.current?.renameFile(entry.fileId, next.trim());
                }
              }}
              onDelete={(entry) => {
                if (window.confirm(`¿Eliminar "${entry.path}"?`)) {
                  sessionRef.current?.deleteFile(entry.fileId);
                }
              }}
              onSetMainFile={(nextMain) => {
                setMainFile(nextMain);
                void EdgeApi.updateProject(edgeUrl, userToken, project.id, { mainFile: nextMain }).catch(() => {});
              }}
            />
          </div>
          <OutlinePanel
            items={outlineItems}
            onJumpToLine={(line) => editorRef.current?.jumpToLine(line)}
          />
        </aside>

        {/* Panel Central: Editor CodeMirror 6 + Logs */}
        <section className="flex-1 flex flex-col min-w-0 min-h-0">
          <div className="flex-1 min-h-0 relative">
            {activeFile?.kind === 'blob' && activeFile.blobHash && activeNodeUrl && projectToken ? (
              <div className="h-full flex flex-col items-center justify-center p-6 bg-slate-950 gap-3">
                <p className="text-xs font-mono text-slate-400">{activeFile.path}</p>
                {/\.(png|jpe?g|gif|svg|webp)$/i.test(activeFile.path) ? (
                  <img
                    src={NodeApi.blobUrl(activeNodeUrl, projectToken, activeFile.blobHash, activeFile.mimeType)}
                    alt={activeFile.path}
                    className="max-h-[70vh] max-w-full rounded-lg border border-slate-800 shadow-lg"
                  />
                ) : (
                  <a
                    href={NodeApi.blobUrl(activeNodeUrl, projectToken, activeFile.blobHash, activeFile.mimeType)}
                    download={activeFile.path.split('/').pop()}
                    className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-sky-300"
                  >
                    Descargar binario ({activeFile.size ?? 0} bytes)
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
                getLabels={getAllLabels}
                getBibKeys={getAllBibKeys}
                onCompileShortcut={() => void handleCompile()}
                onContentChange={setActiveSourceText}
              />
            ) : (
              <div className="h-full flex items-center justify-center text-sm text-slate-500">
                Selecciona o crea un archivo en el panel izquierdo.
              </div>
            )}
          </div>

          <div className="h-44 shrink-0">
            <LogsPanel result={compileResult} onJumpToLocation={jumpToFileAndLine} />
          </div>
        </section>

        {/* Panel Derecho: Visor PDF + SyncTeX */}
        <section className="w-[42%] min-w-[320px] max-w-[680px] shrink-0 min-h-0">
          <PdfViewer
            pdfUrl={pdfUrl}
            compiling={compiling}
            highlightBox={synctexBox}
            onInverseSynctex={(page, x, y) => void handleSynctexInverse(page, x, y)}
          />
        </section>

        {/* Drawer lateral opcional: Comentarios o Historial */}
        {rightDrawer === 'comments' && (
          <aside className="w-72 shrink-0 min-h-0">
            <CommentsPanel
              threads={comments}
              activeDocId={activeFile?.docId ?? null}
              activeYText={activeYText}
              currentUser={{ id: user.id, alias: user.alias }}
              canEdit={canEdit}
              getSelection={() => editorRef.current?.getSelectionRange() ?? { from: 0, to: 0, text: '' }}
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
          </aside>
        )}

        {rightDrawer === 'history' && (
          <aside className="w-72 shrink-0 min-h-0">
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
                showToastMsg('Snapshot restaurado en tiempo real');
              }}
            />
          </aside>
        )}
      </div>

      {showShare && (
        <ShareModal
          edgeUrl={edgeUrl}
          token={userToken}
          projectId={project.id}
          projectName={project.name}
          myRole={project.role}
          onClose={() => setShowShare(false)}
        />
      )}
    </div>
  );
};
