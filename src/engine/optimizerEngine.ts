import type {
  CoverageSlotMetric,
  Employee,
  ExplainabilityReport,
  GenerationStatus,
  InfeasibilityReport,
  LaborRuleVersion,
  ScenarioMetrics,
  ScheduleAssignment,
  ScheduleStrategy,
  ScheduleValidation,
  Sector,
  UnitOperatingHour,
  UnitSpecialDate,
} from '../types/smartshift';
import { getShiftRestrictionViolation } from './shiftRestrictions';
import {
  computeWorkedMinutes,
  describeNormativeTransitionsInPeriod,
  getActiveTransitionPhase,
  getOperatingWindowForDate,
  getWeekTransitionPhase,
  isRestAssignmentType,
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
  specialDates?: UnitSpecialDate[];
  laborRules: LaborRuleVersion[];
  strategy: ScheduleStrategy;
  sundayRule?: '1_in_3' | 'alternate' | 'none';
  /** @deprecated Folgas não consecutivas são obrigatórias; este campo é ignorado. */
  preferConsecutiveRest?: boolean;
  requireMandatoryCoverage?: boolean;
  previousPeriodLastRestByEmployee?: Record<string, boolean>;
  journeyConsistencyError?: string;
  weights?: Partial<OptimizerWeights>;
}

export interface OptimizerOutput {
  status: 'completed' | 'infeasible';
  generationStatus: GenerationStatus;
  engineUsed: string;
  assignments: ScheduleAssignment[];
  coverage: CoverageSlotMetric[];
  validations: ScheduleValidation[];
  metrics: ScenarioMetrics;
  infeasibilityReport: InfeasibilityReport | null;
  explainability: ExplainabilityReport;
}

const DAY_NAMES_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export function enumerateDates(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  let curr = Date.parse(startDate + 'T12:00:00Z');
  const end = Date.parse(endDate + 'T12:00:00Z');
  if (Number.isNaN(curr) || Number.isNaN(end) || curr > end) return [];
  while (curr <= end && dates.length < 35) {
    dates.push(new Date(curr).toISOString().slice(0, 10));
    curr += 86400000;
  }
  return dates;
}

export function defaultWeightsForStrategy(strategy: ScheduleStrategy): OptimizerWeights {
  switch (strategy) {
    case 'coverage_first':
      return { coverage: 100, fairness: 55, preserveCurrent: 25, peakReinforcement: 75 };
    case 'fairness_first':
      return { coverage: 75, fairness: 100, preserveCurrent: 35, peakReinforcement: 40 };
    case 'preserve_current':
      return { coverage: 65, fairness: 50, preserveCurrent: 100, peakReinforcement: 30 };
    case 'peak_reinforcement':
      return { coverage: 95, fairness: 55, preserveCurrent: 20, peakReinforcement: 100 };
  }
}

function getSlotDayType(dateStr: string): 'weekday' | 'saturday' | 'sunday' {
  const day = new Date(dateStr + 'T12:00:00Z').getUTCDay();
  if (day === 0) return 'sunday';
  if (day === 6) return 'saturday';
  return 'weekday';
}

function isMinuteWithinInterval(minute: number, startStr: string | null, endStr: string | null): boolean {
  const s = parseTimeToMinutes(startStr);
  const e = parseTimeToMinutes(endStr);
  if (s === null || e === null) return false;
  const endExp = e <= s ? e + 1440 : e;
  return minute >= s && minute < endExp;
}

function getSlotSamplePoints(slotStart: string, slotEnd: string): number[] {
  const sMin = parseTimeToMinutes(slotStart) ?? 480;
  let eMin = parseTimeToMinutes(slotEnd) ?? 540;
  if (eMin <= sMin) eMin += 1440;
  const pts: number[] = [];
  if (eMin - sMin <= 30) {
    pts.push(Math.floor((sMin + eMin) / 2));
  } else {
    for (let m = sMin + 15; m < eMin; m += 30) {
      pts.push(m);
    }
  }
  return pts;
}

export function calculateSectorCoverage(params: {
  dates: string[];
  sectors: Sector[];
  assignments: ScheduleAssignment[];
  operatingHours?: UnitOperatingHour[];
  specialDates?: UnitSpecialDate[];
  granularityMinutes?: 15 | 30 | 60;
}): CoverageSlotMetric[] {
  const results: CoverageSlotMetric[] = [];

  for (const sector of params.sectors) {
    const hasConfiguredAny = sector.requirements.some((requirement) => requirement.minStaff > 0 || requirement.idealStaff > 0);

    for (const workDate of params.dates) {
      const utcDay = new Date(workDate + 'T12:00:00Z').getUTCDay();
      const dayLabel = DAY_NAMES_PT[utcDay];
      const dayType = getSlotDayType(workDate);

      const dayAssignments = params.assignments.filter(
        (a) => a.sectorId === sector.id && a.workDate === workDate && a.assignmentType === 'work'
      );

      // Handle closed unit / closed holiday explicitly — never generate fake demand or fake deficits
      if (params.operatingHours && params.operatingHours.length > 0) {
        const win = getOperatingWindowForDate(workDate, params.operatingHours, params.specialDates);
        if (win.isClosed) {
          results.push({
            sectorId: sector.id,
            sectorName: sector.name,
            workDate,
            dayLabel,
            slotStart: win.openTime || '00:00',
            slotEnd: win.closeTime || '00:00',
            scheduledActive: 0,
            onBreak: 0,
            minRequired: 0,
            idealRequired: 0,
            deficit: 0,
            surplus: 0,
            hasConfiguredRequirements: hasConfiguredAny,
            isClosedDay: true,
            status: 'Fechada',
          });
          continue;
        }
      }

      // If no demand is configured for the sector, do NOT invent default minStaff=1
      if (!hasConfiguredAny) {
        results.push({
          sectorId: sector.id,
          sectorName: sector.name,
          workDate,
          dayLabel,
          slotStart: sector.openTime || '07:30',
          slotEnd: sector.closeTime || '22:00',
          scheduledActive: dayAssignments.length,
          onBreak: 0,
          minRequired: 0,
          idealRequired: 0,
          deficit: 0,
          surplus: 0,
          hasConfiguredRequirements: false,
          isClosedDay: false,
          status: 'Não configurado',
        });
        continue;
      }

      const reqs = sector.requirements.filter((r) => r.dayType === dayType);
      const effectiveReqs =
        reqs.length > 0 ? reqs : sector.requirements.filter((r) => r.dayType === 'weekday');

      if (effectiveReqs.length === 0) {
        results.push({
          sectorId: sector.id,
          sectorName: sector.name,
          workDate,
          dayLabel,
          slotStart: sector.openTime || '07:30',
          slotEnd: sector.closeTime || '22:00',
          scheduledActive: dayAssignments.length,
          onBreak: 0,
          minRequired: 0,
          idealRequired: 0,
          deficit: 0,
          surplus: 0,
          hasConfiguredRequirements: false,
          isClosedDay: false,
          status: 'Não configurado',
        });
        continue;
      }

      for (const sl of effectiveReqs) {
        const samplePoints = getSlotSamplePoints(sl.slotStart, sl.slotEnd);

        let worstActive = Infinity;
        let maxOnBreak = 0;

        for (const pt of samplePoints) {
          let activeAtPt = 0;
          let breakAtPt = 0;
          for (const a of dayAssignments) {
            if (isMinuteWithinInterval(pt, a.shiftStart, a.shiftEnd)) {
              if (a.breakStart && a.breakEnd && isMinuteWithinInterval(pt, a.breakStart, a.breakEnd)) {
                breakAtPt++;
              } else {
                activeAtPt++;
              }
            }
          }
          if (activeAtPt < worstActive) worstActive = activeAtPt;
          if (breakAtPt > maxOnBreak) maxOnBreak = breakAtPt;
        }

        const scheduledActive = worstActive === Infinity ? 0 : worstActive;
        const deficit = Math.max(0, sl.minStaff - scheduledActive);
        const surplus = Math.max(0, scheduledActive - sl.idealStaff);

        results.push({
          sectorId: sector.id,
          sectorName: sector.name,
          workDate,
          dayLabel,
          slotStart: sl.slotStart,
          slotEnd: sl.slotEnd,
          scheduledActive,
          onBreak: maxOnBreak,
          minRequired: sl.minStaff,
          idealRequired: sl.idealStaff,
          deficit,
          surplus,
          hasConfiguredRequirements: true,
          isClosedDay: false,
          status: deficit > 0 ? 'Déficit' : 'Atendido',
        });
      }
    }
  }
  return results;
}

