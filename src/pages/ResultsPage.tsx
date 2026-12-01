import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  ChevronDown,
  FileText,
  FileSpreadsheet,
  Search,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Trash2,
  HelpCircle,
} from 'lucide-react';
import type { CoverageSlotMetric, GenerationStatus, ScheduleAssignment } from '../types/smartshift';
import type { ScheduleRunRecord } from '../types/zaffari5x2';
import { computeWorkedMinutes } from '../engine/laborEngine';
import { finalizeLocalSolution } from '../engine/optimizerEngine';
import { exportScheduleToExcel, exportScheduleToPdf } from '../lib/spreadsheet';

interface ResultsPageProps {
  run: ScheduleRunRecord | null;
  history: ScheduleRunRecord[];
  activeRunId: string | null;
  onUpdateAssignment: (updatedAssignment: ScheduleAssignment) => void;
  onOpenRun: (runId: string) => void;
  onDeleteRun: (runId: string) => void;
  onClearDemo: () => void;
  onBackToGenerate: () => void;
  onOpenHelp?: (moduleId: number) => void;
}

type ResultSubTab = 'grid' | 'coverage' | 'compare' | 'compliance' | 'history';

const DAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export function getGenerationStatusLabel(status: GenerationStatus): string {
  switch (status) {
    case 'valid':
      return 'Solução válida';
    case 'valid_with_caveats':
      return 'Solução válida com ressalvas';
    case 'incomplete':
      return 'Escala incompleta';
    case 'invalid':
      return 'Escala inválida';
    case 'infeasible':
      return 'Solução inviável';
    case 'insufficient_data':
      return 'Dados insuficientes';
    case 'error':
      return 'Erro no processamento';
  }
}

export interface CoverageSummary {
  percentage: number | null;
  detail: string;
}

export function summarizeCoverage(
  coverage: ReadonlyArray<Pick<CoverageSlotMetric, 'deficit' | 'hasConfiguredRequirements' | 'isClosedDay'>>,
  unconfiguredSectors: readonly string[] = []
): CoverageSummary {
  const configuredSlots = coverage.filter(
    (slot) => slot.hasConfiguredRequirements !== false && !slot.isClosedDay
  );
  if (configuredSlots.length === 0) {
    return { percentage: null, detail: 'Sem demanda configurada' };
  }

  const metSlots = configuredSlots.filter((slot) => slot.deficit === 0).length;
  return {
    percentage: Math.round((metSlots / configuredSlots.length) * 100),
    detail: unconfiguredSectors.length > 0
      ? `${unconfiguredSectors.length} setor(es) sem demanda`
      : `${configuredSlots.filter((slot) => slot.deficit > 0).length} déficit(s)`,
  };
}

export function getIncompleteCoverageMessage(
  totalDeficitSlots: number,
  unconfiguredSectors: readonly string[]
): string {
  if (totalDeficitSlots > 0) {
    return `Os horários e as folgas respeitam as regras obrigatórias. Porém, faltam funcionários em ${totalDeficitSlots} períodos da semana.`;
  }
  if (unconfiguredSectors.length > 0) {
    return `A demanda mínima ainda não foi configurada para: ${unconfiguredSectors.join(', ')}. Configure o mínimo e o ideal por faixa horária em Configurações para avaliar a cobertura.`;
  }
  return 'A cobertura mínima não foi confirmada para este período. Revise as configurações da loja e as validações.';
}

