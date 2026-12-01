import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import ExcelJS from 'exceljs';
import { getIncompleteCoverageMessage, summarizeCoverage } from '../src/pages/ResultsPage.tsx';

const tmpDb = path.join(os.tmpdir(), `smartshift-test-${Date.now()}.db`);
process.env.SMARTSHIFT_DB_PATH = tmpDb;

import { getDb, resetDbForTests } from '../server/db.ts';
import {
  DEMO_ORG_ID,
  clearDemoOrganizationData,
  runInitialSeeds,
  seedZaffariOfficialUnits,
  ZAFFARI_ORG_ID,
} from '../server/seeds/seedRunner.ts';
import { runOptimizationEngine, calculateSectorCoverage } from '../server/optimizer/engine.ts';
import { validateScheduleCompliance, getActiveTransitionPhase } from '../server/compliance/laborEngine.ts';
import type { Employee, LaborRuleVersion, ScheduleAssignment, Sector, UnitOperatingHour } from '../src/types/smartshift.ts';

describe('SmartShift — Suite Completa de Regras, Seed Zaffari e Motor 5x2 (Legado Preservado)', () => {
  beforeAll(() => {
    getDb();
    runInitialSeeds();
  });

  afterAll(() => {
    resetDbForTests();
    if (fs.existsSync(tmpDb)) fs.unlinkSync(tmpDb);
  });

  it('1. Seed oficial Grupo Zaffari possui exatamente 47 unidades (42 Zaffari/Bourbon + 5 Cestto) e é idempotente', () => {
    const db = getDb();
    const allUnits = db
      .prepare('SELECT internal_code, brand_group, commercial_format, user_modified FROM units WHERE organization_id = ?')
      .all(ZAFFARI_ORG_ID) as Array<{
      internal_code: string;
      brand_group: string;
      commercial_format: string;
      user_modified: number;
    }>;

    expect(allUnits.length).toBe(47);
    expect(allUnits.filter((u) => u.brand_group === 'Zaffari/Bourbon').length).toBe(42);
    expect(allUnits.filter((u) => u.brand_group === 'Cestto').length).toBe(5);
    expect(allUnits.every((u) => u.brand_group !== 'Cestto' || u.commercial_format === 'Atacadista')).toBe(true);

    db.prepare("UPDATE units SET user_modified = 1 WHERE internal_code = 'ZAF-POA-001'").run();
    const reseed = seedZaffariOfficialUnits();
    expect(reseed.inserted).toBe(0);
    expect(reseed.skippedUserModified).toBe(1);

    const countAfter = (
      db.prepare('SELECT COUNT(*) as cnt FROM units WHERE organization_id = ?').get(ZAFFARI_ORG_ID) as {
        cnt: number;
      }
    ).cnt;
    expect(countAfter).toBe(47);
  });

  it('2. Suporta fechamento à meia-noite (07:30–00:00) e mantém horário da loja separado do turno', () => {
    const db = getDb();
    const country = db
      .prepare(
        `SELECT h.open_time, h.close_time, h.closes_next_day
         FROM unit_operating_hours h
         JOIN units u ON u.id = h.unit_id
         WHERE u.internal_code = 'ZAF-POA-010' AND h.day_type = 'monday'`
      )
      .get() as { open_time: string; close_time: string; closes_next_day: number };

    expect(country.open_time).toBe('07:30');
    expect(country.close_time).toBe('00:00');
    expect(country.closes_next_day).toBe(1);
  });

  it('3. Motor de Compliance aplica transição 44h -> 42h -> 40h e bloqueia >8h sem acordo', () => {
    const rules: LaborRuleVersion[] = [];
    expect(getActiveTransitionPhase('2026-12-10', rules).weeklyLimitMinutes).toBe(2640);
    expect(getActiveTransitionPhase('2026-12-20', rules).weeklyLimitMinutes).toBe(2520);
    expect(getActiveTransitionPhase('2027-12-20', rules).weeklyLimitMinutes).toBe(2400);

    const empNoAgreement: Employee = {
      id: 'e1',
      organizationId: 'org1',
      unitId: 'u1',
      sectorId: 's1',
      registrationCode: '001',
      fullName: 'João Teste',
      roleTitle: 'Operador',
      jobFunction: 'Caixa',
      contractType: 'CLT',
      weeklyHoursLimit: 42,
      dailyHoursLimit: 8,
      hasCompensationAgreement: false,
      habitualStart: '08:00',
      habitualEnd: '17:24',
      breakMinutes: 60,
      currentRegime: '6x1',
      currentRestDays: [],
      preferredRestDays: [],
      restrictions: [],
      skills: [],
      isDemo: false,
      active: true,
    };

    const assignments: ScheduleAssignment[] = [
      {
        id: 'a1',
        scenarioId: 'sc1',
        employeeId: 'e1',
        sectorId: 's1',
        workDate: '2026-12-21',
        assignmentType: 'work',
        shiftStart: '08:00',
        shiftEnd: '17:24',
        breakStart: '12:00',
        breakEnd: '13:00',
        breakMinutes: 60,
        workedMinutes: 504,
        isManualOverride: false,
      },
    ];

    const validations = validateScheduleCompliance({
      assignments,
      employees: [empNoAgreement],
      rules: [],
      dates: ['2026-12-21'],
    });

    expect(validations.some((v) => v.ruleCode === 'CLT-MAX-DAILY-8H')).toBe(true);
  });

  it('4. Calcula cobertura descontando intervalo intrajornada', () => {
    const sectors: Sector[] = [
      {
        id: 'sec-cx',
        unitId: 'u1',
        code: 'CX',
        name: 'Frente de Caixa',
        openTime: '08:00',
        closeTime: '20:00',
        active: true,
        requirements: [
          { dayType: 'weekday', slotStart: '12:00', slotEnd: '13:00', minStaff: 2, idealStaff: 2 },
        ],
      },
    ];

    const assignments: ScheduleAssignment[] = [
      {
        id: '1',
        scenarioId: 'sc',
        employeeId: 'e1',
        sectorId: 'sec-cx',
        workDate: '2026-12-21',
        assignmentType: 'work',
        shiftStart: '08:00',
        shiftEnd: '17:00',
        breakStart: '12:00',
        breakEnd: '13:00',
        breakMinutes: 60,
        workedMinutes: 480,
        isManualOverride: false,
      },
      {
        id: '2',
        scenarioId: 'sc',
        employeeId: 'e2',
        sectorId: 'sec-cx',
        workDate: '2026-12-21',
        assignmentType: 'work',
        shiftStart: '08:00',
        shiftEnd: '17:00',
        breakStart: '13:00',
        breakEnd: '14:00',
        breakMinutes: 60,
        workedMinutes: 480,
        isManualOverride: false,
      },
    ];

    const cov = calculateSectorCoverage({
      dates: ['2026-12-21'],
      sectors,
      assignments,
    });

    expect(cov[0].scheduledActive).toBe(1);
    expect(cov[0].onBreak).toBe(1);
    expect(cov[0].deficit).toBe(1);
  });

  it('5. Motor 5x2 legado distribui 2 folgas semanais em cenário DEMO', async () => {
    const db = getDb();
    const demoEmps = db
      .prepare('SELECT * FROM employees WHERE organization_id = ? AND unit_id = ?')
      .all(DEMO_ORG_ID, 'demo-unit-a') as Array<Record<string, unknown>>;
    expect(demoEmps.length).toBe(20);

    const employees: Employee[] = demoEmps.map((e) => ({
      id: String(e.id),
      organizationId: String(e.organization_id),
      unitId: String(e.unit_id),
      sectorId: String(e.sector_id),
      registrationCode: String(e.registration_code),
      fullName: String(e.full_name),
      roleTitle: String(e.role_title),
      jobFunction: String(e.job_function),
      contractType: String(e.contract_type),
      weeklyHoursLimit: Number(e.weekly_hours_limit),
      dailyHoursLimit: Number(e.daily_hours_limit),
      hasCompensationAgreement: Boolean(e.has_compensation_agreement),
      habitualStart: String(e.habitual_start),
      habitualEnd: String(e.habitual_end),
      breakMinutes: Number(e.break_minutes),
      currentRegime: String(e.current_regime),
      currentRestDays: [],
      preferredRestDays: [],
      restrictions: [],
      skills: [],
      isDemo: true,
      active: true,
    }));

    const sectorRows = db.prepare('SELECT * FROM sectors WHERE unit_id = ?').all('demo-unit-a') as Array<
      Record<string, unknown>
    >;
    const sectors: Sector[] = sectorRows.map((s) => ({
      id: String(s.id),
      unitId: 'demo-unit-a',
      code: String(s.code),
      name: String(s.name),
      openTime: String(s.open_time),
      closeTime: String(s.close_time),
      active: true,
      requirements: [{ dayType: 'weekday', slotStart: '09:00', slotEnd: '12:00', minStaff: 1, idealStaff: 2 }],
    }));

    const dates = [
      '2026-12-21',
      '2026-12-22',
      '2026-12-23',
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
      '2026-12-27',
    ];

    const out = await runOptimizationEngine({
      unitId: 'demo-unit-a',
      scenarioId: 'sc-test',
      dates,
      sectors,
      employees,
      operatingHours: [] as UnitOperatingHour[],
      laborRules: [],
      strategy: 'fairness_first',
    });

    expect(out.status).toBe('completed');
    for (const emp of employees) {
      const empDays = out.assignments.filter((a) => a.employeeId === emp.id);
      const rests = empDays.filter((a) => a.assignmentType === 'rest').length;
      expect(rests).toBe(2);
    }

    const infeasible = await runOptimizationEngine({
      unitId: 'demo-unit-a',
      scenarioId: 'sc-empty',
      dates,
      sectors,
      employees: [],
      operatingHours: [],
      laborRules: [],
      strategy: 'coverage_first',
    });
    expect(infeasible.status).toBe('infeasible');
    expect(infeasible.infeasibilityReport?.feasible).toBe(false);
  });

  it('6. Limpeza de dados DEMO legado remove apenas organização DEMO sem afetar 47 unidades Zaffari', () => {
    const res = clearDemoOrganizationData();
    expect(res.removed).toBe(true);

    const db = getDb();
    const zaffariCount = (
      db.prepare('SELECT COUNT(*) as cnt FROM units WHERE organization_id = ?').get(ZAFFARI_ORG_ID) as {
        cnt: number;
      }
    ).cnt;
    expect(zaffariCount).toBe(47);
  });
});

