import React, { useEffect, useState } from 'react';
import type { ProjectSummary, UserProfile } from '@texmesh/protocol';
import {
  detectServingNode,
  loadStoredSession,
  saveStoredSession,
  type StoredSession,
} from './net/api.js';
import {
  applyDocumentTheme,
  loadPreferences,
  savePreferences,
  type OverleafPreferences,
} from './overleaf/preferences.js';
import { AuthScreen } from './features/auth/AuthScreen.js';
import { Dashboard } from './features/dashboard/Dashboard.js';
import { IdeWorkspace } from './features/ide/IdeWorkspace.js';

export function App() {
  const [session, setSession] = useState<StoredSession>(() => loadStoredSession());
  const [prefs, setPrefs] = useState<OverleafPreferences>(() => loadPreferences());
  const [fixedNodeUrl, setFixedNodeUrl] = useState<string | null>(null);
  const [localNodeBanner, setLocalNodeBanner] = useState<string | null>(null);
  const [activeProject, setActiveProject] = useState<ProjectSummary | null>(null);

  useEffect(() => {
    applyDocumentTheme(prefs.overallTheme);
  }, [prefs.overallTheme]);

  const handleUpdatePrefs = (patch: Partial<OverleafPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      savePreferences(next);
      return next;
    });
  };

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

  const handleAuthenticated = (edgeUrl: string, token: string, user: UserProfile) => {
    const next: StoredSession = { edgeUrl, token, user };
    saveStoredSession(next);
    setSession(next);
  };

  const handleLogout = () => {
    const next: StoredSession = { edgeUrl: session.edgeUrl, token: '', user: null };
    saveStoredSession(next);
    setSession(next);
    setActiveProject(null);
  };

  if (!session.token || !session.user) {
    return (
      <AuthScreen
        initialEdgeUrl={session.edgeUrl}
        localNodeBanner={localNodeBanner}
        overallTheme={prefs.overallTheme}
        onToggleTheme={() =>
          handleUpdatePrefs({
            overallTheme: prefs.overallTheme === 'light' ? 'dark' : 'light',
          })
        }
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  if (activeProject) {
    return (
      <IdeWorkspace
        edgeUrl={session.edgeUrl}
        userToken={session.token}
        user={session.user}
        project={activeProject}
        fixedNodeUrl={fixedNodeUrl}
        prefs={prefs}
        onUpdatePrefs={handleUpdatePrefs}
        onBack={() => setActiveProject(null)}
      />
    );
  }

  return (
    <Dashboard
      edgeUrl={session.edgeUrl}
      token={session.token}
      user={session.user}
      fixedNodeUrl={fixedNodeUrl}
      prefs={prefs}
      onUpdatePrefs={handleUpdatePrefs}
      onOpenProject={setActiveProject}
      onLogout={handleLogout}
    />
  );
}
