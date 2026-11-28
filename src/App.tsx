import React, { useMemo, useState } from 'react';
import { Layout } from './components/Layout';
import { GeneratePage } from './pages/GeneratePage';
import { ConfigPage } from './pages/ConfigPage';
import { ResultsPage } from './pages/ResultsPage';
import { HistoryPage } from './pages/HistoryPage';
import { buildInitialUnits } from './engine/zaffariUnits';
import { DEFAULT_LABOR_RULES } from './engine/laborEngine';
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
} from './types/smartshift';
import type { LaborConfigState, NavTab, ScheduleRunRecord } from './types/zaffari5x2';
import type {
  ColumnMapping,
  ImportedEmployeeRow,
  ImportedWorkbookBundle,
} from './lib/spreadsheet';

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
  const open = unit.operatingHours?.find((h) => h.dayType === 'monday')?.openTime || '07:30';
  const close = unit.operatingHours?.find((h) => h.dayType === 'monday')?.closeTime || '22:00';
  const baseNames = ['Frente de Caixa', 'Açougue', 'Padaria', 'Reposição'];
  return baseNames.map((name, idx) => ({
    id: `sec-default-${idx + 1}`,
    unitId: unit.id,
    code: name.slice(0, 3).toUpperCase(),
    name,
    openTime: open,
    closeTime: close,
    active: true,
    requirements: [
      { dayType: 'weekday', slotStart: '08:00', slotEnd: '14:00', minStaff: 1, idealStaff: 2 },
      { dayType: 'weekday', slotStart: '14:00', slotEnd: '20:00', minStaff: 1, idealStaff: 2 },
      { dayType: 'saturday', slotStart: '08:00', slotEnd: '20:00', minStaff: 1, idealStaff: 2 },
      { dayType: 'sunday', slotStart: '08:00', slotEnd: '20:00', minStaff: 1, idealStaff: 2 },
    ],
  }));
}