import { buildInitialUnits } from '../src/engine/zaffariUnits.ts';
import {
  DEFAULT_LABOR_RULES,
  PORTARIA_2041_RULES,
  describeNormativeTransitionsInPeriod,
  evaluateJourneyConsistency,
  isRestAssignmentType,
  validateScheduleCompliance as validateLocalCompliance,
} from '../src/engine/laborEngine.ts';
import { HELP_MODULES, VIDEO_CHAPTERS } from '../src/data/helpModules.ts';
import {
  enumerateDates,
  finalizeLocalSolution,
  runLocal5x2Optimizer,
} from '../src/engine/optimizerEngine.ts';
import { buildDemoScenarioData } from '../src/engine/demoScenario.ts';
import {
  autoDetectColumnMapping,
  buildScheduleExcelBuffer,
  buildSchedulePdfDoc,
  buildStandardTemplateBuffer,
  computeImportSummary,
  detectEmployeesSheetName,
  extractEmployeesFromRows,
  parseWorkbookArrayBuffer,
  validateImportedRow,
  getImportUnitScopeIssue,
} from '../src/lib/spreadsheet.ts';
import { createApp } from '../server.ts';
import { calculateSectorCoverage as calculateLocalCoverage } from '../src/engine/optimizerEngine.ts';
import { filterEmployeesForUnit } from '../src/lib/rosterScope.ts';

function makeEmp(partial: Partial<Employee> & { id: string; fullName: string; sectorId: string }): Employee {
  return {
    organizationId: 'zaffari-local',
    unitId: 'u1',
    sectorName: 'Frente de Caixa',
    registrationCode: partial.id.toUpperCase(),
    roleTitle: 'Operador',
    jobFunction: 'Caixa',
    contractType: 'CLT',
    weeklyHoursLimit: 40,
    dailyHoursLimit: 8,
    hasCompensationAgreement: false,
    habitualStart: '08:00',
    habitualEnd: '17:00',
    breakMinutes: 60,
    currentRegime: '6x1',
    currentRestDays: ['Dom'],
    preferredRestDays: [],
    workingDays: [0, 1, 2, 3, 4, 5],
    unavailableDates: [],
    shiftRestriction: 'none',
    restrictions: [],
    skills: [],
    isDemo: false,
    active: true,
    ...partial,
  };
}

