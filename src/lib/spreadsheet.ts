import ExcelJS from 'exceljs';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  CoverageSlotMetric,
  DayType,
  ScheduleAssignment,
  ScheduleValidation,
  Sector,
  UnitOperatingHour,
} from '../types/smartshift';
import { computeWorkedMinutes } from '../engine/laborEngine';

export interface ImportedEmployeeRow {
  rowIndex: number;
  registrationCode: string;
  fullName: string;
  unitName: string;
  sectorName: string;
  roleTitle: string;
  weeklyHoursLimit: number;
  habitualStart: string;
  habitualEnd: string;
  breakStart: string;
  breakEnd: string;
  breakMinutes: number;
  currentRestDays: string[];
  notes: string;
  status: 'valid' | 'duplicate' | 'invalid_time' | 'missing_field';
  reason?: string;
}

export interface ImportedWorkbookBundle {
  fileName: string;
  sheetNames: string[];
  sheets: Record<string, Record<string, unknown>[]>;
  operatingHoursImported: Array<{
    unitName: string;
    dayType: DayType;
    openTime: string;
    closeTime: string;
    isClosed: boolean;
  }>;
  demandsImported: Array<{
    unitName: string;
    sectorName: string;
    dayType: 'weekday' | 'saturday' | 'sunday';
    slotStart: string;
    slotEnd: string;
    minStaff: number;
    idealStaff: number;
  }>;
}

export interface ColumnMapping {
  registrationCode: string;
  fullName: string;
  unitName: string;
  sectorName: string;
  roleTitle: string;
  weeklyHoursLimit: string;
  habitualStart: string;
  habitualEnd: string;
  breakStart: string;
  breakEnd: string;
  currentRestDays: string;
  notes: string;
}

function extractCellPrimitive(val: unknown): unknown {
  if (val && typeof val === 'object' && !(val instanceof Date)) {
    const obj = val as { result?: unknown; text?: unknown; richText?: Array<{ text?: string }> };
    if (obj.result !== undefined) return obj.result;
    if (obj.text !== undefined) return obj.text;
    if (Array.isArray(obj.richText)) return obj.richText.map((r) => r.text ?? '').join('');
  }
  return val;
}

