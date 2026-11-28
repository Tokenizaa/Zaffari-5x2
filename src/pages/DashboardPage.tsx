import React, { useEffect, useState } from 'react';
import { FileSpreadsheet, Store, ArrowRight, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Organization, Unit } from '../types/smartshift';
import type { NavKey } from '../components/Layout';

interface DashboardStats {
  totalUnits: number;
  totalEmployees: number;
  schedulesGenerated: number;
  pendingApprovals: number;
  averageCoveragePct: number;
  totalPlannedHours: number;
  totalOvertimeHours: number;
  mandatoryViolations: number;
  deficitSlots: number;
  pendingLegalRules: number;
}

interface DashboardPageProps {
  organization: Organization | undefined;
  units: Unit[];
  onNavigate: (nav: NavKey) => void;
  onSwitchToDemo: () => void;
}

export function DashboardPage({
  organization,
  units,
  onNavigate,
  onSwitchToDemo,
}: DashboardPageProps) {
  const [selectedUnitId, setSelectedUnitId] = useState<string>('');
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!organization) return;
    setLoading(true);
    const params = new URLSearchParams({ organizationId: organization.id });
    if (selectedUnitId) params.set('unitId', selectedUnitId);

    apiFetch<DashboardStats>(`/dashboard?${params.toString()}`)
      .then(setStats)
      .catch(() => setStats(null))
      .finally(() => setLoading(false));
  }, [organization?.id, selectedUnitId]);

  if (!organization) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Painel Executivo de Escalas 5x2
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            {organization.isDemo
              ? 'Organização DEMO — dados demonstrativos isolados para validação do motor 5x2.'
              : 'Base operacional real — horários comerciais por unidade separados da jornada dos colaboradores.'}
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <select
            value={selectedUnitId}
            onChange={(e) => setSelectedUnitId(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:border-blue-900"
          >
            <option value="">Todas as unidades ({units.length})</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.internalCode} · {u.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Unidades cadastradas</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {loading ? '—' : stats?.totalUnits ?? 0}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            {organization.isDemo ? 'Lojas modelo DEMO' : '42 Zaffari/Bourbon · 5 Cestto'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Funcionários ativos</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {loading ? '—' : stats?.totalEmployees ?? 0}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            {stats?.totalEmployees === 0 ? 'Aguardando importação de RH' : 'Alocados por setor e contrato'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Cobertura operacional média</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {loading ? '—' : stats?.schedulesGenerated ? `${stats.averageCoveragePct}%` : '—'}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            {stats?.deficitSlots ? `${stats.deficitSlots} faixas em déficit` : 'Intervalos descontados da cobertura'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Conformidade trabalhista</div>
          <div className="mt-2 flex items-center gap-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {loading ? (
              '—'
            ) : stats?.mandatoryViolations ? (
              <>
                <AlertTriangle className="w-5 h-5 text-red-600" />
                <span className="text-red-700">{stats.mandatoryViolations}</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                <span>0</span>
              </>
            )}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            {stats?.pendingLegalRules ?? 0} regra(s) pendente(s) de validação jurídica
          </div>
        </div>
      </div>

      {/* Secondary operational figures */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Escalas e cenários gerados</div>
          <div className="mt-1.5 font-mono text-xl font-semibold text-slate-900 tabular-nums">
            {stats?.schedulesGenerated ?? 0}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {stats?.pendingApprovals ?? 0} período(s) aguardando aprovação
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Horas planejadas</div>
          <div className="mt-1.5 font-mono text-xl font-semibold text-slate-900 tabular-nums">
            {stats?.totalPlannedHours ?? 0}h
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Horas excedentes: <span className="font-mono">{stats?.totalOvertimeHours ?? 0}h</span>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Transição legal configurada</div>
          <div className="mt-1.5 text-sm font-semibold text-slate-900">
            42h (16/12/2026) → 40h (16/12/2027)
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Decreto nº 13.173/2026 · Portaria MTE nº 2.041/2026
          </div>
        </div>
      </div>

      {/* Empty employee state for Real Grupo Zaffari org */}
      {!loading && stats?.totalEmployees === 0 && (
        <div className="bg-white border border-slate-200 rounded-lg p-6">
          <h3 className="font-display text-base font-semibold text-slate-900">
            Nenhum colaborador importado nesta organização
          </h3>
          <p className="text-sm text-slate-600 mt-1.5 max-w-2xl leading-relaxed">
            As {stats.totalUnits} unidades reais do Grupo Zaffari e Cestto já estão cadastradas com seus
            horários comerciais oficiais. O quadro de funcionários permanece vazio para que nenhum dado fictício seja tratado como real.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              onClick={() => onNavigate('import')}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-900 hover:bg-blue-800 rounded-md inline-flex items-center gap-2 whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Importar primeira planilha de RH
            </button>
            <button
              onClick={() => onNavigate('units')}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md inline-flex items-center gap-2 whitespace-nowrap"
            >
              <Store className="w-4 h-4" />
              Conferir Unidades da Rede (47)
            </button>
            <button
              onClick={onSwitchToDemo}
              className="px-4 py-2 text-xs font-medium text-blue-900 hover:underline inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <span>Testar motor 5x2 no ambiente DEMO</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Units snapshot table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Resumo operacional por unidade
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Horários comerciais independentes por loja, cidade e formato
            </p>
          </div>
          <button
            onClick={() => onNavigate('units')}
            className="text-xs font-medium text-blue-900 hover:underline whitespace-nowrap"
          >
            Ver todas ({units.length})
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Código</th>
                <th className="py-2.5 px-4">Unidade</th>
                <th className="py-2.5 px-4">Formato</th>
                <th className="py-2.5 px-4">Cidade/UF</th>
                <th className="py-2.5 px-4">Seg–Sáb</th>
                <th className="py-2.5 px-4">Domingo</th>
                <th className="py-2.5 px-4 text-right">Setores</th>
                <th className="py-2.5 px-4 text-right">Colaboradores</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {units.slice(0, 8).map((u) => {
                const mon = u.operatingHours?.find((h) => h.dayType === 'monday');
                const sun = u.operatingHours?.find((h) => h.dayType === 'sunday');
                return (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-600 tabular-nums">
                      {u.internalCode}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{u.name}</td>
                    <td className="py-2.5 px-4 text-slate-600 text-xs">{u.commercialFormat}</td>
                    <td className="py-2.5 px-4 text-slate-600 text-xs">
                      {u.city}/{u.state}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums">
                      {mon?.openTime || '--'}–{mon?.closeTime || '--'}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums">
                      {sun?.openTime || '--'}–{sun?.closeTime || '--'}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700 text-right tabular-nums">
                      {u.sectorCount ?? 0}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700 text-right tabular-nums">
                      {u.employeeCount ?? 0}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