describe('Zaffari 5x2 (Terceira Rodada) — Motor Local, Importação, Demo, Restrições e Exportação', () => {
  it('7. Base local contém todas as 47 unidades reais (42 Zaffari/Bourbon + 5 Cestto) com horários comerciais separados', () => {
    const units = buildInitialUnits();
    expect(units.length).toBe(47);
    expect(units.filter((u) => u.brandGroup === 'Zaffari/Bourbon').length).toBe(42);
    expect(units.filter((u) => u.brandGroup === 'Cestto').length).toBe(5);

    const country = units.find((u) => u.internalCode === 'ZAF-POA-010');
    const mon = country?.operatingHours?.find((h) => h.dayType === 'monday');
    expect(mon?.openTime).toBe('07:30');
    expect(mon?.closeTime).toBe('00:00');
    expect(mon?.closesNextDay).toBe(true);
  });

  it('8. Gera modelo padrão, reimporta via ExcelJS, otimiza 5x2 e exporta Excel com exatamente 5 abas + PDF', async () => {
    const templateBuf = await buildStandardTemplateBuffer();
    const bundle = await parseWorkbookArrayBuffer(templateBuf, 'Zaffari_5x2_Modelo_Importacao.xlsx');
    expect(bundle.sheetNames).toEqual(['Funcionarios', 'Funcionamento', 'Demanda', 'Instrucoes']);

    const empSheet = detectEmployeesSheetName(bundle.sheetNames);
    const rows = bundle.sheets[empSheet];
    const mapping = autoDetectColumnMapping(Object.keys(rows[0]));
    const importedEmps = extractEmployeesFromRows(rows, mapping, 'Hiper Zaffari Jardim Botânico');
    expect(importedEmps.length).toBe(8);
    expect(importedEmps.every((e) => e.status === 'valid')).toBe(true);

    const units = buildInitialUnits();
    const jb = units[0];
    const dates = enumerateDates('2026-12-21', '2026-12-27');

    const sectorNames = Array.from(new Set(importedEmps.map((e) => e.sectorName)));
    const sectors: Sector[] = sectorNames.map((name, idx) => ({
      id: `sec-${idx}`,
      unitId: jb.id,
      code: name.slice(0, 3).toUpperCase(),
      name,
      openTime: '07:30',
      closeTime: '22:30',
      active: true,
      requirements: [{ dayType: 'weekday', slotStart: '08:00', slotEnd: '20:00', minStaff: 1, idealStaff: 2 }],
    }));

    const employees: Employee[] = importedEmps.map((e, i) =>
      makeEmp({
        id: `emp-${i}`,
        unitId: jb.id,
        sectorId: sectors.find((s) => s.name === e.sectorName)!.id,
        sectorName: e.sectorName,
        registrationCode: e.registrationCode,
        fullName: e.fullName,
        weeklyHoursLimit: e.weeklyHoursLimit,
        habitualStart: e.habitualStart,
        habitualEnd: e.habitualEnd,
        breakMinutes: e.breakMinutes,
      })
    );

    const result = runLocal5x2Optimizer({
      unitId: jb.id,
      scenarioId: 'sc-local-test',
      dates,
      sectors,
      employees,
      operatingHours: jb.operatingHours || [],
      laborRules: [DEFAULT_LABOR_RULES[0]],
      strategy: 'coverage_first',
      sundayRule: '1_in_3',
      preferConsecutiveRest: true,
      requireMandatoryCoverage: false,
    });

    expect(result.generationStatus).toBe('incomplete');
    expect(result.metrics.mandatoryViolationsCount).toBe(0);
    // All 8 employees must have strictly non-consecutive rest days
    for (const emp of employees) {
      const sorted = result.assignments
        .filter((a) => a.employeeId === emp.id)
        .sort((a, b) => a.workDate.localeCompare(b.workDate));
      for (let i = 1; i < sorted.length; i++) {
        const bothRest =
          isRestAssignmentType(sorted[i - 1].assignmentType) &&
          isRestAssignmentType(sorted[i].assignmentType);
        expect(bothRest).toBe(false);
      }
    }

    const outExcel = await buildScheduleExcelBuffer({
      unitName: jb.name,
      periodLabel: '2026-12-21 a 2026-12-27',
      dates,
      assignments: result.assignments,
      coverage: result.coverage,
      validations: result.validations,
      sectors,
      operatingHours: jb.operatingHours || [],
      isDemo: false,
      generationStatus: result.generationStatus,
      mandatoryViolationsCount: result.metrics.mandatoryViolationsCount,
      generationStatusLabel: 'Escala incompleta',
    });

    const parsedExport = new ExcelJS.Workbook();
    await parsedExport.xlsx.load(outExcel);
    expect(parsedExport.worksheets.map((w) => w.name)).toEqual([
      'Escala',
      'Funcionarios',
      'Cobertura',
      'Validacoes',
      'Parametros',
    ]);

    const outPdf = buildSchedulePdfDoc({
      unitName: jb.name,
      periodLabel: '2026-12-21 a 2026-12-27',
      dates,
      assignments: result.assignments,
      validations: result.validations,
      coverage: result.coverage,
      isDemo: false,
      generationStatus: result.generationStatus,
      mandatoryViolationsCount: result.metrics.mandatoryViolationsCount,
      generationStatusLabel: 'Escala incompleta',
    });
    expect(outPdf.getNumberOfPages()).toBeGreaterThanOrEqual(1);
  });

  it('9. Importação CSV sem matrícula gera TMP-xxx, detecta duplicados e bloqueia .xls binário legado', async () => {
    const csvContent = [
      'Nome;Setor;Entrada;Saida',
      'Maria Silva;Padaria;08:00;17:00',
      'Maria Silva;Padaria;08:00;17:00',
      ';Açougue;08:00;17:00',
      'João Pereira;Açougue;99:99;17:00',
    ].join('\n');

    const csvBuf = new TextEncoder().encode(csvContent).buffer;
    const bundle = await parseWorkbookArrayBuffer(csvBuf, 'escala.csv');
    const mapping = autoDetectColumnMapping(Object.keys(bundle.sheets.CSV[0]));
    const rows = extractEmployeesFromRows(bundle.sheets.CSV, mapping, 'Zaffari Moinhos');

    expect(rows[0].registrationCode).toBe('TMP-001');
    expect(rows[0].status).toBe('valid');
    expect(rows[1].status).toBe('duplicate');
    expect(rows[2].status).toBe('missing_field');
    expect(rows[3].status).toBe('invalid_time');

    const summary = computeImportSummary(rows, bundle);
    expect(summary.totalIdentified).toBe(4);
    expect(summary.validCount).toBe(1);
    expect(summary.invalidCount).toBe(3);

    // Binary OLE2 header (.xls)
    const ole2 = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0x00, 0x00]).buffer;
    await expect(parseWorkbookArrayBuffer(ole2, 'antigo.xls')).rejects.toThrow(/\.xls legado/i);
  });

  it('10. Cenário Demonstrativo Fictício executa motor real, detecta déficit intencional e sinaliza modo demo nos arquivos', async () => {
    const demo = buildDemoScenarioData();
    const dates = enumerateDates(demo.startDate, demo.endDate);
    expect(demo.employees.every((e) => e.isDemo)).toBe(true);

    const out = runLocal5x2Optimizer({
      unitId: demo.unit.id,
      scenarioId: 'sc-demo',
      dates,
      sectors: demo.sectors,
      employees: demo.employees,
      operatingHours: demo.unit.operatingHours || [],
      laborRules: [DEFAULT_LABOR_RULES[0]],
      strategy: 'coverage_first',
      requireMandatoryCoverage: true,
    });

    // Reposição in demo has only 2 employees vs minStaff 2 every weekday -> must expose real 5x2 deficit!
    expect(out.generationStatus).toBe('infeasible');
    expect(out.infeasibilityReport?.deficitSectors.some((d) => d.sectorName.includes('Reposição'))).toBe(true);
    expect(out.explainability.hardConstraintsChecked.length).toBeGreaterThanOrEqual(5);

    const buf = await buildScheduleExcelBuffer({
      unitName: demo.unit.name,
      periodLabel: `${demo.startDate} a ${demo.endDate}`,
      dates,
      assignments: out.assignments,
      coverage: out.coverage,
      validations: out.validations,
      sectors: demo.sectors,
      operatingHours: demo.unit.operatingHours || [],
      isDemo: true,
      generationStatusLabel: 'Solução inviável',
      infeasibilityReasons: out.infeasibilityReport?.reasons,
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const titleCell = String(wb.getWorksheet('Escala')?.getRow(1).getCell(1).value || '');
    expect(titleCell).toContain('MODO DE DEMONSTRAÇÃO — DADOS FICTÍCIOS');
  });

  it('11. Regras: pendente de validação jurídica não é declarada válida definitiva; datas fechadas e restrições individuais são respeitadas', () => {
    const dates = enumerateDates('2026-12-21', '2026-12-27');
    const unit = buildInitialUnits()[0];
    const specialDates = [
      {
        id: 'sp-natal',
        unitId: unit.id,
        specialDate: '2026-12-25',
        description: 'Natal (Fechada)',
        dateCategory: 'national_holiday' as const,
        isClosed: true,
        openTime: null,
        closeTime: null,
        closesNextDay: false,
      },
    ];

    const sector: Sector = {
      id: 'sec-1',
      unitId: unit.id,
      code: 'CX',
      name: 'Frente de Caixa',
      openTime: '07:30',
      closeTime: '22:30',
      active: true,
      requirements: [{ dayType: 'weekday', slotStart: '08:00', slotEnd: '16:00', minStaff: 1, idealStaff: 1 }],
    };

    const emps = [
      makeEmp({
        id: 'e1',
        unitId: unit.id,
        sectorId: sector.id,
        fullName: 'Alice Sem Domingo',
        shiftRestriction: 'no_sundays',
      }),
      makeEmp({
        id: 'e2',
        unitId: unit.id,
        sectorId: sector.id,
        fullName: 'Bruno Manhã',
        shiftRestriction: 'morning_only',
        habitualStart: '07:30',
        habitualEnd: '14:30',
        breakMinutes: 60,
        dailyHoursLimit: 6,
      }),
    ];

    const res = runLocal5x2Optimizer({
      unitId: unit.id,
      scenarioId: 'sc-rules',
      dates,
      sectors: [sector],
      employees: emps,
      operatingHours: unit.operatingHours || [],
      specialDates,
      laborRules: [DEFAULT_LABOR_RULES[1]], // 42h pending_legal_validation
      strategy: 'coverage_first',
      requireMandatoryCoverage: false,
    });

    // Pending legal validation rule is tracked; deficit on open day marks Escala incompleta
    expect(res.explainability.isPendingLegalValidation).toBe(true);
    expect(res.generationStatus).toBe('incomplete');

    // When coverage IS fully met on all open slots under pending_legal_validation rule -> valid_with_caveats
    const coveredSector: Sector = {
      ...sector,
      requirements: [{ dayType: 'weekday', slotStart: '09:00', slotEnd: '13:00', minStaff: 1, idealStaff: 1 }],
    };
    const resCovered = runLocal5x2Optimizer({
      unitId: unit.id,
      scenarioId: 'sc-rules-cov',
      dates,
      sectors: [coveredSector],
      employees: [
        makeEmp({ id: 'ec1', unitId: unit.id, sectorId: coveredSector.id, fullName: 'Ana Cobertura' }),
        makeEmp({ id: 'ec2', unitId: unit.id, sectorId: coveredSector.id, fullName: 'Bia Cobertura' }),
      ],
      operatingHours: unit.operatingHours || [],
      specialDates,
      laborRules: [DEFAULT_LABOR_RULES[1]],
      strategy: 'coverage_first',
      requireMandatoryCoverage: false,
    });
    expect(resCovered.explainability.isPendingLegalValidation).toBe(true);
    expect(resCovered.generationStatus).toBe('valid_with_caveats');

    // Nobody works on 2026-12-25 (closed holiday)
    const natalAssignments = res.assignments.filter((a) => a.workDate === '2026-12-25');
    expect(natalAssignments.every((a) => a.assignmentType !== 'work')).toBe(true);

    // Alice never works Sunday (2026-12-27)
    const aliceSun = res.assignments.find((a) => a.employeeId === 'e1' && a.workDate === '2026-12-27');
    expect(aliceSun?.assignmentType).not.toBe('work');

    // Infeasible incompatible employee (unavailable 4 days of a 7-day week -> cannot work 5 days)
    const blockedEmp = makeEmp({
      id: 'e-bad',
      unitId: unit.id,
      sectorId: sector.id,
      fullName: 'Carlos Indisponível',
      unavailableDates: ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'],
    });
    const infRes = runLocal5x2Optimizer({
      unitId: unit.id,
      scenarioId: 'sc-inf',
      dates,
      sectors: [sector],
      employees: [blockedEmp],
      operatingHours: unit.operatingHours || [],
      laborRules: [DEFAULT_LABOR_RULES[0]],
      strategy: 'coverage_first',
    });
    expect(infRes.generationStatus).toBe('infeasible');
  });

  it('12. Reprodutibilidade determinística + Edição manual com revalidação imediata (entrejornada < 11h)', () => {
    const dates = enumerateDates('2026-12-21', '2026-12-27');
    const unit = buildInitialUnits()[0];
    const sector: Sector = {
      id: 'sec-det',
      unitId: unit.id,
      code: 'CX',
      name: 'Caixa',
      openTime: '07:30',
      closeTime: '22:30',
      active: true,
      requirements: [{ dayType: 'weekday', slotStart: '09:00', slotEnd: '17:00', minStaff: 1, idealStaff: 1 }],
    };
    const emps = [
      makeEmp({ id: 'd1', unitId: unit.id, sectorId: sector.id, fullName: 'Ana' }),
      makeEmp({ id: 'd2', unitId: unit.id, sectorId: sector.id, fullName: 'Beto' }),
    ];
    const input = {
      unitId: unit.id,
      scenarioId: 'sc-det',
      dates,
      sectors: [sector],
      employees: emps,
      operatingHours: unit.operatingHours || [],
      laborRules: [DEFAULT_LABOR_RULES[0]],
      strategy: 'coverage_first' as const,
      requireMandatoryCoverage: false,
    };

    const runA = runLocal5x2Optimizer(input);
    const runB = runLocal5x2Optimizer(input);
    expect(runA.assignments.map((a) => `${a.employeeId}:${a.workDate}:${a.assignmentType}:${a.shiftStart}`)).toEqual(
      runB.assignments.map((a) => `${a.employeeId}:${a.workDate}:${a.assignmentType}:${a.shiftStart}`)
    );

    // Edit consecutive work days so inter-shift rest drops below 11h (22:00 -> 06:00 next day = 8h rest)
    const d1Works = runA.assignments.filter((a) => a.employeeId === 'd1' && a.assignmentType === 'work');
    if (d1Works.length >= 2) {
      const a1 = d1Works[0];
      const nextDayIso = new Date(Date.parse(a1.workDate + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10);
      const modified = runA.assignments.map((a) => {
        if (a.id === a1.id) {
          return {
            ...a,
            assignmentType: 'work' as const,
            shiftStart: '13:00',
            shiftEnd: '22:00',
            breakStart: '17:00',
            breakEnd: '18:00',
            breakMinutes: 60,
            workedMinutes: 480,
          };
        }
        if (a.employeeId === 'd1' && a.workDate === nextDayIso) {
          return {
            ...a,
            assignmentType: 'work' as const,
            shiftStart: '06:00',
            shiftEnd: '15:00',
            breakStart: '10:00',
            breakEnd: '11:00',
            breakMinutes: 60,
            workedMinutes: 480,
          };
        }
        return a;
      });
      const reval = finalizeLocalSolution(input, modified);
      expect(reval.validations.some((v) => v.ruleCode === 'CLT-ART66-INTERSHIFT-11H')).toBe(true);
    }

    // Confirm data insuffiency check
    const emptyOut = runLocal5x2Optimizer({ ...input, employees: [] });
    expect(emptyOut.generationStatus).toBe('insufficient_data');
  });

  it('13. Servidor Express ativo inicia em modo browser-local sem SQLite nem Supabase ativos', async () => {
    delete process.env.ENABLE_LEGACY_DB;
    const app = createApp();
    const server = app.listen(0);
    try {
      const addr = server.address() as { port: number };
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/health`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body).toEqual({
        status: 'ok',
        mode: 'browser-local',
        sqliteActive: false,
        supabaseActive: false,
      });
    } finally {
      server.close();
    }
  });
});

describe('Zaffari 5x2 (Quarta Rodada — Homologação e Correções de Auditoria)', () => {
  it('14. Importador: colunas fora de ordem, extração de folga por colunas semanais, intervalo incompleto e folga inválida', async () => {
    const csvOutOfOrder = [
      'Saida_Atual,Departamento,Nome,Entrada_Atual,Sabado,Domingo,Intervalo_Inicio,Intervalo_Fim',
      '17:00,Padaria,Lucia Mendes,08:00,08:00-17:00,Folga,,', // Sem intervalo -> 60m estimado
      '14:00,Padaria,Rafael Gomes,08:00,Folga,08:00-14:00,,', // 6h -> 15m estimado
      '17:00,Padaria,Carla Dias,08:00,Folga,08:00-17:00,12:00,', // Intervalo incompleto
    ].join('\n');

    const bundle = await parseWorkbookArrayBuffer(new TextEncoder().encode(csvOutOfOrder).buffer, 'fora_ordem.csv');
    const mapping = autoDetectColumnMapping(Object.keys(bundle.sheets.CSV[0]));
    expect(mapping.fullName).toBe('Nome');
    expect(mapping.sectorName).toBe('Departamento');
    expect(mapping.habitualStart).toBe('Entrada_Atual');
    expect(mapping.habitualEnd).toBe('Saida_Atual');

    const rows = extractEmployeesFromRows(bundle.sheets.CSV, mapping, 'Zaffari Moinhos');
    expect(rows[0].status).toBe('valid');
    expect(rows[0].currentRestDays).toEqual(['Dom']);
    expect(rows[0].breakMinutes).toBe(60);
    expect(rows[0].breakAutoEstimated).toBe(true);

    expect(rows[1].status).toBe('valid');
    expect(rows[1].currentRestDays).toEqual(['Sab']);
    expect(rows[1].breakMinutes).toBe(15);
    expect(rows[1].breakAutoEstimated).toBe(true);

    expect(rows[2].status).toBe('incomplete_break');

    // Correção inline de intervalo + folga inválida
    const withBadRest = validateImportedRow(
      { ...rows[2], breakStart: '12:00', breakEnd: '13:00', currentRestDays: ['Feriadão'] },
      rows
    );
    expect(withBadRest.status).toBe('invalid_rest_day');

    const fixedRow = validateImportedRow(
      { ...withBadRest, currentRestDays: ['Sab', 'Dom'] },
      rows
    );
    expect(fixedRow.status).toBe('valid');
    expect(fixedRow.breakMinutes).toBe(60);
    expect(fixedRow.breakAutoEstimated).toBe(false);
  });

  it('15. Importador: rejeita arquivo vazio (0 bytes), CSV sem dados e .xlsx corrompido com mensagens em português', async () => {
    await expect(parseWorkbookArrayBuffer(new ArrayBuffer(0), 'vazio.xlsx')).rejects.toThrow(/0 bytes/);
    await expect(
      parseWorkbookArrayBuffer(new TextEncoder().encode('Nome;Setor;Entrada;Saida\n').buffer, 'so_header.csv')
    ).rejects.toThrow(/sem linhas de dados/i);
    await expect(
      parseWorkbookArrayBuffer(new TextEncoder().encode('not-a-zip').buffer, 'corrompido.xlsx')
    ).rejects.toThrow(/corrompido ou formato incompatível/i);
  });

  it('16. Cobertura noturna/madrugada: turno 16:00–01:00 não conta falsamente na faixa da manhã (08:00–12:00) do mesmo dia', () => {
    const sector: Sector = {
      id: 'sec-night',
      unitId: 'u1',
      code: 'REP',
      name: 'Reposição',
      openTime: '07:30',
      closeTime: '01:00',
      active: true,
      requirements: [
        { dayType: 'weekday', slotStart: '08:00', slotEnd: '12:00', minStaff: 1, idealStaff: 1 },
        { dayType: 'weekday', slotStart: '22:00', slotEnd: '00:00', minStaff: 1, idealStaff: 1 },
      ],
    };
    const overnightShift: ScheduleAssignment = {
      id: 'ov-1',
      scenarioId: 'sc-ov',
      employeeId: 'e-ov',
      sectorId: 'sec-night',
      workDate: '2026-12-21',
      assignmentType: 'work',
      shiftStart: '16:00',
      shiftEnd: '01:00',
      breakStart: '20:00',
      breakEnd: '21:00',
      breakMinutes: 60,
      workedMinutes: 480,
      isManualOverride: false,
    };

    const cov = calculateLocalCoverage({
      dates: ['2026-12-21'],
      sectors: [sector],
      assignments: [overnightShift],
    });
    expect(cov[0].slotStart).toBe('08:00');
    expect(cov[0].scheduledActive).toBe(0);
    expect(cov[0].deficit).toBe(1);
    expect(cov[1].slotStart).toBe('22:00');
    expect(cov[1].scheduledActive).toBe(1);
    expect(cov[1].deficit).toBe(0);
  });

  it('17. Escalonamento de intervalos (Fase 2 + Fase 3A): 2 colaboradores no mesmo turno escalonam almoço e zeram déficit', () => {
    const unit = buildInitialUnits()[0];
    const dates = enumerateDates('2026-12-21', '2026-12-27');
    const sector: Sector = {
      id: 'sec-stagger',
      unitId: unit.id,
      code: 'CX',
      name: 'Frente de Caixa',
      openTime: '07:30',
      closeTime: '22:30',
      active: true,
      requirements: [{ dayType: 'weekday', slotStart: '11:00', slotEnd: '15:00', minStaff: 1, idealStaff: 2 }],
    };
    const emps = [
      makeEmp({ id: 'st1', unitId: unit.id, sectorId: sector.id, fullName: 'Colaborador 1', habitualStart: '08:00', habitualEnd: '17:00' }),
      makeEmp({ id: 'st2', unitId: unit.id, sectorId: sector.id, fullName: 'Colaborador 2', habitualStart: '08:00', habitualEnd: '17:00' }),
    ];

    const out = runLocal5x2Optimizer({
      unitId: unit.id,
      scenarioId: 'sc-stagger',
      dates,
      sectors: [sector],
      employees: emps,
      operatingHours: unit.operatingHours || [],
      laborRules: [DEFAULT_LABOR_RULES[0]],
      strategy: 'coverage_first',
      requireMandatoryCoverage: false,
    });

    const weekdaySlots = out.coverage.filter((c) => c.dayLabel !== 'Sáb' && c.dayLabel !== 'Dom');
    expect(weekdaySlots.every((c) => c.deficit === 0)).toBe(true);
  });

  it('18. Quadro misto (importados + manuais) + Lei 10.101/2000 Art. 6º-A (feriado aberto exige CCT) + Exportação de déficit consistente', async () => {
    const unit = buildInitialUnits()[0];
    const dates = enumerateDates('2026-12-21', '2026-12-27');
    const specialDates = [
      {
        id: 'sp-open-hol',
        unitId: unit.id,
        specialDate: '2026-12-25',
        description: 'Feriado com funcionamento especial',
        dateCategory: 'national_holiday' as const,
        isClosed: false,
        openTime: '08:00',
        closeTime: '18:00',
        closesNextDay: false,
      },
    ];
    const sector: Sector = {
      id: 'sec-mix',
      unitId: unit.id,
      code: 'PAD',
      name: 'Padaria',
      openTime: '07:30',
      closeTime: '22:30',
      active: true,
      requirements: [{ dayType: 'weekday', slotStart: '08:00', slotEnd: '20:00', minStaff: 3, idealStaff: 3 }],
    };

    const mixedEmployees = [
      makeEmp({ id: 'emp-imp-1', unitId: unit.id, sectorId: sector.id, fullName: 'Importado 1' }),
      makeEmp({ id: 'emp-man-1', unitId: unit.id, sectorId: sector.id, fullName: 'Manual 1' }),
    ];

    const out = runLocal5x2Optimizer({
      unitId: unit.id,
      scenarioId: 'sc-mix',
      dates,
      sectors: [sector],
      employees: mixedEmployees,
      operatingHours: unit.operatingHours || [],
      specialDates,
      laborRules: [DEFAULT_LABOR_RULES[0]],
      strategy: 'coverage_first',
      requireMandatoryCoverage: true,
    });

    // Only 2 employees vs minStaff 3 -> infeasible with explicit MIN-COVERAGE-DEFICIT
    expect(out.generationStatus).toBe('infeasible');
    expect(out.validations.some((v) => v.ruleCode === 'MIN-COVERAGE-DEFICIT')).toBe(true);
    // Open holiday scheduled for work emits LEI-10101-ART6A-HOLIDAY CCT notice
    const workedHoliday = out.assignments.some((a) => a.workDate === '2026-12-25' && a.assignmentType === 'work');
    if (workedHoliday) {
      expect(out.validations.some((v) => v.ruleCode === 'LEI-10101-ART6A-HOLIDAY')).toBe(true);
    }

    // Export Excel & PDF carry the deficit faithfully
    const excelBuf = await buildScheduleExcelBuffer({
      unitName: unit.name,
      periodLabel: '2026-12-21 a 2026-12-27',
      dates,
      assignments: out.assignments,
      coverage: out.coverage,
      validations: out.validations,
      sectors: [sector],
      operatingHours: unit.operatingHours || [],
      isDemo: false,
      generationStatusLabel: 'Solução inviável',
      infeasibilityReasons: out.infeasibilityReport?.reasons,
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(excelBuf);
    const valRows = wb.getWorksheet('Validacoes')?.rowCount || 0;
    expect(valRows).toBeGreaterThan(1);

    const pdf = buildSchedulePdfDoc({
      unitName: unit.name,
      periodLabel: '2026-12-21 a 2026-12-27',
      dates,
      assignments: out.assignments,
      validations: out.validations,
      coverage: out.coverage,
      isDemo: false,
      generationStatusLabel: 'Solução inviável',
    });
    expect(pdf.getNumberOfPages()).toBeGreaterThanOrEqual(1);
  });
});

describe('Zaffari 5x2 (Quinta Rodada — Dados Oficiais, Folgas Não Consecutivas, Portaria MTE 2.041/2026 e Ajuda)', () => {
  it('19. Auditoria das 47 unidades reais: sem duplicidades, horários comerciais distintos e Cestto vs Zaffari', () => {
    const units = buildInitialUnits();
    expect(units.length).toBe(47);
    expect(units.filter((u) => u.brandGroup === 'Zaffari/Bourbon').length).toBe(42);
    expect(units.filter((u) => u.brandGroup === 'Cestto').length).toBe(5);

    const uniqueIds = new Set(units.map((u) => u.id));
    const uniqueCodes = new Set(units.map((u) => u.internalCode));
    const uniqueNames = new Set(units.map((u) => u.name));
    expect(uniqueIds.size).toBe(47);
    expect(uniqueCodes.size).toBe(47);
    expect(uniqueNames.size).toBe(47);

    const jb = units.find((u) => u.name.includes('Jardim Botânico'))!;
    expect(jb.operatingHours?.find((h) => h.dayType === 'monday')?.closeTime).toBe('22:30');
    expect(jb.operatingHours?.find((h) => h.dayType === 'sunday')?.openTime).toBe('07:30');

    const zaffariWithHoliday = units.filter((u) => u.brandGroup === 'Zaffari/Bourbon');
    expect(
      zaffariWithHoliday.every((z) => {
        const hol = z.operatingHours?.find((h) => h.dayType === 'holiday');
        const sun = z.operatingHours?.find((h) => h.dayType === 'sunday');
        return Boolean(hol && hol.openTime === sun?.openTime && hol.closeTime === sun?.closeTime);
      })
    ).toBe(true);

    const cestto = units.filter((u) => u.brandGroup === 'Cestto');
    expect(cestto.every((c) => c.commercialFormat === 'Atacadista')).toBe(true);
    // Cestto não publica horário de feriado separadamente -> não inventar dados ausentes!
    expect(
      cestto.every((c) => {
        const hol = c.operatingHours?.find((h) => h.dayType === 'holiday');
        return Boolean(hol && !hol.isClosed && hol.openTime === null && hol.closeTime === null);
      })
    ).toBe(true);
  });

  it('20. Regra obrigatória: zero folgas consecutivas (dentro da semana, na virada de semana, com período anterior e em edição manual)', () => {
    const unit = buildInitialUnits()[0];
    const dates28 = enumerateDates('2026-12-21', '2027-01-17'); // 28 dias (4 semanas)
    expect(dates28.length).toBe(28);

    const sector: Sector = {
      id: 'sec-nc',
      unitId: unit.id,
      code: 'CX',
      name: 'Frente de Caixa',
      openTime: '07:30',
      closeTime: '22:30',
      active: true,
      requirements: [
        { dayType: 'weekday', slotStart: '08:00', slotEnd: '20:00', minStaff: 1, idealStaff: 2 },
        { dayType: 'saturday', slotStart: '08:00', slotEnd: '20:00', minStaff: 1, idealStaff: 2 },
        { dayType: 'sunday', slotStart: '08:00', slotEnd: '20:00', minStaff: 1, idealStaff: 2 },
      ],
    };

    const emps = [
      makeEmp({
        id: 'nc1',
        unitId: unit.id,
        sectorId: sector.id,
        fullName: 'Colaborador Preferindo Sab/Dom',
        preferredRestDays: [5, 6], // Sábado e domingo (consecutivos!) — deve ser impedido!
      }),
      makeEmp({
        id: 'nc2',
        unitId: unit.id,
        sectorId: sector.id,
        fullName: 'Colaborador Turno B',
        habitualStart: '12:00',
        habitualEnd: '21:00',
        preferredRestDays: [2, 3], // Qua/Qui consecutivos — deve ser impedido!
      }),
      makeEmp({
        id: 'nc3',
        unitId: unit.id,
        sectorId: sector.id,
        fullName: 'Colaborador Continuidade',
      }),
    ];

    const out = runLocal5x2Optimizer({
      unitId: unit.id,
      scenarioId: 'sc-nc-28',
      dates: dates28,
      sectors: [sector],
      employees: emps,
      operatingHours: unit.operatingHours || [],
      laborRules: PORTARIA_2041_RULES,
      strategy: 'fairness_first',
      requireMandatoryCoverage: false,
      // Último dia do período anterior foi folga para nc3 -> dia 0 NÃO pode ser folga!
      previousPeriodLastRestByEmployee: { nc3: true },
    });

    expect(out.explainability.nonConsecutiveRestEnforced).toBe(true);
    expect(out.validations.some((v) => v.ruleCode === 'NON-CONSECUTIVE-REST-DAYS')).toBe(false);

    // Assert zero adjacent rest/holiday_off across ALL 28 days (including week seams!)
    for (const emp of emps) {
      const sorted = out.assignments
        .filter((a) => a.employeeId === emp.id)
        .sort((a, b) => a.workDate.localeCompare(b.workDate));
      for (let i = 1; i < sorted.length; i++) {
        const bothRest =
          isRestAssignmentType(sorted[i - 1].assignmentType) &&
          isRestAssignmentType(sorted[i].assignmentType);
        expect(bothRest).toBe(false);
      }
      if (emp.id === 'nc3') {
        expect(isRestAssignmentType(sorted[0].assignmentType)).toBe(false);
      }
    }

    // Manual edit forcing adjacent rest days MUST immediately emit NON-CONSECUTIVE-REST-DAYS
    const nc1Days = out.assignments
      .filter((a) => a.employeeId === 'nc1')
      .sort((a, b) => a.workDate.localeCompare(b.workDate));
    const firstRestIdx = nc1Days.findIndex((a) => isRestAssignmentType(a.assignmentType));
    const adjacentTarget = nc1Days[firstRestIdx + 1] || nc1Days[firstRestIdx - 1];
    const edited = out.assignments.map((a) =>
      a.id === adjacentTarget.id
        ? {
            ...a,
            assignmentType: 'rest' as const,
            shiftStart: null,
            shiftEnd: null,
            breakStart: null,
            breakEnd: null,
            breakMinutes: 0,
            workedMinutes: 0,
            isManualOverride: true,
          }
        : a
    );
    const reval = finalizeLocalSolution(
      {
        unitId: unit.id,
        scenarioId: 'sc-nc-28',
        dates: dates28,
        sectors: [sector],
        employees: emps,
        operatingHours: unit.operatingHours || [],
        laborRules: PORTARIA_2041_RULES,
        strategy: 'fairness_first',
        requireMandatoryCoverage: false,
      },
      edited
    );
    expect(reval.validations.some((v) => v.ruleCode === 'NON-CONSECUTIVE-REST-DAYS')).toBe(true);
    expect(reval.metrics.mandatoryViolationsCount).toBeGreaterThan(0);
    expect(reval.generationStatus).toBe('invalid');
  });

  it('21. Cenário impossível com dois feriados fechados consecutivos é marcado inviável e explica folgas não consecutivas', () => {
    const unit = buildInitialUnits()[0];
    const dates = enumerateDates('2026-12-21', '2026-12-27');
    const specialDates = [
      {
        id: 'sp-1',
        unitId: unit.id,
        specialDate: '2026-12-24',
        description: 'Véspera Fechada',
        dateCategory: 'municipal_holiday' as const,
        isClosed: true,
        openTime: null,
        closeTime: null,
        closesNextDay: false,
      },
      {
        id: 'sp-2',
        unitId: unit.id,
        specialDate: '2026-12-25',
        description: 'Natal Fechado',
        dateCategory: 'national_holiday' as const,
        isClosed: true,
        openTime: null,
        closeTime: null,
        closesNextDay: false,
      },
    ];
    const sector: Sector = {
      id: 'sec-imp',
      unitId: unit.id,
      code: 'CX',
      name: 'Caixa',
      openTime: '07:30',
      closeTime: '22:00',
      active: true,
      requirements: [],
    };
    const emp = makeEmp({ id: 'e-imp', unitId: unit.id, sectorId: sector.id, fullName: 'Paulo' });

    const out = runLocal5x2Optimizer({
      unitId: unit.id,
      scenarioId: 'sc-imp-adj-hol',
      dates,
      sectors: [sector],
      employees: [emp],
      operatingHours: unit.operatingHours || [],
      specialDates,
      laborRules: PORTARIA_2041_RULES,
      strategy: 'coverage_first',
      requireMandatoryCoverage: false,
    });

    expect(out.generationStatus).toBe('infeasible');
    expect(
      out.validations.some((v) => v.ruleCode === 'NON-CONSECUTIVE-REST-DAYS') ||
        (out.infeasibilityReport?.reasons || []).some((r) => /consecutiv/i.test(r))
    ).toBe(true);
  });

  it('22. Consistência matemática: 44h/sem + 8h/dia + 5 dias é bloqueada como inconsistente (JOURNEY-CONFIG-INCONSISTENT)', () => {
    const check = evaluateJourneyConsistency({
      maxWeeklyHours: 44,
      maxDailyHours: 8,
      weeklyRestDaysRequired: 2,
      isCeilingMode: false,
    });
    expect(check.consistent).toBe(false);
    expect(check.ruleCode).toBe('JOURNEY-CONFIG-INCONSISTENT');
    expect(check.theoreticalWeeklyCapacityHours).toBe(40);

    const unit = buildInitialUnits()[0];
    const dates = enumerateDates('2026-12-21', '2026-12-27');
    const sector: Sector = {
      id: 'sec-j',
      unitId: unit.id,
      code: 'CX',
      name: 'Caixa',
      openTime: '07:30',
      closeTime: '22:00',
      active: true,
      requirements: [],
    };
    const out = runLocal5x2Optimizer({
      unitId: unit.id,
      scenarioId: 'sc-j-bad',
      dates,
      sectors: [sector],
      employees: [makeEmp({ id: 'ej1', unitId: unit.id, sectorId: sector.id, fullName: 'Rita' })],
      operatingHours: unit.operatingHours || [],
      laborRules: PORTARIA_2041_RULES,
      strategy: 'coverage_first',
      journeyConsistencyError: check.message,
    });
    expect(out.generationStatus).toBe('infeasible');
    expect(out.validations.some((v) => v.ruleCode === 'JOURNEY-CONFIG-INCONSISTENT')).toBe(true);
  });

  it('23. Portaria MTE nº 2.041/2026 por data: transição em 16/12/2026 e 16/12/2027 dentro do mesmo período', () => {
    const cross2026 = describeNormativeTransitionsInPeriod('2026-12-14', '2026-12-27');
    expect(cross2026.crossesNormativeDate).toBe(true);
    expect(cross2026.phasesInPeriod.length).toBe(2);

    const cross2027 = describeNormativeTransitionsInPeriod('2027-12-13', '2027-12-26');
    expect(cross2027.crossesNormativeDate).toBe(true);

    const unit = buildInitialUnits()[0];
    const sector: Sector = {
      id: 'sec-tr',
      unitId: unit.id,
      code: 'CX',
      name: 'Caixa',
      openTime: '07:30',
      closeTime: '22:00',
      active: true,
      requirements: [{ dayType: 'weekday', slotStart: '09:00', slotEnd: '15:00', minStaff: 1, idealStaff: 1 }],
    };
    const emps = [
      makeEmp({ id: 'etr1', unitId: unit.id, sectorId: sector.id, fullName: 'Tiago 1' }),
      makeEmp({ id: 'etr2', unitId: unit.id, sectorId: sector.id, fullName: 'Tiago 2' }),
      makeEmp({ id: 'etr3', unitId: unit.id, sectorId: sector.id, fullName: 'Tiago 3' }),
    ];
    const dates = enumerateDates('2026-12-14', '2026-12-27'); // Semana 1: 14-20 (contém 16/12 -> 42h); Semana 2: 21-27 (42h)
    const out = runLocal5x2Optimizer({
      unitId: unit.id,
      scenarioId: 'sc-norm',
      dates,
      sectors: [sector],
      employees: emps,
      operatingHours: unit.operatingHours || [],
      laborRules: PORTARIA_2041_RULES,
      strategy: 'coverage_first',
      requireMandatoryCoverage: true,
    });

    expect(out.generationStatus).toBe('valid');
    expect((out.explainability.normativeTransitions || []).length).toBeGreaterThan(0);

    // 35 days window
    const dates35 = enumerateDates('2026-12-14', '2027-01-31');
    expect(dates35.length).toBe(35);
  });

  it('24. Central de Ajuda contém 10 módulos e 10 capítulos de vídeo consistentes e alinhados com assets', () => {
    expect(HELP_MODULES.length).toBe(10);
    expect(VIDEO_CHAPTERS.length).toBe(10);
    expect(VIDEO_CHAPTERS[0].startSeconds).toBe(0);
    expect(VIDEO_CHAPTERS[9].endSeconds).toBe(180);
    for (let i = 0; i < HELP_MODULES.length; i++) {
      expect(HELP_MODULES[i].id).toBe(i + 1);
      expect(HELP_MODULES[i].videoStartSeconds).toBe(VIDEO_CHAPTERS[i].startSeconds);
      expect(HELP_MODULES[i].videoTimestampLabel).toBe(VIDEO_CHAPTERS[i].timestamp);
      expect(HELP_MODULES[i].screenshotSrc).toMatch(/^\/tutorial\/modules\/modulo-\d{2}-.*\.png$/);
      if (i > 0) {
        expect(VIDEO_CHAPTERS[i].startSeconds).toBe(VIDEO_CHAPTERS[i - 1].endSeconds);
      }
    }
  });
});

describe('Zaffari 5x2 (Rodada de Correção — Motor 5x2, Folgas Não Consecutivas, Cobertura e Bloqueio de Exportação)', () => {
  it('25. Reprodução exata do cenário crítico (8 colaboradores modelo 21/12 a 27/12/2026): zero folgas consecutivas em ambos os motores', async () => {
    const templateBuf = await buildStandardTemplateBuffer();
    const bundle = await parseWorkbookArrayBuffer(templateBuf, 'Zaffari_5x2_Modelo_Importacao.xlsx');
    const mapping = autoDetectColumnMapping(Object.keys(bundle.sheets.Funcionarios[0]));
    const importedEmps = extractEmployeesFromRows(
      bundle.sheets.Funcionarios,
      mapping,
      'Hiper Zaffari Jardim Botânico'
    );
    expect(importedEmps.length).toBe(8);

    const jb = buildInitialUnits().find((u) => u.name.includes('Jardim Botânico'))!;
    const dates = enumerateDates('2026-12-21', '2026-12-27');

    const sectorNames = Array.from(
      new Set([
        ...importedEmps.map((e) => e.sectorName),
        ...bundle.demandsImported.map((d) => d.sectorName),
      ])
    );
    const sectors: Sector[] = sectorNames.map((name, i) => {
      const importedReqs = bundle.demandsImported
        .filter((d) => d.sectorName === name)
        .map((d) => ({
          dayType: d.dayType,
          slotStart: d.slotStart,
          slotEnd: d.slotEnd,
          minStaff: d.minStaff,
          idealStaff: d.idealStaff,
        }));
      return {
        id: `sec-rep-${i}`,
        unitId: jb.id,
        code: name.slice(0, 3).toUpperCase(),
        name,
        openTime: '07:30',
        closeTime: '22:30',
        active: true,
        requirements:
          importedReqs.length > 0
            ? importedReqs
            : [{ dayType: 'weekday', slotStart: '08:00', slotEnd: '20:00', minStaff: 1, idealStaff: 2 }],
      };
    });

    const employees: Employee[] = importedEmps.map((e, i) =>
      makeEmp({
        id: `emp-8-${i}`,
        unitId: jb.id,
        sectorId: sectors.find((s) => s.name === e.sectorName)!.id,
        sectorName: e.sectorName,
        registrationCode: e.registrationCode,
        fullName: e.fullName,
        weeklyHoursLimit: e.weeklyHoursLimit,
        habitualStart: e.habitualStart,
        habitualEnd: e.habitualEnd,
        breakMinutes: e.breakMinutes,
      })
    );

    // Local frontend engine
    const localOut = runLocal5x2Optimizer({
      unitId: jb.id,
      scenarioId: 'sc-repro-local',
      dates,
      sectors,
      employees,
      operatingHours: jb.operatingHours || [],
      laborRules: PORTARIA_2041_RULES,
      strategy: 'coverage_first',
      requireMandatoryCoverage: false,
    });

    expect(localOut.metrics.mandatoryViolationsCount).toBe(0);
    expect(localOut.validations.some((v) => v.ruleCode === 'NON-CONSECUTIVE-REST-DAYS')).toBe(false);
    // Reposição (1 emp for 7 days) creates operational coverage gap -> Escala incompleta (NEVER valid, NEVER invalid)
    expect(localOut.generationStatus).toBe('incomplete');

    for (const emp of employees) {
      const sorted = localOut.assignments
        .filter((a) => a.employeeId === emp.id)
        .sort((a, b) => a.workDate.localeCompare(b.workDate));
      expect(sorted.filter((a) => a.assignmentType === 'work').length).toBe(5);
      expect(sorted.filter((a) => isRestAssignmentType(a.assignmentType)).length).toBe(2);
      for (let i = 1; i < sorted.length; i++) {
        expect(
          isRestAssignmentType(sorted[i - 1].assignmentType) &&
            isRestAssignmentType(sorted[i].assignmentType)
        ).toBe(false);
      }
    }

    // Backend optimizer engine parity
    const serverOut = await runOptimizationEngine({
      unitId: jb.id,
      scenarioId: 'sc-repro-server',
      dates,
      sectors,
      employees,
      operatingHours: jb.operatingHours || [],
      laborRules: PORTARIA_2041_RULES,
      strategy: 'coverage_first',
      requireMandatoryCoverage: false,
    });

    expect(serverOut.metrics.mandatoryViolationsCount).toBe(0);
    expect(serverOut.validations.some((v) => v.ruleCode === 'NON-CONSECUTIVE-REST-DAYS')).toBe(false);
    expect(serverOut.generationStatus).toBe('incomplete');

    for (const emp of employees) {
      const sorted = serverOut.assignments
        .filter((a) => a.employeeId === emp.id)
        .sort((a, b) => a.workDate.localeCompare(b.workDate));
      expect(sorted.filter((a) => a.assignmentType === 'work').length).toBe(5);
      expect(sorted.filter((a) => isRestAssignmentType(a.assignmentType)).length).toBe(2);
      for (let i = 1; i < sorted.length; i++) {
        expect(
          isRestAssignmentType(sorted[i - 1].assignmentType) &&
            isRestAssignmentType(sorted[i].assignmentType)
        ).toBe(false);
      }
    }
  });

  it('26. Todas as estratégias (7, 14, 28 e 35 dias) respeitam folgas não consecutivas e virada Dom -> Seg', () => {
    const unit = buildInitialUnits()[0];
    const sector: Sector = {
      id: 'sec-strat',
      unitId: unit.id,
      code: 'CX',
      name: 'Caixa',
      openTime: '07:30',
      closeTime: '22:30',
      active: true,
      requirements: [
        { dayType: 'weekday', slotStart: '09:00', slotEnd: '17:00', minStaff: 1, idealStaff: 2 },
        { dayType: 'saturday', slotStart: '09:00', slotEnd: '17:00', minStaff: 1, idealStaff: 2 },
        { dayType: 'sunday', slotStart: '09:00', slotEnd: '17:00', minStaff: 1, idealStaff: 2 },
      ],
    };
    const emps = [
      makeEmp({ id: 's1', unitId: unit.id, sectorId: sector.id, fullName: 'S1', preferredRestDays: [5, 6] }),
      makeEmp({ id: 's2', unitId: unit.id, sectorId: sector.id, fullName: 'S2', preferredRestDays: [0, 1] }),
      makeEmp({ id: 's3', unitId: unit.id, sectorId: sector.id, fullName: 'S3', preferredRestDays: [3, 4] }),
    ];

    for (const strategy of ['coverage_first', 'fairness_first', 'preserve_current', 'peak_reinforcement'] as const) {
      for (const endIso of ['2026-12-27', '2027-01-03', '2027-01-17', '2027-01-24']) {
        const dates = enumerateDates('2026-12-21', endIso);
        const out = runLocal5x2Optimizer({
          unitId: unit.id,
          scenarioId: `sc-${strategy}-${dates.length}`,
          dates,
          sectors: [sector],
          employees: emps,
          operatingHours: unit.operatingHours || [],
          laborRules: PORTARIA_2041_RULES,
          strategy,
          requireMandatoryCoverage: false,
          previousPeriodLastRestByEmployee: { s1: true, s2: true },
        });
        expect(out.validations.some((v) => v.ruleCode === 'NON-CONSECUTIVE-REST-DAYS')).toBe(false);
        expect(out.metrics.mandatoryViolationsCount).toBe(0);
        for (const emp of emps) {
          const sorted = out.assignments
            .filter((a) => a.employeeId === emp.id)
            .sort((a, b) => a.workDate.localeCompare(b.workDate));
          for (let i = 1; i < sorted.length; i++) {
            expect(
              isRestAssignmentType(sorted[i - 1].assignmentType) &&
                isRestAssignmentType(sorted[i].assignmentType)
            ).toBe(false);
          }
          if (emp.id === 's1' || emp.id === 's2') {
            expect(isRestAssignmentType(sorted[0].assignmentType)).toBe(false);
          }
        }
      }
    }
  });

  it('27. Cobertura honesta: setor sem demanda configurada não inventa minStaff=1 e dia fechado não gera déficit', () => {
    const unit = buildInitialUnits()[0];
    const dates = enumerateDates('2026-12-21', '2026-12-27');
    const specialDates = [
      {
        id: 'sp-closed-25',
        unitId: unit.id,
        specialDate: '2026-12-25',
        description: 'Natal Fechado',
        dateCategory: 'national_holiday' as const,
        isClosed: true,
        openTime: null,
        closeTime: null,
        closesNextDay: false,
      },
    ];

    const unconfiguredSector: Sector = {
      id: 'sec-unconf',
      unitId: unit.id,
      code: 'EST',
      name: 'Estoque Sem Demanda',
      openTime: '07:30',
      closeTime: '22:00',
      active: true,
      requirements: [],
    };

    const emp = makeEmp({
      id: 'e-unc',
      unitId: unit.id,
      sectorId: unconfiguredSector.id,
      fullName: 'Lucas Estoque',
    });

    const out = runLocal5x2Optimizer({
      unitId: unit.id,
      scenarioId: 'sc-unconf',
      dates,
      sectors: [unconfiguredSector],
      employees: [emp],
      operatingHours: unit.operatingHours || [],
      specialDates,
      laborRules: PORTARIA_2041_RULES,
      strategy: 'coverage_first',
      requireMandatoryCoverage: false,
    });

    // Must NOT declare valid; must flag COVERAGE-NOT-CONFIGURED and Escala incompleta; closed day 2026-12-25 has Fechada and 0 deficit
    expect(out.generationStatus).toBe('incomplete');
    expect(out.metrics.mandatoryViolationsCount).toBe(0);
    expect(out.validations.some((v) => v.ruleCode === 'COVERAGE-NOT-CONFIGURED')).toBe(true);
    expect(out.coverage.some((c) => c.workDate === '2026-12-25' && c.status === 'Fechada' && c.deficit === 0)).toBe(true);
    expect(out.coverage.some((c) => c.workDate === '2026-12-21' && c.status === 'Não configurado' && c.minRequired === 0)).toBe(true);
    expect(out.explainability.unconfiguredSectors).toContain('Estoque Sem Demanda');
  });

  it('27-A. Faixa com mínimo e ideal zerados continua sem demanda configurada', () => {
    const unit = buildInitialUnits()[0];
    const sector: Sector = {
      id: 'sec-zero-demand',
      unitId: unit.id,
      code: 'ZERO',
      name: 'Setor sem demanda definida',
      openTime: '07:30',
      closeTime: '22:00',
      active: true,
      requirements: [{ dayType: 'weekday', slotStart: '07:30', slotEnd: '22:00', minStaff: 0, idealStaff: 0 }],
    };
    const coverage = calculateSectorCoverage({
      dates: ['2026-12-21'],
      sectors: [sector],
      assignments: [],
      operatingHours: unit.operatingHours || [],
    });
    expect(coverage).toHaveLength(1);
    expect(coverage[0].status).toBe('Não configurado');
    expect(coverage[0].hasConfiguredRequirements).toBe(false);
  });

  it('28. Bloqueio de exportação padrão em Escala inválida e permissão exclusiva com selo de auditoria', async () => {
    const unit = buildInitialUnits()[0];
    const dates = enumerateDates('2026-12-21', '2026-12-27');
    const sector: Sector = {
      id: 'sec-exp',
      unitId: unit.id,
      code: 'CX',
      name: 'Caixa',
      openTime: '07:30',
      closeTime: '22:00',
      active: true,
      requirements: [{ dayType: 'weekday', slotStart: '08:00', slotEnd: '16:00', minStaff: 1, idealStaff: 1 }],
    };
    const emp = makeEmp({ id: 'exp-1', unitId: unit.id, sectorId: sector.id, fullName: 'Marcos Silva' });

    const baseOut = runLocal5x2Optimizer({
      unitId: unit.id,
      scenarioId: 'sc-exp',
      dates,
      sectors: [sector],
      employees: [emp],
      operatingHours: unit.operatingHours || [],
      laborRules: PORTARIA_2041_RULES,
      strategy: 'coverage_first',
      requireMandatoryCoverage: false,
    });

    // Force two consecutive rest days manually -> invalid
    const sorted = baseOut.assignments.sort((a, b) => a.workDate.localeCompare(b.workDate));
    const tampered = sorted.map((a, idx) =>
      idx === 0 || idx === 1
        ? {
            ...a,
            assignmentType: 'rest' as const,
            shiftStart: null,
            shiftEnd: null,
            breakStart: null,
            breakEnd: null,
            breakMinutes: 0,
            workedMinutes: 0,
            isManualOverride: true,
          }
        : {
            ...a,
            assignmentType: 'work' as const,
            shiftStart: '08:00',
            shiftEnd: '17:00',
            breakStart: '12:00',
            breakEnd: '13:00',
            breakMinutes: 60,
            workedMinutes: 480,
          }
    );

    const invalidOut = finalizeLocalSolution(
      {
        unitId: unit.id,
        scenarioId: 'sc-exp',
        dates,
        sectors: [sector],
        employees: [emp],
        operatingHours: unit.operatingHours || [],
        laborRules: PORTARIA_2041_RULES,
        strategy: 'coverage_first',
        requireMandatoryCoverage: false,
      },
      tampered
    );

    expect(invalidOut.generationStatus).toBe('invalid');
    expect(invalidOut.metrics.mandatoryViolationsCount).toBeGreaterThan(0);

    await expect(
      buildScheduleExcelBuffer({
        unitName: unit.name,
        periodLabel: '2026-12-21 a 2026-12-27',
        dates,
        assignments: invalidOut.assignments,
        coverage: invalidOut.coverage,
        validations: invalidOut.validations,
        sectors: [sector],
        operatingHours: unit.operatingHours || [],
        generationStatus: invalidOut.generationStatus,
        mandatoryViolationsCount: invalidOut.metrics.mandatoryViolationsCount,
        generationStatusLabel: 'Escala inválida',
      })
    ).rejects.toThrow(/bloqueada/i);

    expect(() =>
      buildSchedulePdfDoc({
        unitName: unit.name,
        periodLabel: '2026-12-21 a 2026-12-27',
        dates,
        assignments: invalidOut.assignments,
        validations: invalidOut.validations,
        coverage: invalidOut.coverage,
        generationStatus: invalidOut.generationStatus,
        mandatoryViolationsCount: invalidOut.metrics.mandatoryViolationsCount,
        generationStatusLabel: 'Escala inválida',
      })
    ).toThrow(/bloqueada/i);

    // Explicit audit export succeeds and stamps PROIBIDO USO OPERACIONAL
    const auditExcel = await buildScheduleExcelBuffer({
      unitName: unit.name,
      periodLabel: '2026-12-21 a 2026-12-27',
      dates,
      assignments: invalidOut.assignments,
      coverage: invalidOut.coverage,
      validations: invalidOut.validations,
      sectors: [sector],
      operatingHours: unit.operatingHours || [],
      generationStatus: invalidOut.generationStatus,
      mandatoryViolationsCount: invalidOut.metrics.mandatoryViolationsCount,
      allowInvalidAuditExport: true,
      generationStatusLabel: 'Escala inválida',
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(auditExcel);
    expect(String(wb.getWorksheet('Escala')?.getRow(1).getCell(1).value || '')).toContain(
      'PROIBIDO USO OPERACIONAL'
    );
  });

  it('29. Cenário Demonstrativo completo (com Felipe morning_only 8h): zero violações obrigatórias em ambos os motores', async () => {
    const demo = buildDemoScenarioData();
    const dates = enumerateDates(demo.startDate, demo.endDate);

    const serverEmployees = demo.employees.map((emp) =>
      emp.id === 'demo-emp-6'
        ? { ...emp, habitualStart: '09:00', habitualEnd: '18:00' }
        : emp
    );

    for (const strategy of ['coverage_first', 'fairness_first', 'preserve_current', 'peak_reinforcement'] as const) {
      const localOut = runLocal5x2Optimizer({
        unitId: demo.unit.id,
        scenarioId: `sc-demo-local-${strategy}`,
        dates,
        sectors: demo.sectors,
        employees: serverEmployees,
        operatingHours: demo.unit.operatingHours || [],
        specialDates: demo.unit.specialDates || [],
        laborRules: PORTARIA_2041_RULES,
        strategy,
        requireMandatoryCoverage: false,
      });

      expect(localOut.metrics.mandatoryViolationsCount).toBe(0);
      expect(localOut.generationStatus).toBe('incomplete');
      expect(
        localOut.validations.some((v) => v.ruleCode === 'NON-CONSECUTIVE-REST-DAYS')
      ).toBe(false);
      expect(
        localOut.validations.some((v) => v.ruleCode === 'EMP-RESTRICTION-MORNING')
      ).toBe(false);
      const localFelipe = localOut.assignments.filter(
        (a) => a.employeeId === 'demo-emp-6' && a.assignmentType === 'work'
      );
      expect(localFelipe.length).toBeGreaterThan(0);
      for (const assignment of localFelipe) {
        expect(assignment.shiftStart !== null && assignment.shiftStart <= '09:30').toBe(true);
        expect(assignment.shiftEnd !== null && assignment.shiftEnd <= '17:30').toBe(true);
      }
    }

    const serverOut = await runOptimizationEngine({
      unitId: demo.unit.id,
      scenarioId: 'sc-demo-server',
      dates,
      sectors: demo.sectors,
      employees: serverEmployees,
      operatingHours: demo.unit.operatingHours || [],
      specialDates: demo.unit.specialDates || [],
      laborRules: PORTARIA_2041_RULES,
      strategy: 'coverage_first',
      requireMandatoryCoverage: false,
    });
    expect(serverOut.metrics.mandatoryViolationsCount).toBe(0);
    expect(serverOut.generationStatus).toBe('incomplete');
    expect(serverOut.validations.some((v) => v.ruleCode === 'EMP-RESTRICTION-MORNING')).toBe(false);

    const felipeAssignments = serverOut.assignments.filter(
      (a) => a.employeeId === 'demo-emp-6' && a.assignmentType === 'work'
    );
    expect(felipeAssignments.length).toBeGreaterThan(0);
    for (const assignment of felipeAssignments) {
      expect(assignment.shiftStart !== null && assignment.shiftStart <= '09:30').toBe(true);
      expect(assignment.shiftEnd !== null && assignment.shiftEnd <= '17:30').toBe(true);
    }
    expect(felipeAssignments.some((a) => a.shiftStart === '08:30')).toBe(true);
  });

  it('30. Matriz robusta de cenários especiais (00:00, semana parcial 10d, 36h/sem em 8h/dia, domingo incompatível e setor divergente)', () => {
    const unitMidnight = buildInitialUnits().find((u) =>
      (u.operatingHours || []).some((h) => h.closeTime === '00:00')
    ) || buildInitialUnits()[0];

    // Unit with later Sunday opening (09:00-20:00) so custom_max_end 16:30 employee cannot work Sunday 8h+1h
    const customHours: UnitOperatingHour[] = (unitMidnight.operatingHours || []).map((h) =>
      h.dayType === 'sunday' ? { ...h, openTime: '09:00', closeTime: '20:00', isClosed: false } : h
    );

    const sector: Sector = {
      id: 'sec-mat',
      unitId: unitMidnight.id,
      code: 'CX',
      name: 'Frente de Caixa',
      openTime: '08:00',
      closeTime: '00:00',
      active: true,
      requirements: [
        { dayType: 'weekday', slotStart: '09:00', slotEnd: '21:00', minStaff: 1, idealStaff: 2 },
        { dayType: 'sunday', slotStart: '10:00', slotEnd: '18:00', minStaff: 1, idealStaff: 1 },
      ],
    };

    const employees: Employee[] = [
      makeEmp({
        id: 'm-morning',
        unitId: unitMidnight.id,
        sectorId: sector.id,
        fullName: 'Marcos Manhã 8h',
        shiftRestriction: 'morning_only',
        habitualStart: '08:00',
        habitualEnd: '17:00',
        breakMinutes: 60,
      }),
      makeEmp({
        id: 'm-afternoon',
        unitId: unitMidnight.id,
        sectorId: sector.id,
        fullName: 'Tânia Tarde',
        shiftRestriction: 'afternoon_only',
        habitualStart: '14:00',
        habitualEnd: '23:00',
        breakMinutes: 60,
      }),
      makeEmp({
        id: 'm-maxend',
        unitId: unitMidnight.id,
        sectorId: sector.id,
        fullName: 'Lucas Saída 16h30',
        shiftRestriction: 'custom_max_end',
        maxEndTime: '16:30',
        habitualStart: '07:30',
        habitualEnd: '16:30',
        breakMinutes: 60,
      }),
      makeEmp({
        id: 'm-36h',
        unitId: unitMidnight.id,
        sectorId: sector.id,
        fullName: 'Patrícia 36h Contrato',
        weeklyHoursLimit: 36,
        dailyHoursLimit: 8,
        habitualStart: '09:00',
        habitualEnd: '18:00',
        breakMinutes: 60,
      }),
      // Orphaned sectorId matched by sectorName fallback
      makeEmp({
        id: 'm-orphan',
        unitId: unitMidnight.id,
        sectorId: 'legacy-unknown-id',
        sectorName: 'Padaria Extra',
        fullName: 'Rafael Setor Novo',
        habitualStart: '08:00',
        habitualEnd: '17:00',
        breakMinutes: 60,
      }),
    ];

    const dates10 = enumerateDates('2026-12-21', '2026-12-30'); // 10 days (7 + 3 partial week)
    const out = runLocal5x2Optimizer({
      unitId: unitMidnight.id,
      scenarioId: 'sc-matrix-10d',
      dates: dates10,
      sectors: [sector],
      employees,
      operatingHours: customHours,
      laborRules: PORTARIA_2041_RULES,
      strategy: 'coverage_first',
      requireMandatoryCoverage: false,
    });

    expect(out.metrics.mandatoryViolationsCount).toBe(0);
    // All 5 active employees must receive all 10 days (50 assignments total — nobody silently dropped)
    expect(out.assignments.length).toBe(50);
    // Incompatible Sunday for Lucas Saída 16h30 must be rest (cannot work 09:00-18:00)
    const lucasSun = out.assignments.find(
      (a) => a.employeeId === 'm-maxend' && a.workDate === '2026-12-27'
    );
    expect(lucasSun?.assignmentType).not.toBe('work');
    // Zero consecutive rests anywhere across 10 days
    for (const emp of employees) {
      const empRows = out.assignments
        .filter((a) => a.employeeId === emp.id)
        .sort((a, b) => a.workDate.localeCompare(b.workDate));
      for (let i = 1; i < empRows.length; i++) {
        const bothRest =
          isRestAssignmentType(empRows[i - 1].assignmentType) &&
          isRestAssignmentType(empRows[i].assignmentType);
        expect(bothRest).toBe(false);
      }
    }
  });
  it('31. Importação de demanda não inventa mínimo 1, preserva zero e rejeita valores inconsistentes', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Demanda');
    ws.addRow([
      'Unidade',
      'Setor',
      'Dia_Semana',
      'Horario_Inicio',
      'Horario_Fim',
      'Funcionarios_Minimos',
      'Funcionarios_Ideais',
    ]);
    ws.addRow(['Loja Teste', 'Limpeza', 'Segunda', '08:00', '12:00', '', 3]);
    ws.addRow(['Loja Teste', 'Segurança', 'Segunda', '08:00', '12:00', 0, 0]);
    ws.addRow(['Loja Teste', 'Caixa', 'Segunda', '08:00', '12:00', 2, '']);
    ws.addRow(['Loja Teste', 'Padaria', 'Segunda', '08:00', '12:00', 2, 1]);
    ws.addRow(['Loja Teste', 'Depósito', 'Segunda', '08:00', '12:00', -1, 2]);

    const buffer = await wb.xlsx.writeBuffer();
    const bundle = await parseWorkbookArrayBuffer(buffer, 'demanda-validacao.xlsx');

    expect(bundle.demandsImported).toEqual([
      {
        unitName: 'Loja Teste',
        sectorName: 'Segurança',
        dayType: 'weekday',
        slotStart: '08:00',
        slotEnd: '12:00',
        minStaff: 0,
        idealStaff: 0,
      },
      {
        unitName: 'Loja Teste',
        sectorName: 'Caixa',
        dayType: 'weekday',
        slotStart: '08:00',
        slotEnd: '12:00',
        minStaff: 2,
        idealStaff: 2,
      },
    ]);
  });

  it('32. Escopo de geração real inclui somente funcionários da unidade selecionada', () => {
    const employees = [
      makeEmp({ id: 'u1-1', fullName: 'Colaborador Loja 1', sectorId: 's1', unitId: 'u1' }),
      makeEmp({ id: 'u2-1', fullName: 'Colaborador Loja 2', sectorId: 's1', unitId: 'u2' }),
      makeEmp({ id: 'u1-2', fullName: 'Outro da Loja 1', sectorId: 's1', unitId: 'u1' }),
    ];

    expect(filterEmployeesForUnit(employees, 'u1').map((employee) => employee.id)).toEqual([
      'u1-1',
      'u1-2',
    ]);
    expect(filterEmployeesForUnit(employees, 'u2').map((employee) => employee.id)).toEqual([
      'u2-1',
    ]);
  });

});

describe('Zaffari 5x2 — Revisão funcional de apresentação dos resultados', () => {
  it('34. Não apresenta 100% quando nenhuma demanda está configurada', () => {
    expect(summarizeCoverage([], ['Frente de caixa', 'Padaria'])).toEqual({
      percentage: null,
      detail: 'Sem demanda configurada',
    });
    expect(getIncompleteCoverageMessage(0, ['Frente de caixa', 'Padaria'])).toContain(
      'A demanda mínima ainda não foi configurada'
    );
  });

  it('35. Calcula cobertura apenas sobre faixas existentes e sinaliza setores sem demanda', () => {
    expect(summarizeCoverage([{ deficit: 0 }, { deficit: 1 }], [])).toEqual({
      percentage: 50,
      detail: '1 déficit(s)',
    });
    expect(summarizeCoverage([{ deficit: 0 }, { deficit: 0 }], ['Padaria'])).toEqual({
      percentage: 100,
      detail: '1 setor(es) sem demanda',
    });
    expect(getIncompleteCoverageMessage(2, ['Padaria'])).toContain(
      'faltam funcionários em 2 períodos da semana'
    );
  });

  it('36. Não conta faixas não configuradas ou dias fechados como cobertura de 100%', () => {
    expect(
      summarizeCoverage(
        [{ deficit: 0, hasConfiguredRequirements: false, isClosedDay: false }],
        ['Frente de caixa', 'Padaria']
      )
    ).toEqual({ percentage: null, detail: 'Sem demanda configurada' });
    expect(
      summarizeCoverage([{ deficit: 0, hasConfiguredRequirements: true, isClosedDay: true }], [])
    ).toEqual({ percentage: null, detail: 'Sem demanda configurada' });
  });

  it('37. Bloqueia importação de múltiplas unidades ou unidade diferente da selecionada', () => {
    expect(
      getImportUnitScopeIssue(
        [
          { unitName: 'Hiper Zaffari Jardim Botanico' },
          { unitName: 'Zaffari Moinhos' },
        ],
        'Hiper Zaffari Jardim Botânico'
      )
    ).toContain('múltiplas unidades');

    expect(
      getImportUnitScopeIssue([{ unitName: 'Zaffari Moinhos' }], 'Hiper Zaffari Jardim Botânico')
    ).toContain('não corresponde à unidade selecionada');

    expect(
      getImportUnitScopeIssue(
        [{ unitName: 'Hiper Zaffari Jardim Botanico' }],
        'Hiper Zaffari Jardim Botânico'
      )
    ).toBeNull();

    expect(getImportUnitScopeIssue([{ unitName: '' }], 'Hiper Zaffari Jardim Botânico')).toBeNull();
  });
});