export function normalizeTime(val: unknown): string | null {
  const raw = extractCellPrimitive(val);
  if (raw === undefined || raw === null || raw === '') return null;
  if (raw instanceof Date) {
    return `${String(raw.getUTCHours()).padStart(2, '0')}:${String(raw.getUTCMinutes()).padStart(2, '0')}`;
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw < 1) {
    const totalMins = Math.round(raw * 1440);
    const h = Math.floor(totalMins / 60) % 24;
    const min = totalMins % 60;
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  }
  const s = String(raw).trim();
  const m = /^(\d{1,2}):(\d{2})/.exec(s);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

export function mapPtDayToDayType(val: string): DayType | null {
  const low = val.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  if (low.includes('seg')) return 'monday';
  if (low.includes('ter')) return 'tuesday';
  if (low.includes('qua')) return 'wednesday';
  if (low.includes('qui')) return 'thursday';
  if (low.includes('sex')) return 'friday';
  if (low.includes('sab')) return 'saturday';
  if (low.includes('dom')) return 'sunday';
  if (low.includes('fer')) return 'holiday';
  return null;
}

export function parseCsvText(text: string): Record<string, unknown>[] {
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

export async function buildStandardTemplateBuffer(): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Zaffari 5x2';
  wb.created = new Date();

  // ABA 1 — FUNCIONÁRIOS
  const wsEmp = wb.addWorksheet('Funcionarios');
  const empHeaders = [
    'Matricula',
    'Nome',
    'Unidade',
    'Setor',
    'Cargo',
    'Jornada_Semanal',
    'Entrada_Atual',
    'Saida_Atual',
    'Intervalo_Inicio',
    'Intervalo_Fim',
    'Segunda',
    'Terca',
    'Quarta',
    'Quinta',
    'Sexta',
    'Sabado',
    'Domingo',
    'Folgas_Atuais',
    'Observacoes',
  ];
  const h1 = wsEmp.addRow(empHeaders);
  h1.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
  });

  const sampleEmployees = [
    ['001', 'Ana Paula Ferreira (Exemplo)', 'Hiper Zaffari Jardim Botânico', 'Frente de Caixa', 'Operadora de Caixa', 42, '07:30', '16:30', '11:30', '12:30', '07:30-16:30', '07:30-16:30', '07:30-16:30', '07:30-16:30', '07:30-16:30', '07:30-16:30', 'Folga', 'Dom', 'Exemplo demonstrativo'],
    ['002', 'Bruno Henrique Silva (Exemplo)', 'Hiper Zaffari Jardim Botânico', 'Frente de Caixa', 'Operador de Caixa', 42, '09:00', '18:00', '13:00', '14:00', '09:00-18:00', '09:00-18:00', '09:00-18:00', '09:00-18:00', '09:00-18:00', 'Folga', '09:00-18:00', 'Sab', 'Exemplo demonstrativo'],
    ['003', 'Camila Costa Ribeiro (Exemplo)', 'Hiper Zaffari Jardim Botânico', 'Frente de Caixa', 'Operadora de Caixa', 42, '13:30', '22:30', '17:30', '18:30', '13:30-22:30', '13:30-22:30', '13:30-22:30', '13:30-22:30', 'Folga', '13:30-22:30', '13:30-22:30', 'Sex', 'Exemplo demonstrativo'],
    ['004', 'Daniel Oliveira Santos (Exemplo)', 'Hiper Zaffari Jardim Botânico', 'Açougue', 'Açougueiro', 42, '07:30', '16:30', '12:00', '13:00', '07:30-16:30', '07:30-16:30', '07:30-16:30', '07:30-16:30', '07:30-16:30', '07:30-16:30', 'Folga', 'Dom', 'Exemplo demonstrativo'],
    ['005', 'Eduarda Almeida Lima (Exemplo)', 'Hiper Zaffari Jardim Botânico', 'Açougue', 'Atendente de Açougue', 42, '13:00', '22:00', '17:00', '18:00', '13:00-22:00', '13:00-22:00', 'Folga', '13:00-22:00', '13:00-22:00', '13:00-22:00', '13:00-22:00', 'Qua', 'Exemplo demonstrativo'],
    ['006', 'Felipe Souza Martins (Exemplo)', 'Hiper Zaffari Jardim Botânico', 'Padaria', 'Padeiro', 42, '07:30', '16:30', '11:30', '12:30', '07:30-16:30', '07:30-16:30', '07:30-16:30', 'Folga', '07:30-16:30', '07:30-16:30', '07:30-16:30', 'Qui', 'Exemplo demonstrativo'],
    ['007', 'Gabriela Rocha Dias (Exemplo)', 'Hiper Zaffari Jardim Botânico', 'Padaria', 'Atendente de Padaria', 42, '13:00', '22:00', '17:00', '18:00', '13:00-22:00', 'Folga', '13:00-22:00', '13:00-22:00', '13:00-22:00', '13:00-22:00', '13:00-22:00', 'Ter', 'Exemplo demonstrativo'],
    ['008', 'Henrique Barbosa Nunes (Exemplo)', 'Hiper Zaffari Jardim Botânico', 'Reposição', 'Repositor', 42, '08:00', '17:00', '12:00', '13:00', '08:00-17:00', '08:00-17:00', '08:00-17:00', '08:00-17:00', '08:00-17:00', '08:00-17:00', 'Folga', 'Dom', 'Exemplo demonstrativo'],
  ];
  sampleEmployees.forEach((r) => wsEmp.addRow(r));
  wsEmp.columns.forEach((col) => (col.width = 18));

  // ABA 2 — FUNCIONAMENTO
  const wsHours = wb.addWorksheet('Funcionamento');
  const h2 = wsHours.addRow(['Unidade', 'Dia_Semana', 'Abertura', 'Fechamento', 'Aberto', 'Observacoes']);
  h2.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
  });
  [
    ['Hiper Zaffari Jardim Botânico', 'Segunda', '07:30', '22:30', 'Sim', 'Horário comercial exemplo'],
    ['Hiper Zaffari Jardim Botânico', 'Terca', '07:30', '22:30', 'Sim', 'Horário comercial exemplo'],
    ['Hiper Zaffari Jardim Botânico', 'Quarta', '07:30', '22:30', 'Sim', 'Horário comercial exemplo'],
    ['Hiper Zaffari Jardim Botânico', 'Quinta', '07:30', '22:30', 'Sim', 'Horário comercial exemplo'],
    ['Hiper Zaffari Jardim Botânico', 'Sexta', '07:30', '22:30', 'Sim', 'Horário comercial exemplo'],
    ['Hiper Zaffari Jardim Botânico', 'Sabado', '07:30', '22:30', 'Sim', 'Horário comercial exemplo'],
    ['Hiper Zaffari Jardim Botânico', 'Domingo', '07:30', '22:00', 'Sim', 'Horário comercial exemplo'],
  ].forEach((r) => wsHours.addRow(r));
  wsHours.columns.forEach((col) => (col.width = 22));

  // ABA 3 — DEMANDA
  const wsDem = wb.addWorksheet('Demanda');
  const h3 = wsDem.addRow([
    'Unidade',
    'Setor',
    'Dia_Semana',
    'Horario_Inicio',
    'Horario_Fim',
    'Funcionarios_Minimos',
    'Funcionarios_Ideais',
  ]);
  h3.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
  });
  [
    ['Hiper Zaffari Jardim Botânico', 'Frente de Caixa', 'Segunda', '08:00', '12:00', 1, 2],
    ['Hiper Zaffari Jardim Botânico', 'Frente de Caixa', 'Segunda', '14:00', '20:00', 2, 3],
    ['Hiper Zaffari Jardim Botânico', 'Frente de Caixa', 'Domingo', '08:00', '20:00', 1, 2],
    ['Hiper Zaffari Jardim Botânico', 'Açougue', 'Segunda', '08:00', '20:00', 1, 2],
    ['Hiper Zaffari Jardim Botânico', 'Padaria', 'Segunda', '08:00', '20:00', 1, 2],
  ].forEach((r) => wsDem.addRow(r));
  wsDem.columns.forEach((col) => (col.width = 22));

  // ABA 4 — INSTRUÇÕES
  const wsInst = wb.addWorksheet('Instrucoes');
  wsInst.addRow(['Zaffari 5x2 — Instruções de Preenchimento do Modelo Padrão']).font = { bold: true, size: 12 };
  wsInst.addRow(['1. Aba Funcionarios: informe Matricula, Nome, Setor, Entrada_Atual e Saida_Atual (formato HH:MM).']);
  wsInst.addRow(['2. Aba Funcionamento: defina horários comerciais da loja separados das jornadas individuais.']);
  wsInst.addRow(['3. Aba Demanda: informe quantos funcionários mínimos e ideais são necessários por faixa horária e dia.']);
  wsInst.addRow(['4. As linhas de exemplo possuem "(Exemplo)" no nome; substitua pelos dados reais da sua unidade.']);
  wsInst.columns.forEach((col) => (col.width = 80));

  return await wb.xlsx.writeBuffer();
}

