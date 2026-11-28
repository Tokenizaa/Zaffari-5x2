import React, { useEffect, useState } from 'react';
import ExcelJS from 'exceljs';
import { Upload, CheckCircle2, AlertTriangle, Download } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { exportRowsToCsv } from '../lib/exporters';
import type { Organization, Unit } from '../types/smartshift';

interface ImportPageProps {
  organization: Organization | undefined;
  units: Unit[];
}

const SYSTEM_FIELDS = [
  { key: 'registrationCode', label: 'Matrícula *', aliases: ['matricula', 'matrícula', 'codigo', 'id', 'registro'] },
  { key: 'fullName', label: 'Nome completo *', aliases: ['nome', 'colaborador', 'funcionario', 'funcionário', 'name'] },
  { key: 'sectorName', label: 'Setor *', aliases: ['setor', 'departamento', 'area', 'área', 'sector'] },
  { key: 'roleTitle', label: 'Cargo / Função', aliases: ['cargo', 'funcao', 'função', 'role'] },
  { key: 'habitualStart', label: 'Entrada habitual *', aliases: ['entrada', 'inicio', 'início', 'hora_entrada', 'start'] },
  { key: 'habitualEnd', label: 'Saída habitual *', aliases: ['saida', 'saída', 'fim', 'hora_saida', 'end'] },
  { key: 'breakMinutes', label: 'Intervalo (min)', aliases: ['intervalo', 'almoco', 'almoço', 'break'] },
  { key: 'weeklyHoursLimit', label: 'Carga Semanal (h)', aliases: ['carga', 'horas_semanais', 'weekly', 'jornada'] },
  { key: 'currentRegime', label: 'Regime atual', aliases: ['regime', 'escala_atual'] },
];

interface ParsedPreviewRow {
  rowIndex: number;
  registrationCode: string;
  fullName: string;
  sectorName: string;
  roleTitle: string;
  habitualStart: string;
  habitualEnd: string;
  breakMinutes: number;
  weeklyHoursLimit: number;
  currentRegime: string;
  status: 'valid' | 'duplicate' | 'invalid_time' | 'missing_field';
  reason?: string;
}

function normalizeTime(val: unknown): string | null {
  if (val === undefined || val === null) return null;
  if (val instanceof Date) {
    return `${String(val.getHours()).padStart(2, '0')}:${String(val.getMinutes()).padStart(2, '0')}`;
  }
  const s = String(val).trim();
  const m = /^(\d{1,2}):(\d{2})/.exec(s);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

function parseCsvText(text: string): Record<string, unknown>[] {
  const clean = text.replace(/^\uFEFF/, '').trim();
  if (!clean) return [];
  const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const delimiter = lines[0].includes(';') ? ';' : ',';
  const splitLine = (line: string) => {
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  };
  const headers = splitLine(lines[0]);
  return lines.slice(1).map((line) => {
    const vals = splitLine(line);
    const obj: Record<string, unknown> = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = vals[idx] ?? '';
    });
    return obj;
  });
}

