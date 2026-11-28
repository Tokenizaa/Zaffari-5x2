import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  Organization,
  ScheduleAssignment,
  SchedulePeriod,
  ScheduleScenario,
  ScheduleValidation,
} from '../types/smartshift';

interface SchedulesPageProps {
  organization: Organization | undefined;
}

export function SchedulesPage({ organization }: SchedulesPageProps) {
  const [periods, setPeriods] = useState<SchedulePeriod[]>([]);
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>('');
  const [scenario, setScenario] = useState<ScheduleScenario | null>(null);
  const [sectorFilter, setSectorFilter] = useState('');
  const [viewMode, setViewMode] = useState<'week' | 'month'>('week');
  const [editingCell, setEditingCell] = useState<ScheduleAssignment | null>(null);
  const [editForm, setEditForm] = useState({
    assignmentType: 'work' as ScheduleAssignment['assignmentType'],
    shiftStart: '08:00',
    shiftEnd: '17:00',
    breakStart: '12:00',
    breakEnd: '13:00',
    breakMinutes: 60,
  });

  async function loadPeriods() {
    if (!organization) return;
    const list = await apiFetch<SchedulePeriod[]>(`/schedules/periods?organizationId=${organization.id}`);
    setPeriods(list);
    const firstSc = list.flatMap((p) => p.scenarios || [])[0];
    if (firstSc && !selectedScenarioId) {
      setSelectedScenarioId(firstSc.id);
    }
  }

  async function loadScenarioDetail(id: string) {
    if (!id) {
      setScenario(null);
      return;
    }
    const detail = await apiFetch<ScheduleScenario>(`/schedules/scenarios/${id}`);
    setScenario(detail);
  }

  useEffect(() => {
    setSelectedScenarioId('');
    setScenario(null);
    loadPeriods();
  }, [organization?.id]);

  useEffect(() => {
    if (selectedScenarioId) loadScenarioDetail(selectedScenarioId);
  }, [selectedScenarioId]);

  const allScenarios = periods.flatMap((p) =>
    (p.scenarios || []).map((s) => ({ ...s, periodName: p.name }))
  );

  const assignments = scenario?.assignments || [];
  const filteredAssignments = sectorFilter
    ? assignments.filter((a) => a.sectorName === sectorFilter)
    : assignments;

  const allDates = Array.from(new Set(filteredAssignments.map((a) => a.workDate))).sort();
  const visibleDates = viewMode === 'week' ? allDates.slice(0, 7) : allDates;
  const sectors = Array.from(new Set(assignments.map((a) => a.sectorName || ''))).filter(Boolean);

  const empMap = new Map<string, { name: string; sector: string; byDate: Map<string, ScheduleAssignment> }>();
  for (const a of filteredAssignments) {
    const entry = empMap.get(a.employeeId) || {
      name: a.employeeName || '',
      sector: a.sectorName || '',
      byDate: new Map(),
    };
    entry.byDate.set(a.workDate, a);
    empMap.set(a.employeeId, entry);
  }

  function openCellEditor(a: ScheduleAssignment) {
    setEditingCell(a);
    setEditForm({
      assignmentType: a.assignmentType,
      shiftStart: a.shiftStart || '08:00',
      shiftEnd: a.shiftEnd || '17:00',
      breakStart: a.breakStart || '12:00',
      breakEnd: a.breakEnd || '13:00',
      breakMinutes: a.breakMinutes || 60,
    });
  }

  async function saveManualOverride(e: React.FormEvent) {
    e.preventDefault();
    if (!editingCell) return;
    await apiFetch<{ validations: ScheduleValidation[] }>(
      `/schedules/assignments/${editingCell.id}`,
      {
        method: 'PUT',
        body: JSON.stringify(editForm),
      }
    );
    setEditingCell(null);
    if (selectedScenarioId) loadScenarioDetail(selectedScenarioId);
  }

  const mandatoryViolations = (scenario?.validations || []).filter(
    (v) => v.severity === 'mandatory_violation'
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Calendário Visual de Escalas 5x2 e Ajustes Manuais
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Clique em qualquer dia para ajustar turno ou folga. Toda alteração executa revalidação trabalhista e grava histórico.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedScenarioId}
            onChange={(e) => setSelectedScenarioId(e.target.value)}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md min-w-[240px]"
          >
            <option value="">Selecionar cenário gerado...</option>
            {allScenarios.map((s) => (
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
            <button
              onClick={() => setViewMode('week')}
              className={`px-2.5 py-1 text-xs font-medium rounded ${
                viewMode === 'week' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Semanal
            </button>
            <button
              onClick={() => setViewMode('month')}
              className={`px-2.5 py-1 text-xs font-medium rounded ${
                viewMode === 'month' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Período completo
            </button>
          </div>
        </div>
      </div>

      {/* Compliance banner */}
      {scenario && (
        <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 text-xs">
            {mandatoryViolations.length === 0 ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                <CheckCircle2 className="w-4 h-4" />
                Nenhuma violação obrigatória detectada
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-red-700 font-medium">
                <AlertTriangle className="w-4 h-4" />
                {mandatoryViolations.length} violação(ões) trabalhista(s) obrigatória(s)
              </span>
            )}
            <span className="text-slate-300">·</span>
            <span className="text-slate-600">
              Motor: <span className="font-mono">{scenario.engineUsed}</span>
            </span>
          </div>

          <div className="flex items-center gap-4 text-xs text-slate-600">
            <span>
              <span className="inline-block w-2.5 h-2.5 rounded-xs bg-blue-100 border border-blue-300 mr-1.5" />
              Trabalho
            </span>
            <span>
              <span className="inline-block w-2.5 h-2.5 rounded-xs bg-emerald-100 border border-emerald-300 mr-1.5" />
              Folga 5x2
            </span>
            <span>
              <span className="inline-block w-2.5 h-2.5 rounded-xs bg-amber-100 border border-amber-300 mr-1.5" />
              Férias / Afastamento
            </span>
            <span>
              <span className="inline-block w-2.5 h-2.5 rounded-xs bg-slate-200 border border-slate-300 mr-1.5" />
              Feriado fechado
            </span>
          </div>
        </div>
      )}

      {!scenario ? (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-500">
          Nenhum cenário selecionado. Execute uma otimização em "Simulador 5x2" para gerar escalas.
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-3 sticky left-0 bg-slate-50 min-w-[200px]">Colaborador</th>
                  {visibleDates.map((d) => {
                    const dayName = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'][
                      new Date(d + 'T12:00:00Z').getUTCDay()
                    ];
                    return (
                      <th key={d} className="py-2.5 px-2 text-center font-mono min-w-[100px]">
                        <div>{dayName}</div>
                        <div className="text-[11px] text-slate-400">{d.slice(5)}</div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {Array.from(empMap.entries()).map(([empId, emp]) => (
                  <tr key={empId} className="hover:bg-slate-50/50">
                    <td className="py-2 px-3 sticky left-0 bg-white border-r border-slate-100">
                      <div className="font-medium text-slate-900">{emp.name}</div>
                      <div className="text-[11px] text-slate-500">{emp.sector}</div>
                    </td>
                    {visibleDates.map((d) => {
                      const cell = emp.byDate.get(d);
                      if (!cell) return <td key={d} className="p-1.5 text-center text-slate-300">—</td>;

                      const cls =
                        cell.assignmentType === 'work'
                          ? 'bg-blue-50/80 border-blue-200 text-blue-950 hover:bg-blue-100/70'
                          : cell.assignmentType === 'rest'
                            ? 'bg-emerald-50/80 border-emerald-200 text-emerald-900 hover:bg-emerald-100/70'
                            : cell.assignmentType === 'holiday_off'
                              ? 'bg-slate-100 border-slate-200 text-slate-700'
                              : 'bg-amber-50 border-amber-200 text-amber-900';

                      return (
                        <td key={d} className="p-1">
                          <button
                            onClick={() => openCellEditor(cell)}
                            className={`w-full px-1.5 py-1.5 rounded border text-center transition-colors ${cls}`}
                          >
                            {cell.assignmentType === 'work' ? (
                              <>
                                <div className="font-mono font-medium tabular-nums">
                                  {cell.shiftStart}–{cell.shiftEnd}
                                </div>
                                <div className="text-[10px] text-slate-500 font-mono">
                                  Int: {cell.breakStart || '--'}
                                  {cell.isManualOverride ? ' *' : ''}
                                </div>
                              </>
                            ) : (
                              <div className="font-medium py-1">
                                {cell.assignmentType === 'rest'
                                  ? 'Folga'
                                  : cell.assignmentType === 'vacation'
                                    ? 'Férias'
                                    : cell.assignmentType === 'absence'
                                      ? 'Afast.'
                                      : 'Feriado'}
                              </div>
                            )}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Violations drawer list */}
      {mandatoryViolations.length > 0 && (
        <div className="bg-white border border-red-200 rounded-lg p-4 space-y-2">
          <h3 className="text-xs font-semibold text-red-800">Conflitos Trabalhistas Ativos</h3>
          {mandatoryViolations.map((v, i) => (
            <div key={i} className="text-xs text-red-700">
              <span className="font-mono font-semibold">{v.ruleCode}</span> · {v.message}
            </div>
          ))}
        </div>
      )}

      {/* Manual edit modal */}
      {editingCell && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={saveManualOverride}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4"
          >
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                Ajuste Manual — {editingCell.employeeName}
              </h3>
              <p className="text-xs text-slate-500 font-mono mt-0.5">Data: {editingCell.workDate}</p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Situação do dia</label>
              <select
                value={editForm.assignmentType}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    assignmentType: e.target.value as ScheduleAssignment['assignmentType'],
                  })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              >
                <option value="work">Trabalho</option>
                <option value="rest">Folga Semanal (5x2)</option>
                <option value="vacation">Férias</option>
                <option value="absence">Afastamento</option>
                <option value="holiday_off">Feriado</option>
              </select>
            </div>

            {editForm.assignmentType === 'work' && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Entrada</label>
                    <input
                      type="time"
                      value={editForm.shiftStart}
                      onChange={(e) => setEditForm({ ...editForm, shiftStart: e.target.value })}
                      className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Saída</label>
                    <input
                      type="time"
                      value={editForm.shiftEnd}
                      onChange={(e) => setEditForm({ ...editForm, shiftEnd: e.target.value })}
                      className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded-md"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Início Intervalo</label>
                    <input
                      type="time"
                      value={editForm.breakStart}
                      onChange={(e) => setEditForm({ ...editForm, breakStart: e.target.value })}
                      className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Fim Intervalo</label>
                    <input
                      type="time"
                      value={editForm.breakEnd}
                      onChange={(e) => setEditForm({ ...editForm, breakEnd: e.target.value })}
                      className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Duração (min)</label>
                    <input
                      type="number"
                      value={editForm.breakMinutes}
                      onChange={(e) => setEditForm({ ...editForm, breakMinutes: Number(e.target.value) })}
                      className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                    />
                  </div>
                </div>
              </>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingCell(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-blue-900 rounded-md"
              >
                Salvar e Revalidar
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
