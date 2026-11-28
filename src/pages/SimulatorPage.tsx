import React, { useEffect, useState } from 'react';
import { Play, Copy, Trash2, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  Organization,
  SchedulePeriod,
  ScheduleStrategy,
  Unit,
} from '../types/smartshift';

interface SimulatorPageProps {
  organization: Organization | undefined;
  units: Unit[];
  onOpenSchedule?: () => void;
}

const STRATEGIES: Array<{ value: ScheduleStrategy; label: string; desc: string }> = [
  {
    value: 'coverage_first',
    label: 'Cenário A — Priorizar Cobertura Operacional',
    desc: 'Minimiza déficits por faixa horária nos dias de maior movimento.',
  },
  {
    value: 'fairness_first',
    label: 'Cenário B — Priorizar Equilíbrio e Folgas',
    desc: 'Maximiza rodízio justo de domingos (1 a cada 3) e preferências individuais.',
  },
  {
    value: 'preserve_current',
    label: 'Cenário C — Preservar Horários Atuais',
    desc: 'Mantém entradas e saídas habituais ao migrar do regime 6x1 para 5x2.',
  },
  {
    value: 'peak_reinforcement',
    label: 'Cenário D — Reforço em Horários de Pico',
    desc: 'Concentra escalas nos períodos de pico e finais de semana.',
  },
];

