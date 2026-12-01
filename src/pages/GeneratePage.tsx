import React, { useMemo, useRef, useState } from 'react';
import {
  Download,
  Upload,
  FileSpreadsheet,
  Play,
  SlidersHorizontal,
  AlertCircle,
  CheckCircle2,
  FlaskConical,
  ChevronDown,
  ChevronUp,
  Users,
  Trash2,
  HelpCircle,
} from 'lucide-react';
import type { Employee, ScheduleStrategy, Sector, Unit } from '../types/smartshift';
import type { LaborConfigState } from '../types/zaffari5x2';
import {
  autoDetectColumnMapping,
  computeImportSummary,
  getImportUnitScopeIssue,
  detectEmployeesSheetName,
  downloadStandardTemplate,
  extractEmployeesFromRows,
  normalizeTime,
  parseImportedFile,
  type ColumnMapping,
  type ImportedEmployeeRow,
  type ImportedWorkbookBundle,
} from '../lib/spreadsheet';
import {
  describeNormativeTransitionsInPeriod,
  evaluateJourneyConsistency,
} from '../engine/laborEngine';
import { enumerateDates } from '../engine/optimizerEngine';

interface GeneratePageProps {
  units: Unit[];
  selectedUnitId: string;
  onSelectUnit: (unitId: string) => void;
  startDate: string;
  endDate: string;
  onChangeDates: (start: string, end: string) => void;
  laborConfig: LaborConfigState;
  onChangeLaborConfig: (next: LaborConfigState) => void;
  activeEmployees: Employee[];
  sectors: Sector[];
  dataMode: 'real' | 'demo';
  workbook: ImportedWorkbookBundle | null;
  selectedSheetName: string;
  columnMapping: ColumnMapping;
  importedRows: ImportedEmployeeRow[];
  onWorkbookParsed: (
    bundle: ImportedWorkbookBundle,
    sheetName: string,
    mapping: ColumnMapping,
    rows: ImportedEmployeeRow[]
  ) => void;
  onUpdateMappingAndRows: (
    sheetName: string,
    mapping: ColumnMapping,
    rows: ImportedEmployeeRow[]
  ) => void;
  onUpdateSingleImportedRow: (rowIndex: number, patch: Partial<ImportedEmployeeRow>) => void;
  onDeleteImportedRow: (rowIndex: number) => void;
  onConfirmImportToRoster: (mode: 'replace' | 'append') => void;
  onRunDemoGeneration: () => void;
  onClearDemo: () => void;
  onGenerateScale: () => void;
  onOpenConfig: () => void;
  onOpenEmployees: () => void;
  onOpenHelp?: (moduleId: number) => void;
}

