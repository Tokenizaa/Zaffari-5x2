import type {
  Employee,
  LaborRuleVersion,
  ScheduleAssignment,
  ScheduleValidation,
} from '../types/smartshift';

export function parseTimeToMinutes(timeStr: string | null | undefined): number | null {
  if (!timeStr) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(timeStr.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  return h * 60 + m;
}

export function minutesToTime(mins: number): string {
  const normalized = ((mins % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function computeWorkedMinutes(
  shiftStart: string | null,
  shiftEnd: string | null,
  breakMinutes: number
): number {
  const s = parseTimeToMinutes(shiftStart);
  const e = parseTimeToMinutes(shiftEnd);
  if (s === null || e === null) return 0;
  let duration = e - s;
  if (duration <= 0) duration += 1440;
  return Math.max(0, duration - breakMinutes);
}

export const DEFAULT_LABOR_RULES: LaborRuleVersion[] = [
  {
    id: 'rule-clt-base',
    organizationId: 'zaffari-local',
    ruleCode: 'CLT-TRANS-2026-BASE',
    title: 'Regime Base (até 15/12/2026): 8h/dia · 44h/sem',
    normativeSource: 'CLT / CF/88',
    articleRef: 'Art. 7º XIII CF e Art. 58 CLT',
    effectiveFrom: '2020-01-01',
    effectiveTo: '2026-12-15',
    applicability: 'Comércio Varejista',
    maxDailyMinutes: 480,
    maxWeeklyMinutes: 2640,
    minInterShiftRestMinutes: 660,
    weeklyRestDaysRequired: 2,
    sundayRule: '1_in_3',
    requiresCompensationInstrumentOver8h: true,
    validationStatus: 'homologated',
    validatedBy: 'Referência CLT',
    validatedAt: '2026-01-01',
  },
  {
    id: 'rule-dec-42h',
    organizationId: 'zaffari-local',
    ruleCode: 'DEC-13173-FASE1-42H',
    title: 'Transição Fase 1 (a partir de 16/12/2026): 8h/dia · 42h/sem (5x2)',
    normativeSource: 'Decreto nº 13.173/2026 e Portaria MTE nº 2.041/2026',
    articleRef: 'Art. 2º, §1º',
    effectiveFrom: '2026-12-16',
    effectiveTo: '2027-12-15',
    applicability: 'Supermercados, Hipermercados e Atacadistas',
    maxDailyMinutes: 480,
    maxWeeklyMinutes: 2520,
    minInterShiftRestMinutes: 660,
    weeklyRestDaysRequired: 2,
    sundayRule: '1_in_3',
    requiresCompensationInstrumentOver8h: true,
    validationStatus: 'pending_legal_validation',
    validatedBy: null,
    validatedAt: null,
  },
  {
    id: 'rule-dec-40h',
    organizationId: 'zaffari-local',
    ruleCode: 'DEC-13173-FASE2-40H',
    title: 'Transição Fase 2 (a partir de 16/12/2027): 8h/dia · 40h/sem (5x2)',
    normativeSource: 'Decreto nº 13.173/2026 e Portaria MTE nº 2.041/2026',
    articleRef: 'Art. 2º, §2º',
    effectiveFrom: '2027-12-16',
    effectiveTo: null,
    applicability: 'Supermercados, Hipermercados e Atacadistas',
    maxDailyMinutes: 480,
    maxWeeklyMinutes: 2400,
    minInterShiftRestMinutes: 660,
    weeklyRestDaysRequired: 2,
    sundayRule: '1_in_3',
    requiresCompensationInstrumentOver8h: true,
    validationStatus: 'pending_legal_validation',
    validatedBy: null,
    validatedAt: null,
  },
];

export function getActiveTransitionPhase(referenceDate: string, rules: LaborRuleVersion[]) {
  const matching = rules.find((r) => {
    const afterStart = referenceDate >= r.effectiveFrom;
    const beforeEnd = !r.effectiveTo || referenceDate <= r.effectiveTo;
    return afterStart && beforeEnd;
  });

  if (matching) {
    return {
      phaseLabel: matching.title,
      weeklyLimitMinutes: matching.maxWeeklyMinutes,
      dailyLimitMinutes: matching.maxDailyMinutes,
      requiresTwoRestDays: matching.weeklyRestDaysRequired >= 2,
      ruleVersion: matching,
    };
  }

  if (referenceDate >= '2027-12-16') {
    return {
      phaseLabel: 'Fase 2 (16/12/2027+): 8h diárias / 40h semanais',
      weeklyLimitMinutes: 2400,
      dailyLimitMinutes: 480,
      requiresTwoRestDays: true,
      ruleVersion: null,
    };
  }
  if (referenceDate >= '2026-12-16') {
    return {
      phaseLabel: 'Fase 1 (16/12/2026+): 8h diárias / 42h semanais',
      weeklyLimitMinutes: 2520,
      dailyLimitMinutes: 480,
      requiresTwoRestDays: true,
      ruleVersion: null,
    };
  }
  return {
    phaseLabel: 'Regime Base (até 15/12/2026): 8h diárias / 44h semanais',
    weeklyLimitMinutes: 2640,
    dailyLimitMinutes: 480,
    requiresTwoRestDays: false,
    ruleVersion: null,
  };
}

export function validateScheduleCompliance(params: {
  assignments: ScheduleAssignment[];
  employees: Employee[];
  rules: LaborRuleVersion[];
  dates: string[];
  sundayRule?: '1_in_3' | 'alternate' | 'none';
}): ScheduleValidation[] {
  const validations: ScheduleValidation[] = [];
  const empMap = new Map(params.employees.map((e) => [e.id, e]));
  const sortedDates = [...params.dates].sort();
  const refDate = sortedDates[0] || '2026-12-21';
  const phase = getActiveTransitionPhase(refDate, params.rules);
  const sundayRule = params.sundayRule || phase.ruleVersion?.sundayRule || '1_in_3';

  if (phase.ruleVersion && phase.ruleVersion.validationStatus === 'pending_legal_validation') {
    validations.push({
      severity: 'pending_legal_validation',
      ruleCode: phase.ruleVersion.ruleCode,
      message: `Regra "${phase.ruleVersion.title}" (${phase.ruleVersion.normativeSource}) pendente de validação jurídica formal.`,
      resolved: false,
    });
  }

  const byEmployee = new Map<string, ScheduleAssignment[]>();
  for (const a of params.assignments) {
    const list = byEmployee.get(a.employeeId) || [];
    list.push(a);
    byEmployee.set(a.employeeId, list);
  }

  for (const [empId, rawList] of byEmployee.entries()) {
    const emp = empMap.get(empId);
    if (!emp) continue;
    const list = [...rawList].sort((a, b) => a.workDate.localeCompare(b.workDate));

    for (let i = 0; i < list.length; i++) {
      const curr = list[i];
      if (curr.assignmentType !== 'work') continue;

      const worked = computeWorkedMinutes(curr.shiftStart, curr.shiftEnd, curr.breakMinutes);
      const maxDaily = emp.dailyHoursLimit * 60;

      if (worked > 480 && !emp.hasCompensationAgreement) {
        validations.push({
          employeeId: emp.id,
          employeeName: emp.fullName,
          workDate: curr.workDate,
          severity: 'mandatory_violation',
          ruleCode: 'CLT-MAX-DAILY-8H',
          message: `${emp.fullName} (${curr.workDate}): jornada de ${(worked / 60).toFixed(2)}h excede 8h diárias sem acordo de compensação.`,
          resolved: false,
        });
      } else if (worked > maxDaily) {
        validations.push({
          employeeId: emp.id,
          employeeName: emp.fullName,
          workDate: curr.workDate,
          severity: 'mandatory_violation',
          ruleCode: 'CONTRACT-DAILY-LIMIT',
          message: `${emp.fullName} (${curr.workDate}): jornada de ${(worked / 60).toFixed(2)}h excede o limite diário contratual de ${emp.dailyHoursLimit}h.`,
          resolved: false,
        });
      }

      if (worked > 360 && curr.breakMinutes < 60) {
        validations.push({
          employeeId: emp.id,
          employeeName: emp.fullName,
          workDate: curr.workDate,
          severity: 'mandatory_violation',
          ruleCode: 'CLT-ART71-BREAK',
          message: `${emp.fullName} (${curr.workDate}): intervalo de ${curr.breakMinutes}min é inferior aos 60min exigidos para >6h.`,
          resolved: false,
        });
      }

      if (i > 0) {
        const prev = list[i - 1];
        if (prev.assignmentType === 'work' && prev.shiftStart && prev.shiftEnd && curr.shiftStart) {
          const prevMs = Date.parse(prev.workDate + 'T00:00:00Z');
          const currMs = Date.parse(curr.workDate + 'T00:00:00Z');
          if (Math.round((currMs - prevMs) / 86400000) === 1) {
            const pStart = parseTimeToMinutes(prev.shiftStart) ?? 0;
            let pEnd = parseTimeToMinutes(prev.shiftEnd) ?? 0;
            if (pEnd <= pStart) pEnd += 1440;
            const cStart = (parseTimeToMinutes(curr.shiftStart) ?? 0) + 1440;
            const restMinutes = cStart - pEnd;
            if (restMinutes < 660) {
              validations.push({
                employeeId: emp.id,
                employeeName: emp.fullName,
                workDate: curr.workDate,
                severity: 'mandatory_violation',
                ruleCode: 'CLT-ART66-INTERSHIFT-11H',
                message: `${emp.fullName} (${curr.workDate}): intervalo entrejornadas de ${(restMinutes / 60).toFixed(1)}h é menor que 11h (Art. 66 CLT).`,
                resolved: false,
              });
            }
          }
        }
      }
    }

    for (let start = 0; start < list.length; start += 7) {
      const week = list.slice(start, start + 7);
      if (week.length < 7) continue;
      const workDays = week.filter((w) => w.assignmentType === 'work');
      const restDays = week.filter((w) => w.assignmentType === 'rest' || w.assignmentType === 'holiday_off');
      const weeklyWorked = workDays.reduce(
        (acc, w) => acc + computeWorkedMinutes(w.shiftStart, w.shiftEnd, w.breakMinutes),
        0
      );
      const effectiveWeeklyLimit = Math.min(emp.weeklyHoursLimit * 60, phase.weeklyLimitMinutes);
      if (weeklyWorked > effectiveWeeklyLimit) {
        validations.push({
          employeeId: emp.id,
          employeeName: emp.fullName,
          workDate: week[0].workDate,
          severity: 'mandatory_violation',
          ruleCode: 'WEEKLY-HOURS-LIMIT',
          message: `${emp.fullName}: ${(weeklyWorked / 60).toFixed(1)}h na semana ${week[0].workDate} excede limite de ${(effectiveWeeklyLimit / 60).toFixed(1)}h.`,
          resolved: false,
        });
      }
      if (restDays.length < 2) {
        validations.push({
          employeeId: emp.id,
          employeeName: emp.fullName,
          workDate: week[0].workDate,
          severity: 'mandatory_violation',
          ruleCode: '5X2-TWO-REST-DAYS',
          message: `${emp.fullName}: regime 5x2 exige 2 folgas semanais (possui ${restDays.length} na semana ${week[0].workDate}).`,
          resolved: false,
        });
      }
    }

    let consecutive = 0;
    for (const d of list) {
      if (d.assignmentType === 'work') {
        consecutive++;
        if (consecutive > 6) {
          validations.push({
            employeeId: emp.id,
            employeeName: emp.fullName,
            workDate: d.workDate,
            severity: 'mandatory_violation',
            ruleCode: 'MAX-CONSECUTIVE-6-DAYS',
            message: `${emp.fullName} (${d.workDate}): excede 6 dias consecutivos trabalhados.`,
            resolved: false,
          });
        }
      } else {
        consecutive = 0;
      }
    }

    if (sundayRule !== 'none') {
      const sundays = list.filter((d) => new Date(d.workDate + 'T12:00:00Z').getUTCDay() === 0);
      const maxSundaysConsecutive = sundayRule === 'alternate' ? 1 : 2;
      if (sundays.length > maxSundaysConsecutive) {
        for (let i = 0; i <= sundays.length - (maxSundaysConsecutive + 1); i++) {
          const win = sundays.slice(i, i + maxSundaysConsecutive + 1);
          if (win.every((s) => s.assignmentType === 'work')) {
            validations.push({
              employeeId: emp.id,
              employeeName: emp.fullName,
              workDate: win[win.length - 1].workDate,
              severity: 'mandatory_violation',
              ruleCode: 'SUNDAY-ROTATION-RULE',
              message: `${emp.fullName}: escalado em ${win.length} domingos consecutivos sem folga dominical.`,
              resolved: false,
            });
          }
        }
      }
    }
  }

  return validations;
}
