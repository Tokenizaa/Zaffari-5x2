import type {
  CoverageSlotMetric,
  Employee,
  InfeasibilityReport,
  LaborRuleVersion,
  ScenarioMetrics,
  ScheduleAssignment,
  ScheduleStrategy,
  ScheduleValidation,
  Sector,
  UnitOperatingHour,
} from '../types/smartshift';
import {
  computeWorkedMinutes,
  minutesToTime,
  parseTimeToMinutes,
  validateScheduleCompliance,
} from './laborEngine';

export interface OptimizerWeights {
  coverage: number;
  fairness: number;
  preserveCurrent: number;
  peakReinforcement: number;
}

export interface OptimizerInput {
  unitId: string;
  scenarioId: string;
  dates: string[];
  sectors: Sector[];
  employees: Employee[];
  operatingHours: UnitOperatingHour[];
  laborRules: LaborRuleVersion[];
  strategy: ScheduleStrategy;
  sundayRule?: '1_in_3' | 'alternate' | 'none';
  preferConsecutiveRest?: boolean;
  weights?: Partial<OptimizerWeights>;
}

export interface OptimizerOutput {
  status: 'completed' | 'infeasible';
  engineUsed: string;
  assignments: ScheduleAssignment[];
  coverage: CoverageSlotMetric[];
  validations: ScheduleValidation[];
  metrics: ScenarioMetrics;
  infeasibilityReport: InfeasibilityReport | null;
}

const DAY_NAMES_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const DAY_KEYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;

export function enumerateDates(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  let curr = Date.parse(startDate + 'T12:00:00Z');
  const end = Date.parse(endDate + 'T12:00:00Z');
  while (curr <= end && dates.length < 35) {
    dates.push(new Date(curr).toISOString().slice(0, 10));
    curr += 86400000;
  }
  return dates;
}

export function defaultWeightsForStrategy(strategy: ScheduleStrategy): OptimizerWeights {
  switch (strategy) {
    case 'coverage_first':
      return { coverage: 100, fairness: 50, preserveCurrent: 30, peakReinforcement: 70 };
    case 'fairness_first':
      return { coverage: 70, fairness: 100, preserveCurrent: 40, peakReinforcement: 40 };
    case 'preserve_current':
      return { coverage: 60, fairness: 50, preserveCurrent: 100, peakReinforcement: 30 };
    case 'peak_reinforcement':
      return { coverage: 90, fairness: 55, preserveCurrent: 25, peakReinforcement: 100 };
  }
}

function getSlotDayType(dateStr: string): 'weekday' | 'saturday' | 'sunday' {
  const day = new Date(dateStr + 'T12:00:00Z').getUTCDay();
  if (day === 0) return 'sunday';
  if (day === 6) return 'saturday';
  return 'weekday';
}

function computeBreakWindow(shiftStart: string, shiftEnd: string, breakMinutes: number) {
  if (breakMinutes <= 0) return { breakStart: null, breakEnd: null };
  const s = parseTimeToMinutes(shiftStart) ?? 480;
  let e = parseTimeToMinutes(shiftEnd) ?? 960;
  if (e <= s) e += 1440;
  const mid = Math.floor((s + e) / 2) - Math.floor(breakMinutes / 2);
  const alignedStart = Math.round(mid / 15) * 15;
  return {
    breakStart: minutesToTime(alignedStart),
    breakEnd: minutesToTime(alignedStart + breakMinutes),
  };
}

function isMinuteWithinInterval(minute: number, startStr: string | null, endStr: string | null): boolean {
  const s = parseTimeToMinutes(startStr);
  const e = parseTimeToMinutes(endStr);
  if (s === null || e === null) return false;
  if (e <= s) return minute >= s || minute < e;
  return minute >= s && minute < e;
}

