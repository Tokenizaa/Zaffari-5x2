import ExcelJS from 'exceljs';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  CoverageSlotMetric,
  DayType,
  GenerationStatus,
  ScheduleAssignment,
  ScheduleValidation,
  Sector,
  UnitOperatingHour,
} from '../types/smartshift';
import { computeWorkedMinutes, parseTimeToMinutes } from '../engine/laborEngine';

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
  breakAutoEstimated: boolean;
  currentRestDays: string[];
  notes: string;
  status:
    | 'valid'
    | 'duplicate'
    | 'invalid_time'
    | 'missing_field'
    | 'incomplete_break'
    | 'invalid_rest_day';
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
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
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

const VALID_WEEKDAY_TOKENS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'];

export function isValidPortugueseWeekdayToken(token: string): boolean {
  const norm = token
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (!norm) return true;
  return VALID_WEEKDAY_TOKENS.some((t) => norm.startsWith(t));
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
  if (!buffer || buffer.byteLength === 0) {
    throw new Error('O arquivo selecionado está vazio (0 bytes).');
  }

  const lower = fileName.toLowerCase();

  if (lower.endsWith('.csv')) {
    const text = new TextDecoder('utf-8').decode(buffer);
    const rows = parseCsvText(text);
    if (rows.length === 0) {
      throw new Error('O arquivo CSV está vazio ou contém apenas o cabeçalho sem linhas de dados.');
    }
    return {
      fileName,
      sheetNames: ['CSV'],
      sheets: { CSV: rows },
      operatingHoursImported: [],
      demandsImported: [],
    };
  }

  if (lower.endsWith('.xls')) {
    const sig = new Uint8Array(buffer.slice(0, 4));
    if (sig[0] === 0xd0 && sig[1] === 0xcf && sig[2] === 0x11 && sig[3] === 0xe0) {
      throw new Error(
        'Arquivo .xls legado (formato binário antigo) não é suportado diretamente. Salve a planilha como .xlsx ou .csv no Excel antes de importar.'
      );
    }
  }

  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer);
  } catch {
    throw new Error(
      'Não foi possível ler o arquivo Excel (.xlsx corrompido ou formato incompatível). Verifique se o arquivo abre normalmente e salve como .xlsx.'
    );
  }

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

  if (sheetNames.length === 0 || Object.values(sheets).every((arr) => arr.length === 0)) {
    throw new Error('A planilha .xlsx não contém nenhuma aba com registros de dados.');
  }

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
      const parseStaffCount = (value: unknown): number | null => {
        const raw = extractCellPrimitive(value);
        if (raw === undefined || raw === null || String(raw).trim() === '') return null;
        const parsed = Number(String(raw).trim().replace(',', '.'));
        return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
      };
      const minStaff = parseStaffCount(r.Funcionarios_Minimos ?? r.Minimo);
      const idealStaffRaw = parseStaffCount(r.Funcionarios_Ideais ?? r.Ideal);
      // Não inventar mínimo 1 quando a célula estiver vazia ou for zero.
      // Linha sem mínimo válido ou com ideal abaixo do mínimo não vira demanda.
      const idealStaff = idealStaffRaw ?? minStaff;
      if (
        sectorName &&
        slotStart &&
        slotEnd &&
        minStaff !== null &&
        idealStaff !== null &&
        idealStaff >= minStaff
      ) {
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

export function getImportUnitScopeIssue(
  rows: ReadonlyArray<{ unitName?: string | null }>,
  selectedUnitName: string
): string | null {
  const importedNames = Array.from(
    new Set(rows.map((row) => (row.unitName || '').trim()).filter(Boolean))
  );
  const normalizedNames = new Set(importedNames.map(normKey));

  if (normalizedNames.size > 1) {
    return `A planilha contém dados de múltiplas unidades (${importedNames.join(', ')}). Importe um arquivo por loja para evitar misturar quadros.`;
  }

  if (normalizedNames.size === 1 && !normalizedNames.has(normKey(selectedUnitName))) {
    return `A unidade da planilha (${importedNames[0]}) não corresponde à unidade selecionada (${selectedUnitName}). Selecione a loja correspondente antes de importar.`;
  }

  return null;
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
  const findCol = (candidates: string[], exactOnly: string[] = []) => {
    for (const cand of [...candidates, ...exactOnly]) {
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
    registrationCode: findCol(['matricula', 'registro', 'codigo'], ['cod', 'id', 'idfuncionario']),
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

export interface ImportSummaryStats {
  totalIdentified: number;
  validCount: number;
  invalidCount: number;
  duplicateCount: number;
  missingFieldCount: number;
  incompleteBreakCount: number;
  invalidRestDayCount: number;
  sectorsDetected: string[];
  unitsDetected: string[];
  pendingItems: string[];
}

export function computeImportSummary(
  rows: ImportedEmployeeRow[],
  bundle: ImportedWorkbookBundle | null
): ImportSummaryStats {
  const validRows = rows.filter((r) => r.status === 'valid');
  const invalidRows = rows.filter((r) => r.status !== 'valid');
  const duplicateCount = rows.filter((r) => r.status === 'duplicate').length;
  const missingFieldCount = rows.filter((r) => r.status === 'missing_field').length;
  const incompleteBreakCount = rows.filter((r) => r.status === 'incomplete_break').length;
  const invalidRestDayCount = rows.filter((r) => r.status === 'invalid_rest_day').length;
  const sectorsDetected = Array.from(new Set(validRows.map((r) => r.sectorName).filter(Boolean)));
  const unitsDetected = Array.from(new Set(rows.map((r) => r.unitName).filter(Boolean)));

  const pendingItems: string[] = [];
  if (invalidRows.length > 0) {
    pendingItems.push(
      `${invalidRows.length} registro(s) com inconsistências aguardando correção inline antes da confirmação.`
    );
  }
  const autoBreakCount = validRows.filter((r) => r.breakAutoEstimated).length;
  if (autoBreakCount > 0) {
    pendingItems.push(
      `${autoBreakCount} registro(s) sem colunas de intervalo receberam duração legal padrão (60min >6h, 15min 4h–6h).`
    );
  }
  if (bundle && bundle.operatingHoursImported.length === 0) {
    pendingItems.push('Horários comerciais da loja usarão o cadastro da unidade selecionada.');
  }
  if (bundle && bundle.demandsImported.length === 0) {
    pendingItems.push('Demanda operacional por faixa horária usará os parâmetros configurados na aba Configurações.');
  }

  return {
    totalIdentified: rows.length,
    validCount: validRows.length,
    invalidCount: invalidRows.length,
    duplicateCount,
    missingFieldCount,
    incompleteBreakCount,
    invalidRestDayCount,
    sectorsDetected,
    unitsDetected,
    pendingItems,
  };
}

export function validateImportedRow(
  row: ImportedEmployeeRow,
  allRows: ImportedEmployeeRow[]
): ImportedEmployeeRow {
  const fullName = row.fullName.trim();
  const hStart = normalizeTime(row.habitualStart) || '';
  const hEnd = normalizeTime(row.habitualEnd) || '';
  const bStartRaw = row.breakStart.trim();
  const bEndRaw = row.breakEnd.trim();
  const bStartNorm = bStartRaw ? normalizeTime(bStartRaw) : '';
  const bEndNorm = bEndRaw ? normalizeTime(bEndRaw) : '';

  let breakMinutes = row.breakMinutes;
  let breakAutoEstimated = row.breakAutoEstimated;
  if (bStartNorm && bEndNorm) {
    const diff = computeWorkedMinutes(bStartNorm, bEndNorm, 0);
    if (diff > 0 && diff <= 180) {
      breakMinutes = diff;
      breakAutoEstimated = false;
    }
  } else if (!bStartRaw && !bEndRaw && hStart && hEnd) {
    const gross = computeWorkedMinutes(hStart, hEnd, 0);
    breakMinutes = gross > 360 ? 60 : gross > 240 ? 15 : 0;
    breakAutoEstimated = true;
  }

  let status: ImportedEmployeeRow['status'] = 'valid';
  let reason: string | undefined;

  const badRestToken = row.currentRestDays.find((d) => !isValidPortugueseWeekdayToken(d));

  if (!fullName) {
    status = 'missing_field';
    reason = 'Nome do colaborador ausente.';
  } else if (!row.sectorName.trim()) {
    status = 'missing_field';
    reason = 'Setor de atuação ausente.';
  } else if (!hStart || !hEnd || parseTimeToMinutes(hStart) === null || parseTimeToMinutes(hEnd) === null) {
    status = 'invalid_time';
    reason = 'Horário de entrada ou saída inválido ou ausente (use HH:MM).';
  } else if ((bStartRaw && !bStartNorm) || (bEndRaw && !bEndNorm) || (Boolean(bStartRaw) !== Boolean(bEndRaw))) {
    status = 'incomplete_break';
    reason = 'Intervalo incompleto ou inválido: informe início e fim válidos (HH:MM) ou deixe ambos vazios.';
  } else if (bStartNorm && bEndNorm && (computeWorkedMinutes(bStartNorm, bEndNorm, 0) <= 0 || computeWorkedMinutes(bStartNorm, bEndNorm, 0) > 180)) {
    status = 'incomplete_break';
    reason = 'Duração do intervalo fora do intervalo válido (1min a 180min).';
  } else if (badRestToken) {
    status = 'invalid_rest_day';
    reason = `Dia de folga "${badRestToken}" não reconhecido (use Seg, Ter, Qua, Qui, Sex, Sab ou Dom).`;
  } else {
    const regClean = row.registrationCode.trim();
    const isTmp = regClean.startsWith('TMP-');
    const dup = allRows.some((other) => {
      if (other.rowIndex >= row.rowIndex || other.status !== 'valid') return false;
      if (!isTmp && other.registrationCode.trim().toLowerCase() === regClean.toLowerCase()) {
        return other.fullName.trim().toLowerCase() === fullName.toLowerCase();
      }
      return (
        other.fullName.trim().toLowerCase() === fullName.toLowerCase() &&
        other.sectorName.trim().toLowerCase() === row.sectorName.trim().toLowerCase()
      );
    });
    if (dup) {
      status = 'duplicate';
      reason = `Colaborador duplicado (${row.registrationCode} — ${fullName}).`;
    }
  }

  return {
    ...row,
    habitualStart: hStart || row.habitualStart,
    habitualEnd: hEnd || row.habitualEnd,
    breakStart: bStartNorm || bStartRaw,
    breakEnd: bEndNorm || bEndRaw,
    breakMinutes,
    breakAutoEstimated,
    status,
    reason,
  };
}

const WEEKDAY_COL_KEYS: Array<{ keys: string[]; label: string }> = [
  { keys: ['segunda', 'seg'], label: 'Seg' },
  { keys: ['terca', 'ter'], label: 'Ter' },
  { keys: ['quarta', 'qua'], label: 'Qua' },
  { keys: ['quinta', 'qui'], label: 'Qui' },
  { keys: ['sexta', 'sex'], label: 'Sex' },
  { keys: ['sabado', 'sab'], label: 'Sab' },
  { keys: ['domingo', 'dom'], label: 'Dom' },
];

function extractRestDaysFromDayColumns(row: Record<string, unknown>): string[] {
  const found: string[] = [];
  for (const [colName, val] of Object.entries(row)) {
    const nCol = normKey(colName);
    const matchDay = WEEKDAY_COL_KEYS.find((d) => d.keys.includes(nCol));
    if (!matchDay) continue;
    const low = String(val ?? '').toLowerCase().trim();
    if (low.includes('folga') || low === 'dsr' || low === 'off' || low.includes('descanso')) {
      found.push(matchDay.label);
    }
  }
  return found;
}

export function extractEmployeesFromRows(
  rows: Record<string, unknown>[],
  mapping: ColumnMapping,
  fallbackUnitName: string
): ImportedEmployeeRow[] {
  const initialRows: ImportedEmployeeRow[] = rows.map((row, idx) => {
    const get = (col: string) => (col ? String(row[col] ?? '').trim() : '');

    const rawReg = get(mapping.registrationCode);
    const registrationCode = rawReg || `TMP-${String(idx + 1).padStart(3, '0')}`;
    const fullName = get(mapping.fullName);
    const unitName = get(mapping.unitName) || fallbackUnitName;
    const sectorName = get(mapping.sectorName) || '';
    const roleTitle = get(mapping.roleTitle) || 'Operador';
    const weeklyRaw = Number(get(mapping.weeklyHoursLimit).replace(',', '.'));
    const weeklyHoursLimit = Number.isFinite(weeklyRaw) && weeklyRaw > 0 ? weeklyRaw : 40;

    const rawStart = mapping.habitualStart ? row[mapping.habitualStart] : '';
    const rawEnd = mapping.habitualEnd ? row[mapping.habitualEnd] : '';
    const habitualStart = normalizeTime(rawStart) || String(rawStart ?? '').trim();
    const habitualEnd = normalizeTime(rawEnd) || String(rawEnd ?? '').trim();

    const rawBStart = mapping.breakStart ? row[mapping.breakStart] : '';
    const rawBEnd = mapping.breakEnd ? row[mapping.breakEnd] : '';
    const breakStart = normalizeTime(rawBStart) || String(rawBStart ?? '').trim();
    const breakEnd = normalizeTime(rawBEnd) || String(rawBEnd ?? '').trim();

    const restRaw = get(mapping.currentRestDays);
    const currentRestDays = restRaw
      ? restRaw
          .split(/[,;/|]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      : extractRestDaysFromDayColumns(row);

    const notes = get(mapping.notes);

    return {
      rowIndex: idx + 2,
      registrationCode,
      fullName,
      unitName,
      sectorName: sectorName || (mapping.sectorName ? '' : 'Geral'),
      roleTitle,
      weeklyHoursLimit,
      habitualStart,
      habitualEnd,
      breakStart,
      breakEnd,
      breakMinutes: 60,
      breakAutoEstimated: false,
      currentRestDays,
      notes,
      status: 'valid',
    };
  });

  const validated: ImportedEmployeeRow[] = [];
  for (const r of initialRows) {
    validated.push(validateImportedRow(r, validated));
  }
  return validated;
}

export function isExampleEmployeeRow(row: Pick<ImportedEmployeeRow, 'fullName' | 'notes'>): boolean {
  const name = (row.fullName || '').toLowerCase();
  const notes = (row.notes || '').toLowerCase();
  return name.includes('(exemplo)') || notes.includes('exemplo demonstrativo');
}

export function evaluateExportEligibility(params: {
  generationStatus?: GenerationStatus;
  mandatoryViolationsCount?: number;
  allowInvalidAuditExport?: boolean;
}): { allowed: boolean; isAuditOnly: boolean; reason?: string } {
  const hasInvalidStatus =
    params.generationStatus === 'invalid' || (params.mandatoryViolationsCount ?? 0) > 0;
  if (hasInvalidStatus && !params.allowInvalidAuditExport) {
    return {
      allowed: false,
      isAuditOnly: false,
      reason:
        'Exportação padrão bloqueada: a escala possui violações obrigatórias ou folgas consecutivas (Escala inválida). Corrija antes de exportar ou utilize a exportação exclusiva de auditoria.',
    };
  }
  return { allowed: true, isAuditOnly: hasInvalidStatus };
}

export interface ExportScheduleParams {
  unitName: string;
  periodLabel: string;
  dates: string[];
  assignments: ScheduleAssignment[];
  coverage: CoverageSlotMetric[];
  validations: ScheduleValidation[];
  sectors: Sector[];
  operatingHours: UnitOperatingHour[];
  isDemo?: boolean;
  generationStatus?: GenerationStatus;
  mandatoryViolationsCount?: number;
  allowInvalidAuditExport?: boolean;
  generationStatusLabel?: string;
  ruleSummary?: string;
  strategyLabel?: string;
  infeasibilityReasons?: string[];
}

export async function buildScheduleExcelBuffer(params: ExportScheduleParams): Promise<ArrayBuffer> {
  const eligibility = evaluateExportEligibility({
    generationStatus: params.generationStatus,
    mandatoryViolationsCount: params.mandatoryViolationsCount,
    allowInvalidAuditExport: params.allowInvalidAuditExport,
  });
  if (!eligibility.allowed) {
    throw new Error(eligibility.reason);
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Zaffari 5x2';
  wb.created = new Date();

  const demoTag = params.isDemo ? ' [MODO DE DEMONSTRAÇÃO — DADOS FICTÍCIOS]' : '';
  const invalidTag = eligibility.isAuditOnly ? ' [ESCALA INVÁLIDA — PROIBIDO USO OPERACIONAL (AUDITORIA)]' : '';

  // Aba 1: Escala
  const wsGrid = wb.addWorksheet('Escala');
  wsGrid.addRow([`Zaffari 5x2 — Escala Gerada (${params.unitName})${demoTag}${invalidTag}`]).font = {
    bold: true,
    size: 13,
    color: eligibility.isAuditOnly ? { argb: 'FFB91C1C' } : undefined,
  };
  wsGrid.addRow([
    `Período: ${params.periodLabel} · Situação: ${params.generationStatusLabel || 'Gerada'} · Emissão: ${new Date().toLocaleString('pt-BR')}`,
  ]).font = {
    size: 10,
    color: { argb: 'FF475569' },
  };
  if (eligibility.isAuditOnly) {
    wsGrid.addRow([
      'AVISO CRÍTICO: Esta escala contém violações obrigatórias de jornada/folga e NÃO está apta para uso operacional.',
    ]).font = { bold: true, size: 10, color: { argb: 'FFB91C1C' } };
  }
  wsGrid.addRow([]);

  const dayHeaders = params.dates.map((d) => {
    const label = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'][new Date(d + 'T12:00:00Z').getUTCDay()];
    return `${label} ${d.slice(8)}/${d.slice(5, 7)}`;
  });
  const headerRow = wsGrid.addRow(['Matrícula', 'Funcionário', 'Setor', 'Horas Totais', ...dayHeaders]);
  headerRow.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
  });

  const byEmp = new Map<
    string,
    { reg: string; name: string; sector: string; map: Map<string, ScheduleAssignment> }
  >();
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
        return `${a.shiftStart}-${a.shiftEnd}${brk}${a.isManualOverride ? ' *' : ''}`;
      }
      return a.assignmentType === 'rest'
        ? 'Folga'
        : a.assignmentType === 'holiday_off'
          ? 'Feriado/Fechada'
          : 'Indisponível';
    });
    wsGrid.addRow([emp.reg, emp.name, emp.sector, `${(totalMins / 60).toFixed(1)}h`, ...cells]);
  }
  wsGrid.columns.forEach((col) => (col.width = 20));

  // Aba 2: Funcionarios
  const wsEmp = wb.addWorksheet('Funcionarios');
  const hEmp = wsEmp.addRow([
    'Matrícula',
    'Funcionário',
    'Setor',
    'Dias Trabalhados',
    'Folgas 5x2',
    'Domingos Trabalhados',
    'Horas Totais',
    'Ajuste Manual',
  ]);
  hEmp.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
  });
  for (const emp of byEmp.values()) {
    const list = Array.from(emp.map.values());
    const workedDays = list.filter((a) => a.assignmentType === 'work').length;
    const restDays = list.filter((a) => a.assignmentType === 'rest' || a.assignmentType === 'holiday_off').length;
    const sunWorked = list.filter(
      (a) => a.assignmentType === 'work' && new Date(a.workDate + 'T12:00:00Z').getUTCDay() === 0
    ).length;
    const totalMins = list.reduce((acc, a) => acc + a.workedMinutes, 0);
    const hasEdit = list.some((a) => a.isManualOverride);
    wsEmp.addRow([
      emp.reg,
      emp.name,
      emp.sector,
      workedDays,
      restDays,
      sunWorked,
      `${(totalMins / 60).toFixed(1)}h`,
      hasEdit ? 'Sim' : 'Não',
    ]);
  }
  wsEmp.columns.forEach((col) => (col.width = 20));

  // Aba 3: Cobertura
  const wsCov = wb.addWorksheet('Cobertura');
  const hCov = wsCov.addRow([
    'Setor',
    'Data',
    'Dia',
    'Faixa',
    'Ativos',
    'Em Intervalo',
    'Mínimo',
    'Ideal',
    'Déficit',
    'Resultado',
  ]);
  hCov.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
  });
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
      c.status || (c.deficit > 0 ? 'Déficit' : 'Atendido'),
    ]);
  }
  wsCov.columns.forEach((col) => (col.width = 16));

  // Aba 4: Validacoes
  const wsVal = wb.addWorksheet('Validacoes');
  const hVal = wsVal.addRow(['Categoria', 'Severidade', 'Código', 'Funcionário / Setor', 'Data', 'Descrição', 'Sugestão de ajuste']);
  hVal.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
  });
  const extraReasons = (params.infeasibilityReasons || []).filter(
    (msg) => !params.validations.some((v) => v.message === msg)
  );
  if (params.validations.length === 0 && extraReasons.length === 0) {
    wsVal.addRow(['legal', 'OK', 'CONFORME', 'Todos', '-', 'Nenhuma violação trabalhista encontrada.', '-']);
  } else {
    for (const v of params.validations) {
      wsVal.addRow([
        v.ruleCategory || 'legal',
        v.severity,
        v.ruleCode,
        v.employeeName || v.sectorName || 'Geral',
        v.workDate || '-',
        v.message,
        v.suggestedFix || '-',
      ]);
    }
    for (const msg of extraReasons) {
      wsVal.addRow(['mandatory_operational', 'mandatory_violation', 'CAPACIDADE-5X2', 'Geral', '-', msg, 'Ajuste restrições ou quadro do setor.']);
    }
  }
  wsVal.columns.forEach((col) => (col.width = 30));

  // Aba 5: Parametros
  const wsParam = wb.addWorksheet('Parametros');
  const hParam = wsParam.addRow(['Parâmetro', 'Valor']);
  hParam.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
  });
  wsParam.addRow(['Unidade', params.unitName]);
  wsParam.addRow(['Período', params.periodLabel]);
  wsParam.addRow(['Modo de dados', params.isDemo ? 'MODO DE DEMONSTRAÇÃO — DADOS FICTÍCIOS' : 'Dados Operacionais (Sessão Local)']);
  wsParam.addRow(['Situação da escala', params.generationStatusLabel || 'Gerada']);
  wsParam.addRow(['Estratégia utilizada', params.strategyLabel || '5x2 padrão']);
  wsParam.addRow(['Regra trabalhista ativa', params.ruleSummary || 'Regime Base CLT / Parâmetros locais']);
  wsParam.addRow(['Setores configurados', params.sectors.map((s) => s.name).join(', ') || '-']);
  wsParam.addRow(['Data de exportação', new Date().toLocaleString('pt-BR')]);
  wsParam.columns.forEach((col) => (col.width = 45));

  return await wb.xlsx.writeBuffer();
}

