import React, { useState } from 'react';
import { Lock, Network, UserPlus, LogIn, AlertCircle } from 'lucide-react';
import type { UserProfile } from '@texmesh/protocol';
import { EdgeApi } from '../../net/api.js';

export interface AuthScreenProps {
  initialEdgeUrl: string;
  localNodeBanner?: string | null;
  onAuthenticated: (edgeUrl: string, token: string, user: UserProfile) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  initialEdgeUrl,
  localNodeBanner,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [edgeUrl, setEdgeUrl] = useState(initialEdgeUrl);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [alias, setAlias] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const cleanEdge = edgeUrl.trim().replace(/\/+$/, '');

    try {
      if (mode === 'login') {
        const res = await EdgeApi.login(cleanEdge, { email, password });
        onAuthenticated(cleanEdge, res.token, res.user);
      } else {
        const res = await EdgeApi.register(cleanEdge, {
          email,
          password,
          alias: alias.trim() || email.split('@')[0] || 'Investigador',
          inviteCode: inviteCode.trim() || undefined,
        });
        onAuthenticated(cleanEdge, res.token, res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600 flex items-center justify-center font-bold text-white shadow-lg">
            TX
          </div>
          <div>
            <h1 className="text-lg font-bold text-white tracking-tight">TeXMesh</h1>
            <p className="text-xs text-slate-400">Overleaf Local-First · Pool Dinámico de N Hosts</p>
          </div>
        </div>

        {localNodeBanner && (
          <div className="text-xs bg-emerald-950/60 border border-emerald-800/70 text-emerald-300 px-3 py-2 rounded-lg flex items-center gap-2">
            <Network className="w-4 h-4 shrink-0" />
            <span>{localNodeBanner}</span>
          </div>
        )}

        <div className="grid grid-cols-2 bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs font-medium">
          <button
            type="button"
            onClick={() => setMode('login')}
            className={`py-2 rounded-lg cursor-pointer transition-colors ${
              mode === 'login' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Iniciar Sesión
          </button>
          <button
            type="button"
            onClick={() => setMode('register')}
            className={`py-2 rounded-lg cursor-pointer transition-colors ${
              mode === 'register' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Registrarse
          </button>
        </div>

        {error && (
          <div className="flex items-start gap-2 text-xs bg-rose-950/70 border border-rose-800 text-rose-200 px-3 py-2.5 rounded-xl">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3 text-sm">
          <label className="block">
            <span className="text-xs text-slate-400">Control Plane (Edge / Dominio)</span>
            <input
              type="url"
              required
              value={edgeUrl}
              onChange={(e) => setEdgeUrl(e.target.value)}
              className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 font-mono text-xs text-slate-200 focus:outline-none focus:border-sky-500"
            />
          </label>

          {mode === 'register' && (
            <label className="block">
              <span className="text-xs text-slate-400">Nombre / Alias visible</span>
              <input
                type="text"
                value={alias}
                onChange={(e) => setAlias(e.target.value)}
                placeholder="Ana García"
                className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </label>
          )}

          <label className="block">
            <span className="text-xs text-slate-400">Correo electrónico</span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="tu@correo.edu"
              className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
            />
          </label>

          <label className="block">
            <span className="text-xs text-slate-400 flex items-center gap-1">
              <Lock className="w-3 h-3" /> Contraseña (mín. 8 caracteres)
            </span>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
            />
          </label>

          {mode === 'register' && (
            <label className="block">
              <span className="text-xs text-slate-400">
                Código de invitación (vacío solo para el 1er admin)
              </span>
              <input
                type="text"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                placeholder="reg_..."
                className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 font-mono text-xs text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </label>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full mt-2 py-2.5 px-4 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {mode === 'login' ? <LogIn className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
            {loading ? 'Conectando...' : mode === 'login' ? 'Entrar a TeXMesh' : 'Crear cuenta'}
          </button>
        </form>
      </div>
    </div>
  );
};
