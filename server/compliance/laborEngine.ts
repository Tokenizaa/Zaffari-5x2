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

export function getWeekTransitionPhase(weekDates: string[], rules: LaborRuleVersion[]) {
  const sorted = [...weekDates].sort();
  if (sorted.length === 0) return getActiveTransitionPhase(new Date().toISOString().slice(0, 10), rules);
  let strict = getActiveTransitionPhase(sorted[0], rules);
  for (const d of sorted) {
    const p = getActiveTransitionPhase(d, rules);
    if (p.weeklyLimitMinutes < strict.weeklyLimitMinutes) strict = p;
  }
  return strict;
}

export function isRestAssignmentType(type: ScheduleAssignment['assignmentType']): boolean {
  return type === 'rest' || type === 'holiday_off';
}

export function getOperatingWindowForDate(
  workDate: string,
  operatingHours: Array<{ dayType: string; isClosed: boolean; openTime: string | null; closeTime: string | null }>,
  specialDates?: Array<{ specialDate: string; isClosed: boolean; openTime: string | null; closeTime: string | null }>
): { isClosed: boolean; openTime: string | null; closeTime: string | null } {
  const sp = specialDates?.find((s) => s.specialDate === workDate);
  if (sp) {
    return { isClosed: sp.isClosed, openTime: sp.openTime, closeTime: sp.closeTime };
  }
  const dayKeys = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const dayKey = dayKeys[new Date(workDate + 'T12:00:00Z').getUTCDay()];
  const oh = operatingHours.find((h) => h.dayType === dayKey);
  return {
    isClosed: Boolean(oh?.isClosed),
    openTime: oh?.openTime || null,
    closeTime: oh?.closeTime || null,
  };
}

