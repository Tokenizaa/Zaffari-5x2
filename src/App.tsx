import React, { useEffect, useMemo, useState } from 'react';
import { Layout } from './components/Layout';
import { GeneratePage } from './pages/GeneratePage';
import { EmployeesPage } from './pages/EmployeesPage';
import { ConfigPage } from './pages/ConfigPage';
import { ResultsPage } from './pages/ResultsPage';
import { HelpPage } from './pages/HelpPage';
import { buildInitialUnits } from './engine/zaffariUnits';
import {
  DEFAULT_LABOR_RULES,
  PORTARIA_2041_RULES,
  computeWorkedMinutes,
  evaluateJourneyConsistency,
  isRestAssignmentType,
} from './engine/laborEngine';
import { buildDemoScenarioData } from './engine/demoScenario';
import {
  enumerateDates,
  finalizeLocalSolution,
  runLocal5x2Optimizer,
  type OptimizerInput,
} from './engine/optimizerEngine';
import type {
  Employee,
  LaborRuleVersion,
  ScheduleAssignment,
  Sector,
  Unit,
  UnitOperatingHour,
  UnitSpecialDate,
} from './types/smartshift';
import type {
  LaborConfigState,
  NavTab,
  ScheduleRunRecord,
  ThemeMode,
} from './types/zaffari5x2';
import {
  getImportUnitScopeIssue,
  normalizeTime,
  validateImportedRow,
  type ColumnMapping,
  type ImportedEmployeeRow,
  type ImportedWorkbookBundle,
} from './lib/spreadsheet';
import { filterEmployeesForUnit } from './lib/rosterScope';

const UNIT_CONFIG_STORAGE_KEY = 'zaffari5x2:unit-config:v1';

type PersistedUnitConfig = {
  realUnits: Unit[];
  selectedRealUnitId: string;
  realSectorsByUnit: Record<string, Sector[]>;
  laborConfig: LaborConfigState;
};

function readPersistedUnitConfig(): Partial<PersistedUnitConfig> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(UNIT_CONFIG_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<PersistedUnitConfig>;
    return {
      ...(Array.isArray(parsed.realUnits) ? { realUnits: parsed.realUnits } : {}),
      ...(typeof parsed.selectedRealUnitId === 'string' ? { selectedRealUnitId: parsed.selectedRealUnitId } : {}),
      ...(parsed.realSectorsByUnit && typeof parsed.realSectorsByUnit === 'object'
        ? { realSectorsByUnit: parsed.realSectorsByUnit } : {}),
      ...(parsed.laborConfig && typeof parsed.laborConfig === 'object' ? { laborConfig: parsed.laborConfig } : {}),
    };
  } catch {
    return {};
  }
}

const DEFAULT_MAPPING: ColumnMapping = {
  registrationCode: '',
  fullName: '',
  unitName: '',
  sectorName: '',
  roleTitle: '',
  weeklyHoursLimit: '',
  habitualStart: '',
  habitualEnd: '',
  breakStart: '',
  breakEnd: '',
  currentRestDays: '',
  notes: '',
};