export function SimulatorPage({ organization, units, onOpenSchedule }: SimulatorPageProps) {
  const [unitId, setUnitId] = useState(units[0]?.id || '');
  const [startDate, setStartDate] = useState('2026-12-21');
  const [endDate, setEndDate] = useState('2027-01-10');
  const [strategy, setStrategy] = useState<ScheduleStrategy>('coverage_first');
  const [scenarioName, setScenarioName] = useState('Simulação 5x2 — Cobertura');
  const [weights, setWeights] = useState({
    coverage: 100,
    fairness: 60,
    preserveCurrent: 40,
    peakReinforcement: 70,
  });
  const [periods, setPeriods] = useState<SchedulePeriod[]>([]);
  const [running, setRunning] = useState(false);
  const [lastResult, setLastResult] = useState<{
    status: string;
    engineUsed: string;
    infeasibilityReport?: {
      reasons: string[];
      deficitSectors: Array<{ sectorName: string; additionalHeadcountNeeded: number; peakDeficit: number }>;
    } | null;
  } | null>(null);

  useEffect(() => {
    if (!unitId && units.length > 0) setUnitId(units[0].id);
  }, [units]);

  async function loadPeriods() {
    if (!organization) return;
    const list = await apiFetch<SchedulePeriod[]>(`/schedules/periods?organizationId=${organization.id}`);
    setPeriods(list);
  }

  useEffect(() => {
    loadPeriods();
  }, [organization?.id]);

  async function handleRun(e: React.FormEvent) {
    e.preventDefault();
    if (!organization || !unitId) return;
    setRunning(true);
    setLastResult(null);
    try {
      const res = await apiFetch<{
        status: string;
        engineUsed: string;
        infeasibilityReport?: {
          reasons: string[];
          deficitSectors: Array<{ sectorName: string; additionalHeadcountNeeded: number; peakDeficit: number }>;
        } | null;
      }>('/schedules/optimize', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: organization.id,
          unitId,
          startDate,
          endDate,
          scenarioName,
          strategy,
          weights,
        }),
      });
      setLastResult(res);
      loadPeriods();
    } finally {
      setRunning(false);
    }
  }

  async function handleDuplicate(id: string) {
    await apiFetch(`/schedules/scenarios/${id}/duplicate`, { method: 'POST' });
    loadPeriods();
  }

  async function handleDelete(id: string) {
    await apiFetch(`/schedules/scenarios/${id}`, { method: 'DELETE' });
    loadPeriods();
  }

  const allScenarios = periods.flatMap((p) => p.scenarios || []);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-semibold text-slate-900">
          Simulador de Cenários e Motor Matemático 5x2
        </h2>
        <p className="text-sm text-slate-600 mt-1">
          Execute simulações multiobjetivo sem alterar escalas publicadas e compare cobertura, folgas e conformidade legal.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form onSubmit={handleRun} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h3 className="font-display text-sm font-semibold text-slate-900">Parâmetros da Otimização</h3>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Unidade</label>
            <select
              value={unitId}
              onChange={(e) => setUnitId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.internalCode} · {u.name} ({u.employeeCount ?? 0} colab.)
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Início</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Término (até 35d)</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Estratégia do cenário</label>
            <select
              value={strategy}
              onChange={(e) => {
                const st = e.target.value as ScheduleStrategy;
                setStrategy(st);
                const found = STRATEGIES.find((x) => x.value === st);
                if (found) setScenarioName(found.label.split('—')[1]?.trim() || found.label);
              }}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              {STRATEGIES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Nome da simulação</label>
            <input
              required
              value={scenarioName}
              onChange={(e) => setScenarioName(e.target.value)}
              className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md"
            />
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="text-xs font-medium text-slate-700">Pesos multiobjetivo</div>
            {(
              [
                ['coverage', 'Cobertura operacional'],
                ['fairness', 'Equilíbrio de folgas/domingos'],
                ['preserveCurrent', 'Preservar turnos atuais'],
                ['peakReinforcement', 'Reforço em picos'],
              ] as const
            ).map(([k, lbl]) => (
              <div key={k} className="flex items-center justify-between gap-3 text-xs">
                <span className="text-slate-600">{lbl}</span>
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min={0}
                    max={150}
                    value={weights[k]}
                    onChange={(e) => setWeights({ ...weights, [k]: Number(e.target.value) })}
                  />
                  <span className="font-mono w-8 text-right tabular-nums">{weights[k]}</span>
                </div>
              </div>
            ))}
          </div>

          <button
            type="submit"
            disabled={running}
            className="w-full py-2.5 px-4 bg-blue-900 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-medium rounded-md inline-flex items-center justify-center gap-2"
          >
            <Play className="w-3.5 h-3.5" />
            {running ? 'Otimizando escala 5x2...' : 'Executar Motor de Otimização'}
          </button>
        </form>

        <div className="lg:col-span-2 space-y-4">
          {lastResult && (
            <div
              className={`p-4 border rounded-lg text-xs space-y-2 ${
                lastResult.status === 'infeasible'
                  ? 'bg-red-50 border-red-200 text-red-900'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              <div className="font-semibold flex items-center gap-2">
                {lastResult.status === 'infeasible' ? (
                  <>
                    <AlertTriangle className="w-4 h-4" />
                    Solução matemática inviável com o quadro atual
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    Cenário 5x2 gerado com sucesso ({lastResult.engineUsed})
                  </>
                )}
              </div>
              {lastResult.infeasibilityReport && lastResult.infeasibilityReport.reasons.length > 0 && (
                <ul className="list-disc pl-5 space-y-1">
                  {lastResult.infeasibilityReport.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              )}
              {lastResult.status === 'completed' && onOpenSchedule && (
                <button
                  onClick={onOpenSchedule}
                  className="underline font-medium text-emerald-950"
                >
                  Abrir escala gerada no calendário →
                </button>
              )}
            </div>
          )}

          {/* Scenario comparison table */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Comparativo de Cenários ({allScenarios.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 px-4">Cenário / Unidade</th>
                    <th className="py-2.5 px-3 text-right">Horas</th>
                    <th className="py-2.5 px-3 text-right">Cobertura</th>
                    <th className="py-2.5 px-3 text-right">Déficits</th>
                    <th className="py-2.5 px-3 text-right">Domingos</th>
                    <th className="py-2.5 px-3 text-right">Violações</th>
                    <th className="py-2.5 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {allScenarios.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        Nenhuma simulação executada nesta organização.
                      </td>
                    </tr>
                  ) : (
                    allScenarios.map((sc) => (
                      <tr key={sc.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900">{sc.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {sc.unitName} · {sc.engineStatus === 'infeasible' ? 'Inviável' : 'Concluído'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {sc.summaryMetrics?.totalPlannedHours ?? 0}h
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {sc.summaryMetrics?.averageCoveragePct ?? 0}%
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {sc.summaryMetrics?.totalDeficitSlots ?? 0}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {sc.summaryMetrics?.sundayFairnessScore ?? 0}%
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {sc.summaryMetrics?.mandatoryViolationsCount ?? 0}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-2">
                          <button
                            onClick={() => handleDuplicate(sc.id)}
                            title="Duplicar"
                            className="p-1 text-slate-500 hover:text-blue-900"
                          >
                            <Copy className="w-3.5 h-3.5 inline" />
                          </button>
                          <button
                            onClick={() => handleDelete(sc.id)}
                            title="Excluir"
                            className="p-1 text-slate-500 hover:text-red-700"
                          >
                            <Trash2 className="w-3.5 h-3.5 inline" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