export async function downloadStandardTemplate() {
  const buffer = await buildStandardTemplateBuffer();
  triggerBlobDownload(
    new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    'Zaffari_5x2_Modelo_Importacao.xlsx'
  );
}

export async function parseWorkbookArrayBuffer(
  buffer: ArrayBuffer,
  fileName: string
): Promise<ImportedWorkbookBundle> {
  if (fileName.toLowerCase().endsWith('.csv')) {
    const text = new TextDecoder('utf-8').decode(buffer);
    const rows = parseCsvText(text);
    return {
      fileName,
      sheetNames: ['CSV'],
      sheets: { CSV: rows },
      operatingHoursImported: [],
      demandsImported: [],
    };
  }

  if (fileName.toLowerCase().endsWith('.xls')) {
    // Check OLE2 magic bytes (D0 CF 11 E0) vs OOXML zip (PK)
    const sig = new Uint8Array(buffer.slice(0, 4));
    if (sig[0] === 0xd0 && sig[1] === 0xcf && sig[2] === 0x11 && sig[3] === 0xe0) {
      throw new Error(
        'Arquivo .xls legado (formato binário antigo). Salve a planilha como .xlsx ou .csv no Excel antes de importar.'
      );
    }
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);

  const sheets: Record<string, Record<string, unknown>[]> = {};
  const sheetNames: string[] = [];

  wb.eachSheet((ws) => {
    sheetNames.push(ws.name);
    const rows: Record<string, unknown>[] = [];
    let headers: string[] = [];
    ws.eachRow((row, rowNumber) => {
      const values = row.values as unknown[];
      if (rowNumber === 1) {
        headers = values.slice(1).map((v) => String(extractCellPrimitive(v) ?? '').trim());
      } else {
        const obj: Record<string, unknown> = {};
        headers.forEach((h, idx) => {
          if (h) obj[h] = extractCellPrimitive(values[idx + 1]) ?? '';
        });
        if (Object.values(obj).some((v) => String(v ?? '').trim() !== '')) {
          rows.push(obj);
        }
      }
    });
    sheets[ws.name] = rows;
  });

  // Extract Funcionamento & Demanda tabs if present
  const hoursSheetKey = sheetNames.find((s) => s.toLowerCase().includes('funcionamento'));
  const operatingHoursImported: ImportedWorkbookBundle['operatingHoursImported'] = [];
  if (hoursSheetKey) {
    for (const r of sheets[hoursSheetKey]) {
      const dayType = mapPtDayToDayType(String(r.Dia_Semana || r.Dia || ''));
      const openTime = normalizeTime(r.Abertura);
      const closeTime = normalizeTime(r.Fechamento);
      const isClosed = String(r.Aberto || 'Sim').toLowerCase().startsWith('n');
      if (dayType && openTime && closeTime) {
        operatingHoursImported.push({
          unitName: String(r.Unidade || ''),
          dayType,
          openTime,
          closeTime,
          isClosed,
        });
      }
    }
  }

  const demandSheetKey = sheetNames.find((s) => s.toLowerCase().includes('demanda'));
  const demandsImported: ImportedWorkbookBundle['demandsImported'] = [];
  if (demandSheetKey) {
    for (const r of sheets[demandSheetKey]) {
      const sectorName = String(r.Setor || '').trim();
      const dtRaw = String(r.Dia_Semana || r.Dia || '').toLowerCase();
      const dayType: 'weekday' | 'saturday' | 'sunday' = dtRaw.includes('dom')
        ? 'sunday'
        : dtRaw.includes('sab') || dtRaw.includes('sáb')
          ? 'saturday'
          : 'weekday';
      const slotStart = normalizeTime(r.Horario_Inicio || r.Inicio);
      const slotEnd = normalizeTime(r.Horario_Fim || r.Fim);
      const minStaff = Number(r.Funcionarios_Minimos ?? r.Minimo ?? 1) || 1;
      const idealStaff = Number(r.Funcionarios_Ideais ?? r.Ideal ?? minStaff) || minStaff;
      if (sectorName && slotStart && slotEnd) {
        demandsImported.push({
          unitName: String(r.Unidade || ''),
          sectorName,
          dayType,
          slotStart,
          slotEnd,
          minStaff,
          idealStaff,
        });
      }
    }
  }

  return {
    fileName,
    sheetNames,
    sheets,
    operatingHoursImported,
    demandsImported,
  };
}