function buildDefaultSectors(unit: Unit): Sector[] {
  // Modelo inicial amplo para supermercados de médio/grande porte.
  // Cada unidade deve remover ou renomear áreas que não existam na sua operação.
  // A demanda começa vazia: nenhum quadro de funcionários é presumido.
  const core = [
    // Operação comercial e atendimento
    'Frente de caixa',
    'Empacotamento',
    'Atendimento ao cliente e recepção',
    'Mercearia e reposição',
    'Hortifrúti (FLV)',
    'Açougue',
    'Padaria',
    'Confeitaria',
    'Frios e laticínios',
    'Bebidas',
    'Congelados',
    'Higiene e limpeza (venda)',
    'Bazar e utilidades',
    // Estoque e fluxo de mercadorias
    'Depósito e armazenagem',
    'Recebimento e conferência de mercadorias',
    'Prevenção de perdas',
    'Segurança patrimonial',
    'Estacionamento e controle de acesso',
    'Entrega e delivery',
    'E-commerce e separação de pedidos',
    // Conservação e infraestrutura
    'Limpeza e conservação',
    'Serviços gerais',
    'Manutenção predial',
    'Manutenção de equipamentos e refrigeração',
    // Gestão e áreas administrativas
    'Gerência e liderança de loja',
    'Recursos humanos e departamento pessoal',
    'Administrativo',
    'Financeiro e tesouraria',
    'Fiscal e controle de documentos',
    'Compras e relacionamento com fornecedores',
    'Tecnologia da informação e suporte',
  ];
  const byFormat: Record<Unit['commercialFormat'], string[]> = {
    Supermercado: [],
    Hipermercado: [
      'Peixaria',
      'Rotisseria e refeições prontas',
      'Cozinha e lanchonete',
      'Adega',
      'Pet shop',
      'Farmácia',
      'Guarda-volumes',
      'Central de monitoramento (CFTV)',
    ],
    Atacadista: [
      'Reposição de pallets e área de atacado',
      'Separação de pedidos em volume',
      'Controle de acesso e apoio de loja',
      'Operação de docas e expedição',
    ],
  };
  const open = unit.operatingHours?.find((hour) => hour.dayType === 'monday')?.openTime || '07:30';
  const close = unit.operatingHours?.find((hour) => hour.dayType === 'monday')?.closeTime || '22:00';
  return [...core, ...byFormat[unit.commercialFormat]].map((name, index) => ({
    id: `sec-template-${unit.id}-${index + 1}`,
    unitId: unit.id,
    code: name.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '').slice(0, 5).toUpperCase(),
    name,
    openTime: open,
    closeTime: close,
    active: true,
    requirements: [],
  }));
}
function buildActiveLaborRules(config: LaborConfigState): LaborRuleVersion[] {
  if (config.transitionPhase === 'auto_normative') {
    return PORTARIA_2041_RULES.map((template) => ({
      ...template,
      minInterShiftRestMinutes: config.minInterShiftHours * 60,
      minBreakMinutesForOver6h: config.minBreakMinutesForOver6h,
      maxConsecutiveWorkDays: config.maxConsecutiveWorkDays,
      weeklyRestDaysRequired: config.weeklyRestDaysRequired,
      sundayRule: config.sundayRule,
    }));
  }

  const chosenId =
    config.transitionPhase === 'base_44'
      ? 'rule-clt-base'
      : config.transitionPhase === 'phase1_42'
        ? 'rule-dec-42h'
        : 'rule-dec-40h';

  const template = DEFAULT_LABOR_RULES.find((r) => r.id === chosenId) || DEFAULT_LABOR_RULES[0];
  return [
    {
      ...template,
      effectiveFrom: '2020-01-01',
      effectiveTo: null,
      maxDailyMinutes: config.maxDailyHours * 60,
      maxWeeklyMinutes: config.maxWeeklyHours * 60,
      minInterShiftRestMinutes: config.minInterShiftHours * 60,
      minBreakMinutesForOver6h: config.minBreakMinutesForOver6h,
      maxConsecutiveWorkDays: config.maxConsecutiveWorkDays,
      weeklyRestDaysRequired: config.weeklyRestDaysRequired,
      sundayRule: config.sundayRule,
      validationStatus:
        config.transitionPhase === 'custom'
          ? config.customRuleValidationStatus
          : template.validationStatus,
    },
  ];
}