export function GeneratePage({
  units,
  selectedUnitId,
  onSelectUnit,
  startDate,
  endDate,
  onChangeDates,
  laborConfig,
  onChangeLaborConfig,
  activeEmployees,
  sectors,
  dataMode,
  workbook,
  selectedSheetName,
  columnMapping,
  importedRows,
  onWorkbookParsed,
  onUpdateMappingAndRows,
  onUpdateSingleImportedRow,
  onDeleteImportedRow,
  onConfirmImportToRoster,
  onRunDemoGeneration,
  onClearDemo,
  onGenerateScale,
  onOpenConfig,
  onOpenEmployees,
  onOpenHelp,
}: GeneratePageProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  const [showMapping, setShowMapping] = useState(false);

  const selectedUnit = useMemo(
    () => units.find((u) => u.id === selectedUnitId) || units[0],
    [units, selectedUnitId]
  );

  const groupedUnits = useMemo(() => {
    const groups = new Map<string, Unit[]>();
    for (const u of units) {
      const list = groups.get(u.regionGroup) || [];
      list.push(u);
      groups.set(u.regionGroup, list);
    }
    return Array.from(groups.entries());
  }, [units]);

  const monHour = selectedUnit?.operatingHours?.find((h) => h.dayType === 'monday');
  const sunHour = selectedUnit?.operatingHours?.find((h) => h.dayType === 'sunday');
  const holHour = selectedUnit?.operatingHours?.find((h) => h.dayType === 'holiday');

  const datesPreview = useMemo(() => enumerateDates(startDate, endDate), [startDate, endDate]);
  const rawRequestedDays = useMemo(() => {
    const s = Date.parse(startDate + 'T12:00:00Z');
    const e = Date.parse(endDate + 'T12:00:00Z');
    if (Number.isNaN(s) || Number.isNaN(e) || e < s) return 0;
    return Math.floor((e - s) / 86400000) + 1;
  }, [startDate, endDate]);
  const weeksCovered = Math.max(1, Math.ceil(datesPreview.length / 7));

  const normativeInfo = useMemo(
    () => describeNormativeTransitionsInPeriod(startDate, endDate),
    [startDate, endDate]
  );

  const isCeilingMode =
    laborConfig.transitionPhase === 'auto_normative' ||
    laborConfig.transitionPhase === 'base_44' ||
    laborConfig.transitionPhase === 'phase1_42' ||
    laborConfig.transitionPhase === 'phase2_40';

  const journeyConsistency = useMemo(
    () =>
      evaluateJourneyConsistency({
        maxWeeklyHours: laborConfig.maxWeeklyHours,
        maxDailyHours: laborConfig.maxDailyHours,
        weeklyRestDaysRequired: laborConfig.weeklyRestDaysRequired,
        isCeilingMode,
      }),
    [
      laborConfig.maxWeeklyHours,
      laborConfig.maxDailyHours,
      laborConfig.weeklyRestDaysRequired,
      isCeilingMode,
    ]
  );

  const importSummary = useMemo(
    () => computeImportSummary(importedRows, workbook),
    [importedRows, workbook]
  );
  const importUnitScopeIssue = useMemo(
    () =>
      selectedUnit
        ? getImportUnitScopeIssue(
            [...importedRows, ...(workbook?.demandsImported || []), ...(workbook?.operatingHoursImported || [])],
            selectedUnit.name
          )
        : null,
    [importedRows, workbook, selectedUnit]
  );

  const activeHeaders = useMemo(() => {
    if (!workbook || !selectedSheetName) return [];
    const rows = workbook.sheets[selectedSheetName] || [];
    return rows.length > 0 ? Object.keys(rows[0]) : [];
  }, [workbook, selectedSheetName]);

  async function processBundle(bundle: ImportedWorkbookBundle) {
    const sheetName = detectEmployeesSheetName(bundle.sheetNames);
    const rows = bundle.sheets[sheetName] || [];
    const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
    const mapping = autoDetectColumnMapping(headers);
    const extracted = extractEmployeesFromRows(rows, mapping, selectedUnit?.name || '');
    const needsManualMap = !mapping.fullName || !mapping.habitualStart || !mapping.habitualEnd;
    setShowMapping(needsManualMap);
    setImportFeedback(null);
    onWorkbookParsed(bundle, sheetName, mapping, extracted);
  }

  async function handleFile(file: File) {
    setErrorMsg(null);
    setImportFeedback(null);
    setLoadingFile(true);
    try {
      const bundle = await parseImportedFile(file);
      await processBundle(bundle);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível ler a planilha. Verifique o formato (.xlsx ou .csv).'
      );
    } finally {
      setLoadingFile(false);
    }
  }

  function handleChangeSheet(newSheet: string) {
    if (!workbook) return;
    const rows = workbook.sheets[newSheet] || [];
    const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
    const nextMap = autoDetectColumnMapping(headers);
    const extracted = extractEmployeesFromRows(rows, nextMap, selectedUnit?.name || '');
    onUpdateMappingAndRows(newSheet, nextMap, extracted);
  }

  function handleChangeColumn(field: keyof ColumnMapping, colName: string) {
    if (!workbook) return;
    const nextMap = { ...columnMapping, [field]: colName };
    const rows = workbook.sheets[selectedSheetName] || [];
    const extracted = extractEmployeesFromRows(rows, nextMap, selectedUnit?.name || '');
    onUpdateMappingAndRows(selectedSheetName, nextMap, extracted);
  }

  function applyQuickRange(days: number) {
    const startMs = Date.parse(startDate + 'T12:00:00Z');
    if (Number.isNaN(startMs)) return;
    const endIso = new Date(startMs + (days - 1) * 86400000).toISOString().slice(0, 10);
    onChangeDates(startDate, endIso);
  }

  const activeRosterCount = activeEmployees.filter((e) => e.active).length;
  const hasManualRoster = activeEmployees.some((e) => e.id.startsWith('emp-man-'));
  const hasImportedRoster = activeEmployees.some((e) => e.id.startsWith('emp-imp-'));
  const canGenerate = activeRosterCount > 0 && datesPreview.length > 0 && journeyConsistency.consistent;

  return (
    <div className="space-y-6">
      {/* Header + compact actions */}
      <div className="flex flex-col items-start gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            Gerar escala 5x2
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Importe uma planilha, utilize o cadastro manual em Funcionários ou execute o teste demonstrativo completo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenHelp && (
            <button
              type="button"
              onClick={() => onOpenHelp(1)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-blue-900 dark:text-blue-400 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              Ajuda
            </button>
          )}
          <button
            type="button"
            onClick={() => downloadStandardTemplate()}
            title="Baixar planilha padrão"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-blue-900 dark:text-blue-400 shrink-0" />
            Planilha padrão
          </button>

          <button
            type="button"
            onClick={onRunDemoGeneration}
            title="Executar teste com dados fictícios de exemplo"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-amber-950 dark:text-amber-100 bg-amber-100 dark:bg-amber-900/60 border border-amber-300 dark:border-amber-700 hover:bg-amber-200 dark:hover:bg-amber-800/70 rounded-md transition-colors whitespace-nowrap"
          >
            <FlaskConical className="w-3.5 h-3.5 shrink-0" />
            Testar geração
          </button>
        </div>
      </div>

      {/* Demo Isolation Notice */}
      {dataMode === 'demo' && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 text-xs text-amber-950 dark:text-amber-100 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 rounded-lg">
          <div>
            <strong>MODO DE DEMONSTRAÇÃO — DADOS FICTÍCIOS:</strong> os dados reais cadastrados ou importados estão preservados separadamente.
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

      {/* Step 1: Unit & Period */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              1. Unidade, período e prioridade de cálculo
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Horários comerciais oficiais da unidade permanecem separados das jornadas individuais.{' '}
              · Folgas semanais: <strong className="text-slate-700 dark:text-slate-300">nunca consecutivas</strong>.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {onOpenHelp && (
              <button
                type="button"
                onClick={() => onOpenHelp(3)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-blue-900 dark:hover:text-blue-400 whitespace-nowrap"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                Ajuda (período)
              </button>
            )}

          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-5">
            <label htmlFor="unit-select" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Unidade ({units.length} disponíveis)
            </label>
            <select
              id="unit-select"
              value={selectedUnitId}
              onChange={(e) => onSelectUnit(e.target.value)}
              className="w-full px-3 py-2 text-sm text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:border-blue-900"
            >
              {groupedUnits.map(([region, list]) => (
                <optgroup key={region} label={region}>
                  {list.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} — {u.city}/{u.state} ({u.commercialFormat})
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>

            {selectedUnit && (
              <div className="mt-2 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums space-y-0.5">
                <div>
                  Seg–Sáb:{' '}
                  {monHour?.isClosed
                    ? 'Fechada'
                    : `${monHour?.openTime || '--:--'}–${monHour?.closeTime || '--:--'}${
                        monHour?.closesNextDay ? ' (+1d)' : ''
                      }`}{' '}
                  · Dom:{' '}
                  {sunHour?.isClosed
                    ? 'Fechada'
                    : `${sunHour?.openTime || '--:--'}–${sunHour?.closeTime || '--:--'}`}
                </div>
                <div className="text-xs font-sans text-slate-500 dark:text-slate-400">
                  Feriados:{' '}
                  {holHour?.isClosed
                    ? 'Fechada'
                    : holHour?.openTime && holHour?.closeTime
                      ? `${holHour.openTime}–${holHour.closeTime}`
                      : 'Não publicado separadamente (ajustar em Configurações)'}
                </div>
                <div className="text-xs font-sans text-slate-500 dark:text-slate-400">
                  Origem:{' '}
                  {selectedUnit.isDemo
                    ? 'Unidade demonstrativa fictícia'
                    : `Dados oficiais (${selectedUnit.sourceName})${
                        selectedUnit.userModified ? ' · editado manualmente' : ''
                      }`}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 font-sans">
                  <span className="text-slate-600 dark:text-slate-300">
                    {sectors.length} setores sugeridos · {sectors.filter((sector) => sector.requirements.length > 0).length} com demanda configurada
                  </span>
                  <button
                    type="button"
                    onClick={onOpenConfig}
                    className="inline-flex items-center gap-1.5 rounded-md border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-2.5 py-1.5 font-semibold text-blue-900 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    Verificar configurações da loja
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="md:col-span-2">
            <label htmlFor="start-date" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Data inicial
            </label>
            <input
              id="start-date"
              type="date"
              value={startDate}
              onChange={(e) => onChangeDates(e.target.value, endDate)}
              className="w-full px-3 py-2 text-sm text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md font-mono tabular-nums"
            />
            <div className="mt-1.5 flex items-center gap-1 flex-wrap">
              {[7, 14, 28, 35].map((d) => {
                const isSelectedPreset = rawRequestedDays === d;
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => applyQuickRange(d)}
                    className={`px-2 py-0.5 text-xs font-medium border rounded transition-colors ${
                      isSelectedPreset
                        ? 'border-blue-900 bg-blue-50 text-blue-900 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300 font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-blue-900 dark:hover:text-blue-400 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {d}d
                  </button>
                );
              })}
            </div>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="end-date" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Data final
            </label>
            <input
              id="end-date"
              type="date"
              value={endDate}
              onChange={(e) => onChangeDates(startDate, e.target.value)}
              className="w-full px-3 py-2 text-sm text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md font-mono tabular-nums"
            />
            <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {datesPreview.length} {datesPreview.length === 1 ? 'dia' : 'dias'} ·{' '}
              {weeksCovered} {weeksCovered === 1 ? 'semana' : 'semanas'} (máx. 35d)
            </div>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="strategy-select" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Critério de otimização 5x2
            </label>
            <select
              id="strategy-select"
              value={laborConfig.strategy}
              onChange={(e) =>
                onChangeLaborConfig({
                  ...laborConfig,
                  strategy: e.target.value as ScheduleStrategy,
                })
              }
              className="w-full px-3 py-2 text-sm text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
            >
              <option value="coverage_first">5x2 · Priorizar cobertura mínima</option>
              <option value="fairness_first">5x2 · Equilíbrio de domingos e folgas</option>
              <option value="preserve_current">5x2 · Preservar horários atuais</option>
              <option value="peak_reinforcement">5x2 · Reforçar horários de pico</option>
            </select>
            <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {laborConfig.transitionPhase === 'auto_normative'
                ? 'Portaria MTE 2.041/2026 (por data)'
                : `Teto ${laborConfig.maxWeeklyHours}h/sem`}{' '}
              · {laborConfig.maxDailyHours}h/dia · 2 folgas não consecutivas
            </div>
          </div>
        </div>

        {/* Period Warnings / Normative Transitions / Journey Inconsistency */}
        {rawRequestedDays > 35 && (
          <div className="flex items-start gap-2 p-3 rounded-md border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-950 dark:text-amber-200">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              O intervalo selecionado possui {rawRequestedDays} dias. O motor limita a geração a 35 dias por execução (5 semanas): serão processados os dias de{' '}
              <strong className="font-mono">{datesPreview[0]}</strong> até{' '}
              <strong className="font-mono">{datesPreview[datesPreview.length - 1]}</strong>.
            </span>
          </div>
        )}

        {normativeInfo.crossesNormativeDate && (
          <div className="p-3 rounded-md border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 text-xs text-blue-950 dark:text-blue-200 space-y-1">
            <div className="font-semibold">
              Mudança normativa dentro do período selecionado ({datesPreview[0]} a {datesPreview[datesPreview.length - 1]})
            </div>
            {normativeInfo.transitions.map((t, idx) => (
              <div key={idx}>{t}</div>
            ))}
          </div>
        )}

        {!journeyConsistency.consistent && (
          <div className="flex items-start gap-2 p-3 rounded-md border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-900 dark:text-red-200">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <strong>Geração bloqueada por inconsistência nas regras ({journeyConsistency.ruleCode}):</strong>{' '}
              {journeyConsistency.message}
            </div>
          </div>
        )}
      </section>

      {/* Step 2: Unified Active Roster Status + Spreadsheet Import */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              2. Entrada de dados — Planilha ou Cadastro Manual
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Quadro ativo na sessão:{' '}
              <strong className="text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {activeRosterCount} colaborador(es)
              </strong>{' '}
              · Origem:{' '}
              {dataMode === 'demo'
                ? 'Dados demonstrativos fictícios'
                : hasImportedRoster && hasManualRoster
                  ? 'Planilha importada + cadastro manual'
                  : hasImportedRoster
                    ? `Planilha importada (${workbook?.fileName || 'arquivo em sessão'})`
                    : hasManualRoster
                      ? 'Informados manualmente em sessão'
                      : 'Nenhum colaborador carregado'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenHelp && (
              <button
                type="button"
                onClick={() => onOpenHelp(4)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-blue-900 dark:hover:text-blue-400 whitespace-nowrap"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                Ajuda (importação)
              </button>
            )}
            <button
              type="button"
              onClick={onOpenEmployees}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap"
            >
              <Users className="w-3.5 h-3.5 text-blue-900 dark:text-blue-400" />
              Gerenciar em Funcionários ({activeRosterCount})
            </button>
            {workbook && (
              <button
                type="button"
                onClick={() => setShowMapping((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-blue-900 dark:hover:text-blue-400 whitespace-nowrap"
              >
                {showMapping ? (
                  <>
                    Ocultar mapeamento <ChevronUp className="w-3.5 h-3.5" />
                  </>
                ) : (
                  <>
                    Mapear colunas <ChevronDown className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Upload Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const f = e.dataTransfer.files?.[0];
            if (f) handleFile(f);
          }}
          className={`border-2 border-dashed rounded-lg p-6 text-center transition-colors ${
            dragging
              ? 'border-blue-900 bg-blue-50/50 dark:border-blue-500 dark:bg-blue-950/30'
              : 'border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950/40'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
              e.target.value = '';
            }}
          />

          <FileSpreadsheet className="w-8 h-8 text-blue-900 dark:text-blue-400 mx-auto mb-2" />
          <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
            {workbook ? (
              <span>
                Planilha carregada para pré-visualização:{' '}
                <span className="font-mono">{workbook.fileName}</span>
              </span>
            ) : (
              'Arraste uma planilha (.xlsx ou .csv) aqui ou clique para selecionar'
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Formatos suportados: <strong>.xlsx</strong> e <strong>.csv</strong> (arquivos .xls binários antigos não são suportados — salve como .xlsx antes de importar). Leitura integral no navegador.
          </p>
          <div className="mt-4 flex justify-center">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={loadingFile}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-900 hover:bg-blue-800 dark:bg-blue-700 dark:hover:bg-blue-600 rounded-md transition-colors whitespace-nowrap"
            >
              <Upload className="w-4 h-4" />
              {loadingFile ? 'Lendo planilha...' : workbook ? 'Importar outra planilha' : 'Selecionar planilha'}
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="flex items-start gap-2.5 p-3.5 text-xs text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-md">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {importFeedback && (
          <div className="flex items-start gap-2.5 p-3.5 text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 rounded-md">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{importFeedback}</span>
          </div>
        )}
        {importUnitScopeIssue && (
          <div role="alert" className="flex items-start gap-2.5 p-3.5 text-xs text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-md">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong>Importação bloqueada por unidade.</strong> {importUnitScopeIssue}
            </span>
          </div>
        )}

        {/* Column Mapping Panel */}
        {workbook && showMapping && (
          <div className="border border-slate-200 dark:border-slate-800 rounded-md p-4 bg-slate-50 dark:bg-slate-950 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Mapeamento de aba e campos
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Associe manualmente as colunas da sua planilha caso utilizem nomes diferentes do padrão.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                  Aba:
                </label>
                <select
                  value={selectedSheetName}
                  onChange={(e) => handleChangeSheet(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md"
                >
                  {workbook.sheetNames.map((s) => (
                    <option key={s} value={s}>
                      {s} ({workbook.sheets[s]?.length ?? 0} linhas)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {(
                [
                  ['fullName', 'Nome *'],
                  ['habitualStart', 'Entrada *'],
                  ['habitualEnd', 'Saída *'],
                  ['sectorName', 'Setor'],
                  ['registrationCode', 'Matrícula'],
                  ['unitName', 'Unidade'],
                  ['roleTitle', 'Cargo'],
                  ['weeklyHoursLimit', 'Jornada Semanal'],
                  ['currentRestDays', 'Folgas Atuais'],
                  ['breakStart', 'Intervalo Início'],
                  ['breakEnd', 'Intervalo Fim'],
                ] as Array<[keyof ColumnMapping, string]>
              ).map(([field, label]) => (
                <div key={field}>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {label}
                  </label>
                  <select
                    value={columnMapping[field]}
                    onChange={(e) => handleChangeColumn(field, e.target.value)}
                    className="w-full px-2 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded"
                  >
                    <option value="">(Não mapear)</option>
                    {activeHeaders.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Import Summary + Inline Editable Preview Table */}
        {workbook && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
              <div className="border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-2.5">
                <div className="text-slate-500 dark:text-slate-400">Total identificados</div>
                <div className="font-mono tabular-nums text-lg font-bold mt-0.5">
                  {importSummary.totalIdentified}
                </div>
              </div>
              <div className="border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-2.5">
                <div className="text-slate-500 dark:text-slate-400">Válidos</div>
                <div className="font-mono tabular-nums text-lg font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                  {importSummary.validCount}
                </div>
              </div>
              <div className="border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-2.5">
                <div className="text-slate-500 dark:text-slate-400">Com inconsistências</div>
                <div
                  className={`font-mono tabular-nums text-lg font-bold mt-0.5 ${
                    importSummary.invalidCount > 0
                      ? 'text-red-700 dark:text-red-400'
                      : 'text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {importSummary.invalidCount}
                </div>
              </div>
              <div className="border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-2.5">
                <div className="text-slate-500 dark:text-slate-400">Setores detectados</div>
                <div className="font-mono tabular-nums text-lg font-bold mt-0.5">
                  {importSummary.sectorsDetected.length}
                </div>
              </div>
              <div className="border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-2.5">
                <div className="text-slate-500 dark:text-slate-400">Unidades detectadas</div>
                <div className="font-mono tabular-nums text-lg font-bold mt-0.5">
                  {importSummary.unitsDetected.length}
                </div>
              </div>
            </div>

            {importSummary.pendingItems.length > 0 && (
              <div className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-md p-3 space-y-1">
                <div className="font-semibold">Pendências identificadas antes da confirmação:</div>
                <ul className="list-disc pl-5 space-y-0.5">
                  {importSummary.pendingItems.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {importedRows.length > 0 && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-x-auto max-h-80 overflow-y-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 sticky top-0">
                    <tr>
                      <th className="py-2 px-3 font-semibold">Linha</th>
                      <th className="py-2 px-3 font-semibold">Matrícula</th>
                      <th className="py-2 px-3 font-semibold">Nome (editável)</th>
                      <th className="py-2 px-3 font-semibold">Setor</th>
                      <th className="py-2 px-3 font-semibold">Entrada</th>
                      <th className="py-2 px-3 font-semibold">Saída</th>
                      <th className="py-2 px-3 font-semibold">Intervalo</th>
                      <th className="py-2 px-3 font-semibold">Folgas</th>
                      <th className="py-2 px-3 font-semibold">Status</th>
                      <th className="py-2 px-3 font-semibold text-right">Remover</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {importedRows.map((row) => (
                      <tr key={row.rowIndex} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-2 px-3 font-mono tabular-nums text-slate-500">
                          {row.rowIndex}
                        </td>
                        <td className="py-2 px-3 font-mono tabular-nums">{row.registrationCode}</td>
                        <td className="py-2 px-3">
                          <input
                            type="text"
                            value={row.fullName}
                            onChange={(e) =>
                              onUpdateSingleImportedRow(row.rowIndex, { fullName: e.target.value })
                            }
                            placeholder="Nome obrigatório"
                            className="px-2 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded w-40"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="text"
                            value={row.sectorName}
                            onChange={(e) =>
                              onUpdateSingleImportedRow(row.rowIndex, { sectorName: e.target.value })
                            }
                            className="px-2 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded w-28"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="text"
                            value={row.habitualStart}
                            onChange={(e) =>
                              onUpdateSingleImportedRow(row.rowIndex, {
                                habitualStart: normalizeTime(e.target.value) ?? e.target.value,
                              })
                            }
                            placeholder="HH:MM"
                            className="px-2 py-1 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded w-16"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="text"
                            value={row.habitualEnd}
                            onChange={(e) =>
                              onUpdateSingleImportedRow(row.rowIndex, {
                                habitualEnd: normalizeTime(e.target.value) ?? e.target.value,
                              })
                            }
                            placeholder="HH:MM"
                            className="px-2 py-1 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded w-16"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={row.breakStart}
                              onChange={(e) =>
                                onUpdateSingleImportedRow(row.rowIndex, {
                                  breakStart: normalizeTime(e.target.value) ?? e.target.value,
                                })
                              }
                              placeholder="12:00"
                              aria-label={`Intervalo início linha ${row.rowIndex}`}
                              className="px-1.5 py-1 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded w-14"
                            />
                            <span className="text-slate-400">–</span>
                            <input
                              type="text"
                              value={row.breakEnd}
                              onChange={(e) =>
                                onUpdateSingleImportedRow(row.rowIndex, {
                                  breakEnd: normalizeTime(e.target.value) ?? e.target.value,
                                })
                              }
                              placeholder="13:00"
                              aria-label={`Intervalo fim linha ${row.rowIndex}`}
                              className="px-1.5 py-1 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded w-14"
                            />
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="text"
                            value={row.currentRestDays.join(', ')}
                            onChange={(e) =>
                              onUpdateSingleImportedRow(row.rowIndex, {
                                currentRestDays: e.target.value
                                  .split(/[,;/|]+/)
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              })
                            }
                            placeholder="Dom"
                            aria-label={`Folgas linha ${row.rowIndex}`}
                            className="px-2 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded w-20"
                          />
                        </td>
                        <td className="py-2 px-3">
                          {row.status === 'valid' ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium whitespace-nowrap">
                              <CheckCircle2 className="w-3.5 h-3.5" /> OK
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-400 font-medium">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" /> {row.reason}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => onDeleteImportedRow(row.rowIndex)}
                            className="p-1 text-slate-400 hover:text-red-700 dark:hover:text-red-400"
                            title="Remover linha da importação"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={importSummary.validCount === 0 || Boolean(importUnitScopeIssue)}
                onClick={() => {
                  onConfirmImportToRoster('append');
                  setImportFeedback(
                    `${importSummary.validCount} colaborador(es) adicionados ao quadro da sessão.`
                  );
                }}
                className="px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md disabled:opacity-40"
              >
                Adicionar válidos ao quadro atual
              </button>
              <button
                type="button"
                disabled={importSummary.validCount === 0 || Boolean(importUnitScopeIssue)}
                onClick={() => {
                  onConfirmImportToRoster('replace');
                  setImportFeedback(
                    `Quadro da sessão atualizado com ${importSummary.validCount} colaborador(es) válidos da planilha.`
                  );
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-900 hover:bg-blue-800 dark:bg-blue-700 dark:hover:bg-blue-600 rounded-md disabled:opacity-40"
              >
                Confirmar importação ({importSummary.validCount} {importSummary.validCount === 1 ? 'válido' : 'válidos'})
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Primary Action Footer */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-5 py-4">
        <div className="text-xs text-slate-600 dark:text-slate-400">
          {canGenerate ? (
            <span>
              Pronto para calcular a escala 5x2 com{' '}
              <strong className="text-slate-900 dark:text-slate-100">{activeRosterCount} colaborador(es)</strong>{' '}
              em <strong className="text-slate-900 dark:text-slate-100">{datesPreview.length} dias</strong>.
            </span>
          ) : (
            <span>
              Importe uma planilha, cadastre colaboradores na aba Funcionários ou clique em TESTAR GERAÇÃO COM DADOS DE EXEMPLO.
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onGenerateScale}
          disabled={!canGenerate}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-900 hover:bg-blue-800 dark:bg-blue-700 dark:hover:bg-blue-600 disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <Play className="w-4 h-4 fill-current" />
          GERAR NOVA ESCALA
        </button>
      </div>
    </div>
  );
}
