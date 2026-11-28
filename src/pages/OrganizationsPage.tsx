import React, { useState } from 'react';
import { Plus, Trash2, RotateCcw } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Organization } from '../types/smartshift';

interface OrganizationsPageProps {
  organizations: Organization[];
  selectedOrgId: string;
  onSelectOrg: (id: string) => void;
  onRefresh: () => void;
}

export function OrganizationsPage({
  organizations,
  selectedOrgId,
  onSelectOrg,
  onRefresh,
}: OrganizationsPageProps) {
  const [name, setName] = useState('');
  const [cnpj, setCnpj] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const hasDemo = organizations.some((o) => o.isDemo);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      await apiFetch('/organizations', {
        method: 'POST',
        body: JSON.stringify({ name, cnpj }),
      });
      setName('');
      setCnpj('');
      setFeedback('Organização cadastrada com regras trabalhistas padrão.');
      onRefresh();
    } catch (err: unknown) {
      setFeedback(err instanceof Error ? err.message : 'Erro ao criar organização.');
    } finally {
      setSaving(false);
    }
  }

  async function handleClearDemo() {
    await apiFetch('/demo', { method: 'DELETE' });
    setFeedback('Dados demonstrativos DEMO removidos sem afetar as organizações reais.');
    onRefresh();
  }

  async function handleRestoreDemo() {
    await apiFetch('/demo/restore', { method: 'POST' });
    setFeedback('Organização DEMO restaurada com 3 supermercados e 50 colaboradores fictícios.');
    onRefresh();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Organizações e Isolamento Multi-Tenant
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Gerencie redes supermercadistas com segregação completa de unidades, funcionários e políticas trabalhistas.
          </p>
        </div>

        {hasDemo ? (
          <button
            onClick={handleClearDemo}
            className="px-3.5 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-md inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Limpar dados DEMO
          </button>
        ) : (
          <button
            onClick={handleRestoreDemo}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restaurar organização DEMO
          </button>
        )}
      </div>

      {feedback && (
        <div className="p-3 bg-slate-100 border border-slate-200 rounded-md text-xs text-slate-800">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Organização</th>
                <th className="py-2.5 px-4">CNPJ</th>
                <th className="py-2.5 px-4">Classificação</th>
                <th className="py-2.5 px-4 text-right">Unidades</th>
                <th className="py-2.5 px-4 text-right">Funcionários</th>
                <th className="py-2.5 px-4 text-right">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {organizations.map((org) => (
                <tr key={org.id} className={org.id === selectedOrgId ? 'bg-blue-50/40' : 'hover:bg-slate-50'}>
                  <td className="py-3 px-4 font-medium text-slate-900">{org.name}</td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums">
                    {org.cnpj || '—'}
                  </td>
                  <td className="py-3 px-4 text-xs">
                    {org.isDemo ? (
                      <span className="font-medium text-amber-700">DEMO (Simulação)</span>
                    ) : (
                      <span className="font-medium text-emerald-700">Operação Real</span>
                    )}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-right tabular-nums">
                    {org.unitCount ?? 0}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-right tabular-nums">
                    {org.employeeCount ?? 0}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      onClick={() => onSelectOrg(org.id)}
                      className="text-xs font-medium text-blue-900 hover:underline whitespace-nowrap"
                    >
                      {org.id === selectedOrgId ? 'Selecionada' : 'Selecionar'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <form onSubmit={handleCreate} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 h-fit">
          <h3 className="font-display text-sm font-semibold text-slate-900">Nova Organização</h3>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Razão social / Nome da rede</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-900"
              placeholder="Ex.: Rede Sul Supermercados"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">CNPJ</label>
            <input
              type="text"
              value={cnpj}
              onChange={(e) => setCnpj(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-blue-900"
              placeholder="00.000.000/0001-00"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full py-2 px-4 bg-blue-900 hover:bg-blue-800 text-white text-xs font-medium rounded-md inline-flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            {saving ? 'Cadastrando...' : 'Cadastrar Organização'}
          </button>
        </form>
      </div>
    </div>
  );
}
