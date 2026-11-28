import React, { useEffect, useState } from 'react';
import { FileSpreadsheet, FileText, Download } from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  buildReportDataset,
  exportReportToPdf,
  exportReportToXlsx,
  exportRowsToCsv,
} from '../lib/exporters';
import type { Organization, SchedulePeriod, ScheduleScenario } from '../types/smartshift';

interface ReportsPageProps {
  organization: Organization | undefined;
}

const REPORT_TYPES = [
  { id: 'escala_geral', label: '1. Escala geral da unidade' },
  { id: 'escala_domingos', label: '2. Escala de domingos (1 a cada 3)' },
  { id: 'distribuicao_folgas', label: '3. Distribuição de folgas 5x2' },
  { id: 'cobertura_faixa', label: '4. Cobertura por faixa horária' },
  { id: 'horas_funcionario', label: '5. Horas planejadas por funcionário' },
  { id: 'inconsistencias', label: '6. Inconsistências trabalhistas' },
  { id: 'resumo_cenario', label: '7. Comparativo e eficiência do cenário' },
];

export function ReportsPage({ organization }: ReportsPageProps) {
  const [periods, setPeriods] = useState<SchedulePeriod[]>([]);
  const [selectedScenarioId, setSelectedScenarioId] = useState('');
  const [scenario, setScenario] = useState<ScheduleScenario | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);

  useEffect(() => {
    if (!organization) return;
    apiFetch<SchedulePeriod[]>(`/schedules/periods?organizationId=${organization.id}`).then((list) => {
      setPeriods(list);
      const first = list.flatMap((p) => p.scenarios || [])[0];
      if (first) setSelectedScenarioId(first.id);
      else {
        setSelectedScenarioId('');
        setScenario(null);
      }
    });
  }, [organization?.id]);

  useEffect(() => {
    if (!selectedScenarioId) return;
    apiFetch<ScheduleScenario>(`/schedules/scenarios/${selectedScenarioId}`).then(setScenario);
  }, [selectedScenarioId]);

  const allScenarios = periods.flatMap((p) =>
    (p.scenarios || []).map((s) => ({ ...s, periodStart: p.startDate, periodEnd: p.endDate }))
  );
  const selectedMeta = allScenarios.find((s) => s.id === selectedScenarioId);

  async function handleExport(reportId: string, format: 'xlsx' | 'csv' | 'pdf') {
    if (!scenario) return;
    setExporting(`${reportId}-${format}`);
    try {
      const ds = buildReportDataset(
        reportId,
        scenario,
        scenario.assignments || [],
        scenario.coverage || [],
        scenario.validations || []
      );
      const unitName = scenario.unitName || 'Unidade';
      const periodLabel = selectedMeta
        ? `${selectedMeta.periodStart} a ${selectedMeta.periodEnd}`
        : 'Período';

      if (format === 'csv') {
        exportRowsToCsv(ds.headers, ds.rows, `smartshift_${reportId}.csv`);
      } else if (format === 'xlsx') {
        await exportReportToXlsx({
          title: ds.title,
          unitName,
          periodLabel,
          headers: ds.headers,
          rows: ds.rows,
          fileName: `smartshift_${reportId}.xlsx`,
        });
      } else {
        exportReportToPdf({
          title: ds.title,
          unitName,
          periodLabel,
          headers: ds.headers,
          rows: ds.rows,
          fileName: `smartshift_${reportId}.pdf`,
          landscape: ds.headers.length > 6,
        });
      }
    } finally {
      setExporting(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Relatórios e Exportações (Excel XLSX, CSV BI e PDF)
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Exporte escalas formatadas para uso interno em PDF, planilhas XLSX e bases mensais em CSV para BI.
          </p>
        </div>

        <select
          value={selectedScenarioId}
          onChange={(e) => setSelectedScenarioId(e.target.value)}
          className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md min-w-[260px]"
        >
          <option value="">Selecionar cenário...</option>
          {allScenarios.map((s) => (
            <option key={s.id} value={s.id}>
              {s.unitName} · {s.name}
            </option>
          ))}
        </select>
      </div>

      {!scenario ? (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-500">
          Nenhum cenário selecionado. Gere uma escala no Simulador 5x2 para habilitar as exportações.
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
          {REPORT_TYPES.map((rep) => (
            <div
              key={rep.id}
              className="px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
            >
              <div>
                <div className="text-sm font-medium text-slate-900">{rep.label}</div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Unidade: {scenario.unitName} · Cenário: {scenario.name}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => handleExport(rep.id, 'xlsx')}
                  disabled={Boolean(exporting)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md inline-flex items-center gap-1.5"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                  Excel (.xlsx)
                </button>
                <button
                  onClick={() => handleExport(rep.id, 'csv')}
                  disabled={Boolean(exporting)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5 text-blue-900" />
                  CSV (BI)
                </button>
                <button
                  onClick={() => handleExport(rep.id, 'pdf')}
                  disabled={Boolean(exporting)}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-blue-900 hover:bg-blue-800 rounded-md inline-flex items-center gap-1.5"
                >
                  <FileText className="w-3.5 h-3.5" />
                  PDF
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
