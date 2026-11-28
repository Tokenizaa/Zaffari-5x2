import type {
  Employee,
  LaborRuleVersion,
  ScheduleAssignment,
  ScheduleValidation,
} from '../../src/types/smartshift.ts';

export function parseTimeToMinutes(timeStr: string | null | undefined): number | null {
  if (!timeStr) return null;
  const match = /^(\d{2}):(\d{2})$/.exec(timeStr.trim());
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
  if (duration <= 0) duration += 1440; // past-midnight shift
  return Math.max(0, duration - breakMinutes);
}

export function getActiveTransitionPhase(referenceDate: string, rules: LaborRuleVersion[]): {
  phaseLabel: string;
  weeklyLimitMinutes: number;
  dailyLimitMinutes: number;
  requiresTwoRestDays: boolean;
  ruleVersion: LaborRuleVersion | null;
} {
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

  // Deterministic legislative timeline fallback
  if (referenceDate >= '2027-12-16') {
    return {
      phaseLabel: 'Fase 2 (a partir de 16/12/2027): 8h diárias / 40h semanais',
      weeklyLimitMinutes: 2400,
      dailyLimitMinutes: 480,
      requiresTwoRestDays: true,
      ruleVersion: null,
    };
  }
  if (referenceDate >= '2026-12-16') {
    return {
      phaseLabel: 'Fase 1 (a partir de 16/12/2026): 8h diárias / 42h semanais',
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
}): ScheduleValidation[] {
  const validations: ScheduleValidation[] = [];
  const empMap = new Map(params.employees.map((e) => [e.id, e]));

  const sortedDates = [...params.dates].sort();
  const refDate = sortedDates[0] || new Date().toISOString().slice(0, 10);
  const phase = getActiveTransitionPhase(refDate, params.rules);

  // Flag pending legal validation if active phase rule is not yet homologated
  if (phase.ruleVersion && phase.ruleVersion.validationStatus === 'pending_legal_validation') {
    validations.push({
      severity: 'pending_legal_validation',
      ruleCode: phase.ruleVersion.ruleCode,
      message: `Regra "${phase.ruleVersion.title}" (${phase.ruleVersion.normativeSource}) encontra-se pendente de validação jurídica formal.`,
      resolved: false,
    });
  }

  // Group assignments by employee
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

    // 1. Check daily limits, break rules, and inter-shift 11h rest
    for (let i = 0; i < list.length; i++) {
      const curr = list[i];
      if (curr.assignmentType !== 'work') continue;

      const worked = computeWorkedMinutes(curr.shiftStart, curr.shiftEnd, curr.breakMinutes);
      const maxDaily = emp.dailyHoursLimit * 60;

      // Never assume 42h/5 = 8h24 automatically without valid compensation agreement
      if (worked > 480 && !emp.hasCompensationAgreement) {
        validations.push({
          employeeId: emp.id,
          employeeName: emp.fullName,
          workDate: curr.workDate,
          severity: 'mandatory_violation',
          ruleCode: 'CLT-MAX-DAILY-8H',
          message: `Jornada de ${(worked / 60).toFixed(2)}h excede 8h diárias sem instrumento legal de compensação cadastrado para ${emp.fullName}.`,
          resolved: false,
        });
      } else if (worked > maxDaily) {
        validations.push({
          employeeId: emp.id,
          employeeName: emp.fullName,
          workDate: curr.workDate,
          severity: 'mandatory_violation',
          ruleCode: 'CONTRACT-DAILY-LIMIT',
          message: `Jornada de ${(worked / 60).toFixed(2)}h excede o limite contratual diário de ${emp.dailyHoursLimit}h.`,
          resolved: false,
        });
      }

      // Intrajornada break validation (Art. 71 CLT)
      if (worked > 360 && curr.breakMinutes < 60) {
        validations.push({
          employeeId: emp.id,
          employeeName: emp.fullName,
          workDate: curr.workDate,
          severity: 'mandatory_violation',
          ruleCode: 'CLT-ART71-BREAK',
          message: `Intervalo intrajornada de ${curr.breakMinutes}min é inferior ao mínimo de 60min para jornada acima de 6h.`,
          resolved: false,
        });
      } else if (worked > 240 && worked <= 360 && curr.breakMinutes < 15) {
        validations.push({
          employeeId: emp.id,
          employeeName: emp.fullName,
          workDate: curr.workDate,
          severity: 'mandatory_violation',
          ruleCode: 'CLT-ART71-BREAK-15',
          message: `Intervalo intrajornada inferior a 15min para jornada entre 4h e 6h.`,
          resolved: false,
        });
      }

      // 11h Inter-shift rest (Art. 66 CLT)
      if (i > 0) {
        const prev = list[i - 1];
        if (prev.assignmentType === 'work' && prev.shiftStart && prev.shiftEnd && curr.shiftStart) {
          const prevDateMs = Date.parse(prev.workDate + 'T00:00:00Z');
          const currDateMs = Date.parse(curr.workDate + 'T00:00:00Z');
          const dayDiff = Math.round((currDateMs - prevDateMs) / 86400000);
          if (dayDiff === 1) {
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
                message: `Descanso entrejornadas de ${(restMinutes / 60).toFixed(1)}h é inferior às 11h obrigatórias (Art. 66 CLT).`,
                resolved: false,
              });
            }
          }
        }
      }
    }

    // 2. Check weekly windows (7-day chunks): weekly hours limit & 2 rest days in 5x2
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
          message: `Carga semanal planejada de ${(weeklyWorked / 60).toFixed(1)}h excede o limite de ${(effectiveWeeklyLimit / 60).toFixed(1)}h para ${emp.fullName}.`,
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
          message: `Escala 5x2 exige 2 dias de descanso semanal; ${emp.fullName} possui apenas ${restDays.length} folga(s) na semana iniciada em ${week[0].workDate}.`,
          resolved: false,
        });
      }
    }

    // 3. Max 6 consecutive workdays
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
            message: `${emp.fullName} excede 6 dias consecutivos de trabalho em ${d.workDate}.`,
            resolved: false,
          });
        }
      } else {
        consecutive = 0;
      }
    }

    // 4. Commercial Sunday rule (at least 1 Sunday rest every 3 weeks)
    const sundays = list.filter((d) => new Date(d.workDate + 'T12:00:00Z').getUTCDay() === 0);
    if (sundays.length >= 3) {
      for (let i = 0; i <= sundays.length - 3; i++) {
        const window3 = sundays.slice(i, i + 3);
        if (window3.every((s) => s.assignmentType === 'work')) {
          validations.push({
            employeeId: emp.id,
            employeeName: emp.fullName,
            workDate: window3[2].workDate,
            severity: 'mandatory_violation',
            ruleCode: 'SUNDAY-1-IN-3-COMMERCE',
            message: `${emp.fullName} escalado em 3 domingos seguidos sem folga dominical (regra do comércio 1 a cada 3 semanas).`,
            resolved: false,
          });
        }
      }
    }
  }

  return validations;
}