function buildActiveLaborRules(config: LaborConfigState): LaborRuleVersion[] {
  const chosenId =
    config.transitionPhase === 'base_44'
      ? 'rule-clt-base'
      : config.transitionPhase === 'phase1_42'
        ? 'rule-dec-42h'
        : 'rule-dec-40h';

  const template = DEFAULT_LABOR_RULES.find((r) => r.id === chosenId) || DEFAULT_LABOR_RULES[1];
  return [
    {
      ...template,
      effectiveFrom: '2020-01-01',
      effectiveTo: null,
      maxDailyMinutes: config.maxDailyHours * 60,
      minInterShiftRestMinutes: config.minInterShiftHours * 60,
      sundayRule: config.sundayRule,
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

export default function App() {
  const [units, setUnits] = useState<Unit[]>(() => buildInitialUnits());
  const [selectedUnitId, setSelectedUnitId] = useState<string>(() => buildInitialUnits()[0].id);
  const [activeTab, setActiveTab] = useState<NavTab>('generate');

  const [startDate, setStartDate] = useState<string>('2026-12-21');
  const [endDate, setEndDate] = useState<string>('2026-12-27');

  const [laborConfig, setLaborConfig] = useState<LaborConfigState>({
    transitionPhase: 'phase1_42',
    sundayRule: '1_in_3',
    preferConsecutiveRest: true,
    strategy: 'coverage_first',
    maxDailyHours: 8,
    minInterShiftHours: 11,
  });

  const [sectors, setSectors] = useState<Sector[]>(() => buildDefaultSectors(buildInitialUnits()[0]));
  const [workbook, setWorkbook] = useState<ImportedWorkbookBundle | null>(null);
  const [selectedSheetName, setSelectedSheetName] = useState<string>('');
  const [columnMapping, setColumnMapping] = useState<ColumnMapping>(DEFAULT_MAPPING);
  const [importedEmployees, setImportedEmployees] = useState<ImportedEmployeeRow[]>([]);

  const [history, setHistory] = useState<ScheduleRunRecord[]>([]);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);

  const selectedUnit = useMemo(
    () => units.find((u) => u.id === selectedUnitId) || units[0],
    [units, selectedUnitId]
  );

  const activeRun = useMemo(
    () => history.find((h) => h.id === activeRunId) || null,
    [history, activeRunId]
  );

  function handleSelectUnit(unitId: string) {
    setSelectedUnitId(unitId);
    const target = units.find((u) => u.id === unitId);
    if (target) {
      setSectors((prev) =>
        prev.map((s) => ({
          ...s,
          unitId: target.id,
        }))
      );
    }
  }

  function handleUpdateOperatingHours(unitId: string, hours: UnitOperatingHour[]) {
    setUnits((prev) =>
      prev.map((u) =>
        u.id === unitId
          ? {
              ...u,
              operatingHours: hours,
              userModified: true,
            }
          : u
      )
    );
  }

  function syncSectorsWithImport(
    bundle: ImportedWorkbookBundle,
    employees: ImportedEmployeeRow[],
    unit: Unit
  ) {
    const sectorMap = new Map<string, Sector>();
    for (const s of sectors) {
      sectorMap.set(normalizeText(s.name), { ...s, unitId: unit.id });
    }

    const open = unit.operatingHours?.find((h) => h.dayType === 'monday')?.openTime || '07:30';
    const close = unit.operatingHours?.find((h) => h.dayType === 'monday')?.closeTime || '22:00';

    for (const row of employees) {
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
          requirements: [
            { dayType: 'weekday', slotStart: '08:00', slotEnd: '20:00', minStaff: 1, idealStaff: 2 },
            { dayType: 'saturday', slotStart: '08:00', slotEnd: '20:00', minStaff: 1, idealStaff: 2 },
            { dayType: 'sunday', slotStart: '08:00', slotEnd: '20:00', minStaff: 1, idealStaff: 2 },
          ],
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
        if (existing) {
          existing.requirements = reqs;
        }
      }
    }

    setSectors(Array.from(sectorMap.values()));
  }

  function handleWorkbookParsed(
    bundle: ImportedWorkbookBundle,
    sheetName: string,
    mapping: ColumnMapping,
    employees: ImportedEmployeeRow[]
  ) {
    setWorkbook(bundle);
    setSelectedSheetName(sheetName);
    setColumnMapping(mapping);
    setImportedEmployees(employees);

    if (bundle.operatingHoursImported.length > 0 && selectedUnit) {
      const currentHours = selectedUnit.operatingHours || [];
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
      handleUpdateOperatingHours(selectedUnit.id, merged);
    }

    if (selectedUnit) {
      syncSectorsWithImport(bundle, employees, selectedUnit);
    }
  }

  function handleUpdateMappingAndRows(
    sheetName: string,
    mapping: ColumnMapping,
    employees: ImportedEmployeeRow[]
  ) {
    setSelectedSheetName(sheetName);
    setColumnMapping(mapping);
    setImportedEmployees(employees);
    if (workbook && selectedUnit) {
      syncSectorsWithImport(workbook, employees, selectedUnit);
    }
  }

  function handleGenerateScale() {
    if (!selectedUnit) return;
    const validRows = importedEmployees.filter((e) => e.status === 'valid');
    if (validRows.length === 0) return;

    const dates = enumerateDates(startDate, endDate);
    if (dates.length === 0) return;

    const sectorByNorm = new Map(sectors.map((s) => [normalizeText(s.name), s]));
    const usedSectors = new Map<string, Sector>();

    const employeesForSolver: Employee[] = validRows.map((row, idx) => {
      const secKey = normalizeText(row.sectorName);
      let sec = sectorByNorm.get(secKey);
      if (!sec) {
        sec = {
          id: `sec-${secKey.replace(/[^a-z0-9]+/g, '-') || idx}`,
          unitId: selectedUnit.id,
          code: row.sectorName.slice(0, 3).toUpperCase(),
          name: row.sectorName,
          openTime: '07:30',
          closeTime: '22:00',
          active: true,
          requirements: [
            { dayType: 'weekday', slotStart: '08:00', slotEnd: '20:00', minStaff: 1, idealStaff: 2 },
          ],
        };
        sectorByNorm.set(secKey, sec);
      }
      usedSectors.set(sec.id, sec);

      const restDayNums: number[] = [];
      for (const rd of row.currentRestDays) {
        const low = normalizeText(rd);
        if (low.includes('seg')) restDayNums.push(0);
        else if (low.includes('ter')) restDayNums.push(1);
        else if (low.includes('qua')) restDayNums.push(2);
        else if (low.includes('qui')) restDayNums.push(3);
        else if (low.includes('sex')) restDayNums.push(4);
        else if (low.includes('sab')) restDayNums.push(5);
        else if (low.includes('dom')) restDayNums.push(6);
      }

      return {
        id: `emp-${row.registrationCode}-${idx}`,
        organizationId: 'zaffari-local',
        unitId: selectedUnit.id,
        unitName: selectedUnit.name,
        sectorId: sec.id,
        sectorName: sec.name,
        registrationCode: row.registrationCode,
        fullName: row.fullName,
        roleTitle: row.roleTitle,
        jobFunction: row.roleTitle,
        contractType: 'CLT',
        weeklyHoursLimit: row.weeklyHoursLimit,
        dailyHoursLimit: laborConfig.maxDailyHours,
        hasCompensationAgreement: false,
        habitualStart: row.habitualStart,
        habitualEnd: row.habitualEnd,
        breakMinutes: row.breakMinutes,
        currentRegime: '6x1',
        currentRestDays: row.currentRestDays,
        preferredRestDays: restDayNums,
        restrictions: [],
        skills: [],
        isDemo: false,
        active: true,
      };
    });

    const scenarioId = `run-${Date.now()}`;
    const input: OptimizerInput = {
      unitId: selectedUnit.id,
      scenarioId,
      dates,
      sectors: Array.from(usedSectors.values()),
      employees: employeesForSolver,
      operatingHours: selectedUnit.operatingHours || [],
      laborRules: buildActiveLaborRules(laborConfig),
      strategy: laborConfig.strategy,
      sundayRule: laborConfig.sundayRule,
      preferConsecutiveRest: laborConfig.preferConsecutiveRest,
    };

    const result = runLocal5x2Optimizer(input);
    const hasMandatory = result.validations.some((v) => v.severity === 'mandatory_violation');
    const runStatus: ScheduleRunRecord['status'] =
      result.status === 'infeasible'
        ? 'infeasible'
        : hasMandatory
          ? 'has_violations'
          : 'completed';

    const record: ScheduleRunRecord = {
      id: scenarioId,
      createdAt: new Date().toISOString(),
      unitId: selectedUnit.id,
      unitName: selectedUnit.name,
      importedFileName: workbook?.fileName || 'Planilha importada',
      startDate: dates[0],
      endDate: dates[dates.length - 1],
      employeeCount: employeesForSolver.length,
      status: runStatus,
      input,
      result,
      importedEmployees: validRows,
    };

    setHistory((prev) => [record, ...prev]);
    setActiveRunId(record.id);
    setActiveTab('results');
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
        const hasMandatory = revalidated.validations.some(
          (v) => v.severity === 'mandatory_violation'
        );
        return {
          ...run,
          status:
            revalidated.status === 'infeasible'
              ? 'infeasible'
              : hasMandatory
                ? 'has_violations'
                : 'completed',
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
      hasActiveResult={Boolean(activeRun)}
      historyCount={history.length}
    >
      {activeTab === 'generate' && (
        <GeneratePage
          units={units}
          selectedUnitId={selectedUnit.id}
          onSelectUnit={handleSelectUnit}
          startDate={startDate}
          endDate={endDate}
          onChangeDates={(s, e) => {
            setStartDate(s);
            setEndDate(e);
          }}
          laborConfig={laborConfig}
          onChangeLaborConfig={setLaborConfig}
          workbook={workbook}
          selectedSheetName={selectedSheetName}
          columnMapping={columnMapping}
          importedEmployees={importedEmployees}
          onWorkbookParsed={handleWorkbookParsed}
          onUpdateMappingAndRows={handleUpdateMappingAndRows}
          onGenerateScale={handleGenerateScale}
          onOpenConfig={() => setActiveTab('config')}
        />
      )}

      {activeTab === 'config' && selectedUnit && (
        <ConfigPage
          unit={selectedUnit}
          onUpdateOperatingHours={handleUpdateOperatingHours}
          laborConfig={laborConfig}
          onChangeLaborConfig={setLaborConfig}
          sectors={sectors}
          onChangeSectors={setSectors}
          onBackToGenerate={() => setActiveTab('generate')}
        />
      )}

      {activeTab === 'results' && (
        <ResultsPage
          run={activeRun}
          onUpdateAssignment={handleUpdateAssignment}
          onBackToGenerate={() => setActiveTab('generate')}
        />
      )}

      {activeTab === 'history' && (
        <HistoryPage
          history={history}
          activeRunId={activeRunId}
          onOpenRun={(id) => {
            setActiveRunId(id);
            setActiveTab('results');
          }}
          onDeleteRun={(id) => {
            setHistory((prev) => prev.filter((item) => item.id !== id));
            if (activeRunId === id) setActiveRunId(null);
          }}
          onBackToGenerate={() => setActiveTab('generate')}
        />
      )}
    </Layout>
  );
}