function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function restLabelsToNums(labels: string[]): number[] {
  const restDayNums: number[] = [];
  for (const rd of labels) {
    const low = normalizeText(rd);
    if (low.includes('seg')) restDayNums.push(0);
    else if (low.includes('ter')) restDayNums.push(1);
    else if (low.includes('qua')) restDayNums.push(2);
    else if (low.includes('qui')) restDayNums.push(3);
    else if (low.includes('sex')) restDayNums.push(4);
    else if (low.includes('sab')) restDayNums.push(5);
    else if (low.includes('dom')) restDayNums.push(6);
  }
  return restDayNums;
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>('light');
  const [activeTab, setActiveTab] = useState<NavTab>('generate');
  const [dataMode, setDataMode] = useState<'real' | 'demo'>('real');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);


  // Real operational state (isolated from Demo and per Unit)
  const [realUnits, setRealUnits] = useState<Unit[]>(() => {
    const saved = readPersistedUnitConfig();
    return saved.realUnits?.length ? saved.realUnits : buildInitialUnits();
  });
  const [selectedRealUnitId, setSelectedRealUnitId] = useState<string>(() => {
    const saved = readPersistedUnitConfig();
    const units = saved.realUnits?.length ? saved.realUnits : buildInitialUnits();
    return units.some((unit) => unit.id === saved.selectedRealUnitId)
      ? saved.selectedRealUnitId!
      : units[0].id;
  });
  const [realSectorsByUnit, setRealSectorsByUnit] = useState<Record<string, Sector[]>>(() => {
    const saved = readPersistedUnitConfig();
    const units = saved.realUnits?.length ? saved.realUnits : buildInitialUnits();
    const stored = saved.realSectorsByUnit || {};
    const initialUnit = units.find((unit) => unit.id === saved.selectedRealUnitId) || units[0];
    const initialSectors = stored[initialUnit.id]?.length
      ? stored[initialUnit.id]
      : buildDefaultSectors(initialUnit);
    return { ...stored, [initialUnit.id]: initialSectors };
  });
  const [realEmployees, setRealEmployees] = useState<Employee[]>([]);
  const [startDate, setStartDate] = useState<string>('2026-12-21');
  const [endDate, setEndDate] = useState<string>('2026-12-27');

  // Demo isolated state
  const [demoState, setDemoState] = useState<{
    unit: Unit;
    sectors: Sector[];
    employees: Employee[];
    startDate: string;
    endDate: string;
  } | null>(null);

  const [helpModuleId, setHelpModuleId] = useState<number>(1);
  const [laborConfig, setLaborConfig] = useState<LaborConfigState>(() => readPersistedUnitConfig().laborConfig || ({
    transitionPhase: 'auto_normative',
    sundayRule: '1_in_3',
    enforceNonConsecutiveRest: true,
    requireMandatoryCoverage: false,
    strategy: 'coverage_first',
    maxDailyHours: 8,
    maxWeeklyHours: 42,
    minInterShiftHours: 11,
    minBreakMinutesForOver6h: 60,
    maxConsecutiveWorkDays: 6,
    weeklyRestDaysRequired: 2,
    customRuleValidationStatus: 'homologated',
  }));

  // Persiste somente configurações operacionais reais; dados de demonstração e escalas
  // temporárias continuam isolados e não são gravados como operação da unidade.
  useEffect(() => {
    try {
      const snapshot: PersistedUnitConfig = {
        realUnits,
        selectedRealUnitId,
        realSectorsByUnit,
        laborConfig,
      };
      window.localStorage.setItem(UNIT_CONFIG_STORAGE_KEY, JSON.stringify(snapshot));
    } catch (error) {
      console.error('Não foi possível salvar as configurações locais da unidade.', error);
    }
  }, [realUnits, selectedRealUnitId, realSectorsByUnit, laborConfig]);

  function openHelp(moduleId?: number) {
    if (typeof moduleId === 'number') setHelpModuleId(moduleId);
    setActiveTab('help');
  }

  // Spreadsheet preview state
  const [workbook, setWorkbook] = useState<ImportedWorkbookBundle | null>(null);
  const [selectedSheetName, setSelectedSheetName] = useState<string>('');
  const [columnMapping, setColumnMapping] = useState<ColumnMapping>(DEFAULT_MAPPING);
  const [importedRows, setImportedRows] = useState<ImportedEmployeeRow[]>([]);

  // Session run history
  const [history, setHistory] = useState<ScheduleRunRecord[]>([]);
  const [activeRealRunId, setActiveRealRunId] = useState<string | null>(null);
  const [activeDemoRunId, setActiveDemoRunId] = useState<string | null>(null);

  const activeUnits = useMemo(
    () => (dataMode === 'demo' && demoState ? [demoState.unit] : realUnits),
    [dataMode, demoState, realUnits]
  );

  const selectedUnit = useMemo(() => {
    if (dataMode === 'demo' && demoState) return demoState.unit;
    return realUnits.find((u) => u.id === selectedRealUnitId) || realUnits[0];
  }, [dataMode, demoState, realUnits, selectedRealUnitId]);

  const realSectors = useMemo(() => {
    const unit = realUnits.find((u) => u.id === selectedRealUnitId) || realUnits[0];
    return realSectorsByUnit[selectedRealUnitId] || buildDefaultSectors(unit);
  }, [realSectorsByUnit, selectedRealUnitId, realUnits]);

  const activeSectors = useMemo(() => {
    if (dataMode === 'demo' && demoState) return demoState.sectors;
    return realSectors;
  }, [dataMode, demoState, realSectors]);

  const activeEmployees = useMemo(() => {
    if (dataMode === 'demo' && demoState) return demoState.employees;
    // O quadro é mantido em memória para várias unidades, mas cada escala deve
    // receber exclusivamente os colaboradores da unidade atualmente selecionada.
    return filterEmployeesForUnit(realEmployees, selectedRealUnitId);
  }, [dataMode, demoState, realEmployees, selectedRealUnitId]);

  const activeStartDate = dataMode === 'demo' && demoState ? demoState.startDate : startDate;
  const activeEndDate = dataMode === 'demo' && demoState ? demoState.endDate : endDate;

  const activeRunId = dataMode === 'demo' ? activeDemoRunId : activeRealRunId;
  const activeRun = useMemo(
    () => history.find((h) => h.id === activeRunId) || null,
    [history, activeRunId]
  );

  function updateRealSectorsForUnit(
    unitId: string,
    updater: Sector[] | ((prev: Sector[]) => Sector[])
  ) {
    const unit = realUnits.find((u) => u.id === unitId) || realUnits[0];
    setRealSectorsByUnit((prev) => {
      const base = prev[unitId] || buildDefaultSectors(unit);
      const next = typeof updater === 'function' ? updater(base) : updater;
      return { ...prev, [unitId]: next };
    });
  }

  function handleSelectUnit(unitId: string) {
    if (dataMode === 'demo') return;
    setSelectedRealUnitId(unitId);
    const targetUnit = realUnits.find((u) => u.id === unitId);
    if (targetUnit) {
      setRealSectorsByUnit((prev) =>
        prev[unitId]?.length ? prev : { ...prev, [unitId]: buildDefaultSectors(targetUnit) }
      );
    }
  }

  function handleUpdateOperatingHours(unitId: string, hours: UnitOperatingHour[]) {
    if (dataMode === 'demo' && demoState && demoState.unit.id === unitId) {
      setDemoState({
        ...demoState,
        unit: { ...demoState.unit, operatingHours: hours, userModified: true },
      });
      return;
    }
    setRealUnits((prev) =>
      prev.map((u) =>
        u.id === unitId ? { ...u, operatingHours: hours, userModified: true } : u
      )
    );
  }

  function handleUpdateSpecialDates(unitId: string, datesList: UnitSpecialDate[]) {
    if (dataMode === 'demo' && demoState && demoState.unit.id === unitId) {
      setDemoState({
        ...demoState,
        unit: { ...demoState.unit, specialDates: datesList, userModified: true },
      });
      return;
    }
    setRealUnits((prev) =>
      prev.map((u) =>
        u.id === unitId ? { ...u, specialDates: datesList, userModified: true } : u
      )
    );
  }

  function handleChangeSectors(next: Sector[]) {
    if (dataMode === 'demo' && demoState) {
      const nextEmployees = demoState.employees.map((employee) => {
        const sector = next.find((item) => item.id === employee.sectorId);
        return sector ? { ...employee, sectorName: sector.name } : employee;
      });
      setDemoState({ ...demoState, sectors: next, employees: nextEmployees });
      return;
    }
    updateRealSectorsForUnit(selectedRealUnitId, next);
    setRealEmployees((prev) => prev.map((employee) => {
      if (employee.unitId !== selectedRealUnitId) return employee;
      const sector = next.find((item) => item.id === employee.sectorId);
      return sector ? { ...employee, sectorName: sector.name } : employee;
    }));
  }

  function syncRealSectorsWithImport(
    bundle: ImportedWorkbookBundle,
    rows: ImportedEmployeeRow[],
    unit: Unit
  ) {
    const unitScopeIssue = getImportUnitScopeIssue(
      [...rows, ...bundle.demandsImported, ...bundle.operatingHoursImported],
      unit.name
    );
    if (unitScopeIssue) return;

    const currentUnitSectors = realSectorsByUnit[unit.id] || buildDefaultSectors(unit);
    const sectorMap = new Map<string, Sector>();
    for (const s of currentUnitSectors) {
      sectorMap.set(normalizeText(s.name), { ...s, unitId: unit.id });
    }

    const open = unit.operatingHours?.find((h) => h.dayType === 'monday')?.openTime || '07:30';
    const close = unit.operatingHours?.find((h) => h.dayType === 'monday')?.closeTime || '22:00';

    for (const row of rows) {
      if (row.status !== 'valid') continue;
      const key = normalizeText(row.sectorName);
      if (!sectorMap.has(key)) {
        sectorMap.set(key, {
          id: `sec-${key.replace(/[^a-z0-9]+/g, '-')}`,
          unitId: unit.id,
          code: row.sectorName.slice(0, 3).toUpperCase(),
          name: row.sectorName,
          openTime: open,
          closeTime: close,
          active: true,
          requirements: [],
        });
      }
    }

    if (bundle.demandsImported.length > 0) {
      const groupedDemands = new Map<string, Sector['requirements']>();
      for (const dem of bundle.demandsImported) {
        const key = normalizeText(dem.sectorName);
        const list = groupedDemands.get(key) || [];
        list.push({
          dayType: dem.dayType,
          slotStart: dem.slotStart,
          slotEnd: dem.slotEnd,
          minStaff: dem.minStaff,
          idealStaff: dem.idealStaff,
        });
        groupedDemands.set(key, list);
      }
      for (const [key, reqs] of groupedDemands.entries()) {
        const existing = sectorMap.get(key);
        if (existing) existing.requirements = reqs;
      }
    }

    updateRealSectorsForUnit(unit.id, Array.from(sectorMap.values()));
  }

  function handleWorkbookParsed(
    bundle: ImportedWorkbookBundle,
    sheetName: string,
    mapping: ColumnMapping,
    rows: ImportedEmployeeRow[]
  ) {
    setDataMode('real');
    setWorkbook(bundle);
    setSelectedSheetName(sheetName);
    setColumnMapping(mapping);
    setImportedRows(rows);

    const targetUnit = realUnits.find((u) => u.id === selectedRealUnitId) || realUnits[0];
    const unitScopeIssue = targetUnit
      ? getImportUnitScopeIssue(
          [...rows, ...bundle.demandsImported, ...bundle.operatingHoursImported],
          targetUnit.name
        )
      : null;
    if (unitScopeIssue) return;

    if (bundle.operatingHoursImported.length > 0 && targetUnit) {
      const currentHours = targetUnit.operatingHours || [];
      const merged = currentHours.map((h) => {
        const imp = bundle.operatingHoursImported.find((oh) => oh.dayType === h.dayType);
        if (!imp) return h;
        return {
          ...h,
          openTime: imp.openTime,
          closeTime: imp.closeTime,
          isClosed: imp.isClosed,
          closesNextDay: imp.closeTime <= imp.openTime,
          notes: 'Importado da aba Funcionamento',
        };
      });
      handleUpdateOperatingHours(targetUnit.id, merged);
    }

    if (targetUnit) {
      syncRealSectorsWithImport(bundle, rows, targetUnit);
    }
  }

  function handleUpdateMappingAndRows(
    sheetName: string,
    mapping: ColumnMapping,
    rows: ImportedEmployeeRow[]
  ) {
    setSelectedSheetName(sheetName);
    setColumnMapping(mapping);
    setImportedRows(rows);
    const targetUnit = realUnits.find((u) => u.id === selectedRealUnitId) || realUnits[0];
    const unitScopeIssue = targetUnit && workbook
      ? getImportUnitScopeIssue(
          [...rows, ...workbook.demandsImported, ...workbook.operatingHoursImported],
          targetUnit.name
        )
      : null;
    if (unitScopeIssue) return;
    if (workbook && targetUnit) {
      syncRealSectorsWithImport(workbook, rows, targetUnit);
    }
  }

  function handleUpdateSingleImportedRow(rowIndex: number, patch: Partial<ImportedEmployeeRow>) {
    setImportedRows((prev) => {
      const updated = prev.map((r) => (r.rowIndex === rowIndex ? { ...r, ...patch } : r));
      const revalidated: ImportedEmployeeRow[] = [];
      for (const r of updated) {
        revalidated.push(validateImportedRow(r, revalidated));
      }
      return revalidated;
    });
  }

  function handleDeleteImportedRow(rowIndex: number) {
    setImportedRows((prev) => {
      const remaining = prev.filter((r) => r.rowIndex !== rowIndex);
      const revalidated: ImportedEmployeeRow[] = [];
      for (const r of remaining) {
        revalidated.push(validateImportedRow(r, revalidated));
      }
      return revalidated;
    });
  }

  function handleConfirmImportToRoster(mode: 'replace' | 'append') {
    setDataMode('real');
    const targetUnit = realUnits.find((u) => u.id === selectedRealUnitId) || realUnits[0];
    const validRows = importedRows.filter((r) => r.status === 'valid');
    if (!targetUnit || validRows.length === 0) return;
    const unitScopeIssue = getImportUnitScopeIssue(
      [...importedRows, ...(workbook?.demandsImported || []), ...(workbook?.operatingHoursImported || [])],
      targetUnit.name
    );
    if (unitScopeIssue) return;

    const unitSectors = realSectorsByUnit[targetUnit.id] || buildDefaultSectors(targetUnit);
    const sectorMap = new Map(unitSectors.map((s) => [normalizeText(s.name), s]));
    const newSectors = [...unitSectors];

    const converted: Employee[] = validRows.map((row, idx) => {
      const secKey = normalizeText(row.sectorName);
      let sec = sectorMap.get(secKey);
      if (!sec) {
        sec = {
          id: `sec-${secKey.replace(/[^a-z0-9]+/g, '-') || idx}`,
          unitId: targetUnit.id,
          code: row.sectorName.slice(0, 3).toUpperCase(),
          name: row.sectorName,
          openTime: targetUnit.operatingHours?.find((hour) => hour.dayType === 'monday')?.openTime || '07:30',
          closeTime: targetUnit.operatingHours?.find((hour) => hour.dayType === 'monday')?.closeTime || '22:00',
          active: true,
          requirements: [],
        };
        sectorMap.set(secKey, sec);
        newSectors.push(sec);
      }

      const workedDaily = computeWorkedMinutes(row.habitualStart, row.habitualEnd, row.breakMinutes);
      return {
        id: `emp-imp-${row.registrationCode}-${Date.now()}-${idx}`,
        organizationId: 'zaffari-local',
        unitId: targetUnit.id,
        unitName: targetUnit.name,
        sectorId: sec.id,
        sectorName: sec.name,
        registrationCode: row.registrationCode,
        fullName: row.fullName,
        roleTitle: row.roleTitle,
        jobFunction: row.roleTitle,
        contractType: 'CLT',
        weeklyHoursLimit: row.weeklyHoursLimit,
        dailyHoursLimit: workedDaily <= 360 ? 6 : laborConfig.maxDailyHours,
        hasCompensationAgreement: false,
        habitualStart: row.habitualStart,
        habitualEnd: row.habitualEnd,
        breakMinutes: row.breakMinutes,
        currentRegime: '6x1',
        currentRestDays: row.currentRestDays,
        preferredRestDays: restLabelsToNums(row.currentRestDays),
        workingDays: [0, 1, 2, 3, 4, 5],
        unavailableDates: [],
        shiftRestriction: 'none',
        notes: row.notes,
        restrictions: [],
        skills: [],
        isDemo: false,
        active: true,
      };
    });

    updateRealSectorsForUnit(targetUnit.id, newSectors);
    setRealEmployees((prev) => (mode === 'replace' ? converted : [...prev, ...converted]));
  }

  function executeOptimizerRun(params: {
    mode: 'real' | 'demo';
    unit: Unit;
    sectors: Sector[];
    employees: Employee[];
    start: string;
    end: string;
    sourceLabel: string;
    importedSnapshot?: ImportedEmployeeRow[];
  }) {
    const dates = enumerateDates(params.start, params.end);
    const activeEmps = params.employees.filter((e) => e.active);
    const scenarioId = `run-${params.mode}-${Date.now()}`;

    const usedSectorIds = new Set(activeEmps.map((e) => e.sectorId));
    const usedSectorNames = new Set(activeEmps.map((e) => normalizeText(e.sectorName || '')));
    const relevantSectors = params.sectors.filter(
      (s) =>
        usedSectorIds.has(s.id) ||
        usedSectorNames.has(normalizeText(s.name)) ||
        s.requirements.some((r) => r.minStaff > 0)
    );

    const isCeilingMode =
      laborConfig.transitionPhase === 'auto_normative' ||
      laborConfig.transitionPhase === 'base_44' ||
      laborConfig.transitionPhase === 'phase1_42' ||
      laborConfig.transitionPhase === 'phase2_40';

    const journeyCheck = evaluateJourneyConsistency({
      maxWeeklyHours: laborConfig.maxWeeklyHours,
      maxDailyHours: laborConfig.maxDailyHours,
      weeklyRestDaysRequired: laborConfig.weeklyRestDaysRequired,
      isCeilingMode,
    });

    // Check continuity from an immediately preceding session run for the same unit & mode
    const firstDate = dates[0];
    let previousPeriodLastRestByEmployee: Record<string, boolean> | undefined;
    if (firstDate) {
      const prevEndMs = Date.parse(firstDate + 'T12:00:00Z') - 86400000;
      const prevEndIso = Number.isNaN(prevEndMs) ? '' : new Date(prevEndMs).toISOString().slice(0, 10);
      const priorRun = prevEndIso
        ? history.find(
            (h) =>
              h.unitId === params.unit.id &&
              h.dataMode === params.mode &&
              h.endDate === prevEndIso
          )
        : undefined;
      if (priorRun) {
        previousPeriodLastRestByEmployee = Object.fromEntries(
          priorRun.result.assignments
            .filter((a) => a.workDate === prevEndIso)
            .map((a) => [a.employeeId, isRestAssignmentType(a.assignmentType)])
        );
      }
    }

    const input: OptimizerInput = {
      unitId: params.unit.id,
      scenarioId,
      dates,
      sectors: relevantSectors.length > 0 ? relevantSectors : params.sectors,
      employees: activeEmps,
      operatingHours: params.unit.operatingHours || [],
      specialDates: params.unit.specialDates || [],
      laborRules: buildActiveLaborRules(laborConfig),
      strategy: laborConfig.strategy,
      sundayRule: laborConfig.sundayRule,
      requireMandatoryCoverage: laborConfig.requireMandatoryCoverage,
      previousPeriodLastRestByEmployee,
      journeyConsistencyError: !journeyCheck.consistent ? journeyCheck.message : undefined,
    };

    const result = runLocal5x2Optimizer(input);
    const record: ScheduleRunRecord = {
      id: scenarioId,
      createdAt: new Date().toISOString(),
      unitId: params.unit.id,
      unitName: params.unit.name,
      dataMode: params.mode,
      sourceLabel: params.sourceLabel,
      startDate: dates[0] || params.start,
      endDate: dates[dates.length - 1] || params.end,
      employeeCount: activeEmps.length,
      generationStatus: result.generationStatus,
      input,
      result,
      importedEmployees: params.importedSnapshot,
    };

    setHistory((prev) => [record, ...prev]);
    if (params.mode === 'demo') {
      setActiveDemoRunId(record.id);
    } else {
      setActiveRealRunId(record.id);
    }
    setActiveTab('results');
  }

  function handleGenerateScale() {
    if (!selectedUnit) return;
    const sourceLabel =
      workbook?.fileName && realEmployees.some((e) => e.id.startsWith('emp-imp-'))
        ? workbook.fileName
        : dataMode === 'demo'
          ? 'Cenário Demonstrativo Fictício'
          : 'Cadastro manual em sessão';

    executeOptimizerRun({
      mode: dataMode,
      unit: selectedUnit,
      sectors: activeSectors,
      employees: activeEmployees,
      start: activeStartDate,
      end: activeEndDate,
      sourceLabel,
      importedSnapshot: importedRows.length > 0 ? importedRows : undefined,
    });
  }

  function handleRunDemoGeneration() {
    const demo = buildDemoScenarioData();
    setDemoState(demo);
    setDataMode('demo');
    executeOptimizerRun({
      mode: 'demo',
      unit: demo.unit,
      sectors: demo.sectors,
      employees: demo.employees,
      start: demo.startDate,
      end: demo.endDate,
      sourceLabel: 'Dados de Exemplo (Fictício)',
    });
  }

  function handleClearDemo() {
    setDataMode('real');
    setDemoState(null);
    setActiveDemoRunId(null);
    setHistory((prev) => prev.filter((r) => r.dataMode !== 'demo'));
  }

  function handleAddEmployee(emp: Employee) {
    if (dataMode === 'demo' && demoState) {
      setDemoState({ ...demoState, employees: [...demoState.employees, emp] });
      return;
    }
    setRealEmployees((prev) => [...prev, emp]);
    // Ensure sector exists in Configurações for the employee's unit
    const targetUnit = realUnits.find((u) => u.id === emp.unitId) || realUnits[0];
    updateRealSectorsForUnit(targetUnit.id, (prev) => {
      if (prev.some((s) => s.id === emp.sectorId)) return prev;
      return [
        ...prev,
        {
          id: emp.sectorId,
          unitId: targetUnit.id,
          code: (emp.sectorName || 'GER').slice(0, 3).toUpperCase(),
          name: emp.sectorName || 'Geral',
          openTime: targetUnit.operatingHours?.find((hour) => hour.dayType === 'monday')?.openTime || '07:30',
          closeTime: targetUnit.operatingHours?.find((hour) => hour.dayType === 'monday')?.closeTime || '22:00',
          active: true,
          requirements: [],
        },
      ];
    });
  }

  function handleUpdateEmployee(emp: Employee) {
    if (dataMode === 'demo' && demoState) {
      setDemoState({
        ...demoState,
        employees: demoState.employees.map((e) => (e.id === emp.id ? emp : e)),
      });
      return;
    }
    setRealEmployees((prev) => prev.map((e) => (e.id === emp.id ? emp : e)));
  }

  function handleDeleteEmployee(empId: string) {
    if (dataMode === 'demo' && demoState) {
      setDemoState({
        ...demoState,
        employees: demoState.employees.filter((e) => e.id !== empId),
      });
      return;
    }
    setRealEmployees((prev) => prev.filter((e) => e.id !== empId));
  }

  function handleUpdateAssignment(updated: ScheduleAssignment) {
    if (!activeRunId) return;
    setHistory((prev) =>
      prev.map((run) => {
        if (run.id !== activeRunId) return run;
        const nextAssignments = run.result.assignments.map((a) =>
          a.id === updated.id ? updated : a
        );
        const revalidated = finalizeLocalSolution(run.input, nextAssignments);
        return {
          ...run,
          generationStatus: revalidated.generationStatus,
          result: revalidated,
        };
      })
    );
  }

  return (
    <Layout
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      selectedUnitName={selectedUnit?.name || 'Zaffari 5x2'}
      employeeCount={activeEmployees.length}
      dataMode={dataMode}
      hasActiveResult={Boolean(activeRun)}
      theme={theme}
      onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
    >
      {activeTab === 'generate' && (
        <GeneratePage
          units={activeUnits}
          selectedUnitId={selectedUnit.id}
          onSelectUnit={handleSelectUnit}
          startDate={activeStartDate}
          endDate={activeEndDate}
          onChangeDates={(s, e) => {
            if (dataMode === 'demo' && demoState) {
              setDemoState({ ...demoState, startDate: s, endDate: e });
            } else {
              setStartDate(s);
              setEndDate(e);
            }
          }}
          laborConfig={laborConfig}
          onChangeLaborConfig={setLaborConfig}
          activeEmployees={activeEmployees}
          sectors={activeSectors}
          dataMode={dataMode}
          workbook={workbook}
          selectedSheetName={selectedSheetName}
          columnMapping={columnMapping}
          importedRows={importedRows}
          onWorkbookParsed={handleWorkbookParsed}
          onUpdateMappingAndRows={handleUpdateMappingAndRows}
          onUpdateSingleImportedRow={handleUpdateSingleImportedRow}
          onDeleteImportedRow={handleDeleteImportedRow}
          onConfirmImportToRoster={handleConfirmImportToRoster}
          onRunDemoGeneration={handleRunDemoGeneration}
          onClearDemo={handleClearDemo}
          onGenerateScale={handleGenerateScale}
          onOpenConfig={() => setActiveTab('config')}
          onOpenEmployees={() => setActiveTab('employees')}
          onOpenHelp={openHelp}
        />
      )}

      {activeTab === 'employees' && (
        <EmployeesPage
          employees={activeEmployees}
          units={activeUnits}
          sectors={activeSectors}
          defaultUnitId={selectedUnit.id}
          dataMode={dataMode}
          onAddEmployee={handleAddEmployee}
          onUpdateEmployee={handleUpdateEmployee}
          onDeleteEmployee={handleDeleteEmployee}
          onGoToGenerate={() => setActiveTab('generate')}
          onOpenHelp={openHelp}
        />
      )}

      {activeTab === 'config' && selectedUnit && (
        <ConfigPage
          units={activeUnits}
          unit={selectedUnit}
          onSelectUnit={handleSelectUnit}
          onUpdateOperatingHours={handleUpdateOperatingHours}
          onUpdateSpecialDates={handleUpdateSpecialDates}
          laborConfig={laborConfig}
          onChangeLaborConfig={setLaborConfig}
          sectors={activeSectors}
          employees={activeEmployees}
          onChangeSectors={handleChangeSectors}
          onBackToGenerate={() => setActiveTab('generate')}
          onOpenHelp={openHelp}
        />
      )}

      {activeTab === 'results' && (
        <ResultsPage
          run={activeRun}
          history={history}
          activeRunId={activeRunId}
          onUpdateAssignment={handleUpdateAssignment}
          onOpenRun={(id) => {
            const target = history.find((r) => r.id === id);
            if (!target) return;
            if (target.dataMode === 'demo') {
              setDataMode('demo');
              setActiveDemoRunId(id);
            } else {
              setDataMode('real');
              setActiveRealRunId(id);
            }
          }}
          onDeleteRun={(id) => {
            setHistory((prev) => prev.filter((item) => item.id !== id));
            if (activeRealRunId === id) setActiveRealRunId(null);
            if (activeDemoRunId === id) setActiveDemoRunId(null);
          }}
          onClearDemo={handleClearDemo}
          onBackToGenerate={() => setActiveTab('generate')}
          onOpenHelp={openHelp}
        />
      )}

      {activeTab === 'help' && (
        <HelpPage
          selectedModuleId={helpModuleId}
          onSelectModuleId={setHelpModuleId}
          onNavigateTab={setActiveTab}
        />
      )}
    </Layout>
  );
}