export function ResultsPage({
  run,
  history,
  activeRunId,
  onUpdateAssignment,
  onOpenRun,
  onDeleteRun,
  onClearDemo,
  onBackToGenerate,
  onOpenHelp,
}: ResultsPageProps) {
  const [subTab, setSubTab] = useState<ResultSubTab>('grid');
  const [search, setSearch] = useState('');
  const [sectorFilter, setSectorFilter] = useState('all');
  const [weekIndex, setWeekIndex] = useState(0);
  const [onlyDeficits, setOnlyDeficits] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [editingCell, setEditingCell] = useState<ScheduleAssignment | null>(null);
  const [selectedCoverage, setSelectedCoverage] = useState<CoverageSlotMetric | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setWeekIndex(0);
    setEditingCell(null);
    setSelectedCoverage(null);
    if (run) {
      setSubTab((prev) => (prev === 'history' ? 'grid' : prev));
    }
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

  // Live impact preview for manual cell edit BEFORE saving
  const liveEditPreview = useMemo(() => {
    if (!run || !editingCell) return null;
    const candidate: ScheduleAssignment =
      editingCell.assignmentType !== 'work'
        ? {
            ...editingCell,
            shiftStart: null,
            shiftEnd: null,
            breakStart: null,
            breakEnd: null,
            breakMinutes: 0,
            workedMinutes: 0,
            isManualOverride: true,
          }
        : (() => {
            const hasStart = Boolean(editingCell.breakStart);
            const hasEnd = Boolean(editingCell.breakEnd);
            const brkMins =
              hasStart && hasEnd
                ? computeWorkedMinutes(editingCell.breakStart, editingCell.breakEnd, 0)
                : 0;
            const worked = computeWorkedMinutes(editingCell.shiftStart, editingCell.shiftEnd, brkMins);
            return {
              ...editingCell,
              breakMinutes: brkMins,
              workedMinutes: worked,
              isManualOverride: true,
            };
          })();

    const nextAssignments = run.result.assignments.map((a) =>
      a.id === candidate.id ? candidate : a
    );
    const reval = finalizeLocalSolution(run.input, nextAssignments);
    const empMandatory = reval.validations.filter(
      (v) =>
        v.ruleCategory !== 'coverage_operational' &&
        v.severity === 'mandatory_violation' &&
        (v.employeeId === editingCell.employeeId || !v.employeeId)
    );
    return {
      totalMandatory: reval.metrics.mandatoryViolationsCount,
      deltaMandatory: reval.metrics.mandatoryViolationsCount - run.result.metrics.mandatoryViolationsCount,
      totalDeficitSlots: reval.metrics.totalDeficitSlots,
      deltaDeficit: reval.metrics.totalDeficitSlots - run.result.metrics.totalDeficitSlots,
      empViolations: empMandatory,
    };
  }, [run, editingCell]);

  if (!run) {
    return (
      <div className="space-y-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-10 text-center max-w-xl mx-auto my-6">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            Nenhuma escala ativa nesta sessão
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-2">
            Importe uma planilha, cadastre colaboradores em Funcionários ou acione o teste demonstrativo em Gerar escala para visualizar a distribuição 5x2.
          </p>
          <button
            type="button"
            onClick={onBackToGenerate}
            className="mt-5 inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-900 hover:bg-blue-800 dark:bg-blue-700 dark:hover:bg-blue-600 rounded-md"
          >
            <ArrowLeft className="w-4 h-4" />
            Ir para Gerar escala
          </button>
        </div>

        {history.length > 0 && (
          <SessionHistoryTable
            history={history}
            activeRunId={activeRunId}
            onOpenRun={onOpenRun}
            onDeleteRun={onDeleteRun}
          />
        )}
      </div>
    );
  }

  const mandatoryViolations = run.result.validations.filter(
    (v) => v.ruleCategory !== 'coverage_operational' && v.severity === 'mandatory_violation' && !v.resolved
  );
  const pendingLegalValidations = run.result.validations.filter(
    (v) => v.severity === 'pending_legal_validation'
  );
  const statusLabel = getGenerationStatusLabel(run.generationStatus);
  const hasExportableRows = run.result.assignments.length > 0;
  const isInvalidScale =
    run.generationStatus === 'invalid' || mandatoryViolations.length > 0;
  const periodLabel = `${run.startDate} a ${run.endDate}`;
  const unconfiguredSectors = run.result.explainability.unconfiguredSectors || [];
  const coverageSummary = summarizeCoverage(run.result.coverage, unconfiguredSectors);

  async function handleExportExcel(allowInvalidAudit = false) {
    if (!run || !hasExportableRows) return;
    setExportError(null);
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
        isDemo: run.dataMode === 'demo',
        generationStatus: run.generationStatus,
        mandatoryViolationsCount: mandatoryViolations.length,
        allowInvalidAuditExport: allowInvalidAudit,
        generationStatusLabel: statusLabel,
        ruleSummary: run.result.explainability.respectedJourneysSummary,
        strategyLabel: run.result.explainability.selectionCriteria,
        infeasibilityReasons: run.result.infeasibilityReport?.reasons,
      });
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Falha ao gerar arquivo Excel.');
    } finally {
      setExporting(false);
    }
  }

  function handleExportPdf(allowInvalidAudit = false) {
    if (!run || !hasExportableRows) return;
    setExportError(null);
    setExportOpen(false);
    try {
      exportScheduleToPdf({
        unitName: run.unitName,
        periodLabel,
        dates: run.input.dates,
        assignments: run.result.assignments,
        validations: run.result.validations,
        coverage: run.result.coverage,
        isDemo: run.dataMode === 'demo',
        generationStatus: run.generationStatus,
        mandatoryViolationsCount: mandatoryViolations.length,
        allowInvalidAuditExport: allowInvalidAudit,
        generationStatusLabel: statusLabel,
      });
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Falha ao gerar arquivo PDF.');
    }
  }

  const hasPartialBreak =
    Boolean(editingCell) &&
    editingCell!.assignmentType === 'work' &&
    Boolean(editingCell!.breakStart) !== Boolean(editingCell!.breakEnd);

  function saveInlineEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingCell || hasPartialBreak) return;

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
      const hasStart = Boolean(editingCell.breakStart);
      const hasEnd = Boolean(editingCell.breakEnd);
      const brkMins =
        hasStart && hasEnd
          ? computeWorkedMinutes(editingCell.breakStart, editingCell.breakEnd, 0)
          : 0;
      const worked = computeWorkedMinutes(editingCell.shiftStart, editingCell.shiftEnd, brkMins);
      onUpdateAssignment({
        ...editingCell,
        breakStart: hasStart ? editingCell.breakStart : null,
        breakEnd: hasEnd ? editingCell.breakEnd : null,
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

  const coverageCandidates = selectedCoverage
    ? run.result.assignments
        .filter((a) =>
          a.sectorId === selectedCoverage.sectorId &&
          a.workDate === selectedCoverage.workDate &&
          a.assignmentType === 'work'
        )
        .sort((a, b) => (a.shiftStart || '').localeCompare(b.shiftStart || ''))
    : [];

  const coverageMetPct = coverageSummary.percentage;

  return (
    <div className="space-y-5">
      {/* Demo Mode Isolation Banner */}
      {run.dataMode === 'demo' && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 text-xs text-amber-950 dark:text-amber-100 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 rounded-lg">
          <div>
            <strong>MODO DE DEMONSTRAÇÃO — DADOS FICTÍCIOS:</strong> esta escala utiliza colaboradores e setores fictícios exclusivamente para validar o motor 5x2 e a detecção de déficits.
          </div>
          <button
            type="button"
            onClick={onClearDemo}
            className="px-3 py-1.5 text-xs font-semibold text-amber-950 dark:text-amber-100 bg-white dark:bg-slate-900 border border-amber-400 dark:border-amber-700 rounded-md hover:bg-amber-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            Limpar dados demonstrativos
          </button>
        </div>
      )}

      {/* Header + Single Export Dropdown Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            Resultados — {run.unitName}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 font-mono tabular-nums">
            Período: {run.startDate} a {run.endDate} · Origem: {run.sourceLabel}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onOpenHelp && (
            <button
              type="button"
              onClick={() => onOpenHelp(8)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-900 dark:text-blue-400 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              Ajuda
            </button>
          )}
          <div className="relative" ref={dropdownRef}>
            <button
              type="button"
              disabled={!hasExportableRows || exporting}
              onClick={() => setExportOpen((o) => !o)}
            title={
              !hasExportableRows
                ? 'Sem registros gerados para exportação'
                : 'Exportar escala e relatórios'
            }
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-900 hover:bg-blue-800 dark:bg-blue-700 dark:hover:bg-blue-600 disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            {exporting ? 'GERANDO ARQUIVO...' : 'EXPORTAR ESCALA'}
            <ChevronDown className="w-4 h-4" />
          </button>

          {exportOpen && hasExportableRows && (
            <div className="absolute right-0 mt-1.5 w-72 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md shadow-lg py-1.5 z-30">
              {isInvalidScale ? (
                <div className="px-3.5 py-2 space-y-2">
                  <div className="text-xs font-semibold text-red-700 dark:text-red-400">
                    Exportação operacional bloqueada ({statusLabel})
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-snug">
                    Escalas com folgas consecutivas ou violação obrigatória exigem correção antes do uso em loja. Se desejar, gere apenas uma via marcada para auditoria:
                  </p>
                  <button
                    type="button"
                    onClick={() => handleExportPdf(true)}
                    className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-semibold text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded hover:bg-red-100 text-left"
                  >
                    <FileText className="w-4 h-4 shrink-0" />
                    Exportar PDF apenas p/ Auditoria
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportExcel(true)}
                    className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-semibold text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded hover:bg-red-100 text-left"
                  >
                    <FileSpreadsheet className="w-4 h-4 shrink-0" />
                    Exportar Excel apenas p/ Auditoria
                  </button>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => handleExportPdf(false)}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-left"
                  >
                    <FileText className="w-4 h-4 text-red-700 dark:text-red-400 shrink-0" />
                    Baixar em PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportExcel(false)}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-left"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    Baixar em Excel
                  </button>
                </>
              )}
            </div>
          )}
          </div>
        </div>
      </div>

      {exportError && (
        <div className="flex items-center justify-between gap-3 p-3.5 text-xs text-red-900 dark:text-red-200 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-md">
          <span>{exportError}</span>
          <button
            type="button"
            onClick={() => setExportError(null)}
            className="text-red-700 dark:text-red-300 hover:underline font-semibold"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Explicit Generation Status Banner */}
      {run.generationStatus === 'valid' && (
        <div className="flex items-start gap-2.5 p-3.5 text-xs text-emerald-900 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-md">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <strong>{statusLabel}:</strong> todas as restrições trabalhistas obrigatórias (incluindo folgas não consecutivas) e a cobertura mínima operacional foram atendidas no período.
          </div>
        </div>
      )}

      {(run.generationStatus === 'valid_with_caveats' || run.generationStatus === 'incomplete') && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 text-sm bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-md">
          <div className="min-w-0 space-y-1">
            <strong className="text-amber-950 dark:text-amber-100">
              {run.generationStatus === 'incomplete' ? 'Cobertura precisa de ajuste' : 'Há uma regra pendente de conferência'}
            </strong>
            {run.generationStatus === 'incomplete' ? (
              <>
                <p className="text-xs text-amber-900 dark:text-amber-200">
                  {getIncompleteCoverageMessage(run.result.metrics.totalDeficitSlots, unconfiguredSectors)}
                </p>
                {run.result.metrics.totalDeficitSlots > 0 && unconfiguredSectors.length > 0 && (
                  <p className="text-xs text-amber-900 dark:text-amber-200">
                    Sem quantidade mínima definida: <strong>{unconfiguredSectors.join(', ')}</strong>.
                  </p>
                )}
              </>
            ) : (
              <p className="text-xs text-amber-900 dark:text-amber-200">
                A escala foi gerada, mas há regra trabalhista aguardando conferência: {pendingLegalValidations.length}. Isso não significa que a escala foi homologada.
              </p>
            )}
          </div>
          {run.generationStatus === 'incomplete' && (
            <button
              type="button"
              onClick={() => {
                setOnlyDeficits(true);
                setSubTab('coverage');
              }}
              className="shrink-0 px-3 py-2 text-xs font-semibold text-amber-950 dark:text-amber-100 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded-md hover:bg-amber-100 dark:hover:bg-slate-800"
            >
              Ver períodos com falta
            </button>
          )}
        </div>
      )}

      {run.generationStatus === 'invalid' && (
        <div className="flex items-start gap-2.5 p-3.5 text-xs text-red-900 dark:text-red-200 bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-900 rounded-md">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <strong>{statusLabel} — PROIBIDO USO OPERACIONAL:</strong>{' '}
            foram detectadas <strong>{mandatoryViolations.length}</strong> violação(ões) obrigatória(s) (como folgas consecutivas ou intervalo entrejornada &lt; 11h). A exportação padrão para loja foi bloqueada até a correção na grade.
          </div>
        </div>
      )}

      {(run.generationStatus === 'infeasible' ||
        run.generationStatus === 'insufficient_data' ||
        run.generationStatus === 'error') && (
        <div className="flex items-start gap-2.5 p-3.5 text-xs text-red-900 dark:text-red-200 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-md">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <strong>{statusLabel}:</strong>{' '}
            {run.result.infeasibilityReport?.reasons[0] ||
              'Existem conflitos rígidos de cobertura ou regras trabalhistas. Revise as abas Cobertura, Comparativo & Explicabilidade ou Validações.'}
          </div>
        </div>
      )}

      {/* Summary KPI Strip (Etapa 3) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-3">
          <div className="text-xs text-slate-500 dark:text-slate-400">Situação</div>
          <div
            className={`text-sm font-bold mt-0.5 ${
              run.generationStatus === 'valid'
                ? 'text-emerald-700 dark:text-emerald-400'
                : run.generationStatus === 'valid_with_caveats' || run.generationStatus === 'incomplete'
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-red-700 dark:text-red-400'
            }`}
          >
            {run.generationStatus === 'incomplete' ? 'Cobertura pendente' : statusLabel}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-3">
          <div className="text-xs text-slate-500 dark:text-slate-400">Funcionários</div>
          <div className="font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-slate-100 mt-0.5">
            {run.employeeCount}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-3">
          <div className="text-xs text-slate-500 dark:text-slate-400">Horas planejadas</div>
          <div className="font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-slate-100 mt-0.5">
            {run.result.metrics.totalPlannedHours}h
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-3">
          <div className="text-xs text-slate-500 dark:text-slate-400">Folgas distribuídas</div>
          <div className="font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-slate-100 mt-0.5">
            {run.result.metrics.restDaysDistributedCount ?? run.result.explainability.totalRestDays}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-3">
          <div className="text-xs text-slate-500 dark:text-slate-400">Domingos trabalhados</div>
          <div className="font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-slate-100 mt-0.5">
            {run.result.metrics.sundaysWorkedCount ?? 0}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-3">
          <div className="text-xs text-slate-500 dark:text-slate-400">Cobertura mín.</div>
          <div className="font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-slate-100 mt-0.5">
            {coverageMetPct === null ? 'N/D' : `${coverageMetPct}%`}
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {coverageSummary.detail}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-3">
          <div className="text-xs text-slate-500 dark:text-slate-400">Pref. / Turnos alt.</div>
          <div className="font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-slate-100 mt-0.5">
            {run.result.metrics.unmetPreferencesCount ?? 0}
            <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
              {' '}/ {run.result.metrics.shiftChangesCount}
            </span>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">não atend. / alter.</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-3">
          <div className="text-xs text-slate-500 dark:text-slate-400">Violações rígidas</div>
          <div
            className={`font-mono tabular-nums text-xl font-bold mt-0.5 ${
              mandatoryViolations.length > 0
                ? 'text-red-700 dark:text-red-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {mandatoryViolations.length}
          </div>
        </div>
      </div>

      {/* Sub-tabs & Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-col 2xl:flex-row 2xl:items-center justify-between gap-3">
          <div className="flex items-center flex-wrap gap-1">
            {(
              [
                ['grid', 'Escala 5x2'],
                ['coverage', `Cobertura (${run.result.metrics.totalDeficitSlots} déficits)`],
                ['compare', 'Comparativo & Explicabilidade'],
                ['compliance', `Validações (${run.result.validations.length})`],
                ['history', `Sessão (${history.length})`],
              ] as Array<[ResultSubTab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSubTab(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                  subTab === key
                    ? 'bg-blue-900 text-white dark:bg-blue-700'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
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
                  className="pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:border-blue-900 w-44"
                />
              </div>
            )}

            {subTab !== 'history' && (
              <select
                value={sectorFilter}
                onChange={(e) => setSectorFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-200"
              >
                <option value="all">Todos os setores</option>
                {sectorOptions.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            )}

            {subTab === 'grid' && totalWeeks > 1 && (
              <div className="flex items-center gap-1 border border-slate-300 dark:border-slate-700 rounded-md px-1.5 py-1 text-xs font-mono tabular-nums">
                <button
                  type="button"
                  disabled={weekIndex === 0}
                  onClick={() => setWeekIndex((w) => Math.max(0, w - 1))}
                  className="p-0.5 text-slate-600 dark:text-slate-400 disabled:opacity-30"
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
                  className="p-0.5 text-slate-600 dark:text-slate-400 disabled:opacity-30"
                  aria-label="Próxima semana"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {subTab === 'coverage' && (
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer ml-1">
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

        {/* Inline Edit Bar with Live Impact Revalidation Preview */}
        {editingCell && (
          <form
            onSubmit={saveInlineEdit}
            className="px-4 py-3.5 bg-blue-50/70 dark:bg-blue-950/30 border-b border-blue-200 dark:border-blue-900 space-y-2.5 text-xs"
          >
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  Editar turno — {editingCell.employeeName}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  {editingCell.workDate} · Altere o horário abaixo e salve para conferir as regras automaticamente.
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Situação
                </label>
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
                  className="px-2 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-xs"
                >
                  <option value="work">Trabalho</option>
                  <option value="rest">Folga 5x2</option>
                  <option value="holiday_off">Feriado / Loja fechada</option>
                  <option value="absence">Indisponível / Afastado</option>
                </select>
              </div>

              {editingCell.assignmentType === 'work' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Entrada
                    </label>
                    <input
                      type="time"
                      value={editingCell.shiftStart || ''}
                      onChange={(e) => setEditingCell({ ...editingCell, shiftStart: e.target.value })}
                      className="px-2 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Saída
                    </label>
                    <input
                      type="time"
                      value={editingCell.shiftEnd || ''}
                      onChange={(e) => setEditingCell({ ...editingCell, shiftEnd: e.target.value })}
                      className="px-2 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Int. Início
                    </label>
                    <input
                      type="time"
                      value={editingCell.breakStart || ''}
                      onChange={(e) => setEditingCell({ ...editingCell, breakStart: e.target.value })}
                      className="px-2 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Int. Fim
                    </label>
                    <input
                      type="time"
                      value={editingCell.breakEnd || ''}
                      onChange={(e) => setEditingCell({ ...editingCell, breakEnd: e.target.value })}
                      className="px-2 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums"
                    />
                  </div>
                </>
              )}

              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="submit"
                  disabled={hasPartialBreak || (liveEditPreview?.deltaMandatory ?? 0) > 0}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-900 hover:bg-blue-800 dark:bg-blue-700 dark:hover:bg-blue-600 disabled:opacity-40 rounded"
                >
                  Salvar alteração
                </button>
                <button
                  type="button"
                  onClick={() => setEditingCell(null)}
                  className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                  aria-label="Cancelar edição"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {hasPartialBreak && (
              <div className="p-2 rounded border text-xs font-medium bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300">
                Informe início e fim do intervalo ou deixe ambos vazios para remover o intervalo.
              </div>
            )}
            {liveEditPreview && liveEditPreview.deltaMandatory > 0 && (
              <div className="p-2 rounded border text-xs font-medium bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300">
                Esta alteração cria uma nova violação obrigatória e não pode ser salva. Ajuste o horário ou escolha outro funcionário.
              </div>
            )}

            {liveEditPreview && !hasPartialBreak && (
              <div className="grid gap-2 sm:grid-cols-2">
                <div className={`rounded-md border p-3 ${
                  liveEditPreview.empViolations.length > 0 || liveEditPreview.deltaMandatory > 0
                    ? 'border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200'
                }`}>
                  <div className="font-semibold">Regras do funcionário</div>
                  <p className="mt-1">
                    {liveEditPreview.empViolations.length > 0
                      ? 'Este horário gera um conflito. Confira o aviso abaixo antes de salvar.'
                      : liveEditPreview.deltaMandatory > 0
                        ? 'Esta alteração cria um conflito com uma regra obrigatória.'
                        : 'Nenhum novo conflito obrigatório foi identificado para este funcionário.'}
                  </p>
                  {liveEditPreview.empViolations.length > 0 && (
                    <ul className="mt-1 list-disc pl-4 space-y-0.5">
                      {liveEditPreview.empViolations.map((ev, i) => (
                        <li key={i}>{ev.message}</li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="rounded-md border border-slate-200 bg-white p-3 text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                  <div className="font-semibold">Cobertura da loja</div>
                  <p className="mt-1">
                    {liveEditPreview.deltaDeficit > 0
                      ? `Esta alteração aumenta em ${liveEditPreview.deltaDeficit} os períodos com falta de funcionários (total: ${liveEditPreview.totalDeficitSlots}).`
                      : liveEditPreview.deltaDeficit < 0
                        ? `Esta alteração reduz em ${Math.abs(liveEditPreview.deltaDeficit)} os períodos com falta de funcionários (restam: ${liveEditPreview.totalDeficitSlots}).`
                        : liveEditPreview.totalDeficitSlots > 0
                          ? `Esta alteração não muda a cobertura. Já existem ${liveEditPreview.totalDeficitSlots} períodos com falta na escala.`
                          : 'A cobertura mínima continua atendida.'}
                  </p>
                </div>
              </div>
            )}
          </form>
        )}

        {/* TAB 1: Grid Employee x Day */}
        {subTab === 'grid' && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-slate-500 dark:text-slate-400">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-sky-500" /> Turno de trabalho</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-emerald-500" /> Folga</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-amber-500" /> Feriado / indisponível</span>
              </div>
              <span>Selecione um turno para editar · role horizontalmente para ver todos os dias</span>
            </div>
            {run.result.assignments.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Nenhuma alocação diária gerada. Verifique os motivos na aba Validações ou Comparativo & Explicabilidade.
              </div>
            ) : (
              <div className="max-h-[680px] overflow-auto rounded-md border border-slate-200 dark:border-slate-800">
              <table className="w-full min-w-[1120px] table-fixed text-left text-xs border-collapse">
                <thead className="sticky top-0 z-20 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                  <tr>
                    <th className="sticky left-0 top-0 z-30 w-[196px] min-w-[196px] bg-slate-50 dark:bg-slate-950 py-2.5 px-3 font-semibold border-r border-slate-200 dark:border-slate-800">
                      Funcionário
                    </th>
                    <th className="sticky left-[196px] top-0 z-30 w-[128px] min-w-[128px] bg-slate-50 dark:bg-slate-950 py-2.5 px-2 font-semibold border-r border-slate-200 dark:border-slate-800">Setor</th>
                    {visibleDates.map((d) => {
                      const utcDay = new Date(d + 'T12:00:00Z').getUTCDay();
                      return (
                        <th
                          key={d}
                          className="py-2.5 px-1.5 font-semibold font-mono tabular-nums text-center w-[104px] min-w-[104px] bg-slate-50 dark:bg-slate-950"
                        >
                          {DAY_SHORT[utcDay]} {d.slice(8)}/{d.slice(5, 7)}
                        </th>
                      );
                    })}
                    <th className="py-2.5 px-2 font-semibold text-right font-mono w-[78px] min-w-[78px] bg-slate-50 dark:bg-slate-950">Horas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredEmployees.map((emp) => {
                    const weekWorkedMins = visibleDates.reduce((acc, d) => {
                      const a = assignmentIndex.get(`${emp.id}::${d}`);
                      return acc + (a?.workedMinutes || 0);
                    }, 0);
                    return (
                      <tr key={emp.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="sticky left-0 z-10 w-[196px] min-w-[196px] py-2 px-3 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 shadow-[2px_0_4px_-3px_rgba(15,23,42,0.45)]">
                          <div className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-[172px]" title={emp.fullName}>
                            {emp.fullName}
                          </div>
                          <div className="text-xs font-mono text-slate-400">
                            Mat. {emp.registrationCode}
                          </div>
                        </td>
                        <td className="sticky left-[196px] z-10 w-[128px] min-w-[128px] py-2 px-2 text-slate-700 dark:text-slate-300 whitespace-nowrap bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
                          <span className="block truncate" title={emp.sectorName || emp.sectorId}>{emp.sectorName || emp.sectorId}</span>
                        </td>
                        {visibleDates.map((d) => {
                          const cell = assignmentIndex.get(`${emp.id}::${d}`);
                          if (!cell) {
                            return (
                              <td key={d} className="py-2 px-1 text-center text-slate-400 bg-white dark:bg-slate-900">
                                —
                              </td>
                            );
                          }
                          const isSelected = editingCell?.id === cell.id;
                          return (
                            <td key={d} className="py-1.5 px-1 text-center bg-white dark:bg-slate-900">
                              <button
                                type="button"
                                onClick={() => setEditingCell(cell)}
                                className={`w-full min-h-[52px] px-1 py-1.5 rounded-md text-center transition-colors border ${
                                  isSelected
                                    ? 'border-blue-900 bg-blue-50 dark:border-blue-500 dark:bg-blue-950/60'
                                    : cell.assignmentType === 'work'
                                      ? 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 hover:border-blue-400'
                                      : cell.assignmentType === 'rest'
                                        ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:border-emerald-400'
                                        : 'border-amber-200 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                                }`}
                              >
                                {cell.assignmentType === 'work' ? (
                                  <div>
                                    <div className="font-mono tabular-nums text-[11px] font-semibold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                      {cell.shiftStart}–{cell.shiftEnd}
                                    </div>
                                    <div className="mt-0.5 text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                      Int {cell.breakStart || '--'}
                                      {cell.isManualOverride ? ' *' : ''}
                                    </div>
                                  </div>
                                ) : (
                                  <div className="font-medium text-xs">
                                    {cell.assignmentType === 'rest'
                                      ? 'Folga'
                                      : cell.assignmentType === 'holiday_off'
                                        ? 'Feriado'
                                        : 'Indisp.'}
                                  </div>
                                )}
                              </button>
                            </td>
                          );
                        })}
                        <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900">
                          {(weekWorkedMins / 60).toFixed(1)}h
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: Operational Coverage (§6.3 explicit columns) */}
        {subTab === 'coverage' && (
          <div className="space-y-3">
            {selectedCoverage && (
              <div className="mx-3 mt-3 rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-sm text-amber-950 dark:text-amber-100">Corrigir cobertura — {selectedCoverage.sectorName}</div>
                    <div className="text-xs text-amber-900 dark:text-amber-200">{selectedCoverage.dayLabel}, {selectedCoverage.workDate} · {selectedCoverage.slotStart}–{selectedCoverage.slotEnd} · faltam {selectedCoverage.deficit} funcionário(s)</div>
                  </div>
                  <button type="button" onClick={() => setSelectedCoverage(null)} className="text-xs font-medium text-amber-900 dark:text-amber-200 hover:underline">Fechar</button>
                </div>
                <p className="text-xs text-amber-900 dark:text-amber-200">Faixa a cobrir: <strong>{selectedCoverage.slotStart}–{selectedCoverage.slotEnd}</strong>. O turno precisa abranger todo esse horário; se o intervalo cair nessa faixa, ajuste-o também. Selecione alguém do setor para abrir a edição diretamente na planilha. As regras serão recalculadas antes de salvar.</p>
                {coverageCandidates.length > 0 ? (
                  <div className="divide-y divide-amber-200 dark:divide-amber-900 rounded border border-amber-200 dark:border-amber-900 bg-white dark:bg-slate-900">
                    {coverageCandidates.map((candidate) => (
                      <div key={candidate.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">{candidate.employeeName || 'Funcionário'}</div>
                          <div className="text-xs font-mono text-slate-600 dark:text-slate-400">Turno atual: {candidate.shiftStart}–{candidate.shiftEnd}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{candidate.shiftStart && candidate.shiftEnd && candidate.shiftStart <= selectedCoverage.slotStart && candidate.shiftEnd >= selectedCoverage.slotEnd ? 'O turno já abrange a faixa; verifique o intervalo.' : 'O horário atual não cobre toda a faixa.'}</div>
                        </div>
                        <button type="button" onClick={() => { const dateIndex = dates.indexOf(candidate.workDate); setWeekIndex(Math.max(0, Math.floor(dateIndex / 7))); setSelectedCoverage(null); setSubTab('grid'); setEditingCell(candidate); }} className="px-3 py-1.5 rounded bg-blue-900 hover:bg-blue-800 text-white text-xs font-semibold">Editar turno</button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded border border-amber-200 dark:border-amber-900 bg-white dark:bg-slate-900 p-3 text-xs text-slate-700 dark:text-slate-300">Não há outro funcionário escalado nesse setor e dia com turno fora deste período. Para resolver, será necessário revisar a distribuição das folgas, a equipe disponível ou a quantidade mínima configurada.</div>
                )}
              </div>
            )}
            <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 sticky top-0">
                <tr>
                  <th className="py-2.5 px-3 font-semibold">Setor</th>
                  <th className="py-2.5 px-3 font-semibold">Data</th>
                  <th className="py-2.5 px-3 font-semibold">Horário</th>
                  <th className="py-2.5 px-3 font-semibold text-right font-mono">Mínimo</th>
                  <th className="py-2.5 px-3 font-semibold text-right font-mono">Ideal</th>
                  <th className="py-2.5 px-3 font-semibold text-right font-mono">Alocado</th>
                  <th className="py-2.5 px-3 font-semibold text-right font-mono">Em intervalo</th>
                  <th className="py-2.5 px-3 font-semibold text-right font-mono">Déficit</th>
                  <th className="py-2.5 px-3 font-semibold">Resultado</th>
                  <th className="py-2.5 px-3 font-semibold">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredCoverage.map((c, idx) => (
                  <tr key={`${c.sectorId}-${c.workDate}-${c.slotStart}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">
                      {c.sectorName}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {c.dayLabel} {c.workDate}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {c.slotStart}–{c.slotEnd}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {c.isClosedDay || c.status === 'Não configurado' ? '—' : c.minRequired}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {c.isClosedDay || c.status === 'Não configurado' ? '—' : c.idealRequired}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      {c.scheduledActive}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {c.onBreak}
                    </td>
                    <td
                      className={`py-2 px-3 text-right font-mono tabular-nums font-semibold ${
                        c.deficit > 0 ? 'text-red-700 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {c.deficit > 0 ? `-${c.deficit}` : '0'}
                    </td>
                    <td
                      className={`py-2 px-3 font-semibold ${
                        c.status === 'Déficit' || c.deficit > 0
                          ? 'text-red-700 dark:text-red-400'
                          : c.status === 'Não configurado'
                            ? 'text-amber-700 dark:text-amber-400'
                            : c.status === 'Fechada'
                              ? 'text-slate-500 dark:text-slate-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {c.status || (c.deficit > 0 ? 'Déficit' : 'Atendido')}
                    </td>
                    <td className="py-2 px-3">
                      {c.deficit > 0 && (
                        <button type="button" onClick={() => setSelectedCoverage(c)} className="whitespace-nowrap rounded px-2.5 py-1.5 text-xs font-semibold text-white bg-blue-900 hover:bg-blue-800 dark:bg-blue-700 dark:hover:bg-blue-600">Corrigir</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
        )}

        {/* TAB 3: Original 6x1 vs New 5x2 Comparison & Explainability */}
        {subTab === 'compare' && (
          <div className="p-4 space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="border border-slate-200 dark:border-slate-800 rounded-md p-4 space-y-2.5 bg-slate-50/70 dark:bg-slate-950/60">
                <h3 className="font-display font-semibold text-slate-900 dark:text-slate-100">
                  Explicabilidade da escala gerada
                </h3>
                <div className="text-slate-600 dark:text-slate-300">
                  <strong>Resumo de jornada:</strong> {run.result.explainability.respectedJourneysSummary}
                </div>
                <div className="text-slate-600 dark:text-slate-300">
                  <strong>Critério principal:</strong> {run.result.explainability.selectionCriteria}
                </div>
                <div className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                  Total de alocação: {run.result.explainability.allocatedEmployees} colaboradores ·{' '}
                  {run.result.explainability.totalWorkDays} diárias trabalhadas ·{' '}
                  {run.result.explainability.totalRestDays} folgas no período
                </div>
                {run.input.previousPeriodLastRestByEmployee && (
                  <div className="text-blue-900 dark:text-blue-300 font-medium">
                    Continuidade verificada: o último dia do período anterior nesta unidade foi considerado para impedir folgas consecutivas na virada entre períodos.
                  </div>
                )}
                {run.result.explainability.normativeTransitions &&
                  run.result.explainability.normativeTransitions.length > 0 && (
                    <div className="text-blue-900 dark:text-blue-300 space-y-0.5">
                      <div className="font-semibold">Transições normativas aplicadas por data:</div>
                      {run.result.explainability.normativeTransitions.map((nt, i) => (
                        <div key={i}>• {nt}</div>
                      ))}
                    </div>
                  )}
                <div>
                  <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1">
                    Restrições rígidas verificadas:
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5 text-slate-600 dark:text-slate-400">
                    {run.result.explainability.hardConstraintsChecked.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-md p-4 space-y-2.5 bg-slate-50/70 dark:bg-slate-950/60">
                <h3 className="font-display font-semibold text-slate-900 dark:text-slate-100">
                  Critérios aplicados e diagnóstico de capacidade
                </h3>
                <div>
                  <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1">
                    Critérios de otimização 5x2:
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5 text-slate-600 dark:text-slate-400">
                    {run.result.explainability.softCriteriaApplied.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </div>
                {run.result.infeasibilityReport && run.result.infeasibilityReport.deficitSectors.length > 0 && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div className="font-semibold text-amber-800 dark:text-amber-300 mb-1">
                      Setores com déficit em 5x2:
                    </div>
                    <ul className="list-disc pl-5 space-y-0.5 text-amber-900 dark:text-amber-200">
                      {run.result.infeasibilityReport.deficitSectors.map((ds) => (
                        <li key={ds.sectorId}>
                          {ds.sectorName}: {ds.uncoveredSlots} faixa(s) sem cobertura mínima (pico -{ds.peakDeficit}, estimativa +{ds.additionalHeadcountNeeded} colaborador(es))
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">Colaborador</th>
                    <th className="py-2.5 px-3 font-semibold">Setor</th>
                    <th className="py-2.5 px-3 font-semibold">Turno original</th>
                    <th className="py-2.5 px-3 font-semibold">Folgas anteriores</th>
                    <th className="py-2.5 px-3 font-semibold">Novo turno (5x2)</th>
                    <th className="py-2.5 px-3 font-semibold">Folgas 5x2 no período</th>
                    <th className="py-2.5 px-3 font-semibold text-right font-mono">Domingos trab.</th>
                    <th className="py-2.5 px-3 font-semibold text-right font-mono">Total horas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredEmployees.map((emp) => {
                    const empAssignments = run.result.assignments.filter((a) => a.employeeId === emp.id);
                    const workShifts = empAssignments.filter((a) => a.assignmentType === 'work');
                    const restDates = empAssignments
                      .filter((a) => a.assignmentType === 'rest' || a.assignmentType === 'holiday_off')
                      .map((a) => {
                        const d = new Date(a.workDate + 'T12:00:00Z').getUTCDay();
                        return `${DAY_SHORT[d]} ${a.workDate.slice(8)}/${a.workDate.slice(5, 7)}`;
                      });
                    const sundayWorkCount = workShifts.filter(
                      (a) => new Date(a.workDate + 'T12:00:00Z').getUTCDay() === 0
                    ).length;
                    const totalMins = empAssignments.reduce((acc, a) => acc + a.workedMinutes, 0);
                    const sampleShift = workShifts[0];

                    return (
                      <tr key={emp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100">
                          {emp.fullName}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                          {emp.sectorName || emp.sectorId}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {emp.habitualStart}–{emp.habitualEnd}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">
                          {emp.currentRestDays.length ? emp.currentRestDays.join(', ') : '1 folga/sem'}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-900 dark:text-slate-100 font-medium">
                          {sampleShift ? `${sampleShift.shiftStart}–${sampleShift.shiftEnd}` : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-emerald-800 dark:text-emerald-400 font-medium">
                          {restDates.join(' · ') || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {sundayWorkCount}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {(totalMins / 60).toFixed(1)}h
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 4: Compliance & Infeasibility */}
        {subTab === 'compliance' && (
          <div className="p-4 space-y-4">
            {run.result.infeasibilityReport && (
              <div className="border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 rounded-md p-4 space-y-2 text-xs text-amber-950 dark:text-amber-200">
                <div className="font-semibold">Diagnóstico de restrições e capacidade 5x2</div>
                <ul className="list-disc pl-5 space-y-1">
                  {run.result.infeasibilityReport.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>
            )}

            {run.result.validations.length === 0 ? (
              <div className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-400 font-medium py-4">
                <CheckCircle2 className="w-5 h-5" />
                Nenhuma violação trabalhista detectada no período gerado.
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">Categoria</th>
                      <th className="py-2.5 px-3 font-semibold">Tipo</th>
                      <th className="py-2.5 px-3 font-semibold">Regra</th>
                      <th className="py-2.5 px-3 font-semibold">Colaborador / Setor</th>
                      <th className="py-2.5 px-3 font-semibold">Data</th>
                      <th className="py-2.5 px-3 font-semibold">Descrição</th>
                      <th className="py-2.5 px-3 font-semibold">Sugestão de ajuste</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {run.result.validations.map((v, idx) => (
                      <tr key={idx}>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {v.ruleCategory === 'coverage_operational'
                            ? 'Cobertura'
                            : v.ruleCategory === 'mandatory_operational'
                              ? 'Operacional'
                              : 'Trabalhista CLT'}
                        </td>
                        <td
                          className={`py-2 px-3 font-semibold whitespace-nowrap ${
                            v.severity === 'mandatory_violation'
                              ? 'text-red-700 dark:text-red-400'
                              : v.severity === 'pending_legal_validation'
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {v.severity === 'mandatory_violation'
                            ? 'Obrigatória'
                            : v.severity === 'pending_legal_validation'
                              ? 'Validação jurídica'
                              : 'Aviso'}
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {v.ruleCode}
                        </td>
                        <td className="py-2 px-3 text-slate-900 dark:text-slate-100">
                          {v.employeeName || v.sectorName || 'Geral'}
                        </td>
                        <td className="py-2 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {v.workDate || '—'}
                        </td>
                        <td className="py-2 px-3 text-slate-700 dark:text-slate-300">{v.message}</td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-400">{v.suggestedFix || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 5: Session History */}
        {subTab === 'history' && (
          <div className="p-4">
            <SessionHistoryTable
              history={history}
              activeRunId={activeRunId}
              onOpenRun={onOpenRun}
              onDeleteRun={onDeleteRun}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function SessionHistoryTable({
  history,
  activeRunId,
  onOpenRun,
  onDeleteRun,
}: {
  history: ScheduleRunRecord[];
  activeRunId: string | null;
  onOpenRun: (runId: string) => void;
  onDeleteRun: (runId: string) => void;
}) {
  if (history.length === 0) {
    return (
      <div className="text-center py-6 text-xs text-slate-500 dark:text-slate-400">
        Nenhuma geração registrada na sessão atual.
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-x-auto">
      <table className="w-full text-left text-xs border-collapse">
        <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
          <tr>
            <th className="py-2.5 px-3 font-semibold">Gerado em</th>
            <th className="py-2.5 px-3 font-semibold">Modo</th>
            <th className="py-2.5 px-3 font-semibold">Unidade</th>
            <th className="py-2.5 px-3 font-semibold">Origem</th>
            <th className="py-2.5 px-3 font-semibold">Período</th>
            <th className="py-2.5 px-3 font-semibold text-right font-mono">Func.</th>
            <th className="py-2.5 px-3 font-semibold">Situação</th>
            <th className="py-2.5 px-3 font-semibold text-right">Ações</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {history.map((item) => {
            const isActive = item.id === activeRunId;
            return (
              <tr
                key={item.id}
                className={
                  isActive
                    ? 'bg-blue-50/50 dark:bg-blue-950/30'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }
              >
                <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                  {new Date(item.createdAt).toLocaleString('pt-BR')}
                </td>
                <td className="py-2.5 px-3 font-medium">
                  {item.dataMode === 'demo' ? (
                    <span className="text-amber-700 dark:text-amber-400">Demonstração</span>
                  ) : (
                    <span className="text-slate-700 dark:text-slate-300">Operacional</span>
                  )}
                </td>
                <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100">
                  {item.unitName}
                </td>
                <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-400">
                  {item.sourceLabel}
                </td>
                <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                  {item.startDate} a {item.endDate}
                </td>
                <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                  {item.employeeCount}
                </td>
                <td className="py-2.5 px-3 font-semibold">
                  <span
                    className={
                      item.generationStatus === 'valid'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : item.generationStatus === 'valid_with_caveats' ||
                            item.generationStatus === 'incomplete'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-red-700 dark:text-red-400'
                    }
                  >
                    {getGenerationStatusLabel(item.generationStatus)}
                  </span>
                </td>
                <td className="py-2.5 px-3 text-right">
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenRun(item.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-blue-900 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 border border-blue-200 dark:border-blue-800 rounded whitespace-nowrap"
                    >
                      <ExternalLink className="w-3 h-3" /> Abrir
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteRun(item.id)}
                      className="p-1 text-slate-400 hover:text-red-700 dark:hover:text-red-400"
                      title="Remover"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