export function calculateSectorCoverage(params: {
  dates: string[];
  sectors: Sector[];
  assignments: ScheduleAssignment[];
  granularityMinutes?: 15 | 30 | 60;
}): CoverageSlotMetric[] {
  const results: CoverageSlotMetric[] = [];
  const gran = params.granularityMinutes || 60;

  for (const sector of params.sectors) {
    for (const workDate of params.dates) {
      const utcDay = new Date(workDate + 'T12:00:00Z').getUTCDay();
      const dayLabel = DAY_NAMES_PT[utcDay];
      const dayType = getSlotDayType(workDate);

      const reqs = sector.requirements.filter((r) => r.dayType === dayType);
      const effectiveReqs =
        reqs.length > 0 ? reqs : sector.requirements.filter((r) => r.dayType === 'weekday');

      const slots =
        effectiveReqs.length > 0
          ? effectiveReqs
          : generateDefaultSlots(sector.openTime, sector.closeTime, gran);

      const dayAssignments = params.assignments.filter(
        (a) => a.sectorId === sector.id && a.workDate === workDate && a.assignmentType === 'work'
      );

      for (const sl of slots) {
        const sMin = parseTimeToMinutes(sl.slotStart) ?? 480;
        let eMin = parseTimeToMinutes(sl.slotEnd) ?? 540;
        if (eMin <= sMin) eMin += 1440;

        const sampleMin = Math.floor((sMin + eMin) / 2) % 1440;
        let activeCount = 0;
        let onBreakCount = 0;

        for (const a of dayAssignments) {
          if (isMinuteWithinInterval(sampleMin, a.shiftStart, a.shiftEnd)) {
            if (a.breakStart && a.breakEnd && isMinuteWithinInterval(sampleMin, a.breakStart, a.breakEnd)) {
              onBreakCount++;
            } else {
              activeCount++;
            }
          }
        }

        results.push({
          sectorId: sector.id,
          sectorName: sector.name,
          workDate,
          dayLabel,
          slotStart: sl.slotStart,
          slotEnd: sl.slotEnd,
          scheduledActive: activeCount,
          onBreak: onBreakCount,
          minRequired: sl.minStaff,
          idealRequired: sl.idealStaff,
          deficit: Math.max(0, sl.minStaff - activeCount),
          surplus: Math.max(0, activeCount - sl.idealStaff),
        });
      }
    }
  }
  return results;
}

function generateDefaultSlots(openTime: string, closeTime: string, gran: number) {
  const s = parseTimeToMinutes(openTime) ?? 480;
  let e = parseTimeToMinutes(closeTime) ?? 1320;
  if (e <= s) e += 1440;
  const slots = [];
  for (let m = s; m < e; m += gran) {
    slots.push({
      dayType: 'weekday' as const,
      slotStart: minutesToTime(m),
      slotEnd: minutesToTime(Math.min(m + gran, e)),
      minStaff: 1,
      idealStaff: 1,
    });
  }
  return slots;
}