export function validateScheduleCompliance(params: {
  assignments: ScheduleAssignment[];
  employees: Employee[];
  rules: LaborRuleVersion[];
  dates: string[];
  operatingHours?: Array<{ dayType: string; isClosed: boolean; openTime: string | null; closeTime: string | null }>;
  specialDates?: Array<{ specialDate: string; isClosed: boolean; openTime: string | null; closeTime: string | null }>;
  sundayRule?: '1_in_3' | 'alternate' | 'none';
  previousPeriodLastRestByEmployee?: Record<string, boolean>;
}): ScheduleValidation[] {
  const validations: ScheduleValidation[] = [];
  const empMap = new Map(params.employees.map((e) => [e.id, e]));
  const dayKeys = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

  const sortedDates = [...params.dates].sort();
  const refDate = sortedDates[0] || new Date().toISOString().slice(0, 10);
  const phase = getActiveTransitionPhase(refDate, params.rules);
  const sundayRule = params.sundayRule || phase.ruleVersion?.sundayRule || '1_in_3';

  // Flag pending legal validation if active phase rule is not yet homologated
  if (phase.ruleVersion && phase.ruleVersion.validationStatus === 'pending_legal_validation') {
    validations.push({
      severity: 'pending_legal_validation',
      ruleCategory: 'legal',
      ruleCode: phase.ruleVersion.ruleCode,
      message: `Regra "${phase.ruleVersion.title}" (${phase.ruleVersion.normativeSource}) encontra-se pendente de validação jurídica formal.`,
      suggestedFix: 'Confirmar acordo ou convenção coletiva antes da homologação.',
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

    // 0. Mandatory rule: Non-consecutive rest days (intra-week, week seams, holidays, prior period boundary)
    if (
      list.length > 0 &&
      sortedDates.length > 0 &&
      list[0].workDate === sortedDates[0] &&
      params.previousPeriodLastRestByEmployee?.[emp.id] === true &&
      isRestAssignmentType(list[0].assignmentType)
    ) {
      validations.push({
        employeeId: emp.id,
        employeeName: emp.fullName,
        sectorName: emp.sectorName || null,
        workDate: list[0].workDate,
        severity: 'mandatory_violation',
        ruleCategory: 'mandatory_operational',
        ruleCode: 'NON-CONSECUTIVE-REST-DAYS',
        message: `${emp.fullName} (${list[0].workDate}): folga no primeiro dia gera folgas consecutivas com o último dia do período anterior.`,
        suggestedFix: 'Realocar a folga inicial para outro dia não adjacente.',
        resolved: false,
      });
    }

    for (let i = 0; i < list.length; i++) {
      const curr = list[i];
      if (i > 0) {
        const prev = list[i - 1];
        const prevMs = Date.parse(prev.workDate + 'T00:00:00Z');
        const currMs = Date.parse(curr.workDate + 'T00:00:00Z');
        if (
          Math.round((currMs - prevMs) / 86400000) === 1 &&
          isRestAssignmentType(prev.assignmentType) &&
          isRestAssignmentType(curr.assignmentType)
        ) {
          validations.push({
            employeeId: emp.id,
            employeeName: emp.fullName,
            sectorName: emp.sectorName || null,
            workDate: curr.workDate,
            severity: 'mandatory_violation',
            ruleCategory: 'mandatory_operational',
            ruleCode: 'NON-CONSECUTIVE-REST-DAYS',
            message: `${emp.fullName} (${prev.workDate} e ${curr.workDate}): folgas em dias consecutivos violam a regra obrigatória de folgas não consecutivas.`,
            suggestedFix: 'Separar as folgas com ao menos 1 dia trabalhado entre elas.',
            resolved: false,
          });
        }
      }

      if (curr.assignmentType !== 'work') continue;

      if (params.operatingHours && params.operatingHours.length > 0) {
        const sp = params.specialDates?.find((s) => s.specialDate === curr.workDate);
        const utcDay = new Date(curr.workDate + 'T12:00:00Z').getUTCDay();
        const oh = params.operatingHours.find((h) => h.dayType === dayKeys[utcDay]);
        const isClosed = sp ? sp.isClosed : Boolean(oh?.isClosed);
        if (isClosed) {
          validations.push({
            employeeId: emp.id,
            employeeName: emp.fullName,
            sectorName: emp.sectorName || null,
            workDate: curr.workDate,
            severity: 'mandatory_violation',
            ruleCategory: 'mandatory_operational',
            ruleCode: 'UNIT-CLOSED-SHIFT',
            message: `${emp.fullName} (${curr.workDate}): escalado em dia em que a unidade está fechada.`,
            suggestedFix: 'Alterar para folga/feriado e redistribuir a jornada.',
            resolved: false,
          });
        }
      }

      if (emp.unavailableDates?.includes(curr.workDate)) {
        validations.push({
          employeeId: emp.id,
          employeeName: emp.fullName,
          sectorName: emp.sectorName || null,
          workDate: curr.workDate,
          severity: 'mandatory_violation',
          ruleCategory: 'mandatory_operational',
          ruleCode: 'EMP-UNAVAILABLE-DATE',
          message: `${emp.fullName} (${curr.workDate}): escalado em data com indisponibilidade justificada.`,
          suggestedFix: 'Alocar folga na data de indisponibilidade.',
          resolved: false,
        });
      }

      const sMin = parseTimeToMinutes(curr.shiftStart);
      const eMin = parseTimeToMinutes(curr.shiftEnd);
      const adjE = eMin !== null && sMin !== null && eMin <= sMin ? eMin + 1440 : eMin;
      const currUtcDay = new Date(curr.workDate + 'T12:00:00Z').getUTCDay();
      if (emp.shiftRestriction === 'no_sundays' && currUtcDay === 0) {
        validations.push({
          employeeId: emp.id,
          employeeName: emp.fullName,
          sectorName: emp.sectorName || null,
          workDate: curr.workDate,
          severity: 'mandatory_violation',
          ruleCategory: 'mandatory_operational',
          ruleCode: 'EMP-RESTRICTION-SUNDAY',
          message: `${emp.fullName} (${curr.workDate}): possui restrição individual para trabalho aos domingos.`,
          suggestedFix: 'Conceder folga dominical respeitando folgas não consecutivas.',
          resolved: false,
        });
      }
      if (
        emp.shiftRestriction === 'morning_only' &&
        ((sMin !== null && sMin > 9 * 60 + 30) || (adjE !== null && adjE > 17 * 60 + 30))
      ) {
        validations.push({
          employeeId: emp.id,
          employeeName: emp.fullName,
          sectorName: emp.sectorName || null,
          workDate: curr.workDate,
          severity: 'mandatory_violation',
          ruleCategory: 'mandatory_operational',
          ruleCode: 'EMP-RESTRICTION-MORNING',
          message: `${emp.fullName} (${curr.workDate}): restrição "somente manhã" incompatível com turno ${curr.shiftStart}–${curr.shiftEnd}.`,
          suggestedFix: 'Manter entrada até 09:30 e saída até 17:30.',
          resolved: false,
        });
      }
      if (emp.shiftRestriction === 'afternoon_only' && sMin !== null && sMin < 11 * 60) {
        validations.push({
          employeeId: emp.id,
          employeeName: emp.fullName,
          sectorName: emp.sectorName || null,
          workDate: curr.workDate,
          severity: 'mandatory_violation',
          ruleCategory: 'mandatory_operational',
          ruleCode: 'EMP-RESTRICTION-AFTERNOON',
          message: `${emp.fullName} (${curr.workDate}): restrição "somente tarde" incompatível com entrada às ${curr.shiftStart}.`,
          suggestedFix: 'Ajustar entrada para a partir das 11:00.',
          resolved: false,
        });
      }
      if (emp.shiftRestriction === 'custom_max_end' && emp.maxEndTime && adjE !== null) {
        const maxEndMin = parseTimeToMinutes(emp.maxEndTime);
        if (maxEndMin !== null && adjE > maxEndMin) {
          validations.push({
            employeeId: emp.id,
            employeeName: emp.fullName,
            sectorName: emp.sectorName || null,
            workDate: curr.workDate,
            severity: 'mandatory_violation',
            ruleCategory: 'mandatory_operational',
            ruleCode: 'EMP-RESTRICTION-MAX-END',
            message: `${emp.fullName} (${curr.workDate}): saída ${curr.shiftEnd} excede limite individual (${emp.maxEndTime}).`,
            suggestedFix: `Ajustar saída para no máximo ${emp.maxEndTime}.`,
            resolved: false,
          });
        }
      }
      if (curr.breakStart && curr.breakEnd && sMin !== null && eMin !== null) {
        const bsMin = parseTimeToMinutes(curr.breakStart);
        const beMin = parseTimeToMinutes(curr.breakEnd);
        const adjEnd = eMin <= sMin ? eMin + 1440 : eMin;
        if (bsMin !== null && beMin !== null) {
          const adjBs = bsMin < sMin ? bsMin + 1440 : bsMin;
          const adjBe = beMin <= adjBs ? beMin + 1440 : beMin;
          if (adjBs <= sMin || adjBe >= adjEnd) {
            validations.push({
              employeeId: emp.id,
              employeeName: emp.fullName,
              sectorName: emp.sectorName || null,
              workDate: curr.workDate,
              severity: 'mandatory_violation',
              ruleCategory: 'legal',
              ruleCode: 'BREAK-OUTSIDE-SHIFT',
              message: `${emp.fullName} (${curr.workDate}): intervalo ${curr.breakStart}–${curr.breakEnd} fora do turno.`,
              suggestedFix: 'Posicionar o intervalo dentro do turno.',
              resolved: false,
            });
          }
        }
      }

      const worked = computeWorkedMinutes(curr.shiftStart, curr.shiftEnd, curr.breakMinutes);
      const maxDaily = emp.dailyHoursLimit * 60;

      // Never assume 42h/5 = 8h24 automatically without valid compensation agreement
      if (worked > 480 && !emp.hasCompensationAgreement) {
        validations.push({
          employeeId: emp.id,
          employeeName: emp.fullName,
          sectorName: emp.sectorName || null,
          workDate: curr.workDate,
          severity: 'mandatory_violation',
          ruleCategory: 'legal',
          ruleCode: 'CLT-MAX-DAILY-8H',
          message: `Jornada de ${(worked / 60).toFixed(2)}h excede 8h diárias sem instrumento legal de compensação cadastrado para ${emp.fullName}.`,
          suggestedFix: 'Reduzir duração trabalhada para no máximo 8h/dia.',
          resolved: false,
        });
      } else if (worked > maxDaily) {
        validations.push({
          employeeId: emp.id,
          employeeName: emp.fullName,
          sectorName: emp.sectorName || null,
          workDate: curr.workDate,
          severity: 'mandatory_violation',
          ruleCategory: 'legal',
          ruleCode: 'CONTRACT-DAILY-LIMIT',
          message: `Jornada de ${(worked / 60).toFixed(2)}h excede o limite contratual diário de ${emp.dailyHoursLimit}h.`,
          suggestedFix: 'Reduzir o turno para respeitar o limite diário contratual.',
          resolved: false,
        });
      }

      // Intrajornada break validation (Art. 71 CLT)
      if (worked > 360 && curr.breakMinutes < 60) {
        validations.push({
          employeeId: emp.id,
          employeeName: emp.fullName,
          sectorName: emp.sectorName || null,
          workDate: curr.workDate,
          severity: 'mandatory_violation',
          ruleCategory: 'legal',
          ruleCode: 'CLT-ART71-BREAK',
          message: `Intervalo intrajornada de ${curr.breakMinutes}min é inferior ao mínimo de 60min para jornada acima de 6h.`,
          suggestedFix: 'Garantir ao menos 60min de intervalo.',
          resolved: false,
        });
      } else if (worked > 240 && worked <= 360 && curr.breakMinutes < 15) {
        validations.push({
          employeeId: emp.id,
          employeeName: emp.fullName,
          sectorName: emp.sectorName || null,
          workDate: curr.workDate,
          severity: 'mandatory_violation',
          ruleCategory: 'legal',
          ruleCode: 'CLT-ART71-BREAK-15',
          message: `Intervalo intrajornada inferior a 15min para jornada entre 4h e 6h.`,
          suggestedFix: 'Garantir ao menos 15min de intervalo.',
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
                sectorName: emp.sectorName || null,
                workDate: curr.workDate,
                severity: 'mandatory_violation',
                ruleCategory: 'legal',
                ruleCode: 'CLT-ART66-INTERSHIFT-11H',
                message: `Descanso entrejornadas de ${(restMinutes / 60).toFixed(1)}h é inferior às 11h obrigatórias (Art. 66 CLT).`,
                suggestedFix: 'Aumentar intervalo entre a saída anterior e a entrada atual para >= 11h.',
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
      const weekPhase = getWeekTransitionPhase(
        week.map((w) => w.workDate),
        params.rules
      );
      const workDays = week.filter((w) => w.assignmentType === 'work');
      const restDays = week.filter((w) => isRestAssignmentType(w.assignmentType));
      const weeklyWorked = workDays.reduce(
        (acc, w) => acc + computeWorkedMinutes(w.shiftStart, w.shiftEnd, w.breakMinutes),
        0
      );

      const effectiveWeeklyLimit = Math.min(emp.weeklyHoursLimit * 60, weekPhase.weeklyLimitMinutes);
      if (weeklyWorked > effectiveWeeklyLimit) {
        validations.push({
          employeeId: emp.id,
          employeeName: emp.fullName,
          sectorName: emp.sectorName || null,
          workDate: week[0].workDate,
          severity: 'mandatory_violation',
          ruleCategory: 'legal',
          ruleCode: 'WEEKLY-HOURS-LIMIT',
          message: `Carga semanal planejada de ${(weeklyWorked / 60).toFixed(1)}h excede o limite de ${(effectiveWeeklyLimit / 60).toFixed(1)}h para ${emp.fullName}.`,
          suggestedFix: 'Reduzir carga horária semanal.',
          resolved: false,
        });
      }

      if (restDays.length < 2) {
        validations.push({
          employeeId: emp.id,
          employeeName: emp.fullName,
          sectorName: emp.sectorName || null,
          workDate: week[0].workDate,
          severity: 'mandatory_violation',
          ruleCategory: 'legal',
          ruleCode: '5X2-TWO-REST-DAYS',
          message: `Escala 5x2 exige 2 dias de descanso semanal; ${emp.fullName} possui apenas ${restDays.length} folga(s) na semana iniciada em ${week[0].workDate}.`,
          suggestedFix: 'Garantir exatamente 2 folgas não consecutivas na semana.',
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
            sectorName: emp.sectorName || null,
            workDate: d.workDate,
            severity: 'mandatory_violation',
            ruleCategory: 'legal',
            ruleCode: 'MAX-CONSECUTIVE-6-DAYS',
            message: `${emp.fullName} excede 6 dias consecutivos de trabalho em ${d.workDate}.`,
            suggestedFix: 'Intercalar folga antes do 7º dia consecutivo.',
            resolved: false,
          });
        }
      } else {
        consecutive = 0;
      }
    }

    // 4. Commercial Sunday rule (at least 1 Sunday rest every 3 weeks or alternate)
    if (sundayRule !== 'none') {
      const sundays = list.filter((d) => new Date(d.workDate + 'T12:00:00Z').getUTCDay() === 0);
      const maxSundaysConsecutive = sundayRule === 'alternate' ? 1 : 2;
      if (sundays.length > maxSundaysConsecutive) {
        for (let i = 0; i <= sundays.length - (maxSundaysConsecutive + 1); i++) {
          const window3 = sundays.slice(i, i + maxSundaysConsecutive + 1);
          if (window3.every((s) => s.assignmentType === 'work')) {
            validations.push({
              employeeId: emp.id,
              employeeName: emp.fullName,
              sectorName: emp.sectorName || null,
              workDate: window3[window3.length - 1].workDate,
              severity: 'mandatory_violation',
              ruleCategory: 'legal',
              ruleCode: 'SUNDAY-1-IN-3-COMMERCE',
              message: `${emp.fullName} escalado em ${window3.length} domingos seguidos sem folga dominical (regra do comércio).`,
              suggestedFix: 'Conceder folga em um dos domingos do período.',
              resolved: false,
            });
          }
        }
      }
    }
  }

  return validations;
}
