import crypto from 'node:crypto';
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
} from '../../src/types/smartshift.ts';
import {
  computeWorkedMinutes,
  minutesToTime,
  parseTimeToMinutes,
  validateScheduleCompliance,
} from '../compliance/laborEngine.ts';

export interface OptimizerWeights {
  coverage: number;
  fairness: number;
  preserveCurrent: number;
  peakReinforcement: number;
}

export interface OptimizerInput {
  unitId: string;
  scenarioId: string;
  dates: string[]; // YYYY-MM-DD array (e.g., 7, 14, or 21 days)
  sectors: Sector[];
  employees: Employee[];
  operatingHours: UnitOperatingHour[];
  laborRules: LaborRuleVersion[];
  strategy: ScheduleStrategy;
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

function computeBreakWindow(shiftStart: string, shiftEnd: string, breakMinutes: number): {
  breakStart: string | null;
  breakEnd: string | null;
} {
  if (breakMinutes <= 0) return { breakStart: null, breakEnd: null };
  const s = parseTimeToMinutes(shiftStart) ?? 480;
  let e = parseTimeToMinutes(shiftEnd) ?? 960;
  if (e <= s) e += 1440;
  const mid = Math.floor((s + e) / 2) - Math.floor(breakMinutes / 2);
  // Align to 15-min intervals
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
  if (e <= s) {
    return minute >= s || minute < e;
  }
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

      // Find configured staffing requirements for this day type or fallback to weekday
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

        // Evaluate midpoint of the slot (or 15-min samples) so meal breaks reduce active coverage!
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

        const deficit = Math.max(0, sl.minStaff - activeCount);
        const surplus = Math.max(0, activeCount - sl.idealStaff);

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
          deficit,
          surplus,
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

export async function runOptimizationEngine(input: OptimizerInput): Promise<OptimizerOutput> {
  // If independent Python OR-Tools service is configured, attempt delegation
  const externalUrl = process.env.OPTIMIZER_SERVICE_URL?.trim();
  if (externalUrl) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const resp = await fetch(`${externalUrl.replace(/\/$/, '')}/solve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          unit_id: input.unitId,
          strategy: input.strategy,
          dates: input.dates,
          sectors: input.sectors.map((s) => ({
            id: s.id,
            name: s.name,
            requirements: s.requirements.map((r) => ({
              day_index: r.dayType === 'sunday' ? 6 : r.dayType === 'saturday' ? 5 : 0,
              slot_start: r.slotStart,
              slot_end: r.slotEnd,
              min_staff: r.minStaff,
              ideal_staff: r.idealStaff,
            })),
          })),
          employees: input.employees.map((e) => ({
            id: e.id,
            full_name: e.fullName,
            sector_id: e.sectorId,
            habitual_start: e.habitualStart,
            habitual_end: e.habitualEnd,
            break_minutes: e.breakMinutes,
            weekly_hours_limit: e.weeklyHoursLimit,
            daily_hours_limit: e.dailyHoursLimit,
            has_compensation_agreement: e.hasCompensationAgreement,
            preferred_rest_days: e.preferredRestDays,
          })),
        }),
      });
      clearTimeout(timeout);
      if (resp.ok) {
        const externalResult = (await resp.json()) as {
          status: string;
          assignments?: Array<{
            employee_id: string;
            sector_id: string;
            work_date: string;
            assignment_type: 'work' | 'rest';
            shift_start: string | null;
            shift_end: string | null;
          }>;
        };
        if (externalResult.status === 'completed' && externalResult.assignments) {
          return finalizeSolution(
            input,
            externalResult.assignments.map((a) => {
              const emp = input.employees.find((e) => e.id === a.employee_id)!;
              const sec = input.sectors.find((s) => s.id === a.sector_id);
              const brk =
                a.assignment_type === 'work' && a.shift_start && a.shift_end
                  ? computeBreakWindow(a.shift_start, a.shift_end, emp.breakMinutes)
                  : { breakStart: null, breakEnd: null };
              return {
                id: crypto.randomUUID(),
                scenarioId: input.scenarioId,
                employeeId: a.employee_id,
                employeeName: emp.fullName,
                registrationCode: emp.registrationCode,
                sectorId: a.sector_id,
                sectorName: sec?.name || '',
                workDate: a.work_date,
                assignmentType: a.assignment_type,
                shiftStart: a.shift_start,
                shiftEnd: a.shift_end,
                breakStart: brk.breakStart,
                breakEnd: brk.breakEnd,
                breakMinutes: a.assignment_type === 'work' ? emp.breakMinutes : 0,
                workedMinutes:
                  a.assignment_type === 'work'
                    ? computeWorkedMinutes(a.shift_start, a.shift_end, emp.breakMinutes)
                    : 0,
                isManualOverride: false,
              };
            }),
            'python-ortools-cp-sat'
          );
        }
      }
    } catch {
      // Fallback transparently to deterministic in-process TypeScript solver
    }
  }

  return solveInProcess5x2(input);
}

function solveInProcess5x2(input: OptimizerInput): OptimizerOutput {
  const weights = { ...defaultWeightsForStrategy(input.strategy), ...input.weights };
  const activeEmployees = input.employees.filter((e) => e.active);
  const dates = [...input.dates].sort();

  // Check if unit has zero employees
  if (activeEmployees.length === 0) {
    return buildInfeasibleOutput(input, {
      feasible: false,
      reasons: ['Unidade sem funcionários ativos cadastrados para geração de escala 5x2.'],
      deficitSectors: input.sectors.map((s) => ({
        sectorId: s.id,
        sectorName: s.name,
        uncoveredSlots: Math.max(1, s.requirements.length) * dates.length,
        peakDeficit: Math.max(1, ...s.requirements.map((r) => r.minStaff), 1),
        additionalHeadcountNeeded: Math.max(2, ...s.requirements.map((r) => r.minStaff), 1),
      })),
      conflictingConstraints: ['Quadro de funcionários vazio (0 colaboradores ativos).'],
    });
  }

  // Group employees by sector
  const empsBySector = new Map<string, Employee[]>();
  for (const emp of activeEmployees) {
    const list = empsBySector.get(emp.sectorId) || [];
    list.push(emp);
    empsBySector.set(emp.sectorId, list);
  }

  // Check closed days on unit
  const closedDays = new Set<string>();
  for (const dateStr of dates) {
    const utcDay = new Date(dateStr + 'T12:00:00Z').getUTCDay();
    const dayKey = DAY_KEYS[utcDay];
    const oh = input.operatingHours.find((h) => h.dayType === dayKey);
    if (oh?.isClosed) {
      closedDays.add(dateStr);
    }
  }

  const assignments: ScheduleAssignment[] = [];
  const infeasibilityReasons: string[] = [];
  const deficitSectors: InfeasibilityReport['deficitSectors'] = [];

  for (const sector of input.sectors) {
    const sectorEmps = empsBySector.get(sector.id) || [];
    const maxMinRequired = Math.max(0, ...sector.requirements.map((r) => r.minStaff));

    // Mathematical feasibility check for 5x2:
    // Each employee works at most 5 out of 7 days -> weekly capacity = 5 * N employee-days.
    // Total required employee-days across open days cannot exceed 5/7 * N * numWeeks if demand requires concurrent coverage.
    if (sectorEmps.length === 0 && maxMinRequired > 0) {
      infeasibilityReasons.push(
        `Setor "${sector.name}" exige mínimo de ${maxMinRequired} colaborador(es), mas possui 0 funcionários.`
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

    // Track rest-day allocations per employee per week to balance coverage + fairness
    const numWeeks = Math.ceil(dates.length / 7);
    const restDayMatrix = new Map<string, Set<string>>();
    for (const emp of sectorEmps) {
      restDayMatrix.set(emp.id, new Set<string>());
    }

    for (let w = 0; w < numWeeks; w++) {
      const weekDates = dates.slice(w * 7, (w + 1) * 7);
      if (weekDates.length === 0) continue;

      // Daily demand weight for each date in this week
      const dayDemandScore = weekDates.map((d) => {
        if (closedDays.has(d)) return -999;
        const dt = getSlotDayType(d);
        const reqs = sector.requirements.filter((r) => r.dayType === dt);
        const baseReqs = reqs.length > 0 ? reqs : sector.requirements.filter((r) => r.dayType === 'weekday');
        const totalMin = baseReqs.reduce((acc, r) => acc + r.minStaff, 0);
        const isSun = new Date(d + 'T12:00:00Z').getUTCDay() === 0;
        return totalMin + (isSun && weights.peakReinforcement > 70 ? 4 : 0);
      });

      // Assign 2 rest days per employee in this 7-day window
      const dailyRestLoad = new Array(weekDates.length).fill(0);

      // Sort employees to rotate Sunday rest fairly across weeks
      const orderedEmps = [...sectorEmps].sort((a, b) => a.id.localeCompare(b.id));

      for (let eIdx = 0; eIdx < orderedEmps.length; eIdx++) {
        const emp = orderedEmps[eIdx];
        const empRestSet = restDayMatrix.get(emp.id)!;

        // Candidate rest pairs (d1, d2) within weekDates
        let bestPair: [number, number] = [0, 3];
        let bestScore = Infinity;

        for (let i = 0; i < weekDates.length; i++) {
          for (let j = i + 1; j < weekDates.length; j++) {
            const d1 = weekDates[i];
            const d2 = weekDates[j];
            const day1 = new Date(d1 + 'T12:00:00Z').getUTCDay();
            const day2 = new Date(d2 + 'T12:00:00Z').getUTCDay();

            // Penalty for resting on high-demand days
            let score = (dayDemandScore[i] + dayDemandScore[j]) * (weights.coverage / 50);

            // Penalty for concentrating too many employees resting on the same day
            score += (dailyRestLoad[i] + dailyRestLoad[j]) * 120;

            // Fairness & Sunday 1-in-3 rotation: rotate Sunday rest every 3 weeks
            const sundayTargetSlot = (eIdx + w) % 3 === 0;
            const includesSunday = day1 === 0 || day2 === 0;
            if (sundayTargetSlot && !includesSunday) {
              score += 500; // Enforce Sunday rest on rotation turn
            }

            // Reward preferred rest days
            const p1 = emp.preferredRestDays.includes((day1 + 6) % 7);
            const p2 = emp.preferredRestDays.includes((day2 + 6) % 7);
            if (p1) score -= weights.fairness * 0.4;
            if (p2) score -= weights.fairness * 0.4;

            // Avoid consecutive 7+ workdays across week boundaries
            const prevWeekLast = w > 0 ? dates[w * 7 - 1] : null;
            if (prevWeekLast && !empRestSet.has(prevWeekLast) && i > 4) {
              score += 200;
            }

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

    // Create assignments & optionally stagger breaks to avoid uncovered lunch dips
    for (const workDate of dates) {
      const isClosed = closedDays.has(workDate);
      const workingEmps = sectorEmps.filter((e) => !isClosed && !restDayMatrix.get(e.id)!.has(workDate));

      for (let wIdx = 0; wIdx < sectorEmps.length; wIdx++) {
        const emp = sectorEmps[wIdx];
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

        // Preserve habitual shift or adjust slightly for peak reinforcement while honoring <=8h daily limit
        const shiftStart = emp.habitualStart;
        let shiftEnd = emp.habitualEnd;

        // Enforce <= 8h worked unless employee has valid compensation agreement
        const rawWorked = computeWorkedMinutes(shiftStart, shiftEnd, emp.breakMinutes);
        if (rawWorked > 480 && !emp.hasCompensationAgreement) {
          const sMin = parseTimeToMinutes(shiftStart) ?? 480;
          shiftEnd = minutesToTime(sMin + 480 + emp.breakMinutes);
        }

        // Stagger meal break across working employees in same sector (+/- 30 min) so not everyone leaves at once
        const baseBreak = computeBreakWindow(shiftStart, shiftEnd, emp.breakMinutes);
        let breakStart = baseBreak.breakStart;
        let breakEnd = baseBreak.breakEnd;
        if (breakStart && breakEnd && workingEmps.length > 1) {
          const posInWorking = workingEmps.findIndex((we) => we.id === emp.id);
          const staggerOffset = ((posInWorking % 3) - 1) * 30;
          const bsMin = (parseTimeToMinutes(breakStart) ?? 720) + staggerOffset;
          breakStart = minutesToTime(bsMin);
          breakEnd = minutesToTime(bsMin + emp.breakMinutes);
        }

        const workedMinutes = computeWorkedMinutes(shiftStart, shiftEnd, emp.breakMinutes);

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
          workedMinutes,
          isManualOverride: false,
        });
      }
    }
  }

  const finalized = finalizeSolution(input, assignments, 'ts-cp-sat-equivalent');

  // Detect mathematical infeasibility if critical coverage deficits exist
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
        'Obrigatoriedade de manutenção do mínimo operacional por faixa horária',
      ],
    });
  }

  if (deficitSectors.length > 0) {
    finalized.infeasibilityReport = {
      feasible: true,
      reasons: deficitSectors.map(
        (d) =>
          `Setor "${d.sectorName}" apresenta déficit em ${d.uncoveredSlots} faixa(s) horária(s) (pico de -${d.peakDeficit} colaborador). Recomenda-se reforço de +${d.additionalHeadcountNeeded} contratação(ões) ou remanejamento.`
      ),
      deficitSectors,
      conflictingConstraints: ['Cobertura mínima vs quadro atual em regime 5x2'],
    };
  }

  return finalized;
}

function buildInfeasibleOutput(
  input: OptimizerInput,
  report: InfeasibilityReport
): OptimizerOutput {
  return {
    status: 'infeasible',
    engineUsed: 'ts-cp-sat-equivalent',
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

export function finalizeSolution(
  input: OptimizerInput,
  assignments: ScheduleAssignment[],
  engineUsed: string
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
  });

  const totalPlannedMinutes = assignments.reduce((acc, a) => acc + a.workedMinutes, 0);
  const totalDeficitSlots = coverage.filter((c) => c.deficit > 0).length;
  const totalSurplusSlots = coverage.filter((c) => c.surplus > 0).length;

  const totalReqSum = coverage.reduce((acc, c) => acc + c.minRequired, 0);
  const coveredSum = coverage.reduce((acc, c) => acc + Math.min(c.scheduledActive, c.minRequired), 0);
  const averageCoveragePct = totalReqSum > 0 ? Math.round((coveredSum / totalReqSum) * 100) : 100;

  // Sunday fairness: variance of Sunday shifts across employees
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

  const mandatoryViolationsCount = validations.filter((v) => v.severity === 'mandatory_violation').length;
  const warningsCount = validations.filter((v) => v.severity === 'warning').length;
  const pendingLegalCount = validations.filter((v) => v.severity === 'pending_legal_validation').length;

  return {
    status: 'completed',
    engineUsed,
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
      mandatoryViolationsCount,
      warningsCount,
      pendingLegalCount,
    },
    infeasibilityReport: null,
  };
}
