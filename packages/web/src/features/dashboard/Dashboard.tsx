import React, { useEffect, useRef, useState } from 'react';
import {
  Plus,
  FolderKanban,
  LogOut,
  Users,
  Cpu,
  Server,
  Upload,
  KeyRound,
  Copy,
  Trash2,
  RefreshCw,
} from 'lucide-react';
import type {
  LatexCompiler,
  LeaderInfo,
  NodeDescriptor,
  ProjectSummary,
  UserProfile,
} from '@texmesh/protocol';
import { EdgeApi, NodeApi } from '../../net/api.js';

export interface DashboardProps {
  edgeUrl: string;
  token: string;
  user: UserProfile;
  fixedNodeUrl: string | null;
  onOpenProject: (project: ProjectSummary) => void;
  onLogout: () => void;
}

export const Dashboard: React.FC<DashboardProps> = ({
  edgeUrl,
  token,
  user,
  fixedNodeUrl,
  onOpenProject,
  onLogout,
}) => {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [leader, setLeader] = useState<LeaderInfo | null>(null);
  const [nodes, setNodes] = useState<NodeDescriptor[]>([]);
  const [newName, setNewName] = useState('');
  const [compiler, setCompiler] = useState<LatexCompiler>('pdflatex');
  const [membersOnly, setMembersOnly] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [adminInvite, setAdminInvite] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);

  const refresh = async () => {
    setLoading(true);
    setError(null);
    try {
      const [pRes, lRes, nRes] = await Promise.all([
        EdgeApi.listProjects(edgeUrl, token),
        EdgeApi.getLeader(edgeUrl).catch(() => null),
        EdgeApi.listNodes(edgeUrl).catch(() => ({ nodes: [] })),
      ]);
      setProjects(pRes.projects);
      setLeader(lRes);
      setNodes(nRes.nodes);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, [edgeUrl, token]);

  const activeNodeUrl = fixedNodeUrl ?? leader?.leaderUrl ?? null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setError(null);
    try {
      const { project } = await EdgeApi.createProject(edgeUrl, token, {
        name: newName.trim(),
        compiler,
        membersOnlyReplication: membersOnly,
      });
      if (activeNodeUrl) {
        const { token: projToken } = await EdgeApi.getProjectToken(edgeUrl, token, project.id);
        await NodeApi.seed(activeNodeUrl, projToken, project.id, project.name).catch(() => {});
      }
      setNewName('');
      await refresh();
      onOpenProject(project);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleImportZip = async (file: File) => {
    setError(null);
    try {
      const baseName = file.name.replace(/\.zip$/i, '') || 'Proyecto Importado';
      const { project } = await EdgeApi.createProject(edgeUrl, token, { name: baseName });
      if (activeNodeUrl) {
        const { token: projToken } = await EdgeApi.getProjectToken(edgeUrl, token, project.id);
        const bytes = new Uint8Array(await file.arrayBuffer());
        await NodeApi.importZip(activeNodeUrl, projToken, project.id, bytes);
      }
      await refresh();
      onOpenProject(project);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleJoinInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setError(null);
    try {
      const { project } = await EdgeApi.acceptProjectInvite(edgeUrl, token, joinCode.trim());
      setJoinCode('');
      await refresh();
      if (project) onOpenProject(project);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col overflow-auto">
      <header className="border-b border-slate-800 bg-slate-900/90 px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600 flex items-center justify-center font-bold text-sm text-white">
            TX
          </div>
          <div>
            <h1 className="text-base font-bold text-white">TeXMesh</h1>
            <p className="text-xs text-slate-400">
              {user.alias} ({user.email}) {user.isAdmin ? '· Admin' : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border ${
              activeNodeUrl
                ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-300'
                : 'bg-amber-950/60 border-amber-700/60 text-amber-300'
            }`}
          >
            <Server className="w-3.5 h-3.5" />
            {fixedNodeUrl
              ? 'Nodo Local (localhost)'
              : leader?.leaderNodeId
                ? `Líder: ${leader.leaderNodeId} (T${leader.term})`
                : '0 Hosts activos (Offline)'}
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-800 border border-slate-700 text-slate-300">
            <Cpu className="w-3.5 h-3.5 text-sky-400" />
            {leader?.compileWorkersCount ?? 0} Compiladores
          </span>
          <button
            type="button"
            onClick={() => void refresh()}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
            title="Actualizar estado"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" /> Salir
          </button>
        </div>
      </header>

      <main className="max-w-6xl w-full mx-auto p-6 grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-6">
        {/* Lista de proyectos */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <FolderKanban className="w-5 h-5 text-sky-400" /> Tus Proyectos ({projects.length})
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => zipInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" /> Importar .zip
              </button>
              <input
                ref={zipInputRef}
                type="file"
                accept=".zip"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleImportZip(f);
                  e.target.value = '';
                }}
              />
            </div>
          </div>

          {error && (
            <div className="text-xs bg-rose-950/70 border border-rose-800 text-rose-200 px-3.5 py-2.5 rounded-xl">
              {error}
            </div>
          )}

          {loading ? (
            <p className="text-sm text-slate-500 py-10 text-center">Cargando proyectos...</p>
          ) : projects.length === 0 ? (
            <div className="border border-dashed border-slate-800 rounded-2xl p-10 text-center text-slate-500 text-sm">
              Todavía no tienes proyectos. Crea uno a la derecha o únete con un código de invitación.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {projects.map((p) => (
                <div
                  key={p.id}
                  className="group bg-slate-900/80 border border-slate-800 hover:border-sky-600/60 rounded-xl p-4 flex flex-col justify-between gap-3 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenProject(p)}
                      className="text-left flex-1 cursor-pointer"
                    >
                      <h3 className="font-semibold text-white group-hover:text-sky-300 transition-colors">
                        {p.name}
                      </h3>
                      <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                        {p.mainFile} · {p.compiler}
                      </p>
                    </button>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                      {p.role}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500 pt-2 border-t border-slate-800/80">
                    <span>{new Date(p.updatedAt).toLocaleDateString()}</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenProject(p)}
                        className="text-sky-400 hover:text-sky-300 font-medium cursor-pointer"
                      >
                        Abrir IDE →
                      </button>
                      {p.role === 'OWNER' && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (!window.confirm(`¿Eliminar "${p.name}" permanentemente?`)) return;
                            await EdgeApi.deleteProject(edgeUrl, token, p.id);
                            await refresh();
                          }}
                          className="p-1 rounded hover:bg-slate-800 text-slate-500 hover:text-rose-400 cursor-pointer"
                          title="Eliminar proyecto"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Barra lateral: Crear, Invitaciones y Clúster */}
        <aside className="space-y-4">
          <form
            onSubmit={handleCreate}
            className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3"
          >
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Plus className="w-4 h-4 text-sky-400" /> Nuevo Proyecto LaTeX
            </h3>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Ej. Artículo IEEE 2026"
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
            />
            <select
              value={compiler}
              onChange={(e) => setCompiler(e.target.value as LatexCompiler)}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200"
            >
              <option value="pdflatex">pdfLaTeX (Estándar)</option>
              <option value="xelatex">XeLaTeX (Fuentes sistema / Unicode)</option>
              <option value="lualatex">LuaLaTeX</option>
            </select>
            <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={membersOnly}
                onChange={(e) => setMembersOnly(e.target.checked)}
              />
              Replicar solo en nodos de miembros
            </label>
            <button
              type="submit"
              className="w-full py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer"
            >
              Crear y Abrir
            </button>
          </form>

          <form
            onSubmit={handleJoinInvite}
            className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5"
          >
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-400" /> Unirse a un Proyecto
            </h3>
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              placeholder="Código prj_..."
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              disabled={!joinCode.trim()}
              className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
            >
              Aceptar invitación
            </button>
          </form>

          {user.isAdmin && (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-amber-400" /> Admin (≤ 50 usuarios)
              </h3>
              <button
                type="button"
                onClick={async () => {
                  const { invite } = await EdgeApi.createRegisterInvite(edgeUrl, token, 10);
                  setAdminInvite(invite.code);
                }}
                className="w-full py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold cursor-pointer"
              >
                Generar código de registro
              </button>
              {adminInvite && (
                <div className="flex items-center justify-between gap-2 bg-slate-950 border border-amber-700/60 rounded-lg px-2.5 py-1.5 text-xs font-mono text-amber-300">
                  <span className="truncate">{adminInvite}</span>
                  <button
                    type="button"
                    onClick={() => void navigator.clipboard.writeText(adminInvite)}
                    className="text-slate-300 hover:text-white cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              <div className="pt-2 border-t border-slate-800 space-y-1 text-[11px] text-slate-400">
                <p className="font-semibold text-slate-300">Tu token para nodo local (.env):</p>
                <button
                  type="button"
                  onClick={() => void navigator.clipboard.writeText(token)}
                  className="w-full text-left font-mono truncate px-2 py-1 rounded bg-slate-950 border border-slate-800 hover:border-slate-700 text-sky-400 cursor-pointer"
                  title="Copiar NODE_AUTH_TOKEN"
                >
                  Copiar NODE_AUTH_TOKEN
                </button>
              </div>
            </div>
          )}

          {/* Nodos activos en el Pool */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Pool de Nodos Activos ({nodes.length})
            </h3>
            {nodes.length === 0 ? (
              <p className="text-xs text-slate-500">Sin nodos reportando al Edge todavía.</p>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {nodes.map((n) => (
                  <li
                    key={n.nodeId}
                    className="flex items-center justify-between bg-slate-950/70 border border-slate-800 rounded-lg px-2.5 py-1.5"
                  >
                    <span className="font-mono text-slate-200 truncate">
                      {n.nodeId}
                      {leader?.leaderNodeId === n.nodeId ? ' ★' : ''}
                    </span>
                    <span className="text-[10px] text-slate-400 shrink-0">
                      {n.hasTexlive && n.shareCompiler ? 'TeXLive ✓' : 'Sync'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </main>
    </div>
  );
};
