import React, { useCallback, useEffect, useState } from 'react';
import type { CompileResult, ProjectSummary, UserProfile } from '@texmesh/protocol';
import {
  EdgeApi,
  detectServingNode,
  loadCachedProjects,
  loadStoredSession,
  saveStoredSession,
  type StoredSession,
} from './texmesh/api/index.js';
import {
  applyDocumentTheme,
  loadPreferences,
  resolveOverallTheme,
  savePreferences,
  type OverleafPreferences,
} from './overleaf/preferences.js';
import { I18nProvider } from './texmesh/i18n/I18nContext.js';
import { AuthScreen } from './features/auth/AuthScreen.js';
import { Dashboard } from './features/project-list/Dashboard.js';
import { IdeWorkspace } from './features/ide-react/IdeWorkspace.js';
import { PdfViewer } from './features/pdf-preview/PdfViewer.js';

type ParsedRoute =
  | { kind: 'dashboard' }
  | { kind: 'project'; projectId: string }
  | { kind: 'join'; code: string }
  | { kind: 'detached-pdf'; projectId: string };

function parseHashRoute(): ParsedRoute {
  if (typeof window === 'undefined') return { kind: 'dashboard' };
  const hash = window.location.hash.replace(/^#\/?/, '');
  const projMatch = hash.match(/^project\/([^/?#]+)/);
  if (projMatch?.[1]) return { kind: 'project', projectId: decodeURIComponent(projMatch[1]) };
  const joinMatch = hash.match(/^join\/([^/?#]+)/);
  if (joinMatch?.[1]) return { kind: 'join', code: decodeURIComponent(joinMatch[1]) };
  const pdfMatch = hash.match(/^pdf\/([^/?#]+)/);
  if (pdfMatch?.[1]) return { kind: 'detached-pdf', projectId: decodeURIComponent(pdfMatch[1]) };
  return { kind: 'dashboard' };
}

/**
 * Dedicated Detached PDF Tab (`#/pdf/:projectId`) receiving live compiled PDFs
 * from the main IDE tab via BroadcastChannel (Overleaf "Open PDF in separate tab").
 */
const DetachedPdfView: React.FC<{ projectId: string }> = ({ projectId }) => {
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [projectName, setProjectName] = useState(projectId);
  const [compileResult, setCompileResult] = useState<CompileResult | null>(null);
  const [pdfDarkMode, setPdfDarkMode] = useState(false);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel(`texmesh-pdf-${projectId}`);
    const onMsg = (ev: MessageEvent) => {
      if (ev.data?.type === 'pdf-state') {
        setProjectName(ev.data.projectName || projectId);
        setPdfUrl(ev.data.pdfUrl ?? null);
        setCompileResult(ev.data.compileResult ?? null);
        setPdfDarkMode(Boolean(ev.data.pdfDarkMode));
      }
    };
    ch.addEventListener('message', onMsg);
    ch.postMessage({ type: 'pdf-request-state' });
    return () => {
      ch.removeEventListener('message', onMsg);
      ch.close();
    };
  }, [projectId]);

  useEffect(() => {
    document.title = `${projectName} — PDF Preview (TeXMesh)`;
  }, [projectName]);

  return (
    <div className="vh-100 vw-100 d-flex flex-column">
      <PdfViewer
        pdfUrl={pdfUrl}
        compiling={false}
        canEdit={false}
        autoCompile={false}
        pdfDarkMode={pdfDarkMode}
        showLogs={false}
        compileResult={compileResult}
        highlightBoxes={[]}
        detachedMode
        onCompile={() => {}}
        onToggleAutoCompile={() => {}}
        onTogglePdfDarkMode={() => setPdfDarkMode((v) => !v)}
        onToggleLogs={() => {}}
        onJumpToLocation={() => {}}
        onInverseSynctex={() => {}}
      />
    </div>
  );
};

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="vh-100 vw-100 d-flex align-items-center justify-content-center p-4 bg-light">
          <div className="card shadow-sm" style={{ maxWidth: '540px', width: '100%' }}>
            <div className="card-body d-flex flex-column gap-3">
              <h2 className="h5 mb-0 text-danger">Unexpected UI Error</h2>
              <p className="small text-muted mb-0">
                TeXMesh caught an unexpected error while rendering this view. Your project files are
                safely persisted locally.
              </p>
              <pre
                className="p-2 rounded small bg-dark text-light mb-0"
                style={{ maxHeight: '180px', overflow: 'auto', whiteSpace: 'pre-wrap' }}
              >
                {this.state.error.message}
              </pre>
              <div className="d-flex gap-2">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => window.location.reload()}
                >
                  Reload
                </button>
                <button
                  type="button"
                  className="btn btn-outline-secondary btn-sm"
                  onClick={() => {
                    window.location.hash = '';
                    this.setState({ error: null });
                  }}
                >
                  Back to Projects
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App() {
  const [session, setSession] = useState<StoredSession>(() => loadStoredSession());
  const [prefs, setPrefs] = useState<OverleafPreferences>(() => loadPreferences());
  const [fixedNodeUrl, setFixedNodeUrl] = useState<string | null>(null);
  const [localNodeBanner, setLocalNodeBanner] = useState<string | null>(null);
  const [route, setRoute] = useState<ParsedRoute>(() => parseHashRoute());
  const [activeProject, setActiveProject] = useState<ProjectSummary | null>(null);
  const [pendingJoinCode, setPendingJoinCode] = useState<string | null>(() => {
    const initial = parseHashRoute();
    return initial.kind === 'join' ? initial.code : null;
  });

  // Apply theme & react to OS color-scheme changes when `overallTheme === 'system'`
  useEffect(() => {
    applyDocumentTheme(prefs.overallTheme);
    if (prefs.overallTheme !== 'system' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyDocumentTheme('system');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [prefs.overallTheme]);

  // Listen to browser hash navigation (`Back`/`Forward`/direct links — FUN-13)
  useEffect(() => {
    const onHashChange = () => {
      const next = parseHashRoute();
      setRoute(next);
      if (next.kind === 'dashboard') {
        setActiveProject(null);
      } else if (next.kind === 'join') {
        setPendingJoinCode(next.code);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const handleUpdatePrefs = useCallback((patch: Partial<OverleafPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      savePreferences(next);
      return next;
    });
  }, []);

  useEffect(() => {
    void detectServingNode().then((detected) => {
      if (!detected) return;
      setFixedNodeUrl(detected.url);
      setLocalNodeBanner(
        `Local node detected (${detected.health.nodeId} · ${detected.health.role}${
          detected.health.hasTexlive ? ' · TeX Live ready' : ''
        })`
      );
      if (detected.health.edgeUrl && !session.token) {
        setSession((prev) => ({ ...prev, edgeUrl: detected.health.edgeUrl! }));
      }
    });
  }, []);

  const openProjectWithRoute = useCallback((proj: ProjectSummary) => {
    setActiveProject(proj);
    const targetHash = `#/project/${encodeURIComponent(proj.id)}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
  }, []);

  const goBackToDashboard = useCallback(() => {
    setActiveProject(null);
    if (window.location.hash) {
      window.location.hash = '';
    }
  }, []);

  // Auto-accept `#/join/:code` invite link once authenticated
  useEffect(() => {
    if (!pendingJoinCode || !session.token || !session.user) return;
    const code = pendingJoinCode;
    setPendingJoinCode(null);
    void EdgeApi.acceptProjectInvite(session.edgeUrl, session.token, code)
      .then(({ project }) => {
        openProjectWithRoute(project);
      })
      .catch(() => {
        window.location.hash = '';
      });
  }, [pendingJoinCode, session.edgeUrl, session.token, session.user, openProjectWithRoute]);

  // Restore project on F5 reload when URL is `#/project/:projectId` (FUN-13)
  useEffect(() => {
    if (route.kind !== 'project' || !session.token || !session.user) return;
    if (activeProject && activeProject.id === route.projectId) return;

    const cached = loadCachedProjects(session.user.id).find((p) => p.id === route.projectId);
    if (cached) {
      setActiveProject(cached);
    }
    void EdgeApi.listProjects(session.edgeUrl, session.token)
      .then(({ projects }) => {
        const found = projects.find((p) => p.id === route.projectId);
        if (found) setActiveProject(found);
        else if (!cached) goBackToDashboard();
      })
      .catch(() => {});
  }, [route, session.edgeUrl, session.token, session.user, activeProject, goBackToDashboard]);

  const handleAuthenticated = (edgeUrl: string, token: string, user: UserProfile) => {
    const next: StoredSession = { edgeUrl, token, user };
    saveStoredSession(next);
    setSession(next);
  };

  const handleLogout = () => {
    const next: StoredSession = { edgeUrl: session.edgeUrl, token: '', user: null };
    saveStoredSession(next);
    setSession(next);
    goBackToDashboard();
  };

  return (
    <AppErrorBoundary>
      <I18nProvider
        initialLocale={prefs.locale}
        onLocaleChange={(locale) => handleUpdatePrefs({ locale })}
      >
        {route.kind === 'detached-pdf' ? (
          <DetachedPdfView projectId={route.projectId} />
        ) : !session.token || !session.user ? (
          <AuthScreen
            initialEdgeUrl={session.edgeUrl}
            localNodeBanner={localNodeBanner}
            pendingJoinCode={pendingJoinCode}
            overallTheme={resolveOverallTheme(prefs.overallTheme)}
            onToggleTheme={() => {
              const cur = resolveOverallTheme(prefs.overallTheme);
              handleUpdatePrefs({ overallTheme: cur === 'light' ? 'dark' : 'light' });
            }}
            onAuthenticated={handleAuthenticated}
          />
        ) : activeProject ? (
          <IdeWorkspace
            edgeUrl={session.edgeUrl}
            userToken={session.token}
            user={session.user}
            project={activeProject}
            fixedNodeUrl={fixedNodeUrl}
            prefs={prefs}
            onUpdatePrefs={handleUpdatePrefs}
            onBack={goBackToDashboard}
          />
        ) : (
          <Dashboard
            edgeUrl={session.edgeUrl}
            token={session.token}
            user={session.user}
            fixedNodeUrl={fixedNodeUrl}
            prefs={prefs}
            onUpdatePrefs={handleUpdatePrefs}
            onOpenProject={openProjectWithRoute}
            onLogout={handleLogout}
          />
        )}
      </I18nProvider>
    </AppErrorBoundary>
  );
}
