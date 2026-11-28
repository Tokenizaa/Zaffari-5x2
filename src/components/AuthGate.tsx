import React, { useState } from 'react';
import { Lock, ShieldCheck, ArrowRight } from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api';
import type { AuthUser } from '../types/smartshift';

interface AuthGateProps {
  adminConfigured: boolean;
  onAuthenticated: (user: AuthUser) => void;
}

export function AuthGate({ adminConfigured, onAuthenticated }: AuthGateProps) {
  const [mode, setMode] = useState<'bootstrap' | 'login'>(adminConfigured ? 'login' : 'bootstrap');
  const [email, setEmail] = useState('admin@smartshift.com.br');
  const [fullName, setFullName] = useState('Administrador Geral');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = mode === 'bootstrap' ? '/auth/bootstrap' : '/auth/login';
      const payload =
        mode === 'bootstrap'
          ? { email, fullName, password }
          : { email, password };
      const res = await apiFetch<{ token: string; user: AuthUser }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao autenticar.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8">
        <div className="mb-6">
          <div className="flex items-center gap-2.5 text-slate-900 mb-2">
            <div className="w-8 h-8 rounded-lg bg-blue-900 text-white flex items-center justify-center font-display font-bold text-sm">
              S
            </div>
            <span className="font-display font-bold text-lg tracking-tight">SmartShift</span>
          </div>
          <h1 className="font-display text-xl font-semibold text-slate-900">
            {mode === 'bootstrap'
              ? 'Configuração Inicial do Administrador'
              : 'Acesso à Plataforma Operacional'}
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
            {mode === 'bootstrap'
              ? 'Defina a senha da conta Administrador Geral para iniciar o workspace multiunidade.'
              : 'Entre com suas credenciais corporativas para gerenciar unidades, escalas 5x2 e compliance.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">E-mail corporativo</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-900/20 focus:border-blue-900"
              placeholder="nome@empresa.com.br"
            />
          </div>

          {mode === 'bootstrap' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Nome completo</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-900/20 focus:border-blue-900"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              {mode === 'bootstrap' ? 'Definir senha de acesso (mín. 6 caracteres)' : 'Senha'}
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="password"
                required
                minLength={mode === 'bootstrap' ? 6 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-900/20 focus:border-blue-900"
                placeholder="••••••••"
              />
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 bg-blue-900 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
          >
            {mode === 'bootstrap' ? (
              <>
                <ShieldCheck className="w-4 h-4" />
                {loading ? 'Configurando...' : 'Criar Administrador e Entrar'}
              </>
            ) : (
              <>
                <span>{loading ? 'Validando...' : 'Entrar no SmartShift'}</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        {adminConfigured && (
          <p className="mt-5 text-xs text-slate-500 leading-relaxed">
            Sessão protegida via token em memória. Base inicial com 47 unidades reais do Grupo Zaffari e organização DEMO para simulação.
          </p>
        )}
      </div>
    </div>
  );
}