interface ShiftCandidate {
  shiftStart: string;
  shiftEnd: string;
  breakStart: string | null;
  breakEnd: string | null;
  breakMinutes: number;
  workedMinutes: number;
  isHabitual: boolean;
}

function buildShiftCandidates(
  emp: Employee,
  workDate: string,
  operatingHours: UnitOperatingHour[],
  specialDates: UnitSpecialDate[] | undefined,
  maxDailyAllowed: number,
  minBreakOver6h: number,
  allowShiftFlexibility: boolean
): ShiftCandidate[] {
  const win = getOperatingWindowForDate(workDate, operatingHours, specialDates);
  if (win.isClosed) return [];

  const storeOpen = win.openTime ? (parseTimeToMinutes(win.openTime) ?? 420) : 0;
  let storeClose = win.closeTime ? (parseTimeToMinutes(win.closeTime) ?? 1380) : 1440;
  if (win.openTime && win.closeTime && storeClose <= storeOpen) storeClose += 1440;

  const targetWork = Math.min(
    computeWorkedMinutes(emp.habitualStart, emp.habitualEnd, emp.breakMinutes) || 480,
    maxDailyAllowed
  );
  const effectiveWork = maxDailyAllowed <= 0 ? 0 : Math.max(240, targetWork);
  if (effectiveWork <= 0) return [];
  const brk =
    effectiveWork > 360
      ? Math.max(emp.breakMinutes, minBreakOver6h)
      : effectiveWork <= 240
        ? 0
        : Math.min(emp.breakMinutes, 15) || 15;
  const totalSpan = effectiveWork + brk;

  const habStartMin = parseTimeToMinutes(emp.habitualStart) ?? 480;
  const startSet = new Set<number>([habStartMin]);

  if (allowShiftFlexibility && win.openTime && win.closeTime) {
    // Generate valid start offsets within store operating window (every 60min, plus 30min open offset)
    for (let s = storeOpen; s + totalSpan <= storeClose; s += 60) {
      startSet.add(s % 1440);
    }
    if (storeOpen + totalSpan <= storeClose) {
      startSet.add(storeOpen % 1440);
    }
    // Also align closing shift exactly to storeClose
    if (storeClose - totalSpan >= storeOpen) {
      startSet.add((storeClose - totalSpan) % 1440);
    }
  } else if (allowShiftFlexibility) {
    for (const offset of [-120, -60, 60, 120, 180]) {
      const s = habStartMin + offset;
      if (s >= 360 && s + totalSpan <= 1440) startSet.add(s);
    }
  }

  const candidates: ShiftCandidate[] = [];
  const seenCandKeys = new Set<string>();
  for (const rawSMin of startSet) {
    let sMin = rawSMin;
    const isHab = rawSMin === habStartMin;
    if (win.openTime && win.closeTime) {
      const tol = isHab ? 30 : 0;
      let cmpE = sMin + totalSpan;
      if (cmpE < storeOpen) cmpE += 1440;
      if (sMin < storeOpen - tol || cmpE > storeClose + tol) {
        if (!isHab) continue;
        const clampedStart = Math.max(storeOpen, Math.min(sMin, storeClose - totalSpan));
        if (clampedStart < storeOpen || clampedStart + totalSpan > storeClose) continue;
        sMin = clampedStart;
      }
    }

    const eMin = sMin + totalSpan;

    // Individual restrictions are hard constraints shared with the final validator.
    const endNorm = eMin % 1440;
    if (getShiftRestrictionViolation(emp.shiftRestriction, emp.maxEndTime, minutesToTime(sMin), minutesToTime(endNorm))) {
      continue;
    }

    const shiftStart = minutesToTime(sMin);
    const shiftEnd = minutesToTime(endNorm);

    if (brk <= 0) {
      const key = `${shiftStart}-${shiftEnd}-none`;
      if (!seenCandKeys.has(key)) {
        seenCandKeys.add(key);
        candidates.push({
          shiftStart,
          shiftEnd,
          breakStart: null,
          breakEnd: null,
          breakMinutes: 0,
          workedMinutes: effectiveWork,
          isHabitual: isHab,
        });
      }
    } else {
      const mid = sMin + Math.floor(totalSpan / 2) - Math.floor(brk / 2);
      for (const bOffset of [-60, -30, 0, 30, 60]) {
        const bStart = Math.round((mid + bOffset) / 15) * 15;
        if (bStart >= sMin + 120 && bStart + brk <= eMin - 120) {
          const bs = minutesToTime(bStart);
          const be = minutesToTime(bStart + brk);
          const key = `${shiftStart}-${shiftEnd}-${bs}-${be}`;
          if (!seenCandKeys.has(key)) {
            seenCandKeys.add(key);
            candidates.push({
              shiftStart,
              shiftEnd,
              breakStart: bs,
              breakEnd: be,
              breakMinutes: brk,
              workedMinutes: effectiveWork,
              isHabitual: isHab && bOffset === 0,
            });
          }
        }
      }
    }
  }

  return candidates;
}

function isEmployeeBlockedOnDate(
  emp: Employee,
  workDate: string,
  operatingHours: UnitOperatingHour[],
  specialDates?: UnitSpecialDate[]
): { blocked: boolean; isStoreClosed: boolean } {
  const win = getOperatingWindowForDate(workDate, operatingHours, specialDates);
  if (win.isClosed) return { blocked: true, isStoreClosed: true };
  if (emp.unavailableDates?.includes(workDate)) return { blocked: true, isStoreClosed: false };
  const utcDay = new Date(workDate + 'T12:00:00Z').getUTCDay();
  if (emp.shiftRestriction === 'no_sundays' && utcDay === 0) {
    return { blocked: true, isStoreClosed: false };
  }
  return { blocked: false, isStoreClosed: false };
}

function respectsInterShiftRest(
  prev: ScheduleAssignment | undefined,
  currStartStr: string,
  minInterShiftMinutes: number
): boolean {
  if (!prev || prev.assignmentType !== 'work' || !prev.shiftStart || !prev.shiftEnd) return true;
  const pStart = parseTimeToMinutes(prev.shiftStart) ?? 0;
  let pEnd = parseTimeToMinutes(prev.shiftEnd) ?? 0;
  if (pEnd <= pStart) pEnd += 1440;
  const cStart = (parseTimeToMinutes(currStartStr) ?? 0) + 1440;
  return cStart - pEnd >= minInterShiftMinutes;
}

