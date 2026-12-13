import React, { useEffect, useState } from 'react';
import type { ProjectSummary, UserProfile } from '@texmesh/protocol';
import {
  detectServingNode,
  loadStoredSession,
  saveStoredSession,
  type StoredSession,
} from './net/api.js';
import { AuthScreen } from './features/auth/AuthScreen.js';
import { Dashboard } from './features/dashboard/Dashboard.js';
import { IdeWorkspace } from './features/ide/IdeWorkspace.js';

export function App() {
  const [session, setSession] = useState<StoredSession>(() => loadStoredSession());
  const [fixedNodeUrl, setFixedNodeUrl] = useState<string | null>(null);
  const [localNodeBanner, setLocalNodeBanner] = useState<string | null>(null);
  const [activeProject, setActiveProject] = useState<ProjectSummary | null>(null);

  useEffect(() => {
    void detectServingNode().then((detected) => {
      if (!detected) return;
      setFixedNodeUrl(detected.url);
      setLocalNodeBanner(
        `Nodo local detectado (${detected.health.nodeId} · ${detected.health.role}${
          detected.health.hasTexlive ? ' · TeXLive listo' : ''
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
      onOpenProject={setActiveProject}
      onLogout={handleLogout}
    />
  );
}
