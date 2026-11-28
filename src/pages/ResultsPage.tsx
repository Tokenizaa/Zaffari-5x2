import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  ChevronDown,
  FileText,
  FileSpreadsheet,
  Search,
  AlertTriangle,
  CheckCircle2,
  X,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type { ScheduleAssignment } from '../types/smartshift';
import type { ScheduleRunRecord } from '../types/zaffari5x2';
import { computeWorkedMinutes } from '../engine/laborEngine';
import { exportScheduleToExcel, exportScheduleToPdf } from '../lib/spreadsheet';

interface ResultsPageProps {
  run: ScheduleRunRecord | null;
  onUpdateAssignment: (updatedAssignment: ScheduleAssignment) => void;
  onBackToGenerate: () => void;
}

type ResultSubTab = 'grid' | 'compare' | 'coverage' | 'compliance';

const DAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export function ResultsPage({ run, onUpdateAssignment, onBackToGenerate }: ResultsPageProps) {
  const [subTab, setSubTab] = useState<ResultSubTab>('grid');
  const [search, setSearch] = useState('');
  const [sectorFilter, setSectorFilter] = useState('all');
  const [weekIndex, setWeekIndex] = useState(0);
  const [onlyDeficits, setOnlyDeficits] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [editingCell, setEditingCell] = useState<ScheduleAssignment | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setWeekIndex(0);
    setEditingCell(null);
  }, [run?.id]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const dates = run?.input.dates || [];
  const totalWeeks = Math.max(1, Math.ceil(dates.length / 7));
  const visibleDates = dates.slice(weekIndex * 7, (weekIndex + 1) * 7);

  const sectorOptions = useMemo(() => {
    if (!run) return [];
    return Array.from(new Set(run.input.employees.map((e) => e.sectorName || e.sectorId))).filter(Boolean);
  }, [run]);

  const assignmentIndex = useMemo(() => {
    const map = new Map<string, ScheduleAssignment>();
    if (!run) return map;
    for (const a of run.result.assignments) {
      map.set(`${a.employeeId}::${a.workDate}`, a);
    }
    return map;
  }, [run]);

  const filteredEmployees = useMemo(() => {
    if (!run) return [];
    const q = search.trim().toLowerCase();
    return run.input.employees.filter((emp) => {
      const sec = emp.sectorName || emp.sectorId;
      if (sectorFilter !== 'all' && sec !== sectorFilter) return false;
      if (
        q &&
        !emp.fullName.toLowerCase().includes(q) &&
        !emp.registrationCode.toLowerCase().includes(q) &&
        !sec.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [run, search, sectorFilter]);

  if (!run) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-10 text-center max-w-lg mx-auto my-8">
        <h2 className="font-display text-lg font-semibold text-slate-900">
          Nenhuma escala gerada nesta sessão
        </h2>
        <p className="text-sm text-slate-600 mt-2">
          Importe uma planilha na aba Gerar escala e clique em GERAR NOVA ESCALA para conferir a distribuição 5x2.
        </p>
        <button
          type="button"
          onClick={onBackToGenerate}
          className="mt-5 inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-900 hover:bg-blue-800 rounded-md"
        >
          <ArrowLeft className="w-4 h-4" />
          Ir para Gerar escala
        </button>
      </div>
    );
  }

  const mandatoryViolations = run.result.validations.filter(
    (v) => v.severity === 'mandatory_violation' && !v.resolved
  );
  const exportBlocked = mandatoryViolations.length > 0 || run.result.status === 'infeasible';
  const periodLabel = `${run.startDate} a ${run.endDate}`;

  async function handleExportExcel() {
    if (!run || exportBlocked) return;
    setExporting(true);
    setExportOpen(false);
    try {
      await exportScheduleToExcel({
        unitName: run.unitName,
        periodLabel,
        dates: run.input.dates,
        assignments: run.result.assignments,
        coverage: run.result.coverage,
        validations: run.result.validations,
        sectors: run.input.sectors,
        operatingHours: run.input.operatingHours,
      });
    } finally {
      setExporting(false);
    }
  }

  function handleExportPdf() {
    if (!run || exportBlocked) return;
    setExportOpen(false);
    exportScheduleToPdf({
      unitName: run.unitName,
      periodLabel,
      dates: run.input.dates,
      assignments: run.result.assignments,
      validations: run.result.validations,
    });
  }

  function saveInlineEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingCell) return;

    if (editingCell.assignmentType !== 'work') {
      onUpdateAssignment({
        ...editingCell,
        shiftStart: null,
        shiftEnd: null,
        breakStart: null,
        breakEnd: null,
        breakMinutes: 0,
        workedMinutes: 0,
        isManualOverride: true,
      });
    } else {
      const brkMins =
        editingCell.breakStart && editingCell.breakEnd
          ? computeWorkedMinutes(editingCell.breakStart, editingCell.breakEnd, 0)
          : editingCell.breakMinutes || 60;
      const worked = computeWorkedMinutes(editingCell.shiftStart, editingCell.shiftEnd, brkMins);
      onUpdateAssignment({
        ...editingCell,
        breakMinutes: brkMins,
        workedMinutes: worked,
        isManualOverride: true,
      });
    }
    setEditingCell(null);
  }

  const filteredCoverage = run.result.coverage.filter((c) => {
    if (onlyDeficits && c.deficit === 0) return false;
    if (sectorFilter !== 'all' && c.sectorName !== sectorFilter) return false;
    return true;
  });

  return (
    <div className="space-y-5">
      {/* Header + Single Export Dropdown Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
            Resultados — {run.unitName}
          </h1>
          <p className="text-sm text-slate-600 mt-1 font-mono tabular-nums">
            Período: {run.startDate} a {run.endDate} · Origem: {run.importedFileName}
          </p>
        </div>

        <div className="relative shrink-0" ref={dropdownRef}>
          <button
            type="button"
            disabled={exportBlocked || exporting}
            onClick={() => setExportOpen((o) => !o)}
            title={
              exportBlocked
                ? 'Resolva todas as violações trabalhistas obrigatórias antes de exportar'
                : 'Exportar escala gerada'
            }
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-900 hover:bg-blue-800 disabled:bg-slate-300 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            {exporting ? 'GERANDO ARQUIVO...' : 'EXPORTAR ESCALA'}
            <ChevronDown className="w-4 h-4" />
          </button>

          {exportOpen && !exportBlocked && (
            <div className="absolute right-0 mt-1.5 w-52 bg-white border border-slate-200 rounded-md shadow-lg py-1 z-30">
              <button
                type="button"
                onClick={handleExportPdf}
                className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 text-left"
              >
                <FileText className="w-4 h-4 text-red-700 shrink-0" />
                Baixar em PDF
              </button>
              <button
                type="button"
                onClick={handleExportExcel}
                className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 text-left"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
                Baixar em Excel
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Blocking or Warning Banner */}
      {exportBlocked && (
        <div className="flex items-start gap-2.5 p-3.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <strong>Exportação bloqueada:</strong> existem {mandatoryViolations.length} violação(ões) trabalhista(s) obrigatória(s) ou inviabilidade. Clique em uma célula da grade para ajustar manualmente ou revise a aba <strong>Validações</strong>.
          </div>
        </div>
      )}

      {/* Compact Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="bg-white border border-slate-200 rounded-md px-4 py-3">
          <div className="text-xs text-slate-500">Colaboradores</div>
          <div className="font-mono tabular-nums text-xl font-bold text-slate-900 mt-0.5">
            {run.employeeCount}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-md px-4 py-3">
          <div className="text-xs text-slate-500">Horas planejadas</div>
          <div className="font-mono tabular-nums text-xl font-bold text-slate-900 mt-0.5">
            {run.result.metrics.totalPlannedHours}h
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-md px-4 py-3">
          <div className="text-xs text-slate-500">Cobertura média</div>
          <div className="font-mono tabular-nums text-xl font-bold text-slate-900 mt-0.5">
            {run.result.metrics.averageCoveragePct}%
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-md px-4 py-3">
          <div className="text-xs text-slate-500">Faixas com déficit</div>
          <div
            className={`font-mono tabular-nums text-xl font-bold mt-0.5 ${
              run.result.metrics.totalDeficitSlots > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {run.result.metrics.totalDeficitSlots}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-md px-4 py-3">
          <div className="text-xs text-slate-500">Violações obrigatórias</div>
          <div
            className={`font-mono tabular-nums text-xl font-bold mt-0.5 ${
              mandatoryViolations.length > 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            {mandatoryViolations.length}
          </div>
        </div>
      </div>

      {/* Sub-tabs & Filters */}
      <div className="bg-white border border-slate-200 rounded-lg">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto">
            {(
              [
                ['grid', 'Nova Escala 5x2'],
                ['compare', 'Comparativo 6x1 vs 5x2'],
                ['coverage', `Cobertura (${run.result.metrics.totalDeficitSlots} déficits)`],
                ['compliance', `Validações (${run.result.validations.length})`],
              ] as Array<[ResultSubTab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSubTab(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                  subTab === key
                    ? 'bg-blue-900 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(subTab === 'grid' || subTab === 'compare') && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar colaborador..."
                  className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-blue-900 w-44"
                />
              </div>
            )}

            <select
              value={sectorFilter}
              onChange={(e) => setSectorFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-800"
            >
              <option value="all">Todos os setores</option>
              {sectorOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            {subTab === 'grid' && totalWeeks > 1 && (
              <div className="flex items-center gap-1 border border-slate-300 rounded-md px-1.5 py-1 text-xs font-mono tabular-nums">
                <button
                  type="button"
                  disabled={weekIndex === 0}
                  onClick={() => setWeekIndex((w) => Math.max(0, w - 1))}
                  className="p-0.5 text-slate-600 disabled:opacity-30"
                  aria-label="Semana anterior"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="px-1.5">
                  Sem {weekIndex + 1}/{totalWeeks}
                </span>
                <button
                  type="button"
                  disabled={weekIndex >= totalWeeks - 1}
                  onClick={() => setWeekIndex((w) => Math.min(totalWeeks - 1, w + 1))}
                  className="p-0.5 text-slate-600 disabled:opacity-30"
                  aria-label="Próxima semana"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {subTab === 'coverage' && (
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer ml-1">
                <input
                  type="checkbox"
                  checked={onlyDeficits}
                  onChange={(e) => setOnlyDeficits(e.target.checked)}
                  className="accent-blue-900"
                />
                Somente déficits
              </label>
            )}
          </div>
        </div>

        {/* Inline Edit Drawer Bar when a Cell is Clicked */}
        {editingCell && (
          <form
            onSubmit={saveInlineEdit}
            className="px-4 py-3 bg-blue-50/70 border-b border-blue-200 flex flex-wrap items-end gap-3 text-xs"
          >
            <div>
              <div className="font-semibold text-slate-900">
                Ajuste manual: {editingCell.employeeName} ({editingCell.workDate})
              </div>
              <div className="text-[11px] text-slate-600">
                Revalidação CLT / 5x2 executada automaticamente ao salvar.
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-700 mb-1">Situação</label>
              <select
                value={editingCell.assignmentType}
                onChange={(e) =>
                  setEditingCell({
                    ...editingCell,
                    assignmentType: e.target.value as ScheduleAssignment['assignmentType'],
                    shiftStart: editingCell.shiftStart || '08:00',
                    shiftEnd: editingCell.shiftEnd || '17:00',
                    breakStart: editingCell.breakStart || '12:00',
                    breakEnd: editingCell.breakEnd || '13:00',
                  })
                }
                className="px-2 py-1.5 bg-white border border-slate-300 rounded text-xs"
              >
                <option value="work">Trabalho</option>
                <option value="rest">Folga 5x2</option>
                <option value="holiday_off">Feriado / Fechada</option>
              </select>
            </div>

            {editingCell.assignmentType === 'work' && (
              <>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Entrada</label>
                  <input
                    type="time"
                    value={editingCell.shiftStart || ''}
                    onChange={(e) => setEditingCell({ ...editingCell, shiftStart: e.target.value })}
                    className="px-2 py-1.5 bg-white border border-slate-300 rounded font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Saída</label>
                  <input
                    type="time"
                    value={editingCell.shiftEnd || ''}
                    onChange={(e) => setEditingCell({ ...editingCell, shiftEnd: e.target.value })}
                    className="px-2 py-1.5 bg-white border border-slate-300 rounded font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Int. Início</label>
                  <input
                    type="time"
                    value={editingCell.breakStart || ''}
                    onChange={(e) => setEditingCell({ ...editingCell, breakStart: e.target.value })}
                    className="px-2 py-1.5 bg-white border border-slate-300 rounded font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Int. Fim</label>
                  <input
                    type="time"
                    value={editingCell.breakEnd || ''}
                    onChange={(e) => setEditingCell({ ...editingCell, breakEnd: e.target.value })}
                    className="px-2 py-1.5 bg-white border border-slate-300 rounded font-mono tabular-nums"
                  />
                </div>
              </>
            )}

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-900 hover:bg-blue-800 rounded"
              >
                Aplicar ajuste
              </button>
              <button
                type="button"
                onClick={() => setEditingCell(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900"
                aria-label="Cancelar edição"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </form>
        )}

        {/* TAB 1: Grid Employee x Day */}
        {subTab === 'grid' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3 font-semibold text-slate-700 sticky left-0 bg-slate-50 z-10 min-w-[200px]">
                    Funcionário
                  </th>
                  <th className="py-2.5 px-3 font-semibold text-slate-700 min-w-[120px]">Setor</th>
                  {visibleDates.map((d) => {
                    const utcDay = new Date(d + 'T12:00:00Z').getUTCDay();
                    return (
                      <th
                        key={d}
                        className="py-2.5 px-2.5 font-semibold text-slate-700 font-mono tabular-nums text-center min-w-[110px]"
                      >
                        {DAY_SHORT[utcDay]} {d.slice(8)}/{d.slice(5, 7)}
                      </th>
                    );
                  })}
                  <th className="py-2.5 px-3 font-semibold text-slate-700 text-right font-mono">
                    Horas (sem)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEmployees.map((emp) => {
                  const weekWorkedMins = visibleDates.reduce((acc, d) => {
                    const a = assignmentIndex.get(`${emp.id}::${d}`);
                    return acc + (a?.workedMinutes || 0);
                  }, 0);
                  return (
                    <tr key={emp.id} className="hover:bg-slate-50/70">
                      <td className="py-2 px-3 sticky left-0 bg-white z-10 border-r border-slate-100">
                        <div className="font-medium text-slate-900 truncate max-w-[210px]">
                          {emp.fullName}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400">
                          Mat. {emp.registrationCode}
                        </div>
                      </td>
                      <td className="py-2 px-3 text-slate-700 whitespace-nowrap">
                        {emp.sectorName || emp.sectorId}
                      </td>
                      {visibleDates.map((d) => {
                        const cell = assignmentIndex.get(`${emp.id}::${d}`);
                        if (!cell) {
                          return (
                            <td key={d} className="py-2 px-2 text-center text-slate-400">
                              —
                            </td>
                          );
                        }
                        const isSelected = editingCell?.id === cell.id;
                        return (
                          <td key={d} className="py-1.5 px-1.5 text-center">
                            <button
                              type="button"
                              onClick={() => setEditingCell(cell)}
                              className={`w-full px-2 py-1.5 rounded text-center transition-colors border ${
                                isSelected
                                  ? 'border-blue-900 bg-blue-50'
                                  : cell.assignmentType === 'work'
                                    ? 'border-slate-200 bg-white hover:border-blue-400'
                                    : cell.assignmentType === 'rest'
                                      ? 'border-emerald-200 bg-emerald-50/60 text-emerald-800 hover:border-emerald-400'
                                      : 'border-amber-200 bg-amber-50/60 text-amber-800'
                              }`}
                            >
                              {cell.assignmentType === 'work' ? (
                                <div>
                                  <div className="font-mono tabular-nums font-semibold text-slate-900">
                                    {cell.shiftStart}–{cell.shiftEnd}
                                  </div>
                                  <div className="text-[10px] font-mono tabular-nums text-slate-500">
                                    Int {cell.breakStart || '--'}
                                    {cell.isManualOverride ? ' *' : ''}
                                  </div>
                                </div>
                              ) : (
                                <div className="font-medium text-[11px]">
                                  {cell.assignmentType === 'rest' ? 'Folga' : 'Feriado'}
                                </div>
                              )}
                            </button>
                          </td>
                        );
                      })}
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-800">
                        {(weekWorkedMins / 60).toFixed(1)}h
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 2: Original 6x1 vs New 5x2 Comparison */}
        {subTab === 'compare' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3 font-semibold text-slate-700">Colaborador</th>
                  <th className="py-2.5 px-3 font-semibold text-slate-700">Setor</th>
                  <th className="py-2.5 px-3 font-semibold text-slate-700">Turno original (6x1)</th>
                  <th className="py-2.5 px-3 font-semibold text-slate-700">Folgas originais</th>
                  <th className="py-2.5 px-3 font-semibold text-slate-700">Novo turno (5x2)</th>
                  <th className="py-2.5 px-3 font-semibold text-slate-700">Folgas 5x2 no período</th>
                  <th className="py-2.5 px-3 font-semibold text-slate-700 text-right font-mono">
                    Total horas
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEmployees.map((emp) => {
                  const orig = run.importedEmployees.find(
                    (ie) => ie.registrationCode === emp.registrationCode && ie.fullName === emp.fullName
                  );
                  const empAssignments = run.result.assignments.filter((a) => a.employeeId === emp.id);
                  const workShifts = empAssignments.filter((a) => a.assignmentType === 'work');
                  const restDates = empAssignments
                    .filter((a) => a.assignmentType === 'rest' || a.assignmentType === 'holiday_off')
                    .map((a) => {
                      const d = new Date(a.workDate + 'T12:00:00Z').getUTCDay();
                      return `${DAY_SHORT[d]} ${a.workDate.slice(8)}/${a.workDate.slice(5, 7)}`;
                    });
                  const totalMins = empAssignments.reduce((acc, a) => acc + a.workedMinutes, 0);
                  const sampleShift = workShifts[0];

                  return (
                    <tr key={emp.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-medium text-slate-900">{emp.fullName}</td>
                      <td className="py-2.5 px-3 text-slate-700">{emp.sectorName || emp.sectorId}</td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                        {emp.habitualStart}–{emp.habitualEnd}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">
                        {orig?.currentRestDays.length ? orig.currentRestDays.join(', ') : '1 folga/sem'}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-900 font-medium">
                        {sampleShift ? `${sampleShift.shiftStart}–${sampleShift.shiftEnd}` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-emerald-800 font-medium">
                        {restDates.join(' · ') || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {(totalMins / 60).toFixed(1)}h
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 3: Operational Coverage */}
        {subTab === 'coverage' && (
          <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 sticky top-0">
                <tr>
                  <th className="py-2.5 px-3 font-semibold text-slate-700">Data</th>
                  <th className="py-2.5 px-3 font-semibold text-slate-700">Setor</th>
                  <th className="py-2.5 px-3 font-semibold text-slate-700">Faixa horária</th>
                  <th className="py-2.5 px-3 font-semibold text-slate-700 text-right font-mono">Ativos</th>
                  <th className="py-2.5 px-3 font-semibold text-slate-700 text-right font-mono">Em intervalo</th>
                  <th className="py-2.5 px-3 font-semibold text-slate-700 text-right font-mono">Mínimo</th>
                  <th className="py-2.5 px-3 font-semibold text-slate-700 text-right font-mono">Ideal</th>
                  <th className="py-2.5 px-3 font-semibold text-slate-700 text-right font-mono">Déficit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCoverage.map((c, idx) => (
                  <tr key={`${c.sectorId}-${c.workDate}-${c.slotStart}-${idx}`} className="hover:bg-slate-50">
                    <td className="py-2 px-3 font-mono tabular-nums text-slate-700">
                      {c.dayLabel} {c.workDate}
                    </td>
                    <td className="py-2 px-3 font-medium text-slate-900">{c.sectorName}</td>
                    <td className="py-2 px-3 font-mono tabular-nums text-slate-700">
                      {c.slotStart}–{c.slotEnd}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {c.scheduledActive}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-500">
                      {c.onBreak}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                      {c.minRequired}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-500">
                      {c.idealRequired}
                    </td>
                    <td
                      className={`py-2 px-3 text-right font-mono tabular-nums font-semibold ${
                        c.deficit > 0 ? 'text-red-700' : 'text-emerald-700'
                      }`}
                    >
                      {c.deficit > 0 ? `-${c.deficit}` : '0'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 4: Compliance & Infeasibility */}
        {subTab === 'compliance' && (
          <div className="p-4 space-y-4">
            {run.result.infeasibilityReport && (
              <div className="border border-amber-200 bg-amber-50 rounded-md p-4 space-y-2 text-xs text-amber-900">
                <div className="font-semibold">Diagnóstico de capacidade e cobertura 5x2</div>
                <ul className="list-disc pl-5 space-y-1">
                  {run.result.infeasibilityReport.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>
            )}

            {run.result.validations.length === 0 ? (
              <div className="flex items-center gap-2 text-sm text-emerald-700 font-medium py-4">
                <CheckCircle2 className="w-5 h-5" />
                Nenhuma violação trabalhista detectada no período gerado.
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-md">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold text-slate-700">Tipo</th>
                      <th className="py-2.5 px-3 font-semibold text-slate-700">Regra</th>
                      <th className="py-2.5 px-3 font-semibold text-slate-700">Colaborador</th>
                      <th className="py-2.5 px-3 font-semibold text-slate-700">Data</th>
                      <th className="py-2.5 px-3 font-semibold text-slate-700">Descrição</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {run.result.validations.map((v, idx) => (
                      <tr key={idx}>
                        <td
                          className={`py-2 px-3 font-semibold whitespace-nowrap ${
                            v.severity === 'mandatory_violation'
                              ? 'text-red-700'
                              : v.severity === 'pending_legal_validation'
                                ? 'text-amber-700'
                                : 'text-slate-700'
                          }`}
                        >
                          {v.severity === 'mandatory_violation'
                            ? 'Obrigatória'
                            : v.severity === 'pending_legal_validation'
                              ? 'Validação jurídica'
                              : 'Aviso'}
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-700 whitespace-nowrap">
                          {v.ruleCode}
                        </td>
                        <td className="py-2 px-3 text-slate-900">{v.employeeName || 'Geral'}</td>
                        <td className="py-2 px-3 font-mono tabular-nums text-slate-600">
                          {v.workDate || '—'}
                        </td>
                        <td className="py-2 px-3 text-slate-700">{v.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
