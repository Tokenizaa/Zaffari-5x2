import ExcelJS from 'exceljs';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  CoverageSlotMetric,
  ScheduleAssignment,
  ScheduleScenario,
  ScheduleValidation,
  Unit,
} from '../types/smartshift';

function triggerDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function exportRowsToCsv(headers: string[], rows: (string | number)[][], fileName: string) {
  const escape = (val: string | number) => {
    const s = String(val ?? '');
    if (s.includes(';') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const csvContent =
    '\uFEFF' + [headers.map(escape).join(';'), ...rows.map((r) => r.map(escape).join(';'))].join('\r\n');
  triggerDownload(new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }), fileName);
}

export async function exportReportToXlsx(params: {
  title: string;
  unitName: string;
  periodLabel: string;
  headers: string[];
  rows: (string | number)[][];
  fileName: string;
}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'SmartShift';
  workbook.created = new Date();
  const sheet = workbook.addWorksheet('Relatorio');

  sheet.addRow([`SmartShift — ${params.title}`]);
  sheet.getRow(1).font = { bold: true, size: 13, color: { argb: 'FF0F172A' } };
  sheet.addRow([`Unidade: ${params.unitName} · Período: ${params.periodLabel} · Gerado em: ${new Date().toLocaleString('pt-BR')}`]);
  sheet.getRow(2).font = { size: 10, color: { argb: 'FF475569' } };
  sheet.addRow([]);

  const headerRow = sheet.addRow(params.headers);
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
  });

  for (const r of params.rows) {
    sheet.addRow(r);
  }

  sheet.columns.forEach((col) => {
    let maxLen = 14;
    col.eachCell?.({ includeEmpty: true }, (cell) => {
      const len = String(cell.value ?? '').length;
      if (len > maxLen) maxLen = Math.min(len + 4, 42);
    });
    col.width = maxLen;
  });

  const buffer = await workbook.xlsx.writeBuffer();
  triggerDownload(
    new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    params.fileName
  );
}