export function runLocal5x2Optimizer(input: OptimizerInput): OptimizerOutput {
  const weights = { ...defaultWeightsForStrategy(input.strategy), ...input.weights };
  const activeEmployees = input.employees.filter((e) => e.active);
  const dates = [...input.dates].sort();

  if (activeEmployees.length === 0) {
    return buildInfeasibleOutput(input, {
      feasible: false,
      reasons: ['Nenhum funcionário importado para gerar a escala 5x2.'],
      deficitSectors: input.sectors.map((s) => ({
        sectorId: s.id,
        sectorName: s.name,
        uncoveredSlots: Math.max(1, s.requirements.length) * dates.length,
        peakDeficit: Math.max(1, ...s.requirements.map((r) => r.minStaff), 1),
        additionalHeadcountNeeded: Math.max(2, ...s.requirements.map((r) => r.minStaff), 1),
      })),
      conflictingConstraints: ['Quadro de funcionários vazio (0 colaboradores).'],
    });
  }

  const empsBySector = new Map<string, Employee[]>();
  for (const emp of activeEmployees) {
    const list = empsBySector.get(emp.sectorId) || [];
    list.push(emp);
    empsBySector.set(emp.sectorId, list);
  }

  const closedDays = new Set<string>();
  for (const dateStr of dates) {
    const utcDay = new Date(dateStr + 'T12:00:00Z').getUTCDay();
    const dayKey = DAY_KEYS[utcDay];
    const oh = input.operatingHours.find((h) => h.dayType === dayKey);
    if (oh?.isClosed) closedDays.add(dateStr);
  }

  const assignments: ScheduleAssignment[] = [];
  const infeasibilityReasons: string[] = [];
  const deficitSectors: InfeasibilityReport['deficitSectors'] = [];

  for (const sector of input.sectors) {
    const sectorEmps = empsBySector.get(sector.id) || [];
    const maxMinRequired = Math.max(0, ...sector.requirements.map((r) => r.minStaff));

    if (sectorEmps.length === 0 && maxMinRequired > 0) {
      infeasibilityReasons.push(
        `Setor "${sector.name}" exige mínimo de ${maxMinRequired} colaborador(es), mas possui 0 funcionários na planilha.`
      );
      deficitSectors.push({
        sectorId: sector.id,
        sectorName: sector.name,
        uncoveredSlots: sector.requirements.length * dates.length,
        peakDeficit: maxMinRequired,
        additionalHeadcountNeeded: Math.ceil((maxMinRequired * 7) / 5),
      });
      continue;
    }

    const numWeeks = Math.ceil(dates.length / 7);
    const restDayMatrix = new Map<string, Set<string>>();
    for (const emp of sectorEmps) restDayMatrix.set(emp.id, new Set<string>());

    for (let w = 0; w < numWeeks; w++) {
      const weekDates = dates.slice(w * 7, (w + 1) * 7);
      if (weekDates.length === 0) continue;

      const dayDemandScore = weekDates.map((d) => {
        if (closedDays.has(d)) return -999;
        const dt = getSlotDayType(d);
        const reqs = sector.requirements.filter((r) => r.dayType === dt);
        const baseReqs = reqs.length > 0 ? reqs : sector.requirements.filter((r) => r.dayType === 'weekday');
        const totalMin = baseReqs.reduce((acc, r) => acc + r.minStaff, 0);
        const isSun = new Date(d + 'T12:00:00Z').getUTCDay() === 0;
        return totalMin + (isSun && weights.peakReinforcement > 70 ? 4 : 0);
      });

      const dailyRestLoad = new Array(weekDates.length).fill(0);
      const orderedEmps = [...sectorEmps].sort((a, b) => a.id.localeCompare(b.id));

      for (let eIdx = 0; eIdx < orderedEmps.length; eIdx++) {
        const emp = orderedEmps[eIdx];
        const empRestSet = restDayMatrix.get(emp.id)!;
        let bestPair: [number, number] = [0, 3];
        let bestScore = Infinity;

        for (let i = 0; i < weekDates.length; i++) {
          for (let j = i + 1; j < weekDates.length; j++) {
            const d1 = weekDates[i];
            const d2 = weekDates[j];
            const day1 = new Date(d1 + 'T12:00:00Z').getUTCDay();
            const day2 = new Date(d2 + 'T12:00:00Z').getUTCDay();

            let score = (dayDemandScore[i] + dayDemandScore[j]) * (weights.coverage / 50);
            score += (dailyRestLoad[i] + dailyRestLoad[j]) * 120;

            // Consecutive rest preference
            if (input.preferConsecutiveRest && j !== i + 1) {
              score += 45;
            }

            // Sunday rotation (1 in 3 or alternate)
            const mod = input.sundayRule === 'alternate' ? 2 : 3;
            const sundayTargetSlot = (eIdx + w) % mod === 0;
            const includesSunday = day1 === 0 || day2 === 0;
            if (input.sundayRule !== 'none' && sundayTargetSlot && !includesSunday) {
              score += 500;
            }

            const p1 = emp.preferredRestDays.includes((day1 + 6) % 7);
            const p2 = emp.preferredRestDays.includes((day2 + 6) % 7);
            if (p1) score -= weights.fairness * 0.4;
            if (p2) score -= weights.fairness * 0.4;

            const prevWeekLast = w > 0 ? dates[w * 7 - 1] : null;
            if (prevWeekLast && !empRestSet.has(prevWeekLast) && i > 4) score += 200;

            if (score < bestScore) {
              bestScore = score;
              bestPair = [i, j];
            }
          }
        }

        if (weekDates.length >= 2) {
          empRestSet.add(weekDates[bestPair[0]]);
          empRestSet.add(weekDates[bestPair[1]]);
          dailyRestLoad[bestPair[0]]++;
          dailyRestLoad[bestPair[1]]++;
        }
      }
    }

    for (const workDate of dates) {
      const isClosed = closedDays.has(workDate);
      const workingEmps = sectorEmps.filter((e) => !isClosed && !restDayMatrix.get(e.id)!.has(workDate));

      for (const emp of sectorEmps) {
        const isRest = isClosed || restDayMatrix.get(emp.id)!.has(workDate);
        if (isRest) {
          assignments.push({
            id: crypto.randomUUID(),
            scenarioId: input.scenarioId,
            employeeId: emp.id,
            employeeName: emp.fullName,
            registrationCode: emp.registrationCode,
            sectorId: sector.id,
            sectorName: sector.name,
            workDate,
            assignmentType: isClosed ? 'holiday_off' : 'rest',
            shiftStart: null,
            shiftEnd: null,
            breakStart: null,
            breakEnd: null,
            breakMinutes: 0,
            workedMinutes: 0,
            isManualOverride: false,
          });
          continue;
        }

        const shiftStart = emp.habitualStart;
        let shiftEnd = emp.habitualEnd;
        const rawWorked = computeWorkedMinutes(shiftStart, shiftEnd, emp.breakMinutes);
        if (rawWorked > 480 && !emp.hasCompensationAgreement) {
          const sMin = parseTimeToMinutes(shiftStart) ?? 480;
          shiftEnd = minutesToTime(sMin + 480 + emp.breakMinutes);
        }

        const baseBreak = computeBreakWindow(shiftStart, shiftEnd, emp.breakMinutes);
        let breakStart = baseBreak.breakStart;
        let breakEnd = baseBreak.breakEnd;
        if (breakStart && breakEnd && workingEmps.length > 1) {
          const pos = workingEmps.findIndex((we) => we.id === emp.id);
          const staggerOffset = ((pos % 3) - 1) * 30;
          const bsMin = (parseTimeToMinutes(breakStart) ?? 720) + staggerOffset;
          breakStart = minutesToTime(bsMin);
          breakEnd = minutesToTime(bsMin + emp.breakMinutes);
        }

        assignments.push({
          id: crypto.randomUUID(),
          scenarioId: input.scenarioId,
          employeeId: emp.id,
          employeeName: emp.fullName,
          registrationCode: emp.registrationCode,
          sectorId: sector.id,
          sectorName: sector.name,
          workDate,
          assignmentType: 'work',
          shiftStart,
          shiftEnd,
          breakStart,
          breakEnd,
          breakMinutes: emp.breakMinutes,
          workedMinutes: computeWorkedMinutes(shiftStart, shiftEnd, emp.breakMinutes),
          isManualOverride: false,
        });
      }
    }
  }

  const finalized = finalizeLocalSolution(input, assignments);

  const coverageBySector = new Map<string, CoverageSlotMetric[]>();
  for (const c of finalized.coverage) {
    const arr = coverageBySector.get(c.sectorId) || [];
    arr.push(c);
    coverageBySector.set(c.sectorId, arr);
  }

  for (const [sectorId, slots] of coverageBySector.entries()) {
    const deficitSlots = slots.filter((s) => s.deficit > 0);
    if (deficitSlots.length > 0) {
      const peakDeficit = Math.max(...deficitSlots.map((s) => s.deficit));
      const secName = slots[0].sectorName;
      if (!deficitSectors.some((d) => d.sectorId === sectorId)) {
        deficitSectors.push({
          sectorId,
          sectorName: secName,
          uncoveredSlots: deficitSlots.length,
          peakDeficit,
          additionalHeadcountNeeded: Math.ceil((peakDeficit * 7) / 5),
        });
      }
    }
  }

  if (infeasibilityReasons.length > 0) {
    return buildInfeasibleOutput(input, {
      feasible: false,
      reasons: infeasibilityReasons,
      deficitSectors,
      conflictingConstraints: [
        'Capacidade máxima de 5 dias de trabalho por colaborador (regime 5x2)',
        'Mínimo operacional por faixa horária exige mais colaboradores no setor',
      ],
    });
  }

  if (deficitSectors.length > 0) {
    finalized.infeasibilityReport = {
      feasible: true,
      reasons: deficitSectors.map(
        (d) =>
          `Setor "${d.sectorName}" tem déficit em ${d.uncoveredSlots} faixa(s) horária(s) (pico de -${d.peakDeficit}). Sugestão: +${d.additionalHeadcountNeeded} colaborador(es).`
      ),
      deficitSectors,
      conflictingConstraints: ['Cobertura mínima vs quadro disponível em 5x2'],
    };
  }

  return finalized;
}

