import React, { useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { AuditLog, Organization, Unit, UserRole } from '../types/smartshift';

interface SettingsPageProps {
  organization: Organization | undefined;
  units: Unit[];
}

interface SystemStatus {
  supabase: {
    configured: boolean;
    connected: boolean;
    message: string;
  };
  localDatabase: string;
  optimizerEngine: string;
  migrationsAvailable: string[];
}

export function SettingsPage({ organization, units }: SettingsPageProps) {
  const [sysStatus, setSysStatus] = useState<SystemStatus | null>(null);
  const [users, setUsers] = useState<Array<Record<string, unknown>>>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [userForm, setUserForm] = useState({
    email: '',
    fullName: '',
    password: '',
    role: 'gerente_unidade' as UserRole,
    allowedUnitIds: [] as string[],
  });
  const [feedback, setFeedback] = useState<string | null>(null);

  async function loadAll() {
    apiFetch<SystemStatus>('/system/status').then(setSysStatus).catch(() => {});
    apiFetch<Array<Record<string, unknown>>>('/users').then(setUsers).catch(() => {});
    apiFetch<AuditLog[]>(`/audit-logs${organization ? `?organizationId=${organization.id}` : ''}`)
      .then(setLogs)
      .catch(() => {});
  }

  useEffect(() => {
    loadAll();
  }, [organization?.id]);

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    if (!organization) return;
    try {
      await apiFetch('/users', {
        method: 'POST',
        body: JSON.stringify({
          ...userForm,
          organizationId: organization.id,
        }),
      });
      setUserForm({
        email: '',
        fullName: '',
        password: '',
        role: 'gerente_unidade',
        allowedUnitIds: [],
      });
      setFeedback('Usuário cadastrado com controle RBAC.');
      loadAll();
    } catch (err: unknown) {
      setFeedback(err instanceof Error ? err.message : 'Erro ao criar usuário.');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-semibold text-slate-900">
          Configurações, Infraestrutura Supabase e Auditoria
        </h2>
        <p className="text-sm text-slate-600 mt-1">
          Diagnóstico real da integração Supabase, controle de perfis RBAC e log de auditoria de alterações.
        </p>
      </div>

      {feedback && (
        <div className="p-3 bg-blue-50 border border-blue-200 rounded-md text-xs text-blue-900">
          {feedback}
        </div>
      )}

      {/* Honest Supabase & Engine Infrastructure Status */}
      {sysStatus && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Status da Infraestrutura e Credenciais Externas
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-1">
              <div className="font-semibold text-slate-800">Supabase PostgreSQL / Auth</div>
              <div className={sysStatus.supabase.connected ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                {sysStatus.supabase.connected ? 'Conectado remotamente' : 'Não conectado (aguardando credenciais)'}
              </div>
              <p className="text-slate-600 leading-relaxed">{sysStatus.supabase.message}</p>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-1">
              <div className="font-semibold text-slate-800">Persistência Ativa no Servidor</div>
              <div className="font-mono text-slate-900">{sysStatus.localDatabase}</div>
              <p className="text-slate-600">
                Migrations SQL prontas em <span className="font-mono">{sysStatus.migrationsAvailable.join(', ')}</span>.
              </p>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-1">
              <div className="font-semibold text-slate-800">Motor de Otimização 5x2</div>
              <div className="font-mono text-slate-900">{sysStatus.optimizerEngine}</div>
              <p className="text-slate-600">
                Serviço Python Google OR-Tools CP-SAT disponível em <span className="font-mono">optimizer/solver.py</span>.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* RBAC Users */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 text-sm font-semibold text-slate-900">
            Perfis e Acessos (RBAC)
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <th className="py-2 px-4">Nome / E-mail</th>
                <th className="py-2 px-3">Perfil</th>
                <th className="py-2 px-4">Escopo de Unidades</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => {
                const unitIds = (u.allowedUnitIds as string[]) || [];
                return (
                  <tr key={String(u.id)}>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{String(u.fullName)}</div>
                      <div className="text-slate-500">{String(u.email)}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono">{String(u.role)}</td>
                    <td className="py-2.5 px-4 text-slate-600">
                      {unitIds.length === 0 ? 'Todas da organização' : `${unitIds.length} unidade(s)`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <form onSubmit={handleCreateUser} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h3 className="font-display text-sm font-semibold text-slate-900">Novo Usuário RBAC</h3>
          <input
            required
            type="email"
            placeholder="E-mail corporativo"
            value={userForm.email}
            onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
          />
          <input
            required
            placeholder="Nome completo"
            value={userForm.fullName}
            onChange={(e) => setUserForm({ ...userForm, fullName: e.target.value })}
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
          />
          <input
            required
            type="password"
            minLength={6}
            placeholder="Senha (mín. 6 caracteres)"
            value={userForm.password}
            onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
          />
          <select
            value={userForm.role}
            onChange={(e) => setUserForm({ ...userForm, role: e.target.value as UserRole })}
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
          >
            <option value="admin_geral">Administrador Geral</option>
            <option value="gestor_rh">Gestor de RH</option>
            <option value="gerente_regional">Gerente Regional</option>
            <option value="gerente_unidade">Gerente de Unidade</option>
            <option value="supervisor_setor">Supervisor de Setor</option>
            <option value="visualizador">Visualizador</option>
          </select>
          {userForm.role === 'gerente_unidade' && units.length > 0 && (
            <select
              multiple
              value={userForm.allowedUnitIds}
              onChange={(e) =>
                setUserForm({
                  ...userForm,
                  allowedUnitIds: Array.from(e.target.selectedOptions).map((o) => o.value),
                })
              }
              className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-md h-24"
            >
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          )}
          <button
            type="submit"
            className="w-full py-2 px-3 bg-blue-900 text-white text-xs font-medium rounded-md inline-flex items-center justify-center gap-1.5"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Adicionar Usuário
          </button>
        </form>
      </div>

      {/* Audit logs */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 text-sm font-semibold text-slate-900">
          Trilha de Auditoria (Alterações Recentes)
        </div>
        <div className="overflow-x-auto max-h-80">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 px-4">Data/Hora</th>
                <th className="py-2 px-3">Responsável</th>
                <th className="py-2 px-3">Entidade</th>
                <th className="py-2 px-4">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="py-2 px-4 font-mono text-slate-500">{l.createdAt}</td>
                  <td className="py-2 px-3">
                    {l.actorEmail} ({l.actorRole})
                  </td>
                  <td className="py-2 px-3 font-mono">{l.entityType}</td>
                  <td className="py-2 px-4 font-medium text-slate-900">{l.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