export async function parseImportedFile(file: File): Promise<ImportedWorkbookBundle> {
  const buffer = await file.arrayBuffer();
  return parseWorkbookArrayBuffer(buffer, file.name);
}

function normKey(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export function detectEmployeesSheetName(sheetNames: string[]): string {
  return (
    sheetNames.find((s) => {
      const n = normKey(s);
      return n.includes('funcionario') || n.includes('colaborador') || n.includes('escala');
    }) ||
    sheetNames[0] ||
    ''
  );
}

export function autoDetectColumnMapping(headers: string[]): ColumnMapping {
  const findCol = (candidates: string[]) => {
    for (const cand of candidates) {
      const found = headers.find((h) => normKey(h) === cand);
      if (found) return found;
    }
    for (const cand of candidates) {
      const found = headers.find((h) => normKey(h).includes(cand));
      if (found) return found;
    }
    return '';
  };

  return {
    registrationCode: findCol(['matricula', 'registro', 'codigo', 'cod', 'id']),
    fullName: findCol(['nome', 'funcionario', 'colaborador', 'empregado']),
    unitName: findCol(['unidade', 'loja', 'filial']),
    sectorName: findCol(['setor', 'departamento', 'area', 'secao']),
    roleTitle: findCol(['cargo', 'funcao', 'ocupacao']),
    weeklyHoursLimit: findCol(['jornadasemanal', 'cargahoraria', 'horasemanal', 'jornada']),
    habitualStart: findCol(['entradaatual', 'entrada', 'horarioinicio', 'inicio', 'turnoentrada']),
    habitualEnd: findCol(['saidaatual', 'saida', 'horariofim', 'fim', 'turnosaida']),
    breakStart: findCol(['intervaloinicio', 'almocoinicio', 'intinicio']),
    breakEnd: findCol(['intervalofim', 'almocofim', 'intfim']),
    currentRestDays: findCol(['folgasatuais', 'folgaatual', 'folgas', 'descanso']),
    notes: findCol(['observacoes', 'observacao', 'obs', 'notas']),
  };
}

export function extractEmployeesFromRows(
  rows: Record<string, unknown>[],
  mapping: ColumnMapping,
  fallbackUnitName: string
): ImportedEmployeeRow[] {
  const seenKeys = new Set<string>();

  return rows.map((row, idx) => {
    const get = (col: string) => (col ? String(row[col] ?? '').trim() : '');

    const registrationCode = get(mapping.registrationCode) || String(idx + 1).padStart(3, '0');
    const fullName = get(mapping.fullName);
    const unitName = get(mapping.unitName) || fallbackUnitName;
    const sectorName = get(mapping.sectorName) || 'Geral';
    const roleTitle = get(mapping.roleTitle) || 'Operador';
    const weeklyRaw = Number(get(mapping.weeklyHoursLimit).replace(',', '.'));
    const weeklyHoursLimit = Number.isFinite(weeklyRaw) && weeklyRaw > 0 ? weeklyRaw : 42;

    const rawStart = mapping.habitualStart ? row[mapping.habitualStart] : '';
    const rawEnd = mapping.habitualEnd ? row[mapping.habitualEnd] : '';
    const habitualStart = normalizeTime(rawStart) || '';
    const habitualEnd = normalizeTime(rawEnd) || '';

    const breakStart = (mapping.breakStart ? normalizeTime(row[mapping.breakStart]) : null) || '';
    const breakEnd = (mapping.breakEnd ? normalizeTime(row[mapping.breakEnd]) : null) || '';
    let breakMinutes = 60;
    if (breakStart && breakEnd) {
      const diff = computeWorkedMinutes(breakStart, breakEnd, 0);
      if (diff > 0 && diff <= 180) breakMinutes = diff;
    }

    const restRaw = get(mapping.currentRestDays);
    const currentRestDays = restRaw
      ? restRaw
          .split(/[,;/|]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    const notes = get(mapping.notes);

    let status: ImportedEmployeeRow['status'] = 'valid';
    let reason: string | undefined;

    if (!fullName) {
      status = 'missing_field';
      reason = 'Nome do colaborador ausente.';
    } else if (!habitualStart || !habitualEnd) {
      status = 'invalid_time';
      reason = 'Horário de entrada ou saída inválido (use HH:MM).';
    } else {
      const dedupKey = `${registrationCode.toLowerCase()}::${fullName.toLowerCase()}`;
      if (seenKeys.has(dedupKey)) {
        status = 'duplicate';
        reason = `Registro duplicado (${registrationCode} — ${fullName}).`;
      }
      seenKeys.add(dedupKey);
    }

    return {
      rowIndex: idx + 2,
      registrationCode,
      fullName,
      unitName,
      sectorName,
      roleTitle,
      weeklyHoursLimit,
      habitualStart,
      habitualEnd,
      breakStart,
      breakEnd,
      breakMinutes,
      currentRestDays,
      notes,
      status,
      reason,
    };
  });
}

export async function buildScheduleExcelBuffer(params: {
  unitName: string;
  periodLabel: string;
  dates: string[];
  assignments: ScheduleAssignment[];
  coverage: CoverageSlotMetric[];
  validations: ScheduleValidation[];
  sectors: Sector[];
  operatingHours: UnitOperatingHour[];
}): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Zaffari 5x2';
  wb.created = new Date();

  // Sheet 1: Escala 5x2 (Funcionário x Dia)
  const wsGrid = wb.addWorksheet('Escala_5x2');
  wsGrid.addRow([`Zaffari 5x2 — Escala Otimizada (${params.unitName})`]).font = { bold: true, size: 13 };
  wsGrid.addRow([`Período: ${params.periodLabel} · Gerado em: ${new Date().toLocaleString('pt-BR')}`]).font = {
    size: 10,
    color: { argb: 'FF475569' },
  };
  wsGrid.addRow([]);

  const dayHeaders = params.dates.map((d) => {
    const label = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'][new Date(d + 'T12:00:00Z').getUTCDay()];
    return `${label} ${d.slice(5)}`;
  });
  const headerRow = wsGrid.addRow(['Matrícula', 'Funcionário', 'Setor', 'Horas Totais', ...dayHeaders]);
  headerRow.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
  });

  const byEmp = new Map<string, { reg: string; name: string; sector: string; map: Map<string, ScheduleAssignment> }>();
  for (const a of params.assignments) {
    const entry = byEmp.get(a.employeeId) || {
      reg: a.registrationCode || '',
      name: a.employeeName || '',
      sector: a.sectorName || '',
      map: new Map(),
    };
    entry.map.set(a.workDate, a);
    byEmp.set(a.employeeId, entry);
  }

  for (const emp of byEmp.values()) {
    const totalMins = Array.from(emp.map.values()).reduce((acc, a) => acc + a.workedMinutes, 0);
    const cells = params.dates.map((d) => {
      const a = emp.map.get(d);
      if (!a) return '-';
      if (a.assignmentType === 'work') {
        const brk = a.breakStart && a.breakEnd ? ` (Int ${a.breakStart}-${a.breakEnd})` : '';
        return `${a.shiftStart}-${a.shiftEnd}${brk}`;
      }
      return a.assignmentType === 'rest' ? 'Folga' : a.assignmentType === 'holiday_off' ? 'Feriado' : 'Afast./Férias';
    });
    wsGrid.addRow([emp.reg, emp.name, emp.sector, `${(totalMins / 60).toFixed(1)}h`, ...cells]);
  }
  wsGrid.columns.forEach((col) => (col.width = 18));

  // Sheet 2: Detalhamento de Horários e Intervalos
  const wsDet = wb.addWorksheet('Detalhamento_Turnos');
  wsDet.addRow(['Matrícula', 'Funcionário', 'Setor', 'Data', 'Situação', 'Entrada', 'Saída', 'Intervalo Início', 'Intervalo Fim', 'Horas']);
  for (const a of params.assignments) {
    wsDet.addRow([
      a.registrationCode || '',
      a.employeeName || '',
      a.sectorName || '',
      a.workDate,
      a.assignmentType === 'work' ? 'Trabalho' : 'Folga 5x2',
      a.shiftStart || '-',
      a.shiftEnd || '-',
      a.breakStart || '-',
      a.breakEnd || '-',
      (computeWorkedMinutes(a.shiftStart, a.shiftEnd, a.breakMinutes) / 60).toFixed(2),
    ]);
  }
  wsDet.columns.forEach((col) => (col.width = 16));

  // Sheet 3: Cobertura Operacional
  const wsCov = wb.addWorksheet('Cobertura_Operacional');
  wsCov.addRow(['Setor', 'Data', 'Dia', 'Faixa', 'Ativos', 'Em Intervalo', 'Mínimo', 'Ideal', 'Déficit', 'Excedente']);
  for (const c of params.coverage) {
    wsCov.addRow([
      c.sectorName,
      c.workDate,
      c.dayLabel,
      `${c.slotStart}-${c.slotEnd}`,
      c.scheduledActive,
      c.onBreak,
      c.minRequired,
      c.idealRequired,
      c.deficit,
      c.surplus,
    ]);
  }
  wsCov.columns.forEach((col) => (col.width = 15));

  // Sheet 4: Validações Trabalhistas
  const wsVal = wb.addWorksheet('Validacoes_Trabalhistas');
  wsVal.addRow(['Severidade', 'Código', 'Funcionário', 'Data', 'Descrição']);
  if (params.validations.length === 0) {
    wsVal.addRow(['OK', 'CONFORME', 'Todos', '-', 'Nenhuma violação trabalhista encontrada.']);
  } else {
    for (const v of params.validations) {
      wsVal.addRow([v.severity, v.ruleCode, v.employeeName || 'Geral', v.workDate || '-', v.message]);
    }
  }
  wsVal.columns.forEach((col) => (col.width = 28));

  return await wb.xlsx.writeBuffer();
}