function buildInfeasibleOutput(input: OptimizerInput, report: InfeasibilityReport): OptimizerOutput {
  return {
    status: 'infeasible',
    engineUsed: 'browser-ts-deterministic-5x2',
    assignments: [],
    coverage: [],
    validations: report.reasons.map((msg) => ({
      severity: 'mandatory_violation',
      ruleCode: 'INFEASIBLE-STAFFING',
      message: msg,
      resolved: false,
    })),
    metrics: {
      totalPlannedHours: 0,
      totalOvertimeHours: 0,
      averageCoveragePct: 0,
      totalDeficitSlots: report.deficitSectors.reduce((acc, d) => acc + d.uncoveredSlots, 0),
      totalSurplusSlots: 0,
      sundayFairnessScore: 0,
      restBalanceScore: 0,
      shiftChangesCount: 0,
      mandatoryViolationsCount: report.reasons.length,
      warningsCount: 0,
      pendingLegalCount: 0,
    },
    infeasibilityReport: report,
  };
}

export function finalizeLocalSolution(
  input: OptimizerInput,
  assignments: ScheduleAssignment[]
): OptimizerOutput {
  const coverage = calculateSectorCoverage({
    dates: input.dates,
    sectors: input.sectors,
    assignments,
    granularityMinutes: 60,
  });

  const validations = validateScheduleCompliance({
    assignments,
    employees: input.employees,
    rules: input.laborRules,
    dates: input.dates,
    sundayRule: input.sundayRule,
  });

  const totalPlannedMinutes = assignments.reduce((acc, a) => acc + a.workedMinutes, 0);
  const totalDeficitSlots = coverage.filter((c) => c.deficit > 0).length;
  const totalSurplusSlots = coverage.filter((c) => c.surplus > 0).length;
  const totalReqSum = coverage.reduce((acc, c) => acc + c.minRequired, 0);
  const coveredSum = coverage.reduce((acc, c) => acc + Math.min(c.scheduledActive, c.minRequired), 0);
  const averageCoveragePct = totalReqSum > 0 ? Math.round((coveredSum / totalReqSum) * 100) : 100;

  const sundayCounts = input.employees.map((e) =>
    assignments.filter(
      (a) =>
        a.employeeId === e.id &&
        a.assignmentType === 'work' &&
        new Date(a.workDate + 'T12:00:00Z').getUTCDay() === 0
    ).length
  );
  const maxSun = sundayCounts.length ? Math.max(...sundayCounts) : 0;
  const minSun = sundayCounts.length ? Math.min(...sundayCounts) : 0;
  const sundayFairnessScore = Math.max(0, 100 - (maxSun - minSun) * 20);

  const shiftChangesCount = assignments.filter((a) => {
    if (a.assignmentType !== 'work') return false;
    const emp = input.employees.find((e) => e.id === a.employeeId);
    return emp && (a.shiftStart !== emp.habitualStart || a.shiftEnd !== emp.habitualEnd);
  }).length;

  return {
    status: 'completed',
    engineUsed: 'browser-ts-deterministic-5x2',
    assignments,
    coverage,
    validations,
    metrics: {
      totalPlannedHours: Math.round((totalPlannedMinutes / 60) * 10) / 10,
      totalOvertimeHours: 0,
      averageCoveragePct,
      totalDeficitSlots,
      totalSurplusSlots,
      sundayFairnessScore,
      restBalanceScore: 95,
      shiftChangesCount,
      mandatoryViolationsCount: validations.filter((v) => v.severity === 'mandatory_violation').length,
      warningsCount: validations.filter((v) => v.severity === 'warning').length,
      pendingLegalCount: validations.filter((v) => v.severity === 'pending_legal_validation').length,
    },
    infeasibilityReport: null,
  };
}