export function runLocal5x2Optimizer(input: OptimizerInput): OptimizerOutput {
  const weights = { ...defaultWeightsForStrategy(input.strategy), ...input.weights };
  const activeEmployees = input.employees.filter((e) => e.active);
  const dates = [...input.dates].sort();
  const requireMandatoryCoverage = input.requireMandatoryCoverage ?? true;

  if (dates.length === 0 || activeEmployees.length === 0) {
    const reason =
      dates.length === 0
        ? 'Período sem datas válidas selecionadas.'
        : 'Nenhum colaborador ativo cadastrado ou importado para gerar a escala 5x2.';
    return buildFailureOutput(input, 'insufficient_data', {
      feasible: false,
      reasons: [reason],
      deficitSectors: input.sectors.map((s) => ({
        sectorId: s.id,
        sectorName: s.name,
        uncoveredSlots: Math.max(1, s.requirements.length) * Math.max(1, dates.length),
        peakDeficit: Math.max(1, ...s.requirements.map((r) => r.minStaff), 1),
        additionalHeadcountNeeded: Math.max(1, ...s.requirements.map((r) => r.minStaff), 1),
      })),
      conflictingConstraints: [reason],
    });
  }

  if (input.journeyConsistencyError) {
    return buildFailureOutput(
      input,
      'infeasible',
      {
        feasible: false,
        reasons: [input.journeyConsistencyError],
        deficitSectors: [],
        conflictingConstraints: ['Configuração de jornada semanal/diária matematicamente inconsistente para 5x2'],
      },
      'JOURNEY-CONFIG-INCONSISTENT'
    );
  }

  const refDate = dates[0];
  const phase = getActiveTransitionPhase(refDate, input.laborRules);
  const sundayRule = input.sundayRule || phase.ruleVersion?.sundayRule || '1_in_3';
  const minInterShift = phase.minInterShiftRestMinutes;
  const minBreakOver6h = phase.minBreakMinutesForOver6h;
  const maxConsecDays = phase.maxConsecutiveWorkDays;
  const requiredRests = phase.weeklyRestDaysRequired;

  // Validate pre-feasibility per employee
  const preInfeasibleReasons: string[] = [];
  for (const emp of activeEmployees) {
    for (let w = 0; w < dates.length; w += 7) {
      const weekDates = dates.slice(w, w + 7);
      if (weekDates.length < 7) continue;
      const weekPhase = getWeekTransitionPhase(weekDates, input.laborRules);
      const maxDaily = emp.hasCompensationAgreement
        ? Math.min(emp.dailyHoursLimit * 60, weekPhase.dailyLimitMinutes)
        : Math.min(480, emp.dailyHoursLimit * 60, weekPhase.dailyLimitMinutes);

      let availableCount = 0;
      for (const d of weekDates) {
        const blk = isEmployeeBlockedOnDate(emp, d, input.operatingHours, input.specialDates);
        if (!blk.blocked) {
          const cands = buildShiftCandidates(
            emp,
            d,
            input.operatingHours,
            input.specialDates,
            maxDaily,
            weekPhase.minBreakMinutesForOver6h,
            // Count any legally feasible alternative, even when preserving current shifts is preferred.
            true
          );
          if (cands.length > 0) availableCount++;
        }
      }
      if (availableCount < 7 - requiredRests) {
        preInfeasibleReasons.push(
          `${emp.fullName}: apenas ${availableCount} dia(s) com turno compatível na semana de ${weekDates[0]} (exige ${7 - requiredRests} dias trabalhados para 5x2). Verifique restrições individuais ou dias em que a unidade fecha.`
        );
      }
    }
  }

  // Resolve every active employee to an existing sector (by id or name) or synthesize an unconfigured one
  const effectiveSectors: Sector[] = [...input.sectors];
  const empsBySector = new Map<string, Employee[]>();
  const normSec = (s: string) => s.trim().toLowerCase();
  for (const emp of activeEmployees) {
    let targetSec = effectiveSectors.find((s) => s.id === emp.sectorId);
    if (!targetSec && emp.sectorName) {
      targetSec = effectiveSectors.find((s) => normSec(s.name) === normSec(emp.sectorName!));
    }
    if (!targetSec) {
      targetSec = {
        id: emp.sectorId || `sec-auto-${normSec(emp.sectorName || 'geral').replace(/[^a-z0-9]+/g, '-')}`,
        unitId: input.unitId,
        code: (emp.sectorName || 'GER').slice(0, 3).toUpperCase(),
        name: emp.sectorName || emp.sectorId || 'Geral',
        openTime: '07:30',
        closeTime: '22:00',
        active: true,
        requirements: [],
      };
      effectiveSectors.push(targetSec);
    }
    const list = empsBySector.get(targetSec.id) || [];
    list.push(emp);
    empsBySector.set(targetSec.id, list);
  }

  const assignments: ScheduleAssignment[] = [];
  const deficitReasons: string[] = [...preInfeasibleReasons];
  const deficitSectors: InfeasibilityReport['deficitSectors'] = [];

  for (const sector of effectiveSectors) {
    const sectorEmps = empsBySector.get(sector.id) || [];
    const maxMinRequired = Math.max(0, ...sector.requirements.map((r) => r.minStaff));

    if (sectorEmps.length === 0 && maxMinRequired > 0) {
      deficitReasons.push(
        `Setor "${sector.name}" exige mínimo de ${maxMinRequired} colaborador(es), mas não possui funcionários alocados.`
      );
      deficitSectors.push({
        sectorId: sector.id,
        sectorName: sector.name,
        uncoveredSlots: Math.max(1, sector.requirements.length) * dates.length,
        peakDeficit: maxMinRequired,
        additionalHeadcountNeeded: Math.ceil((maxMinRequired * 7) / 5),
      });
      continue;
    }
    if (sectorEmps.length === 0) continue;

    // 1. Choose optimal 2-rest-day pairs per employee per 7-day week
    const restDayMatrix = new Map<string, Set<string>>();
    for (const emp of sectorEmps) restDayMatrix.set(emp.id, new Set<string>());

    const numWeeks = Math.ceil(dates.length / 7);
    const orderedEmps = [...sectorEmps].sort((a, b) => a.id.localeCompare(b.id));

    for (let w = 0; w < numWeeks; w++) {
      const weekDates = dates.slice(w * 7, (w + 1) * 7);
      const weekPhase = getWeekTransitionPhase(weekDates, input.laborRules);
      const dayDemandScore = weekDates.map((d) => {
        const blkWin = getOperatingWindowForDate(d, input.operatingHours, input.specialDates);
        if (blkWin.isClosed) return -1000;
        const dt = getSlotDayType(d);
        const reqs = sector.requirements.filter((r) => r.dayType === dt);
        const base = reqs.length > 0 ? reqs : sector.requirements.filter((r) => r.dayType === 'weekday');
        const totalMin = base.reduce((acc, r) => acc + r.minStaff, 0);
        const isSun = new Date(d + 'T12:00:00Z').getUTCDay() === 0;
        return totalMin + (isSun && weights.peakReinforcement >= 70 ? 4 : 0);
      });

      const dailyRestLoad = new Array(weekDates.length).fill(0);

      for (let eIdx = 0; eIdx < orderedEmps.length; eIdx++) {
        const emp = orderedEmps[eIdx];
        const empRestSet = restDayMatrix.get(emp.id)!;
        const maxDailyEmp = emp.hasCompensationAgreement
          ? Math.min(emp.dailyHoursLimit * 60, weekPhase.dailyLimitMinutes)
          : Math.min(480, emp.dailyHoursLimit * 60, weekPhase.dailyLimitMinutes);

        // Pre-add any closed, unavailable, no-Sunday OR zero-compatible-shift days
        const blockedIndices: number[] = [];
        for (let i = 0; i < weekDates.length; i++) {
          const blk = isEmployeeBlockedOnDate(emp, weekDates[i], input.operatingHours, input.specialDates);
          if (blk.blocked) {
            blockedIndices.push(i);
          } else {
            const cands = buildShiftCandidates(
              emp,
              weekDates[i],
              input.operatingHours,
              input.specialDates,
              maxDailyEmp,
              weekPhase.minBreakMinutesForOver6h,
              // Feasibility must consider valid alternatives even when the
              // selected strategy prefers preserving habitual shifts.
              true
            );
            if (cands.length === 0) blockedIndices.push(i);
          }
        }

        const prevDayWasRest =
          w === 0
            ? Boolean(input.previousPeriodLastRestByEmployee?.[emp.id])
            : empRestSet.has(dates[w * 7 - 1]);

        let tailWork = 0;
        if (w > 0) {
          for (let k = w * 7 - 1; k >= 0; k--) {
            if (!empRestSet.has(dates[k])) tailWork++;
            else break;
          }
        }

        if (weekDates.length < 7) {
          // Partial week: rest on blocked days + proportional target rest, strictly non-consecutive
          const targetRests = Math.max(blockedIndices.length, Math.floor((weekDates.length * 2) / 7));
          for (const bi of blockedIndices) {
            empRestSet.add(weekDates[bi]);
            dailyRestLoad[bi]++;
          }
          let countAdded = blockedIndices.length;
          while (countAdded < targetRests && countAdded < weekDates.length) {
            let bestIdx = -1;
            let bestScore = Infinity;
            for (let i = 0; i < weekDates.length; i++) {
              if (empRestSet.has(weekDates[i])) continue;
              if (i === 0 && prevDayWasRest) continue;
              const prevAdjacent = i > 0 && empRestSet.has(weekDates[i - 1]);
              const nextAdjacent = i + 1 < weekDates.length && empRestSet.has(weekDates[i + 1]);
              if (prevAdjacent || nextAdjacent) continue;
              if (w > 0 && tailWork + i > maxConsecDays) continue;
              const s = dayDemandScore[i] * (weights.coverage / 50) + dailyRestLoad[i] * 140;
              if (s < bestScore) {
                bestScore = s;
                bestIdx = i;
              }
            }
            if (bestIdx === -1) {
              preInfeasibleReasons.push(
                `${emp.fullName} (semana parcial ${weekDates[0]}): impossível alocar folgas não consecutivas diante das restrições/bloqueios.`
              );
              break;
            }
            empRestSet.add(weekDates[bestIdx]);
            dailyRestLoad[bestIdx]++;
            countAdded++;
          }
          continue;
        }

        // Full 7-day week: pick exact 2 non-consecutive rest days

        let bestPair: [number, number] | null = null;
        let bestScore = Infinity;

        for (let i = 0; i < weekDates.length; i++) {
          for (let j = i + 1; j < weekDates.length; j++) {
            // MANDATORY HARD RULE: Never allow consecutive rest days within the week
            if (j === i + 1) continue;
            // MANDATORY HARD RULE: Never allow rest on first day of week if previous day was rest
            if (i === 0 && prevDayWasRest) continue;
            // Hard constraint: every blocked/closed date must be included in the rest pair
            if (blockedIndices.length > 0 && !blockedIndices.every((bi) => bi === i || bi === j)) {
              continue;
            }
            // Hard constraint: max consecutive workdays across week transition
            if (w > 0 && tailWork + i > maxConsecDays) {
              continue;
            }

            const d1 = weekDates[i];
            const d2 = weekDates[j];
            const day1 = new Date(d1 + 'T12:00:00Z').getUTCDay();
            const day2 = new Date(d2 + 'T12:00:00Z').getUTCDay();

            let score = (dayDemandScore[i] + dayDemandScore[j]) * (weights.coverage / 45);
            score += (dailyRestLoad[i] + dailyRestLoad[j]) * 140;

            // Sunday rotation rule
            if (sundayRule !== 'none') {
              const mod = sundayRule === 'alternate' ? 2 : 3;
              const mustRestSunday = (eIdx + w) % mod === 0;
              const includesSunday = day1 === 0 || day2 === 0;
              if (mustRestSunday && !includesSunday) score += 8000;
            }

            // Preferred rest days (0=Seg..6=Dom)
            const p1 = emp.preferredRestDays.includes((day1 + 6) % 7);
            const p2 = emp.preferredRestDays.includes((day2 + 6) % 7);
            if (p1) score -= weights.fairness * 0.6;
            if (p2) score -= weights.fairness * 0.6;

            if (score < bestScore) {
              bestScore = score;
              bestPair = [i, j];
            }
          }
        }

        if (!bestPair) {
          preInfeasibleReasons.push(
            `${emp.fullName} (semana ${weekDates[0]}): impossível distribuir 2 folgas semanais não consecutivas considerando dias fechados, indisponibilidades, continuidade com dia anterior e limite de ${maxConsecDays} dias seguidos.`
          );
          // Fallback non-consecutive audit pair (or blocked pair) so draft displays exact conflict
          let fallbackPair: [number, number] = [1, 4];
          let fbScore = Infinity;
          for (let i = 0; i < weekDates.length; i++) {
            for (let j = i + 2; j < weekDates.length; j++) {
              const s = (dailyRestLoad[i] + dailyRestLoad[j]) * 100;
              if (s < fbScore) {
                fbScore = s;
                fallbackPair = [i, j];
              }
            }
          }
          bestPair = fallbackPair;
        }

        empRestSet.add(weekDates[bestPair[0]]);
        empRestSet.add(weekDates[bestPair[1]]);
        dailyRestLoad[bestPair[0]]++;
        dailyRestLoad[bestPair[1]]++;
        for (const bi of blockedIndices) {
          empRestSet.add(weekDates[bi]);
        }
      }
    }

    // 2. Construct initial daily assignments with demand-aware shift & break selection
    const sectorAssignments: ScheduleAssignment[] = [];
    const lastWorkByEmp = new Map<string, ScheduleAssignment | undefined>();

    for (const workDate of dates) {
      const datePhase = getActiveTransitionPhase(workDate, input.laborRules);
      const dt = getSlotDayType(workDate);
      const reqs = sector.requirements.filter((r) => r.dayType === dt);
      const daySlots = reqs.length > 0 ? reqs : sector.requirements.filter((r) => r.dayType === 'weekday');

      // Track active headcount at every 30-min sub-sample point (exact parity with calculateSectorCoverage)
      const slotSamples = daySlots.map((sl) => getSlotSamplePoints(sl.slotStart, sl.slotEnd));
      const activeAtSample: number[][] = slotSamples.map((pts) => new Array(pts.length).fill(0));

      for (const emp of orderedEmps) {
        const blk = isEmployeeBlockedOnDate(emp, workDate, input.operatingHours, input.specialDates);
        const isRest = blk.blocked || restDayMatrix.get(emp.id)!.has(workDate);

        if (isRest) {
          const restAssign: ScheduleAssignment = {
            id: crypto.randomUUID(),
            scenarioId: input.scenarioId,
            employeeId: emp.id,
            employeeName: emp.fullName,
            registrationCode: emp.registrationCode,
            sectorId: sector.id,
            sectorName: sector.name,
            workDate,
            assignmentType: blk.isStoreClosed ? 'holiday_off' : 'rest',
            shiftStart: null,
            shiftEnd: null,
            breakStart: null,
            breakEnd: null,
            breakMinutes: 0,
            workedMinutes: 0,
            isManualOverride: false,
          };
          sectorAssignments.push(restAssign);
          lastWorkByEmp.set(emp.id, undefined);
          continue;
        }

        const maxDaily = emp.hasCompensationAgreement
          ? Math.min(emp.dailyHoursLimit * 60, datePhase.dailyLimitMinutes)
          : Math.min(480, emp.dailyHoursLimit * 60, datePhase.dailyLimitMinutes);

        // Weekly remaining budget check (evaluating week's normative limit)
        const weekStartIdx = Math.floor(dates.indexOf(workDate) / 7) * 7;
        const currentWeekDates = dates.slice(weekStartIdx, weekStartIdx + 7);
        const weekPhase = getWeekTransitionPhase(currentWeekDates, input.laborRules);
        const weekSoFar = sectorAssignments
          .filter(
            (a) =>
              a.employeeId === emp.id &&
              a.assignmentType === 'work' &&
              dates.indexOf(a.workDate) >= weekStartIdx
          )
          .reduce((acc, a) => acc + a.workedMinutes, 0);
        const effectiveWeeklyLimit = Math.min(emp.weeklyHoursLimit * 60, weekPhase.weeklyLimitMinutes);
        const remainingWeekly = Math.max(0, effectiveWeeklyLimit - weekSoFar);
        const dateIdx = dates.indexOf(workDate);
        const remainingWorkDays = Math.max(
          1,
          currentWeekDates
            .slice(dateIdx - weekStartIdx)
            .filter(
              (d) =>
                !isEmployeeBlockedOnDate(emp, d, input.operatingHours, input.specialDates).blocked &&
                !restDayMatrix.get(emp.id)!.has(d)
            ).length
        );
        const balancedTarget =
          effectiveWeeklyLimit < 5 * maxDaily && remainingWeekly >= remainingWorkDays * 240
            ? Math.min(maxDaily, Math.max(240, Math.floor(remainingWeekly / remainingWorkDays / 15) * 15))
            : maxDaily;
        const cappedDaily = remainingWeekly <= 0 ? 0 : Math.min(balancedTarget, remainingWeekly);

        let candidates = buildShiftCandidates(
          emp,
          workDate,
          input.operatingHours,
          input.specialDates,
          cappedDaily,
          datePhase.minBreakMinutesForOver6h,
          input.strategy !== 'preserve_current'
        );

        // Preserve the habitual shift when valid; if it violates a hard rule,
        // retry with feasible alternatives instead of declaring a false infeasibility.
        if (candidates.length === 0 && input.strategy === 'preserve_current') {
          candidates = buildShiftCandidates(
            emp,
            workDate,
            input.operatingHours,
            input.specialDates,
            cappedDaily,
            datePhase.minBreakMinutesForOver6h,
            true
          );
        }

        if (candidates.length === 0) {
          preInfeasibleReasons.push(
            `${emp.fullName} (${workDate}): nenhum turno válido atende simultaneamente à jornada, ao horário de funcionamento e às restrições individuais. A geração não criará um turno de fallback inválido.`
          );
          lastWorkByEmp.set(emp.id, undefined);
          continue;
        }

        const prevWork = lastWorkByEmp.get(emp.id);
        let bestCand = candidates[0];
        let bestCandScore = -Infinity;

        for (const cand of candidates) {
          let score = 0;
          // Inter-shift rest is a hard constraint, not a score penalty.
          if (!respectsInterShiftRest(prevWork, cand.shiftStart, minInterShift)) {
            continue;
          }

          // Evaluate exact 30-min sub-slot coverage improvement (ensuring breaks stagger cleanly)
          for (let sIdx = 0; sIdx < daySlots.length; sIdx++) {
            const sl = daySlots[sIdx];
            const pts = slotSamples[sIdx];
            const ptWeight = 1 / Math.max(1, pts.length);
            for (let pIdx = 0; pIdx < pts.length; pIdx++) {
              const pt = pts[pIdx];
              const activeAtPt =
                isMinuteWithinInterval(pt, cand.shiftStart, cand.shiftEnd) &&
                !(cand.breakStart && cand.breakEnd && isMinuteWithinInterval(pt, cand.breakStart, cand.breakEnd));

              if (activeAtPt) {
                const currCount = activeAtSample[sIdx][pIdx];
                if (currCount < sl.minStaff) {
                  score += 1200 * ptWeight * (weights.coverage / 100);
                } else if (currCount < sl.idealStaff) {
                  score += 140 * ptWeight * (weights.peakReinforcement / 100);
                }
              }
            }
          }

          if (cand.isHabitual) {
            score += 40 * (weights.preserveCurrent / 100);
          }

          if (score > bestCandScore) {
            bestCandScore = score;
            bestCand = cand;
          }
        }

        if (bestCandScore === -Infinity) {
          preInfeasibleReasons.push(
            `${emp.fullName} (${workDate}): nenhum turno candidato respeita o descanso mínimo entre jornadas.`
          );
          lastWorkByEmp.set(emp.id, undefined);
          continue;
        }

        // Update sub-slot active counts
        for (let sIdx = 0; sIdx < daySlots.length; sIdx++) {
          const pts = slotSamples[sIdx];
          for (let pIdx = 0; pIdx < pts.length; pIdx++) {
            const pt = pts[pIdx];
            const activeAtPt =
              isMinuteWithinInterval(pt, bestCand.shiftStart, bestCand.shiftEnd) &&
              !(
                bestCand.breakStart &&
                bestCand.breakEnd &&
                isMinuteWithinInterval(pt, bestCand.breakStart, bestCand.breakEnd)
              );
            if (activeAtPt) activeAtSample[sIdx][pIdx]++;
          }
        }

        const workAssign: ScheduleAssignment = {
          id: crypto.randomUUID(),
          scenarioId: input.scenarioId,
          employeeId: emp.id,
          employeeName: emp.fullName,
          registrationCode: emp.registrationCode,
          sectorId: sector.id,
          sectorName: sector.name,
          workDate,
          assignmentType: 'work',
          shiftStart: bestCand.shiftStart,
          shiftEnd: bestCand.shiftEnd,
          breakStart: bestCand.breakStart,
          breakEnd: bestCand.breakEnd,
          breakMinutes: bestCand.breakMinutes,
          workedMinutes: bestCand.workedMinutes,
          isManualOverride: false,
        };
        sectorAssignments.push(workAssign);
        lastWorkByEmp.set(emp.id, workAssign);
      }
    }

    // 3A. Deterministic shift/break re-optimization pass on deficit dates
    if (input.strategy !== 'preserve_current') {
      const covCheck = calculateSectorCoverage({
        dates,
        sectors: [sector],
        assignments: sectorAssignments,
        operatingHours: input.operatingHours,
        specialDates: input.specialDates,
      });
      const defDates = Array.from(new Set(covCheck.filter((c) => c.deficit > 0).map((c) => c.workDate)));
      for (const badDate of defDates) {
        const dayWork = sectorAssignments.filter(
          (a) => a.workDate === badDate && a.assignmentType === 'work'
        );
        for (const a of dayWork) {
          const emp = orderedEmps.find((e) => e.id === a.employeeId);
          if (!emp) continue;
          const maxDaily = emp.hasCompensationAgreement
            ? Math.min(emp.dailyHoursLimit * 60, phase.dailyLimitMinutes)
            : Math.min(480, emp.dailyHoursLimit * 60, phase.dailyLimitMinutes);
          const alts = buildShiftCandidates(
            emp,
            badDate,
            input.operatingHours,
            input.specialDates,
            Math.min(maxDaily, a.workedMinutes || maxDaily),
            minBreakOver6h,
            true
          );
          let bestDef = calculateSectorCoverage({
            dates: [badDate],
            sectors: [sector],
            assignments: sectorAssignments,
            operatingHours: input.operatingHours,
            specialDates: input.specialDates,
          }).reduce((acc, c) => acc + c.deficit, 0);
          if (bestDef === 0) break;

          const origBackup = { ...a };
          for (const alt of alts) {
            a.shiftStart = alt.shiftStart;
            a.shiftEnd = alt.shiftEnd;
            a.breakStart = alt.breakStart;
            a.breakEnd = alt.breakEnd;
            a.breakMinutes = alt.breakMinutes;
            a.workedMinutes = alt.workedMinutes;

            const newDef = calculateSectorCoverage({
              dates: [badDate],
              sectors: [sector],
              assignments: sectorAssignments,
              operatingHours: input.operatingHours,
              specialDates: input.specialDates,
            }).reduce((acc, c) => acc + c.deficit, 0);

            if (newDef < bestDef) {
              const viols = validateScheduleCompliance({
                assignments: sectorAssignments.filter((x) => x.employeeId === emp.id),
                employees: [emp],
                rules: input.laborRules,
                dates,
                operatingHours: input.operatingHours,
                specialDates: input.specialDates,
                sundayRule,
                previousPeriodLastRestByEmployee: input.previousPeriodLastRestByEmployee,
              }).filter((v) => v.severity === 'mandatory_violation');

              if (viols.length === 0) {
                bestDef = newDef;
                Object.assign(origBackup, a);
                continue;
              }
            }
            Object.assign(a, origBackup);
          }
        }
      }
    }

    // 3B. Deterministic 2-Swap Local Search to reduce any remaining sector deficits
    if (sectorEmps.length >= 2) {
      const maxPasses = 2;
      for (let pass = 0; pass < maxPasses; pass++) {
        let improved = false;
        const currCov = calculateSectorCoverage({
          dates,
          sectors: [sector],
          assignments: sectorAssignments,
          operatingHours: input.operatingHours,
          specialDates: input.specialDates,
        });
        const currDeficitTotal = currCov.reduce((acc, c) => acc + c.deficit, 0);
        if (currDeficitTotal === 0) break;

        const deficitByDate = new Map<string, number>();
        for (const c of currCov) {
          if (c.deficit > 0) deficitByDate.set(c.workDate, (deficitByDate.get(c.workDate) || 0) + c.deficit);
        }
        const highDefDates = Array.from(deficitByDate.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([d]) => d);

        for (const badDate of highDefDates) {
          const restEmpsToday = sectorAssignments.filter(
            (a) => a.workDate === badDate && a.assignmentType === 'rest'
          );
          if (restEmpsToday.length === 0) continue;

          const weekIdx = Math.floor(dates.indexOf(badDate) / 7);
          const weekSlice = dates.slice(weekIdx * 7, (weekIdx + 1) * 7);
          const zeroDefDates = weekSlice.filter((d) => d !== badDate && (deficitByDate.get(d) || 0) === 0);

          for (const restA of restEmpsToday) {
            const emp = orderedEmps.find((e) => e.id === restA.employeeId);
            if (!emp) continue;
            if (isEmployeeBlockedOnDate(emp, badDate, input.operatingHours, input.specialDates).blocked) {
              continue;
            }

            for (const goodDate of zeroDefDates) {
              const workB = sectorAssignments.find(
                (a) => a.employeeId === emp.id && a.workDate === goodDate && a.assignmentType === 'work'
              );
              if (!workB) continue;

              const backupA = { ...restA };
              const backupB = { ...workB };

              const badDateMaxDaily = emp.hasCompensationAgreement
                ? Math.min(emp.dailyHoursLimit * 60, phase.dailyLimitMinutes)
                : Math.min(480, emp.dailyHoursLimit * 60, phase.dailyLimitMinutes);
              const swapCandidates = buildShiftCandidates(
                emp,
                badDate,
                input.operatingHours,
                input.specialDates,
                Math.min(badDateMaxDaily, backupB.workedMinutes || badDateMaxDaily),
                minBreakOver6h,
                input.strategy !== 'preserve_current'
              );
              if (swapCandidates.length === 0) continue;

              workB.assignmentType = 'rest';
              workB.shiftStart = null;
              workB.shiftEnd = null;
              workB.breakStart = null;
              workB.breakEnd = null;
              workB.breakMinutes = 0;
              workB.workedMinutes = 0;

              let swapSucceeded = false;
              for (const sc of swapCandidates) {
                restA.assignmentType = 'work';
                restA.shiftStart = sc.shiftStart;
                restA.shiftEnd = sc.shiftEnd;
                restA.breakStart = sc.breakStart;
                restA.breakEnd = sc.breakEnd;
                restA.breakMinutes = sc.breakMinutes;
                restA.workedMinutes = sc.workedMinutes;

                const newValidations = validateScheduleCompliance({
                  assignments: sectorAssignments.filter((a) => a.employeeId === emp.id),
                  employees: [emp],
                  rules: input.laborRules,
                  dates,
                  operatingHours: input.operatingHours,
                  specialDates: input.specialDates,
                  sundayRule,
                  previousPeriodLastRestByEmployee: input.previousPeriodLastRestByEmployee,
                }).filter((v) => v.severity === 'mandatory_violation');

                const newCov = calculateSectorCoverage({
                  dates,
                  sectors: [sector],
                  assignments: sectorAssignments,
                  operatingHours: input.operatingHours,
                  specialDates: input.specialDates,
                });
                const newDef = newCov.reduce((acc, c) => acc + c.deficit, 0);

                if (newValidations.length === 0 && newDef < currDeficitTotal) {
                  improved = true;
                  swapSucceeded = true;
                  break;
                }
              }
              if (swapSucceeded) break;
              Object.assign(restA, backupA);
              Object.assign(workB, backupB);
            }
            if (improved) break;
          }
          if (improved) break;
        }
        if (!improved) break;
      }
    }

    assignments.push(...sectorAssignments);
  }

  const finalized = finalizeLocalSolution(input, assignments);

  // Build deficit summary across sectors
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
      deficitReasons.push(
        `Setor "${secName}": ${deficitSlots.length} faixa(s) abaixo do mínimo (pico de -${peakDeficit} colaborador). Estimativa para cobertura 5x2 integral: +${Math.ceil((peakDeficit * 7) / 5)} colaborador(es).`
      );
    }
  }

  // Merge mandatory compliance violation reasons into infeasibilityReport.reasons so non-consecutive rests etc. always appear
  for (const v of finalized.validations) {
    if (v.severity === 'mandatory_violation' && !deficitReasons.includes(v.message)) {
      deficitReasons.push(v.message);
    }
  }

  const mandatoryCount = finalized.metrics.mandatoryViolationsCount;
  const hasDeficits = deficitSectors.length > 0;
  const unconfiguredSectors = finalized.explainability.unconfiguredSectors || [];
  const hasUnconfigured = unconfiguredSectors.length > 0;
  const hasPendingRule = finalized.metrics.pendingLegalCount > 0;

  let generationStatus: GenerationStatus = 'valid';
  if (preInfeasibleReasons.length > 0 || (requireMandatoryCoverage && hasDeficits)) {
    generationStatus = 'infeasible';
  } else if (mandatoryCount > 0) {
    generationStatus = 'invalid';
  } else if (hasDeficits || hasUnconfigured) {
    generationStatus = 'incomplete';
  } else if (hasPendingRule) {
    generationStatus = 'valid_with_caveats';
  }

  finalized.generationStatus = generationStatus;
  finalized.status = generationStatus === 'infeasible' ? 'infeasible' : 'completed';

  if (deficitReasons.length > 0 || unconfiguredSectors.length > 0 || generationStatus === 'infeasible' || generationStatus === 'invalid') {
    const conflictingConstraints: string[] = [];
    if (hasDeficits) {
      conflictingConstraints.push('Cobertura mínima operacional vs capacidade do quadro em 5x2');
    }
    if (hasUnconfigured) {
      conflictingConstraints.push(`Demanda mínima não configurada nos setores: ${unconfiguredSectors.join(', ')}`);
    }
    if (mandatoryCount > 0 || preInfeasibleReasons.length > 0) {
      conflictingConstraints.push('Restrições trabalhistas obrigatórias e folgas não consecutivas (8h/dia, 11h entrejornada, 2 folgas não consecutivas)');
    }
    if (preInfeasibleReasons.length > 0) {
      conflictingConstraints.push('Restrições individuais ou dias de loja fechada incompatíveis com 5 dias de trabalho e folgas não consecutivas');
    }
    finalized.infeasibilityReport = {
      feasible: generationStatus !== 'infeasible',
      reasons: [
        ...deficitReasons,
        ...unconfiguredSectors.map(
          (secName) => `Setor "${secName}": demanda operacional mínima não configurada; cobertura não pode ser atestada.`
        ),
      ],
      deficitSectors,
      conflictingConstraints,
    };
  }

  finalized.explainability = buildExplainabilityReport(input, finalized);
  return finalized;
}

