import React, { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';
import type { CoverageSlotMetric, Organization, SchedulePeriod, ScheduleScenario } from '../types/smartshift';

interface CoveragePageProps {
  organization: Organization | undefined;
}

export function CoveragePage({ organization }: CoveragePageProps) {
  const [scenarios, setScenarios] = useState<ScheduleScenario[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [granularity, setGranularity] = useState<15 | 30 | 60>(60);
  const [coverage, setCoverage] = useState<CoverageSlotMetric[]>([]);
  const [sectorFilter, setSectorFilter] = useState('');

  useEffect(() => {
    if (!organization) return;
    apiFetch<SchedulePeriod[]>(`/schedules/periods?organizationId=${organization.id}`).then((periods) => {
      const list = periods.flatMap((p) => p.scenarios || []);
      setScenarios(list);
      if (list.length > 0) setSelectedId(list[0].id);
      else {
        setSelectedId('');
        setCoverage([]);
      }
    });
  }, [organization?.id]);

  useEffect(() => {
    if (!selectedId) return;
    apiFetch<ScheduleScenario>(`/schedules/scenarios/${selectedId}?granularity=${granularity}`).then((sc) => {
      setCoverage(sc.coverage || []);
    });
  }, [selectedId, granularity]);

  const sectors = Array.from(new Set(coverage.map((c) => c.sectorName)));
  const filtered = sectorFilter ? coverage.filter((c) => c.sectorName === sectorFilter) : coverage;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Cobertura Operacional por Faixa Horária
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Compara funcionários ativos vs demanda mínima e ideal, descontando colaboradores em intervalo intrajornada.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md min-w-[220px]"
          >
            <option value="">Selecionar cenário...</option>
            {scenarios.map((s) => (
              <option key={s.id} value={s.id}>
                {s.unitName} · {s.name}
              </option>
            ))}
          </select>

          <select
            value={sectorFilter}
            onChange={(e) => setSectorFilter(e.target.value)}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
          >
            <option value="">Todos os setores</option>
            {sectors.map((sec) => (
              <option key={sec} value={sec}>
                {sec}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            {([15, 30, 60] as const).map((g) => (
              <button
                key={g}
                onClick={() => setGranularity(g)}
                className={`px-2.5 py-1 text-xs font-mono rounded ${
                  granularity === g ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {g}m
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto max-h-[600px]">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2.5 px-4">Setor</th>
                <th className="py-2.5 px-3">Data</th>
                <th className="py-2.5 px-3">Faixa</th>
                <th className="py-2.5 px-3 text-right">Ativos</th>
                <th className="py-2.5 px-3 text-right">Em Intervalo</th>
                <th className="py-2.5 px-3 text-right">Mínimo</th>
                <th className="py-2.5 px-3 text-right">Ideal</th>
                <th className="py-2.5 px-3 text-right">Déficit</th>
                <th className="py-2.5 px-4 text-right">Excedente</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500">
                    Gere uma escala no Simulador 5x2 para visualizar a cobertura operacional por faixa.
                  </td>
                </tr>
              ) : (
                filtered.slice(0, 200).map((c, idx) => (
                  <tr key={idx} className={c.deficit > 0 ? 'bg-red-50/40' : ''}>
                    <td className="py-2 px-4 font-medium text-slate-900">{c.sectorName}</td>
                    <td className="py-2 px-3 font-mono text-slate-600 tabular-nums">
                      {c.workDate} ({c.dayLabel})
                    </td>
                    <td className="py-2 px-3 font-mono text-slate-700 tabular-nums">
                      {c.slotStart}–{c.slotEnd}
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                      {c.scheduledActive}
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-amber-700 tabular-nums">
                      {c.onBreak}
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-slate-600 tabular-nums">
                      {c.minRequired}
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-slate-600 tabular-nums">
                      {c.idealRequired}
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums">
                      {c.deficit > 0 ? (
                        <span className="text-red-700">-{c.deficit}</span>
                      ) : (
                        <span className="text-slate-400">0</span>
                      )}
                    </td>
                    <td className="py-2 px-4 text-right font-mono text-slate-600 tabular-nums">
                      {c.surplus > 0 ? `+${c.surplus}` : '0'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