export async function exportScheduleToExcel(params: ExportScheduleParams) {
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
  coverage?: CoverageSlotMetric[];
  isDemo?: boolean;
  generationStatus?: GenerationStatus;
  mandatoryViolationsCount?: number;
  allowInvalidAuditExport?: boolean;
  generationStatusLabel?: string;
}) {
  const eligibility = evaluateExportEligibility({
    generationStatus: params.generationStatus,
    mandatoryViolationsCount: params.mandatoryViolationsCount,
    allowInvalidAuditExport: params.allowInvalidAuditExport,
  });
  if (!eligibility.allowed) {
    throw new Error(eligibility.reason);
  }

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

    let yCursor = 14;
    if (params.isDemo) {
      doc.setFontSize(9);
      doc.setTextColor(180, 83, 9);
      doc.text('MODO DE DEMONSTRAÇÃO — DADOS FICTÍCIOS (USO EXCLUSIVO PARA TESTE)', 14, yCursor);
      yCursor += 5;
    }
    if (eligibility.isAuditOnly) {
      doc.setFontSize(9);
      doc.setTextColor(185, 28, 28);
      doc.text('ESCALA INVÁLIDA — PROIBIDO USO OPERACIONAL (DOCUMENTO EXCLUSIVO DE AUDITORIA)', 14, yCursor);
      yCursor += 5;
    }

    doc.setFontSize(14);
    doc.setTextColor(15, 23, 42);
    doc.text(`Zaffari 5x2 — Escala de Trabalho (${params.unitName})`, 14, yCursor);
    yCursor += 6;

    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Período: ${params.periodLabel} | Situação: ${params.generationStatusLabel || 'Gerada'} | Semana ${w + 1} de ${totalWeeks} | Emissão: ${new Date().toLocaleString('pt-BR')}`,
      14,
      yCursor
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
          const brkStr = a.breakStart && a.breakEnd ? `\nInt ${a.breakStart}-${a.breakEnd}` : '';
          return `${a.shiftStart}-${a.shiftEnd}${brkStr}${a.isManualOverride ? ' *' : ''}`;
        }
        return a.assignmentType === 'rest'
          ? 'Folga'
          : a.assignmentType === 'holiday_off'
            ? 'Feriado'
            : 'Indisp.';
      }),
    ]);

    autoTable(doc, {
      startY: yCursor + 5,
      head: [head],
      body,
      styles: { fontSize: 7.2, cellPadding: 2 },
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 250, 252] },
    });
  }

  const deficitRows = (params.coverage || []).filter((c) => c.deficit > 0);
  if (deficitRows.length > 0) {
    const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 140;
    autoTable(doc, {
      startY: finalY + 8,
      head: [['Setor', 'Data', 'Faixa', 'Mínimo', 'Alocado', 'Em Intervalo', 'Déficit']],
      body: deficitRows
        .slice(0, 25)
        .map((c) => [
          c.sectorName,
          `${c.dayLabel} ${c.workDate}`,
          `${c.slotStart}-${c.slotEnd}`,
          String(c.minRequired),
          String(c.scheduledActive),
          String(c.onBreak),
          `-${c.deficit}`,
        ]),
      styles: { fontSize: 7.5 },
      headStyles: { fillColor: [185, 28, 28], textColor: 255 },
    });
  }

  if (params.validations.length > 0) {
    const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 150;
    autoTable(doc, {
      startY: finalY + 8,
      head: [['Severidade', 'Regra', 'Resumo / Observação Trabalhista & Operacional']],
      body: params.validations.slice(0, 30).map((v) => [v.severity, v.ruleCode, v.message]),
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
  coverage?: CoverageSlotMetric[];
  isDemo?: boolean;
  generationStatus?: GenerationStatus;
  mandatoryViolationsCount?: number;
  allowInvalidAuditExport?: boolean;
  generationStatusLabel?: string;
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
  // Keep the Blob URL alive long enough for the browser to begin the download.
  // Revoking it synchronously can cancel downloads in Chromium-based browsers.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