export function exportReportToPdf(params: {
  title: string;
  unitName: string;
  periodLabel: string;
  headers: string[];
  rows: (string | number)[][];
  fileName: string;
  landscape?: boolean;
}) {
  const doc = new jsPDF({
    orientation: params.landscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(`SmartShift — ${params.title}`, 14, 16);

  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Unidade: ${params.unitName} | Período: ${params.periodLabel} | Emissão: ${new Date().toLocaleString('pt-BR')}`,
    14,
    22
  );

  autoTable(doc, {
    startY: 27,
    head: [params.headers],
    body: params.rows.map((r) => r.map((c) => String(c ?? ''))),
    styles: { fontSize: 8, cellPadding: 2.2 },
    headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  doc.save(params.fileName);
}

export function exportZaffariUnitsPdf(units: Unit[]) {
  const headers = ['Código', 'Unidade', 'Formato', 'Cidade/UF', 'Seg–Sáb', 'Dom/Fer', 'Status Verificação'];
  const rows = units.map((u) => {
    const mon = u.operatingHours?.find((h) => h.dayType === 'monday');
    const sun = u.operatingHours?.find((h) => h.dayType === 'sunday');
    return [
      u.internalCode,
      u.name,
      u.commercialFormat,
      `${u.city}/${u.state}`,
      mon ? `${mon.openTime || '--'}–${mon.closeTime || '--'}` : '--',
      sun ? `${sun.openTime || '--'}–${sun.closeTime || '--'}` : '--',
      u.verificationStatus === 'verified_operational' ? 'Confirmado' : 'Base Pública Inicial',
    ];
  });
  exportReportToPdf({
    title: 'Base de Unidades da Rede (Grupo Zaffari / Cestto)',
    unitName: `Rede Completa (${units.length} unidades)`,
    periodLabel: 'Consulta Oficial 27/11/2026',
    headers,
    rows,
    fileName: 'smartshift_unidades_rede.pdf',
    landscape: true,
  });
}

export function exportZaffariUnitsCsv(units: Unit[]) {
  const headers = [
    'codigo_interno',
    'unidade',
    'bandeira',
    'formato_comercial',
    'cidade',
    'uf',
    'regiao',
    'seg_sab_abertura',
    'seg_sab_fechamento',
    'domingo_abertura',
    'domingo_fechamento',
    'status_verificacao',
    'fonte_origem',
    'data_consulta',
  ];
  const rows = units.map((u) => {
    const mon = u.operatingHours?.find((h) => h.dayType === 'monday');
    const sun = u.operatingHours?.find((h) => h.dayType === 'sunday');
    return [
      u.internalCode,
      u.name,
      u.brandGroup,
      u.commercialFormat,
      u.city,
      u.state,
      u.regionGroup,
      mon?.openTime || '',
      mon?.closeTime || '',
      sun?.openTime || '',
      sun?.closeTime || '',
      u.verificationStatus,
      u.sourceName,
      u.consultedAt || '',
    ];
  });
  exportRowsToCsv(headers, rows, 'smartshift_unidades_mensal_bi.csv');
}

export function buildReportDataset(
  reportType: string,
  scenario: ScheduleScenario | null,
  assignments: ScheduleAssignment[],
  coverage: CoverageSlotMetric[],
  validations: ScheduleValidation[]
): { title: string; headers: string[]; rows: (string | number)[][] } {
  switch (reportType) {
    case 'escala_geral':
      return {
        title: 'Escala Geral da Unidade',
        headers: ['Matrícula', 'Funcionário', 'Setor', 'Data', 'Situação', 'Entrada', 'Saída', 'Intervalo', 'Horas'],
        rows: assignments.map((a) => [
          a.registrationCode || '',
          a.employeeName || '',
          a.sectorName || '',
          a.workDate,
          a.assignmentType === 'work' ? 'Trabalho' : 'Folga 5x2',
          a.shiftStart || '-',
          a.shiftEnd || '-',
          a.breakStart && a.breakEnd ? `${a.breakStart}–${a.breakEnd}` : '-',
          (a.workedMinutes / 60).toFixed(2),
        ]),
      };
    case 'escala_domingos':
      return {
        title: 'Escala de Domingos',
        headers: ['Matrícula', 'Funcionário', 'Setor', 'Domingo', 'Situação', 'Horário'],
        rows: assignments
          .filter((a) => new Date(a.workDate + 'T12:00:00Z').getUTCDay() === 0)
          .map((a) => [
            a.registrationCode || '',
            a.employeeName || '',
            a.sectorName || '',
            a.workDate,
            a.assignmentType === 'work' ? 'Escalado' : 'Folga Dominical',
            a.shiftStart ? `${a.shiftStart}–${a.shiftEnd}` : '-',
          ]),
      };
    case 'distribuicao_folgas':
      return {
        title: 'Distribuição de Folgas 5x2',
        headers: ['Funcionário', 'Setor', 'Data da Folga', 'Tipo'],
        rows: assignments
          .filter((a) => a.assignmentType !== 'work')
          .map((a) => [a.employeeName || '', a.sectorName || '', a.workDate, 'Descanso Semanal 5x2']),
      };
    case 'cobertura_faixa':
      return {
        title: 'Cobertura Operacional por Faixa Horária',
        headers: ['Setor', 'Data', 'Dia', 'Faixa', 'Ativos', 'Em Intervalo', 'Mínimo', 'Ideal', 'Déficit', 'Excedente'],
        rows: coverage.map((c) => [
          c.sectorName,
          c.workDate,
          c.dayLabel,
          `${c.slotStart}–${c.slotEnd}`,
          c.scheduledActive,
          c.onBreak,
          c.minRequired,
          c.idealRequired,
          c.deficit,
          c.surplus,
        ]),
      };
    case 'horas_funcionario': {
      const byEmp = new Map<string, { name: string; sector: string; mins: number; days: number; rests: number }>();
      for (const a of assignments) {
        const curr = byEmp.get(a.employeeId) || {
          name: a.employeeName || '',
          sector: a.sectorName || '',
          mins: 0,
          days: 0,
          rests: 0,
        };
        if (a.assignmentType === 'work') {
          curr.mins += a.workedMinutes;
          curr.days++;
        } else {
          curr.rests++;
        }
        byEmp.set(a.employeeId, curr);
      }
      return {
        title: 'Horas Planejadas por Funcionário',
        headers: ['Funcionário', 'Setor', 'Dias Trabalhados', 'Folgas', 'Horas Planejadas'],
        rows: Array.from(byEmp.values()).map((v) => [v.name, v.sector, v.days, v.rests, (v.mins / 60).toFixed(1)]),
      };
    }
    case 'inconsistencias':
      return {
        title: 'Inconsistências e Alertas Trabalhistas',
        headers: ['Severidade', 'Código Regra', 'Colaborador', 'Data', 'Descrição'],
        rows: validations.map((v) => [
          v.severity,
          v.ruleCode,
          v.employeeName || 'Geral',
          v.workDate || '-',
          v.message,
        ]),
      };
    default:
      return {
        title: `Resumo do Cenário — ${scenario?.name || 'Escala'}`,
        headers: ['Indicador', 'Valor'],
        rows: scenario
          ? [
              ['Horas Planejadas', scenario.summaryMetrics.totalPlannedHours],
              ['Cobertura Média (%)', scenario.summaryMetrics.averageCoveragePct],
              ['Faixas em Déficit', scenario.summaryMetrics.totalDeficitSlots],
              ['Equilíbrio Domingos (%)', scenario.summaryMetrics.sundayFairnessScore],
              ['Violações Obrigatórias', scenario.summaryMetrics.mandatoryViolationsCount],
            ]
          : [],
      };
  }
}