export function ImportPage({ organization, units }: ImportPageProps) {
  const [targetUnitId, setTargetUnitId] = useState(units[0]?.id || '');
  const [parsedSheets, setParsedSheets] = useState<Record<string, Record<string, unknown>[]>>({});
  const [fileName, setFileName] = useState('');
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [columns, setColumns] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [overwriteExisting, setOverwriteExisting] = useState(false);
  const [saveTemplateName, setSaveTemplateName] = useState('');
  const [history, setHistory] = useState<Array<Record<string, unknown>>>([]);
  const [templates, setTemplates] = useState<Array<Record<string, unknown>>>([]);
  const [resultMsg, setResultMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!targetUnitId && units.length > 0) setTargetUnitId(units[0].id);
  }, [units]);

  async function loadHistory() {
    if (!organization) return;
    const data = await apiFetch<{
      imports: Array<Record<string, unknown>>;
      templates: Array<Record<string, unknown>>;
    }>(`/imports/history?organizationId=${organization.id}`);
    setHistory(data.imports);
    setTemplates(data.templates);
  }

  useEffect(() => {
    loadHistory();
  }, [organization?.id]);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setResultMsg(null);

    if (file.name.toLowerCase().endsWith('.csv')) {
      const text = await file.text();
      const rows = parseCsvText(text);
      const sheets = { CSV: rows };
      setParsedSheets(sheets);
      setSheetNames(['CSV']);
      setSelectedSheet('CSV');
      applySheetRows(rows);
      return;
    }

    const buffer = await file.arrayBuffer();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const sheets: Record<string, Record<string, unknown>[]> = {};
    const names: string[] = [];

    wb.eachSheet((ws) => {
      names.push(ws.name);
      const rows: Record<string, unknown>[] = [];
      let headers: string[] = [];
      ws.eachRow((row, rowNumber) => {
        const values = row.values as unknown[];
        if (rowNumber === 1) {
          headers = values.slice(1).map((v) => String(v ?? '').trim());
        } else {
          const obj: Record<string, unknown> = {};
          headers.forEach((h, idx) => {
            if (h) obj[h] = values[idx + 1] ?? '';
          });
          rows.push(obj);
        }
      });
      sheets[ws.name] = rows;
    });

    setParsedSheets(sheets);
    setSheetNames(names);
    if (names.length > 0) {
      setSelectedSheet(names[0]);
      applySheetRows(sheets[names[0]]);
    }
  }

  function applySheetRows(json: Record<string, unknown>[]) {
    setRawRows(json);
    const cols = json.length > 0 ? Object.keys(json[0]) : [];
    setColumns(cols);

    // Auto-detect column mapping
    const autoMap: Record<string, string> = {};
    for (const field of SYSTEM_FIELDS) {
      const matched = cols.find((col) => {
        const low = col.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        return field.aliases.some((alias) => low.includes(alias.normalize('NFD').replace(/[\u0300-\u036f]/g, '')));
      });
      if (matched) autoMap[field.key] = matched;
    }
    setMapping(autoMap);
  }

  // Build validated preview rows
  const seenRegs = new Set<string>();
  const previewRows: ParsedPreviewRow[] = rawRows.map((raw, idx) => {
    const reg = String(raw[mapping.registrationCode] ?? '').trim();
    const name = String(raw[mapping.fullName] ?? '').trim();
    const sector = String(raw[mapping.sectorName] ?? '').trim();
    const role = String(raw[mapping.roleTitle] ?? 'Operador de Loja').trim() || 'Operador de Loja';
    const startRaw = raw[mapping.habitualStart];
    const endRaw = raw[mapping.habitualEnd];
    const startNorm = normalizeTime(startRaw);
    const endNorm = normalizeTime(endRaw);
    const brk = Number(raw[mapping.breakMinutes] ?? 60) || 60;
    const weekly = Number(raw[mapping.weeklyHoursLimit] ?? 42) || 42;
    const regime = String(raw[mapping.currentRegime] ?? '6x1').trim() || '6x1';

    let status: ParsedPreviewRow['status'] = 'valid';
    let reason: string | undefined;

    if (!reg || !name || !sector) {
      status = 'missing_field';
      reason = 'Matrícula, Nome ou Setor ausente.';
    } else if (seenRegs.has(reg)) {
      status = 'duplicate';
      reason = `Matrícula duplicada na planilha (${reg}).`;
    } else if (!startNorm || !endNorm) {
      status = 'invalid_time';
      reason = `Horário inválido (${String(startRaw)} – ${String(endRaw)}). Use HH:MM.`;
    }

    if (reg) seenRegs.add(reg);

    return {
      rowIndex: idx + 1,
      registrationCode: reg,
      fullName: name,
      sectorName: sector,
      roleTitle: role,
      habitualStart: startNorm || '08:00',
      habitualEnd: endNorm || '17:00',
      breakMinutes: brk,
      weeklyHoursLimit: weekly,
      currentRegime: regime,
      status,
      reason,
    };
  });

  const validRows = previewRows.filter((r) => r.status === 'valid');
  const invalidRows = previewRows.filter((r) => r.status !== 'valid');

  async function confirmImport() {
    if (!organization || !targetUnitId || validRows.length === 0) return;
    const res = await apiFetch<{ imported: number; skipped: number }>('/employees/import', {
      method: 'POST',
      body: JSON.stringify({
        organizationId: organization.id,
        unitId: targetUnitId,
        fileName,
        sheetName: selectedSheet,
        overwriteExisting,
        columnMapping: mapping,
        saveTemplateName: saveTemplateName || undefined,
        rows: validRows.map((r) => ({
          registrationCode: r.registrationCode,
          fullName: r.fullName,
          sectorName: r.sectorName,
          roleTitle: r.roleTitle,
          weeklyHoursLimit: r.weeklyHoursLimit,
          dailyHoursLimit: 8,
          habitualStart: r.habitualStart,
          habitualEnd: r.habitualEnd,
          breakMinutes: r.breakMinutes,
          currentRegime: r.currentRegime,
        })),
      }),
    });
    setResultMsg(
      `Importação concluída: ${res.imported} colaborador(es) importado(s), ${res.skipped} ignorado(s) por duplicidade.`
    );
    loadHistory();
  }

  function downloadSampleCsv() {
    exportRowsToCsv(
      ['Matricula', 'Nome', 'Setor', 'Cargo', 'Entrada', 'Saida', 'Intervalo', 'Carga_Semanal', 'Regime'],
      [
        ['10421', 'Mariana Souza Almeida', 'Frente de Caixa', 'Operadora de Caixa', '07:30', '16:30', '60', '42', '6x1'],
        ['10422', 'Carlos Eduardo Lima', 'Frente de Caixa', 'Operador de Caixa', '13:30', '22:30', '60', '42', '6x1'],
        ['10423', 'Rafael Mendes Costa', 'Açougue', 'Açougueiro', '08:00', '17:00', '60', '42', '6x1'],
        ['10424', 'Juliana Pereira Rocha', 'Padaria', 'Atendente de Padaria', '07:30', '16:30', '60', '42', '6x1'],
        ['10425', 'Thiago Barbosa Dias', 'Reposição', 'Repositor', '13:00', '22:00', '60', '42', '6x1'],
      ],
      'modelo_planilha_rh_smartshift.csv'
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Importador Inteligente de Planilhas (XLSX / XLS / CSV)
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Leitura multi-aba, detecção automática de colunas, validação de duplicidades e mapeamentos reutilizáveis.
          </p>
        </div>

        <button
          onClick={downloadSampleCsv}
          className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md inline-flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          Baixar Modelo CSV Exemplo
        </button>
      </div>

      {resultMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-800">
          {resultMsg}
        </div>
      )}

      {/* Upload & Unit selection */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Unidade de destino
            </label>
            <select
              value={targetUnitId}
              onChange={(e) => setTargetUnitId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.internalCode} · {u.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Selecionar arquivo (.xlsx, .xls ou .csv)
            </label>
            <label className="flex items-center justify-center gap-2 px-4 py-2 border border-dashed border-slate-300 rounded-md cursor-pointer hover:bg-slate-50 text-sm text-slate-700">
              <Upload className="w-4 h-4 text-slate-500" />
              <span>{fileName || 'Clique para selecionar a planilha do RH'}</span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
          </div>
        </div>

        {sheetNames.length > 0 && (
          <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-100">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Aba da planilha</label>
              <select
                value={selectedSheet}
                onChange={(e) => {
                  setSelectedSheet(e.target.value);
                  if (parsedSheets[e.target.value]) applySheetRows(parsedSheets[e.target.value]);
                }}
                className="px-3 py-1.5 text-sm border border-slate-300 rounded-md"
              >
                {sheetNames.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            {templates.length > 0 && (
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Aplicar modelo salvo</label>
                <select
                  onChange={(e) => {
                    const tpl = templates.find((t) => t.id === e.target.value);
                    if (tpl) setMapping(JSON.parse(String(tpl.column_mapping)));
                  }}
                  className="px-3 py-1.5 text-sm border border-slate-300 rounded-md"
                >
                  <option value="">Selecionar mapeamento...</option>
                  {templates.map((t) => (
                    <option key={String(t.id)} value={String(t.id)}>
                      {String(t.name)}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Column Mapping */}
      {columns.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Associação de colunas ({rawRows.length} linhas detectadas)
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {SYSTEM_FIELDS.map((field) => (
              <div key={field.key}>
                <label className="block text-xs font-medium text-slate-700 mb-1">{field.label}</label>
                <select
                  value={mapping[field.key] || ''}
                  onChange={(e) => setMapping({ ...mapping, [field.key]: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value="">— Não mapeado —</option>
                  {columns.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={overwriteExisting}
                  onChange={(e) => setOverwriteExisting(e.target.checked)}
                />
                Sobrescrever funcionários existentes com a mesma matrícula
              </label>

              <input
                type="text"
                placeholder="Salvar mapeamento como modelo (opcional)"
                value={saveTemplateName}
                onChange={(e) => setSaveTemplateName(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md w-64"
              />
            </div>

            <button
              onClick={confirmImport}
              disabled={validRows.length === 0}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-900 hover:bg-blue-800 disabled:opacity-50 rounded-md"
            >
              Confirmar Importação ({validRows.length} válido(s))
            </button>
          </div>
        </div>
      )}

      {/* Preview & Diagnostics */}
      {previewRows.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-900">Pré-visualização e Diagnóstico</span>
            <span className="font-mono text-slate-600 tabular-nums">
              {validRows.length} válidos · {invalidRows.length} com erro/duplicidade
            </span>
          </div>
          <div className="overflow-x-auto max-h-96">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <th className="py-2 px-3">Linha</th>
                  <th className="py-2 px-3">Matrícula</th>
                  <th className="py-2 px-3">Nome</th>
                  <th className="py-2 px-3">Setor</th>
                  <th className="py-2 px-3">Horário</th>
                  <th className="py-2 px-3">Validação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {previewRows.slice(0, 50).map((r) => (
                  <tr key={r.rowIndex}>
                    <td className="py-2 px-3 font-mono text-slate-500">{r.rowIndex}</td>
                    <td className="py-2 px-3 font-mono">{r.registrationCode || '—'}</td>
                    <td className="py-2 px-3 font-medium text-slate-900">{r.fullName || '—'}</td>
                    <td className="py-2 px-3">{r.sectorName || '—'}</td>
                    <td className="py-2 px-3 font-mono">
                      {r.habitualStart}–{r.habitualEnd}
                    </td>
                    <td className="py-2 px-3">
                      {r.status === 'valid' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Válido
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-red-700">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          {r.reason}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Import History */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 text-sm font-semibold text-slate-900">
          Histórico de importações
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <th className="py-2 px-4">Arquivo</th>
                <th className="py-2 px-4">Aba</th>
                <th className="py-2 px-4 text-right">Importados</th>
                <th className="py-2 px-4 text-right">Ignorados</th>
                <th className="py-2 px-4">Responsável</th>
                <th className="py-2 px-4">Data</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {history.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-500">
                    Nenhuma importação registrada ainda.
                  </td>
                </tr>
              ) : (
                history.map((h) => (
                  <tr key={String(h.id)}>
                    <td className="py-2 px-4 font-medium text-slate-900">{String(h.file_name)}</td>
                    <td className="py-2 px-4">{String(h.sheet_name)}</td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums">{String(h.imported_rows)}</td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums">{String(h.failed_rows)}</td>
                    <td className="py-2 px-4">{String(h.created_by)}</td>
                    <td className="py-2 px-4 font-mono text-slate-500">{String(h.created_at)}</td>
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
