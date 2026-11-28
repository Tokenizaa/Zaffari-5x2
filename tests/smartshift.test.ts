import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const tmpDb = path.join(os.tmpdir(), `smartshift-test-${Date.now()}.db`);
process.env.SMARTSHIFT_DB_PATH = tmpDb;

import { getDb, resetDbForTests } from '../server/db.ts';
import {
  clearDemoOrganizationData,
  DEMO_ORG_ID,
  runInitialSeeds,
  seedZaffariOfficialUnits,
  ZAFFARI_ORG_ID,
} from '../server/seeds/seedRunner.ts';
import { runOptimizationEngine, calculateSectorCoverage } from '../server/optimizer/engine.ts';
import { validateScheduleCompliance, getActiveTransitionPhase } from '../server/compliance/laborEngine.ts';
import type { Employee, LaborRuleVersion, ScheduleAssignment, Sector, UnitOperatingHour } from '../src/types/smartshift.ts';

describe('SmartShift — Suite Completa de Regras, Seed Zaffari e Motor 5x2', () => {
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

    // Simular edição manual em 1 unidade e reexecutar seed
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

  it('3. Motor de Compliance aplica transição 44h -> 42h (16/12/2026) -> 40h (16/12/2027) e bloqueia >8h sem acordo', () => {
    const rules: LaborRuleVersion[] = [];
    expect(getActiveTransitionPhase('2026-12-10', rules).weeklyLimitMinutes).toBe(2640); // 44h
    expect(getActiveTransitionPhase('2026-12-20', rules).weeklyLimitMinutes).toBe(2520); // 42h
    expect(getActiveTransitionPhase('2027-12-20', rules).weeklyLimitMinutes).toBe(2400); // 40h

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

    // 08:00-17:24 with 60min break = 8h24m worked without agreement -> MUST fail CLT-MAX-DAILY-8H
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

  it('4. Calcula cobertura descontando intervalo intrajornada (funcionário em almoço não atende demanda)', () => {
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

  it('5. Motor 5x2 distribui 2 folgas semanais em cenário multiunidade DEMO e detecta inviabilidade quando faltam colaboradores', async () => {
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
    // Every employee in a 7-day window must have 2 rest days
    for (const emp of employees) {
      const empDays = out.assignments.filter((a) => a.employeeId === emp.id);
      const rests = empDays.filter((a) => a.assignmentType === 'rest').length;
      expect(rests).toBe(2);
    }

    // Infeasible scenario when employees array is empty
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

  it('6. Limpeza de dados DEMO remove apenas organização DEMO sem afetar as 47 unidades Zaffari', () => {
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
  validateScheduleCompliance as validateLocalCompliance,
} from '../src/engine/laborEngine.ts';
import { enumerateDates, runLocal5x2Optimizer } from '../src/engine/optimizerEngine.ts';
import {
  autoDetectColumnMapping,
  buildScheduleExcelBuffer,
  buildSchedulePdfDoc,
  buildStandardTemplateBuffer,
  detectEmployeesSheetName,
  extractEmployeesFromRows,
  parseWorkbookArrayBuffer,
} from '../src/lib/spreadsheet.ts';

describe('Zaffari 5x2 — Motor Local em Navegador, Planilha Padrão e Exportação PDF/Excel', () => {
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

  it('8. Gera Zaffari_5x2_Modelo_Importacao.xlsx com 4 abas, reimporta via ExcelJS, otimiza 5x2 e exporta Excel + PDF válidos', async () => {
    const templateBuf = await buildStandardTemplateBuffer();
    expect(templateBuf.byteLength).toBeGreaterThan(2000);

    const bundle = await parseWorkbookArrayBuffer(templateBuf, 'Zaffari_5x2_Modelo_Importacao.xlsx');
    expect(bundle.sheetNames).toEqual(['Funcionarios', 'Funcionamento', 'Demanda', 'Instrucoes']);
    expect(bundle.operatingHoursImported.length).toBe(7);
    expect(bundle.demandsImported.length).toBe(5);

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

    const employees: Employee[] = importedEmps.map((e, i) => ({
      id: `emp-${i}`,
      organizationId: 'zaffari-local',
      unitId: jb.id,
      sectorId: sectors.find((s) => s.name === e.sectorName)!.id,
      sectorName: e.sectorName,
      registrationCode: e.registrationCode,
      fullName: e.fullName,
      roleTitle: e.roleTitle,
      jobFunction: e.roleTitle,
      contractType: 'CLT',
      weeklyHoursLimit: e.weeklyHoursLimit,
      dailyHoursLimit: 8,
      hasCompensationAgreement: false,
      habitualStart: e.habitualStart,
      habitualEnd: e.habitualEnd,
      breakMinutes: e.breakMinutes,
      currentRegime: '6x1',
      currentRestDays: e.currentRestDays,
      preferredRestDays: [],
      restrictions: [],
      skills: [],
      isDemo: false,
      active: true,
    }));

    const result = runLocal5x2Optimizer({
      unitId: jb.id,
      scenarioId: 'sc-local-test',
      dates,
      sectors,
      employees,
      operatingHours: jb.operatingHours || [],
      laborRules: DEFAULT_LABOR_RULES,
      strategy: 'coverage_first',
      sundayRule: '1_in_3',
      preferConsecutiveRest: true,
    });

    expect(result.status).toBe('completed');
    expect(result.metrics.mandatoryViolationsCount).toBe(0);

    // Every employee gets 2 rest days in 7-day period
    for (const emp of employees) {
      const empRests = result.assignments.filter((a) => a.employeeId === emp.id && a.assignmentType === 'rest');
      expect(empRests.length).toBe(2);
    }

    const complianceCheck = validateLocalCompliance({
      assignments: result.assignments,
      employees,
      rules: DEFAULT_LABOR_RULES,
      dates,
    });
    expect(complianceCheck.filter((v) => v.severity === 'mandatory_violation').length).toBe(0);

    const outExcel = await buildScheduleExcelBuffer({
      unitName: jb.name,
      periodLabel: '2026-12-21 a 2026-12-27',
      dates,
      assignments: result.assignments,
      coverage: result.coverage,
      validations: result.validations,
      sectors,
      operatingHours: jb.operatingHours || [],
    });
    expect(outExcel.byteLength).toBeGreaterThan(2000);

    const outPdf = buildSchedulePdfDoc({
      unitName: jb.name,
      periodLabel: '2026-12-21 a 2026-12-27',
      dates,
      assignments: result.assignments,
      validations: result.validations,
    });
    expect(outPdf.getNumberOfPages()).toBe(1);
  });
});

