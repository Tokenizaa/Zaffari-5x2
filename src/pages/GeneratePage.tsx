import React, { useMemo, useRef, useState } from 'react';
import {
  Download,
  Upload,
  FileSpreadsheet,
  Play,
  SlidersHorizontal,
  AlertCircle,
  CheckCircle2,
  Sparkles,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type { ScheduleStrategy, Unit } from '../types/smartshift';
import type { LaborConfigState } from '../types/zaffari5x2';
import {
  autoDetectColumnMapping,
  buildStandardTemplateBuffer,
  detectEmployeesSheetName,
  downloadStandardTemplate,
  extractEmployeesFromRows,
  parseImportedFile,
  parseWorkbookArrayBuffer,
  type ColumnMapping,
  type ImportedEmployeeRow,
  type ImportedWorkbookBundle,
} from '../lib/spreadsheet';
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
  workbook: ImportedWorkbookBundle | null;
  selectedSheetName: string;
  columnMapping: ColumnMapping;
  importedEmployees: ImportedEmployeeRow[];
  onWorkbookParsed: (
    bundle: ImportedWorkbookBundle,
    sheetName: string,
    mapping: ColumnMapping,
    employees: ImportedEmployeeRow[]
  ) => void;
  onUpdateMappingAndRows: (
    sheetName: string,
    mapping: ColumnMapping,
    employees: ImportedEmployeeRow[]
  ) => void;
  onGenerateScale: () => void;
  onOpenConfig: () => void;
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
  workbook,
  selectedSheetName,
  columnMapping,
  importedEmployees,
  onWorkbookParsed,
  onUpdateMappingAndRows,
  onGenerateScale,
  onOpenConfig,
}: GeneratePageProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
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
  const validCount = importedEmployees.filter((e) => e.status === 'valid').length;
  const issueCount = importedEmployees.length - validCount;
  const uniqueSectors = useMemo(
    () =>
      Array.from(
        new Set(importedEmployees.filter((e) => e.status === 'valid').map((e) => e.sectorName))
      ),
    [importedEmployees]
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
    const employees = extractEmployeesFromRows(rows, mapping, selectedUnit?.name || '');
    const needsManualMap = !mapping.fullName || !mapping.habitualStart || !mapping.habitualEnd;
    setShowMapping(needsManualMap);
    onWorkbookParsed(bundle, sheetName, mapping, employees);
  }

  async function handleFile(file: File) {
    setErrorMsg(null);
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

  async function handleLoadSampleInMemory() {
    setErrorMsg(null);
    setLoadingFile(true);
    try {
      const buf = await buildStandardTemplateBuffer();
      const bundle = await parseWorkbookArrayBuffer(buf, 'Zaffari_5x2_Modelo_Demonstrativo.xlsx');
      await processBundle(bundle);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao carregar modelo demonstrativo.'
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
    const employees = extractEmployeesFromRows(rows, nextMap, selectedUnit?.name || '');
    onUpdateMappingAndRows(newSheet, nextMap, employees);
  }

  function handleChangeColumn(field: keyof ColumnMapping, colName: string) {
    if (!workbook) return;
    const nextMap = { ...columnMapping, [field]: colName };
    const rows = workbook.sheets[selectedSheetName] || [];
    const employees = extractEmployeesFromRows(rows, nextMap, selectedUnit?.name || '');
    onUpdateMappingAndRows(selectedSheetName, nextMap, employees);
  }

  function applyQuickRange(days: number) {
    const startMs = Date.parse(startDate + 'T12:00:00Z');
    if (Number.isNaN(startMs)) return;
    const endIso = new Date(startMs + (days - 1) * 86400000).toISOString().slice(0, 10);
    onChangeDates(startDate, endIso);
  }

  const canGenerate = validCount > 0 && datesPreview.length > 0;

  return (
    <div className="space-y-6">
      {/* Page Title & Template Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
            Gerar nova escala 5x2
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Importe a planilha atual (6x1), selecione a unidade e gere a escala 5x2 com 2 folgas semanais.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => downloadStandardTemplate()}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4 text-blue-900 shrink-0" />
            Baixar planilha padrão
          </button>

          <button
            type="button"
            onClick={handleLoadSampleInMemory}
            disabled={loadingFile}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-blue-900 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Sparkles className="w-4 h-4 shrink-0" />
            Carregar exemplo (8 colaboradores)
          </button>
        </div>
      </div>

      {/* Step 1: Unit & Parameters */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900">
              1. Unidade e parâmetros da geração
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Horários comerciais da loja são mantidos separados das jornadas individuais dos funcionários.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenConfig}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-900 hover:underline whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Ajustar horários e regras
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-5">
            <label htmlFor="unit-select" className="block text-xs font-medium text-slate-700 mb-1.5">
              Unidade Grupo Zaffari / Cestto ({units.length} lojas)
            </label>
            <select
              id="unit-select"
              value={selectedUnitId}
              onChange={(e) => onSelectUnit(e.target.value)}
              className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-blue-900"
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
              <div className="mt-2 text-xs text-slate-600 font-mono tabular-nums space-y-0.5">
                <div>
                  Seg–Sáb:{' '}
                  {monHour?.isClosed
                    ? 'Fechada'
                    : `${monHour?.openTime || '--:--'}–${monHour?.closeTime || '--:--'}${
                        monHour?.closesNextDay ? ' (+1 dia)' : ''
                      }`}{' '}
                  · Dom:{' '}
                  {sunHour?.isClosed
                    ? 'Fechada'
                    : `${sunHour?.openTime || '--:--'}–${sunHour?.closeTime || '--:--'}`}
                </div>
                <div className="text-[11px] font-sans text-slate-500">
                  Feriados:{' '}
                  {holHour?.openTime && holHour?.closeTime
                    ? `${holHour.openTime}–${holHour.closeTime}`
                    : 'Não publicado separadamente (editar em Configurações)'}
                </div>
              </div>
            )}
          </div>

          <div className="md:col-span-2">
            <label htmlFor="start-date" className="block text-xs font-medium text-slate-700 mb-1.5">
              Data inicial
            </label>
            <input
              id="start-date"
              type="date"
              value={startDate}
              onChange={(e) => onChangeDates(e.target.value, endDate)}
              className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-md font-mono tabular-nums focus:outline-none focus:border-blue-900"
            />
            <div className="mt-1.5 flex items-center gap-1.5">
              {[7, 14, 28].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => applyQuickRange(d)}
                  className="px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:text-blue-900 border border-slate-200 rounded hover:border-blue-300 transition-colors"
                >
                  {d}d
                </button>
              ))}
            </div>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="end-date" className="block text-xs font-medium text-slate-700 mb-1.5">
              Data final
            </label>
            <input
              id="end-date"
              type="date"
              value={endDate}
              onChange={(e) => onChangeDates(startDate, e.target.value)}
              className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-md font-mono tabular-nums focus:outline-none focus:border-blue-900"
            />
            <div className="mt-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
              {datesPreview.length} {datesPreview.length === 1 ? 'dia selecionado' : 'dias (máx. 35)'}
            </div>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="strategy-select" className="block text-xs font-medium text-slate-700 mb-1.5">
              Modelo 5x2 e prioridade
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
              className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-blue-900"
            >
              <option value="coverage_first">5x2 · Priorizar cobertura mínima</option>
              <option value="fairness_first">5x2 · Equilíbrio de domingos e folgas</option>
              <option value="preserve_current">5x2 · Preservar horários atuais</option>
              <option value="peak_reinforcement">5x2 · Reforçar horários de pico</option>
            </select>
            <div className="mt-1.5 text-[11px] text-slate-500">
              Regra ativa:{' '}
              {laborConfig.transitionPhase === 'base_44'
                ? '44h/sem'
                : laborConfig.transitionPhase === 'phase1_42'
                  ? '42h/sem (Fase 1)'
                  : '40h/sem (Fase 2)'}{' '}
              · 2 folgas/semana
            </div>
          </div>
        </div>
      </section>

      {/* Step 2: Import Spreadsheet */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900">
              2. Importar planilha de escalas atuais
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Aceita arquivos <span className="font-mono">.xlsx</span> ou{' '}
              <span className="font-mono">.csv</span>. A leitura, mapeamento e validação ocorrem localmente no navegador.
            </p>
          </div>
          {workbook && (
            <button
              type="button"
              onClick={() => setShowMapping((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-blue-900 whitespace-nowrap shrink-0"
            >
              {showMapping ? (
                <>
                  Ocultar mapeamento de colunas <ChevronUp className="w-3.5 h-3.5" />
                </>
              ) : (
                <>
                  Mapear colunas manualmente <ChevronDown className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          )}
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
              ? 'border-blue-900 bg-blue-50/50'
              : 'border-slate-300 hover:border-slate-400 bg-slate-50/50'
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

          <FileSpreadsheet className="w-8 h-8 text-blue-900 mx-auto mb-2" />
          <div className="text-sm font-medium text-slate-900">
            {workbook ? (
              <span>
                Arquivo carregado: <span className="font-mono">{workbook.fileName}</span>
              </span>
            ) : (
              'Arraste sua planilha aqui ou clique para selecionar o arquivo'
            )}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Colunas esperadas: Matrícula, Nome, Setor, Entrada_Atual, Saída_Atual, Intervalo e Folgas_Atuais
          </p>
          <div className="mt-4 flex justify-center">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={loadingFile}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-900 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap"
            >
              <Upload className="w-4 h-4" />
              {loadingFile ? 'Lendo planilha...' : workbook ? 'Trocar planilha' : 'Selecionar planilha'}
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="flex items-start gap-2.5 p-3.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Column Mapping Panel */}
        {workbook && showMapping && (
          <div className="border border-slate-200 rounded-md p-4 bg-slate-50 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-semibold text-slate-900">
                  Mapeamento de aba e colunas
                </h3>
                <p className="text-[11px] text-slate-500">
                  Selecione qual aba contém os funcionários e associe as colunas da sua planilha.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-xs font-medium text-slate-700 whitespace-nowrap">
                  Aba da planilha:
                </label>
                <select
                  value={selectedSheetName}
                  onChange={(e) => handleChangeSheet(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
                >
                  {workbook.sheetNames.map((s) => (
                    <option key={s} value={s}>
                      {s} ({workbook.sheets[s]?.length ?? 0} linhas)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {(
                [
                  ['fullName', 'Nome *'],
                  ['habitualStart', 'Entrada Atual *'],
                  ['habitualEnd', 'Saída Atual *'],
                  ['sectorName', 'Setor'],
                  ['registrationCode', 'Matrícula'],
                  ['roleTitle', 'Cargo'],
                  ['weeklyHoursLimit', 'Jornada Semanal'],
                  ['currentRestDays', 'Folgas Atuais'],
                  ['breakStart', 'Intervalo Início'],
                  ['breakEnd', 'Intervalo Fim'],
                ] as Array<[keyof ColumnMapping, string]>
              ).map(([field, label]) => (
                <div key={field}>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    {label}
                  </label>
                  <select
                    value={columnMapping[field]}
                    onChange={(e) => handleChangeColumn(field, e.target.value)}
                    className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded text-slate-900"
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

        {/* Validation Summary & Preview Table */}
        {workbook && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="border border-slate-200 rounded-md px-3.5 py-2.5">
                <div className="text-slate-500">Colaboradores válidos</div>
                <div className="font-mono tabular-nums text-lg font-bold text-slate-900 mt-0.5">
                  {validCount}
                </div>
              </div>
              <div className="border border-slate-200 rounded-md px-3.5 py-2.5">
                <div className="text-slate-500">Linhas com erro/pendência</div>
                <div
                  className={`font-mono tabular-nums text-lg font-bold mt-0.5 ${
                    issueCount > 0 ? 'text-amber-700' : 'text-slate-900'
                  }`}
                >
                  {issueCount}
                </div>
              </div>
              <div className="border border-slate-200 rounded-md px-3.5 py-2.5">
                <div className="text-slate-500">Setores detectados</div>
                <div className="font-mono tabular-nums text-lg font-bold text-slate-900 mt-0.5">
                  {uniqueSectors.length}
                </div>
              </div>
              <div className="border border-slate-200 rounded-md px-3.5 py-2.5">
                <div className="text-slate-500">Abas adicionais lidas</div>
                <div className="text-xs font-medium text-slate-800 mt-1.5">
                  {workbook.operatingHoursImported.length > 0 || workbook.demandsImported.length > 0
                    ? `${workbook.operatingHoursImported.length} horários · ${workbook.demandsImported.length} demandas`
                    : 'Somente colaboradores'}
                </div>
              </div>
            </div>

            {importedEmployees.length > 0 && (
              <div className="border border-slate-200 rounded-md overflow-x-auto max-h-80 overflow-y-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 sticky top-0">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold text-slate-700">Linha</th>
                      <th className="py-2.5 px-3 font-semibold text-slate-700">Matrícula</th>
                      <th className="py-2.5 px-3 font-semibold text-slate-700">Funcionário</th>
                      <th className="py-2.5 px-3 font-semibold text-slate-700">Setor</th>
                      <th className="py-2.5 px-3 font-semibold text-slate-700">Jornada atual</th>
                      <th className="py-2.5 px-3 font-semibold text-slate-700">Intervalo</th>
                      <th className="py-2.5 px-3 font-semibold text-slate-700">Folga atual</th>
                      <th className="py-2.5 px-3 font-semibold text-slate-700">Validação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {importedEmployees.map((emp) => (
                      <tr key={`${emp.rowIndex}-${emp.registrationCode}`} className="hover:bg-slate-50">
                        <td className="py-2 px-3 font-mono tabular-nums text-slate-500">
                          {emp.rowIndex}
                        </td>
                        <td className="py-2 px-3 font-mono tabular-nums text-slate-700">
                          {emp.registrationCode}
                        </td>
                        <td className="py-2 px-3 font-medium text-slate-900">
                          {emp.fullName || '—'}
                        </td>
                        <td className="py-2 px-3 text-slate-700">{emp.sectorName}</td>
                        <td className="py-2 px-3 font-mono tabular-nums text-slate-800">
                          {emp.habitualStart && emp.habitualEnd
                            ? `${emp.habitualStart}–${emp.habitualEnd}`
                            : 'Inválido'}
                        </td>
                        <td className="py-2 px-3 font-mono tabular-nums text-slate-600">
                          {emp.breakStart && emp.breakEnd
                            ? `${emp.breakStart}–${emp.breakEnd}`
                            : `${emp.breakMinutes}min`}
                        </td>
                        <td className="py-2 px-3 text-slate-600">
                          {emp.currentRestDays.length > 0 ? emp.currentRestDays.join(', ') : '—'}
                        </td>
                        <td className="py-2 px-3">
                          {emp.status === 'valid' ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              OK
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-red-700 font-medium">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                              {emp.reason}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Primary Action Footer */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-slate-200 rounded-lg px-5 py-4">
        <div className="text-xs text-slate-600">
          {canGenerate ? (
            <span>
              Pronto para gerar escala 5x2 para{' '}
              <strong className="text-slate-900">{validCount} colaboradores</strong> em{' '}
              <strong className="text-slate-900">{datesPreview.length} dias</strong>.
            </span>
          ) : (
            <span>
              Importe uma planilha válida (ou clique em "Carregar exemplo") e selecione um período para liberar a geração.
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onGenerateScale}
          disabled={!canGenerate}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-900 hover:bg-blue-800 disabled:bg-slate-300 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <Play className="w-4 h-4 fill-current" />
          GERAR NOVA ESCALA
        </button>
      </div>
    </div>
  );
}