export async function exportScheduleToExcel(params: {
  unitName: string;
  periodLabel: string;
  dates: string[];
  assignments: ScheduleAssignment[];
  coverage: CoverageSlotMetric[];
  validations: ScheduleValidation[];
  sectors: Sector[];
  operatingHours: UnitOperatingHour[];
}) {
  const buf = await buildScheduleExcelBuffer(params);
  triggerBlobDownload(
    new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `Zaffari_5x2_Escala_${params.unitName.replace(/[^a-zA-Z0-9]+/g, '_')}.xlsx`
  );
}

export function buildSchedulePdfDoc(params: {
  unitName: string;
  periodLabel: string;
  dates: string[];
  assignments: ScheduleAssignment[];
  validations: ScheduleValidation[];
}) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  const byEmp = new Map<string, { name: string; sector: string; map: Map<string, ScheduleAssignment> }>();
  for (const a of params.assignments) {
    const entry = byEmp.get(a.employeeId) || {
      name: a.employeeName || '',
      sector: a.sectorName || '',
      map: new Map(),
    };
    entry.map.set(a.workDate, a);
    byEmp.set(a.employeeId, entry);
  }

  const totalWeeks = Math.max(1, Math.ceil(params.dates.length / 7));

  for (let w = 0; w < totalWeeks; w++) {
    if (w > 0) doc.addPage();
    const weekDates = params.dates.slice(w * 7, (w + 1) * 7);

    doc.setFontSize(14);
    doc.setTextColor(15, 23, 42);
    doc.text(`Zaffari 5x2 — Escala de Trabalho (${params.unitName})`, 14, 15);

    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Período: ${params.periodLabel} | Semana ${w + 1} de ${totalWeeks} | Emissão: ${new Date().toLocaleString('pt-BR')}`,
      14,
      21
    );

    const head = [
      'Funcionário',
      'Setor',
      ...weekDates.map((d) => {
        const label = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'][new Date(d + 'T12:00:00Z').getUTCDay()];
        return `${label} ${d.slice(8)}/${d.slice(5, 7)}`;
      }),
    ];

    const body = Array.from(byEmp.values()).map((emp) => [
      emp.name,
      emp.sector,
      ...weekDates.map((d) => {
        const a = emp.map.get(d);
        if (!a) return '-';
        if (a.assignmentType === 'work') {
          return `${a.shiftStart}-${a.shiftEnd}\nInt ${a.breakStart || '--'}`;
        }
        return a.assignmentType === 'rest' ? 'Folga' : 'Feriado';
      }),
    ]);

    autoTable(doc, {
      startY: 26,
      head: [head],
      body,
      styles: { fontSize: 7.5, cellPadding: 2 },
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 250, 252] },
    });
  }

  if (params.validations.length > 0) {
    const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 150;
    autoTable(doc, {
      startY: finalY + 8,
      head: [['Severidade', 'Regra', 'Observação Trabalhista']],
      body: params.validations.slice(0, 20).map((v) => [v.severity, v.ruleCode, v.message]),
      styles: { fontSize: 7.5 },
      headStyles: { fillColor: [180, 83, 9], textColor: 255 },
    });
  }

  return doc;
}

export function exportScheduleToPdf(params: {
  unitName: string;
  periodLabel: string;
  dates: string[];
  assignments: ScheduleAssignment[];
  validations: ScheduleValidation[];
}) {
  const doc = buildSchedulePdfDoc(params);
  doc.save(`Zaffari_5x2_Escala_${params.unitName.replace(/[^a-zA-Z0-9]+/g, '_')}.pdf`);
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