function buildExplainabilityReport(
  input: OptimizerInput,
  out: Pick<OptimizerOutput, 'assignments' | 'coverage' | 'validations' | 'metrics'>
): ExplainabilityReport {
  const workDays = out.assignments.filter((a) => a.assignmentType === 'work').length;
  const restDays = out.assignments.filter((a) => isRestAssignmentType(a.assignmentType)).length;

  const sortedDates = [...input.dates].sort();
  const refDate = sortedDates[0] || '2026-12-21';
  const endDate = sortedDates[sortedDates.length - 1] || refDate;
  const phaseStart = getActiveTransitionPhase(refDate, input.laborRules);
  const phaseEnd = getActiveTransitionPhase(endDate, input.laborRules);
  const normPeriod = describeNormativeTransitionsInPeriod(refDate, endDate);

  const journeySummary =
    phaseStart.weeklyLimitMinutes !== phaseEnd.weeklyLimitMinutes
      ? `Transição no período (${refDate} -> ${endDate}): ${(phaseStart.weeklyLimitMinutes / 60).toFixed(1)}h/sem para ${(phaseEnd.weeklyLimitMinutes / 60).toFixed(1)}h/sem · Limite diário ${(phaseStart.dailyLimitMinutes / 60).toFixed(1)}h · 2 folgas não consecutivas`
      : `${phaseStart.phaseLabel} · Limite diário ${(phaseStart.dailyLimitMinutes / 60).toFixed(1)}h · Limite semanal ${(phaseStart.weeklyLimitMinutes / 60).toFixed(1)}h · 2 folgas semanais não consecutivas`;

  const strategyLabel =
    input.strategy === 'coverage_first'
      ? 'Prioridade máxima para atendimento da cobertura mínima por faixa'
      : input.strategy === 'fairness_first'
        ? 'Equilíbrio de folgas dominicais e distribuição igualitária'
        : input.strategy === 'preserve_current'
          ? 'Preservação dos horários habituais de entrada/saída'
          : 'Reforço de atendimento nos horários de pico';

  const unconfiguredSectors = Array.from(
    new Set(out.coverage.filter((c) => c.status === 'Não configurado').map((c) => c.sectorName))
  );

  const coverageGaps = out.coverage
    .filter((c) => c.deficit > 0)
    .map((c) => ({
      sectorName: c.sectorName,
      workDate: c.workDate,
      slot: `${c.slotStart}–${c.slotEnd}`,
      required: c.minRequired,
      allocated: c.scheduledActive,
      deficit: c.deficit,
    }));

  const problemsFound = [
    ...out.validations
      .filter((v) => v.severity === 'mandatory_violation')
      .map((v) => v.message),
    ...unconfiguredSectors.map(
      (secName) => `Demanda operacional não configurada no setor "${secName}".`
    ),
    ...coverageGaps.slice(0, 10).map(
      (g) => `Déficit em ${g.sectorName} (${g.workDate} ${g.slot}): ${g.allocated}/${g.required} ativos`
    ),
  ];

  return {
    allocatedEmployees: input.employees.filter((e) => e.active).length,
    totalWorkDays: workDays,
    totalRestDays: restDays,
    respectedJourneysSummary: journeySummary,
    hardConstraintsChecked: [
      'Regra obrigatória: 2 folgas semanais NÃO consecutivas (intra-semana, entre semanas e na virada de período)',
      `Limite diário <= ${(phaseStart.dailyLimitMinutes / 60).toFixed(1)}h sem acordo de compensação`,
      `Descanso entrejornadas >= ${(phaseStart.minInterShiftRestMinutes / 60).toFixed(1)}h (Art. 66 CLT)`,
      `Intervalo intrajornada >= ${phaseStart.minBreakMinutesForOver6h}min para jornadas > 6h (Art. 71 CLT)`,
      'Impossibilidade de escalar em dias em que a unidade está fechada',
      'Respeito a indisponibilidades justificadas e restrições individuais',
      (input.requireMandatoryCoverage ?? true)
        ? 'Cobertura mínima operacional por faixa horária (rígida)'
        : 'Cobertura mínima operacional avaliada por setor/faixa (déficit sinaliza Escala incompleta)',
    ],
    softCriteriaApplied: [
      strategyLabel,
      'Rotação flexível de folgas não consecutivas entre semanas conforme demanda e preferências',
      `Rodízio dominical: ${input.sundayRule || '1_in_3'}`,
      'Escalonamento de intervalos para evitar queda simultânea no setor',
    ],
    problemsFound,
    coverageGaps,
    unconfiguredSectors,
    selectionCriteria: strategyLabel,
    isPendingLegalValidation: out.metrics.pendingLegalCount > 0,
    nonConsecutiveRestEnforced: true,
    normativeTransitions: normPeriod.transitions,
  };
}

function buildFailureOutput(
  input: OptimizerInput,
  generationStatus: GenerationStatus,
  report: InfeasibilityReport,
  ruleCodeOverride?: string
): OptimizerOutput {
  const validations: ScheduleValidation[] = report.reasons.map((msg) => ({
    severity: 'mandatory_violation',
    ruleCategory: 'mandatory_operational',
    ruleCode:
      ruleCodeOverride ||
      (generationStatus === 'insufficient_data' ? 'INSUFFICIENT-DATA' : 'INFEASIBLE-STAFFING'),
    message: msg,
    suggestedFix: 'Ajuste o quadro de funcionários, demanda mínima ou restrições individuais antes de gerar novamente.',
    resolved: false,
  }));

  const metrics: ScenarioMetrics = {
    totalPlannedHours: 0,
    totalOvertimeHours: 0,
    averageCoveragePct: 0,
    totalDeficitSlots: report.deficitSectors.reduce((acc, d) => acc + d.uncoveredSlots, 0),
    totalSurplusSlots: 0,
    sundayFairnessScore: 0,
    restBalanceScore: 0,
    shiftChangesCount: 0,
    mandatoryViolationsCount: validations.length,
    warningsCount: 0,
    pendingLegalCount: 0,
  };

  return {
    status: 'infeasible',
    generationStatus,
    engineUsed: 'browser-ts-constraint-solver-5x2',
    assignments: [],
    coverage: [],
    validations,
    metrics,
    infeasibilityReport: report,
    explainability: buildExplainabilityReport(input, {
      assignments: [],
      coverage: [],
      validations,
      metrics,
    }),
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
    operatingHours: input.operatingHours,
    specialDates: input.specialDates,
    granularityMinutes: 60,
  });

  const validations = validateScheduleCompliance({
    assignments,
    employees: input.employees,
    rules: input.laborRules,
    dates: input.dates,
    operatingHours: input.operatingHours,
    specialDates: input.specialDates,
    sundayRule: input.sundayRule,
    previousPeriodLastRestByEmployee: input.previousPeriodLastRestByEmployee,
  });

  const totalPlannedMinutes = assignments.reduce((acc, a) => acc + a.workedMinutes, 0);
  const restDaysDistributedCount = assignments.filter((a) => isRestAssignmentType(a.assignmentType)).length;
  const sundaysWorkedCount = assignments.filter(
    (a) => a.assignmentType === 'work' && new Date(a.workDate + 'T12:00:00Z').getUTCDay() === 0
  ).length;
  let unmetPreferencesCount = 0;
  for (const emp of input.employees) {
    if (!emp.preferredRestDays || emp.preferredRestDays.length === 0) continue;
    const empRests = assignments.filter(
      (a) => a.employeeId === emp.id && isRestAssignmentType(a.assignmentType)
    );
    const matchedPref = empRests.some((a) => {
      const wd = (new Date(a.workDate + 'T12:00:00Z').getUTCDay() + 6) % 7;
      return emp.preferredRestDays.includes(wd);
    });
    if (!matchedPref) unmetPreferencesCount++;
  }

  const totalDeficitSlots = coverage.filter((c) => c.deficit > 0).length;
  const totalSurplusSlots = coverage.filter((c) => c.surplus > 0).length;
  const totalReqSum = coverage.reduce((acc, c) => acc + c.minRequired, 0);
  const coveredSum = coverage.reduce((acc, c) => acc + Math.min(c.scheduledActive, c.minRequired), 0);
  const unconfiguredSectorsSet = new Set(
    coverage.filter((c) => c.status === 'Não configurado').map((c) => c.sectorName)
  );
  const hasConfiguredSlots = coverage.some((c) => c.hasConfiguredRequirements && !c.isClosedDay);
  const averageCoveragePct =
    totalReqSum > 0
      ? Math.round((coveredSum / totalReqSum) * 100)
      : hasConfiguredSlots
        ? 100
        : 0;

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

  const requireMandatoryCoverage = input.requireMandatoryCoverage ?? true;

  const deficitSectorsMap = new Map<string, { name: string; slots: number; peak: number }>();
  for (const c of coverage) {
    if (c.deficit > 0) {
      const prev = deficitSectorsMap.get(c.sectorId) || { name: c.sectorName, slots: 0, peak: 0 };
      prev.slots++;
      if (c.deficit > prev.peak) prev.peak = c.deficit;
      deficitSectorsMap.set(c.sectorId, prev);
    }
  }

  // Coverage deficits & unconfigured demand are operational coverage alerts — never mandatory CLT violations
  for (const d of deficitSectorsMap.values()) {
    validations.push({
      severity: 'warning',
      ruleCategory: 'coverage_operational',
      ruleCode: 'MIN-COVERAGE-DEFICIT',
      sectorName: d.name,
      employeeName: d.name,
      message: `Setor "${d.name}": ${d.slots} faixa(s) abaixo da cobertura mínima (pico -${d.peak}). Estimativa para cobertura 5x2 integral: +${Math.ceil((d.peak * 7) / 5)} colaborador(es).`,
      suggestedFix: `Escalonar turnos/intervalos ou reforçar o quadro de "${d.name}" em +${Math.ceil((d.peak * 7) / 5)} colaborador(es).`,
      resolved: false,
    });
  }

  for (const secName of unconfiguredSectorsSet) {
    validations.push({
      severity: 'warning',
      ruleCategory: 'coverage_operational',
      ruleCode: 'COVERAGE-NOT-CONFIGURED',
      sectorName: secName,
      employeeName: secName,
      message: `Setor "${secName}" não possui demanda mínima operacional configurada; cobertura não atestada.`,
      suggestedFix: `Configure os horários e quantidades mínimas do setor "${secName}" na aba Configurações.`,
      resolved: false,
    });
  }

  const mandatoryCount = validations.filter(
    (v) => v.ruleCategory !== 'coverage_operational' && v.severity === 'mandatory_violation'
  ).length;
  const pendingLegalCount = validations.filter((v) => v.severity === 'pending_legal_validation').length;

  let generationStatus: GenerationStatus = 'valid';
  if (mandatoryCount > 0) {
    generationStatus = 'invalid';
  } else if (requireMandatoryCoverage && totalDeficitSlots > 0) {
    generationStatus = 'infeasible';
  } else if (totalDeficitSlots > 0 || unconfiguredSectorsSet.size > 0) {
    generationStatus = 'incomplete';
  } else if (pendingLegalCount > 0) {
    generationStatus = 'valid_with_caveats';
  }

  const metrics: ScenarioMetrics = {
    totalPlannedHours: Math.round((totalPlannedMinutes / 60) * 10) / 10,
    totalOvertimeHours: 0,
    averageCoveragePct,
    totalDeficitSlots,
    totalSurplusSlots,
    sundayFairnessScore,
    restBalanceScore: 95,
    shiftChangesCount,
    mandatoryViolationsCount: mandatoryCount,
    warningsCount: validations.filter((v) => v.severity === 'warning').length,
    pendingLegalCount,
    restDaysDistributedCount,
    sundaysWorkedCount,
    unmetPreferencesCount,
  };

  const infeasibilityReport: InfeasibilityReport | null =
    deficitSectorsMap.size > 0 || mandatoryCount > 0 || unconfiguredSectorsSet.size > 0
      ? {
          feasible: generationStatus !== 'infeasible',
          reasons: [
            ...validations
              .filter((v) => v.ruleCategory !== 'coverage_operational' && v.severity === 'mandatory_violation')
              .map((v) => v.message),
            ...Array.from(unconfiguredSectorsSet).map(
              (secName) => `Setor "${secName}": demanda operacional mínima não configurada.`
            ),
            ...Array.from(deficitSectorsMap.values()).map(
              (d) =>
                `Setor "${d.name}": ${d.slots} faixa(s) com déficit (pico -${d.peak}). Necessário +${Math.ceil((d.peak * 7) / 5)} colaborador(es).`
            ),
          ],
          deficitSectors: Array.from(deficitSectorsMap.entries()).map(([id, d]) => ({
            sectorId: id,
            sectorName: d.name,
            uncoveredSlots: d.slots,
            peakDeficit: d.peak,
            additionalHeadcountNeeded: Math.ceil((d.peak * 7) / 5),
          })),
          conflictingConstraints: [
            ...(deficitSectorsMap.size > 0 ? ['Cobertura mínima vs quadro disponível em 5x2'] : []),
            ...(unconfiguredSectorsSet.size > 0 ? ['Demanda operacional não configurada'] : []),
            ...(mandatoryCount > 0 ? ['Restrições trabalhistas ou operacionais obrigatórias violadas'] : []),
          ],
        }
      : null;

  const partialOut = {
    status: (generationStatus === 'infeasible' ? 'infeasible' : 'completed') as 'completed' | 'infeasible',
    generationStatus,
    engineUsed: 'browser-ts-constraint-solver-5x2',
    assignments,
    coverage,
    validations,
    metrics,
    infeasibilityReport,
  };

  return {
    ...partialOut,
    explainability: buildExplainabilityReport(input, partialOut),
  };
}
