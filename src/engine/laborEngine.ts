import type {
  Employee,
  LaborRuleVersion,
  ScheduleAssignment,
  ScheduleValidation,
  UnitOperatingHour,
  UnitSpecialDate,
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
    ruleCode: 'CLT-5X2-BASE-44H',
    title: 'Regime Vigente CLT/CF (8h/dia · até 44h/sem · 5x2)',
    description:
      'Regra vigente para conversão operacional em 5x2 sem acréscimo automático de horas diárias além de 8h sem acordo formal, garantindo 11h entrejornadas e 60min de intervalo.',
    normativeSource: 'Constituição Federal / CLT / Lei nº 10.101/2000',
    articleRef: 'Art. 7º XIII CF; Arts. 58, 66 e 71 CLT; Art. 6º Lei 10.101/2000',
    effectiveFrom: '2020-01-01',
    effectiveTo: null,
    applicability: 'Comércio Varejista, Supermercados e Atacadistas',
    maxDailyMinutes: 480,
    maxWeeklyMinutes: 2640,
    minInterShiftRestMinutes: 660,
    minBreakMinutesForOver6h: 60,
    maxConsecutiveWorkDays: 6,
    weeklyRestDaysRequired: 2,
    sundayRule: '1_in_3',
    requiresCompensationInstrumentOver8h: true,
    validationStatus: 'homologated',
    validatedBy: 'Referência Legal CLT Vigente',
    validatedAt: '2026-01-01',
  },
  {
    id: 'rule-dec-42h',
    organizationId: 'zaffari-local',
    ruleCode: 'TRANS-FASE1-42H',
    title: 'Cenário Parametrizado 42h/sem (Transição 5x2)',
    description:
      'Parâmetro de transição para 42h semanais em 5x2. Mantido como pendente de validação jurídica formal até homologação de norma coletiva ou ato normativo aplicável.',
    normativeSource: 'Parâmetro de Transição / Acordo Coletivo (a confirmar)',
    articleRef: 'Referência interna — sujeito à validação jurídica da empresa',
    effectiveFrom: '2026-12-16',
    effectiveTo: '2027-12-15',
    applicability: 'Supermercados, Hipermercados e Atacadistas',
    maxDailyMinutes: 480,
    maxWeeklyMinutes: 2520,
    minInterShiftRestMinutes: 660,
    minBreakMinutesForOver6h: 60,
    maxConsecutiveWorkDays: 6,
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
    ruleCode: 'TRANS-FASE2-40H',
    title: 'Cenário Parametrizado 40h/sem (5 dias × 8h)',
    description:
      'Parâmetro de 40h semanais (5 dias × 8h/dia, 2 folgas semanais). Mantido como pendente de validação jurídica até adoção formal via norma coletiva ou política interna.',
    normativeSource: 'Parâmetro de Transição / Norma Coletiva (a confirmar)',
    articleRef: 'Referência interna — sujeito à validação jurídica da empresa',
    effectiveFrom: '2027-12-16',
    effectiveTo: null,
    applicability: 'Supermercados, Hipermercados e Atacadistas',
    maxDailyMinutes: 480,
    maxWeeklyMinutes: 2400,
    minInterShiftRestMinutes: 660,
    minBreakMinutesForOver6h: 60,
    maxConsecutiveWorkDays: 6,
    weeklyRestDaysRequired: 2,
    sundayRule: '1_in_3',
    requiresCompensationInstrumentOver8h: true,
    validationStatus: 'pending_legal_validation',
    validatedBy: null,
    validatedAt: null,
  },
];

export const PORTARIA_2041_RULES: LaborRuleVersion[] = [
  {
    ...DEFAULT_LABOR_RULES[0],
    effectiveFrom: '2020-01-01',
    effectiveTo: '2026-12-15',
  },
  {
    id: 'rule-mte-2041-42h',
    organizationId: 'zaffari-local',
    ruleCode: 'MTE-2041-FASE1-42H',
    title: 'Portaria MTE nº 2.041/2026 — Fase 1 (8h/dia · teto 42h/sem · 2 RSR)',
    description:
      'A partir de 16/12/2026: teto normal de 8h/dia e 42h/sem (em 5x2 sem compensação: até 40h efetivas), 2 repousos semanais de 24h cada (regra Zaffari: não consecutivos) e domingo 1x3 no comércio.',
    normativeSource: 'EC nº 141/2026 · Decreto nº 13.173/2026 · Portaria MTE nº 2.041/2026',
    articleRef: 'Vigência a partir de 16/12/2026 · Comércio 1x3 domingos',
    effectiveFrom: '2026-12-16',
    effectiveTo: '2027-12-15',
    applicability: 'Comércio Varejista, Supermercados, Hipermercados e Atacadistas',
    maxDailyMinutes: 480,
    maxWeeklyMinutes: 2520,
    minInterShiftRestMinutes: 660,
    minBreakMinutesForOver6h: 60,
    maxConsecutiveWorkDays: 6,
    weeklyRestDaysRequired: 2,
    sundayRule: '1_in_3',
    requiresCompensationInstrumentOver8h: true,
    validationStatus: 'homologated',
    validatedBy: 'Portaria MTE nº 2.041/2026 (DOU 23/11/2026)',
    validatedAt: '2026-11-23',
  },
  {
    id: 'rule-mte-2041-40h',
    organizationId: 'zaffari-local',
    ruleCode: 'MTE-2041-FASE2-40H',
    title: 'Portaria MTE nº 2.041/2026 — Fase 2 (8h/dia · teto 40h/sem · 2 RSR)',
    description:
      'A partir de 16/12/2027: teto normal definitivo de 40h semanais (5 dias × 8h/dia), 2 repousos semanais de 24h cada (regra Zaffari: não consecutivos) e domingo 1x3 no comércio.',
    normativeSource: 'EC nº 141/2026 · Decreto nº 13.173/2026 · Portaria MTE nº 2.041/2026',
    articleRef: 'Vigência a partir de 16/12/2027 · Comércio 1x3 domingos',
    effectiveFrom: '2027-12-16',
    effectiveTo: null,
    applicability: 'Comércio Varejista, Supermercados, Hipermercados e Atacadistas',
    maxDailyMinutes: 480,
    maxWeeklyMinutes: 2400,
    minInterShiftRestMinutes: 660,
    minBreakMinutesForOver6h: 60,
    maxConsecutiveWorkDays: 6,
    weeklyRestDaysRequired: 2,
    sundayRule: '1_in_3',
    requiresCompensationInstrumentOver8h: true,
    validationStatus: 'homologated',
    validatedBy: 'Portaria MTE nº 2.041/2026 (DOU 23/11/2026)',
    validatedAt: '2026-11-23',
  },
];

export function isRestAssignmentType(type: ScheduleAssignment['assignmentType']): boolean {
  return type === 'rest' || type === 'holiday_off';
}

export interface JourneyConsistencyResult {
  consistent: boolean;
  workDaysPerWeek: number;
  theoreticalWeeklyCapacityHours: number;
  ruleCode?: string;
  message?: string;
  effectiveNote: string;
}

export function evaluateJourneyConsistency(params: {
  maxWeeklyHours: number;
  maxDailyHours: number;
  weeklyRestDaysRequired: number;
  isCeilingMode?: boolean;
}): JourneyConsistencyResult {
  const workDaysPerWeek = Math.max(1, 7 - params.weeklyRestDaysRequired);
  const theoreticalWeeklyCapacityHours = Math.round(workDaysPerWeek * params.maxDailyHours * 100) / 100;

  if (params.maxWeeklyHours > theoreticalWeeklyCapacityHours + 0.01) {
    if (params.isCeilingMode) {
      return {
        consistent: true,
        workDaysPerWeek,
        theoreticalWeeklyCapacityHours,
        effectiveNote: `Teto legal ${params.maxWeeklyHours}h/sem; em 5x2 (${workDaysPerWeek} dias × ${params.maxDailyHours}h/dia) a carga máxima sem compensação é ${theoreticalWeeklyCapacityHours}h/sem.`,
      };
    }
    const deficit = (params.maxWeeklyHours - theoreticalWeeklyCapacityHours).toFixed(1);
    return {
      consistent: false,
      workDaysPerWeek,
      theoreticalWeeklyCapacityHours,
      ruleCode: 'JOURNEY-CONFIG-INCONSISTENT',
      message: `Combinação inconsistente para 5x2: ${workDaysPerWeek} dias trabalhados × ${params.maxDailyHours}h/dia = ${theoreticalWeeklyCapacityHours}h/semana no máximo (faltam ${deficit}h para atingir ${params.maxWeeklyHours}h/sem sem compensação acima de ${params.maxDailyHours}h/dia). Reduza o limite semanal para <= ${theoreticalWeeklyCapacityHours}h ou ajuste a jornada com acordo formal.`,
      effectiveNote: `Inconsistente: ${workDaysPerWeek}×${params.maxDailyHours}h = ${theoreticalWeeklyCapacityHours}h < ${params.maxWeeklyHours}h`,
    };
  }

  return {
    consistent: true,
    workDaysPerWeek,
    theoreticalWeeklyCapacityHours,
    effectiveNote: `Compatível: ${workDaysPerWeek} dias × ${params.maxDailyHours}h/dia (capacidade ${theoreticalWeeklyCapacityHours}h/sem para teto ${params.maxWeeklyHours}h/sem).`,
  };
}

export function describeNormativeTransitionsInPeriod(
  startDate: string,
  endDate: string
): {
  transitions: string[];
  phasesInPeriod: string[];
  crossesNormativeDate: boolean;
} {
  if (!startDate || !endDate || startDate > endDate) {
    return { transitions: [], phasesInPeriod: [], crossesNormativeDate: false };
  }
  const transitions: string[] = [];
  const phasesInPeriod: string[] = [];

  if (startDate <= '2026-12-15') {
    phasesInPeriod.push('Até 15/12/2026: Regime Base CLT (teto 44h/sem · 8h/dia)');
  }
  if (startDate <= '2027-12-15' && endDate >= '2026-12-16') {
    phasesInPeriod.push('De 16/12/2026 a 15/12/2027: Portaria MTE nº 2.041/2026 Fase 1 (teto 42h/sem · 8h/dia · 2 RSR de 24h)');
  }
  if (endDate >= '2027-12-16') {
    phasesInPeriod.push('A partir de 16/12/2027: Portaria MTE nº 2.041/2026 Fase 2 (teto 40h/sem · 8h/dia · 2 RSR de 24h)');
  }

  if (startDate <= '2026-12-15' && endDate >= '2026-12-16') {
    transitions.push(
      'Transição normativa em 16/12/2026 dentro do período: o limite semanal cai de 44h para 42h e os 2 repousos semanais passam a ser obrigatórios (Portaria MTE nº 2.041/2026).'
    );
  }
  if (startDate <= '2027-12-15' && endDate >= '2027-12-16') {
    transitions.push(
      'Transição normativa em 16/12/2027 dentro do período: o limite semanal cai de 42h para 40h (Portaria MTE nº 2.041/2026).'
    );
  }

  return {
    transitions,
    phasesInPeriod,
    crossesNormativeDate: transitions.length > 0,
  };
}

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
      minInterShiftRestMinutes: matching.minInterShiftRestMinutes,
      minBreakMinutesForOver6h: matching.minBreakMinutesForOver6h ?? 60,
      maxConsecutiveWorkDays: matching.maxConsecutiveWorkDays ?? 6,
      weeklyRestDaysRequired: matching.weeklyRestDaysRequired,
      requiresTwoRestDays: matching.weeklyRestDaysRequired >= 2,
      ruleVersion: matching,
    };
  }

  if (referenceDate >= '2027-12-16') {
    return {
      phaseLabel: 'Cenário 40h semanais (pendente de validação jurídica)',
      weeklyLimitMinutes: 2400,
      dailyLimitMinutes: 480,
      minInterShiftRestMinutes: 660,
      minBreakMinutesForOver6h: 60,
      maxConsecutiveWorkDays: 6,
      weeklyRestDaysRequired: 2,
      requiresTwoRestDays: true,
      ruleVersion: null,
    };
  }
  if (referenceDate >= '2026-12-16') {
    return {
      phaseLabel: 'Cenário 42h semanais (pendente de validação jurídica)',
      weeklyLimitMinutes: 2520,
      dailyLimitMinutes: 480,
      minInterShiftRestMinutes: 660,
      minBreakMinutesForOver6h: 60,
      maxConsecutiveWorkDays: 6,
      weeklyRestDaysRequired: 2,
      requiresTwoRestDays: true,
      ruleVersion: null,
    };
  }
  return {
    phaseLabel: 'Regime Base CLT: 8h diárias / até 44h semanais',
    weeklyLimitMinutes: 2640,
    dailyLimitMinutes: 480,
    minInterShiftRestMinutes: 660,
    minBreakMinutesForOver6h: 60,
    maxConsecutiveWorkDays: 6,
    weeklyRestDaysRequired: 2,
    requiresTwoRestDays: true,
    ruleVersion: null,
  };
}

const DAY_KEYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;

export function getOperatingWindowForDate(
  dateStr: string,
  operatingHours: UnitOperatingHour[],
  specialDates?: UnitSpecialDate[]
): { isClosed: boolean; openTime: string | null; closeTime: string | null; closesNextDay: boolean } {
  const sp = specialDates?.find((s) => s.specialDate === dateStr);
  if (sp) {
    return {
      isClosed: sp.isClosed,
      openTime: sp.openTime,
      closeTime: sp.closeTime,
      closesNextDay: sp.closesNextDay,
    };
  }
  const utcDay = new Date(dateStr + 'T12:00:00Z').getUTCDay();
  const key = DAY_KEYS[utcDay];
  const oh = operatingHours.find((h) => h.dayType === key);
  if (!oh) {
    return { isClosed: false, openTime: null, closeTime: null, closesNextDay: false };
  }
  return {
    isClosed: oh.isClosed,
    openTime: oh.openTime,
    closeTime: oh.closeTime,
    closesNextDay: oh.closesNextDay,
  };
}

export function getWeekTransitionPhase(weekDates: string[], rules: LaborRuleVersion[]) {
  const phases = weekDates.map((d) => getActiveTransitionPhase(d, rules));
  if (phases.length === 0) return getActiveTransitionPhase('2026-12-21', rules);
  return phases.reduce((strictest, curr) =>
    curr.weeklyLimitMinutes < strictest.weeklyLimitMinutes ? curr : strictest
  );
}

export function validateScheduleCompliance(params: {
  assignments: ScheduleAssignment[];
  employees: Employee[];
  rules: LaborRuleVersion[];
  dates: string[];
  operatingHours?: UnitOperatingHour[];
  specialDates?: UnitSpecialDate[];
  sundayRule?: '1_in_3' | 'alternate' | 'none';
  previousPeriodLastRestByEmployee?: Record<string, boolean>;
}): ScheduleValidation[] {
  const validations: ScheduleValidation[] = [];
  const empMap = new Map(params.employees.map((e) => [e.id, e]));
  const sortedDates = [...params.dates].sort();
  const refDate = sortedDates[0] || '2026-12-21';
  const basePhase = getActiveTransitionPhase(refDate, params.rules);
  const sundayRule = params.sundayRule || basePhase.ruleVersion?.sundayRule || '1_in_3';

  // Emit unique pending_legal_validation rule notice across all dates in period
  const seenRuleNotices = new Set<string>();
  for (const d of sortedDates) {
    const p = getActiveTransitionPhase(d, params.rules);
    if (p.ruleVersion && p.ruleVersion.validationStatus === 'pending_legal_validation') {
      if (!seenRuleNotices.has(p.ruleVersion.ruleCode)) {
        seenRuleNotices.add(p.ruleVersion.ruleCode);
        validations.push({
          severity: 'pending_legal_validation',
          ruleCategory: 'legal',
          ruleCode: p.ruleVersion.ruleCode,
          message: `Regra "${p.ruleVersion.title}" (${p.ruleVersion.normativeSource}) está pendente de validação jurídica formal — não representa homologação legal definitiva.`,
          suggestedFix: 'Confirmar acordo ou convenção coletiva aplicável antes da homologação definitiva.',
          resolved: false,
        });
      }
    }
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

    // 0. Mandatory rule: Non-consecutive rest days (including week seams, holidays, and prior period boundary)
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
        message: `${emp.fullName} (${list[0].workDate}): folga no primeiro dia gera folgas consecutivas com o último dia do período anterior (regra obrigatória de folgas não consecutivas).`,
        suggestedFix: 'Mover a folga do primeiro dia do período para um dia não adjacente.',
        resolved: false,
      });
    }

    for (let i = 0; i < list.length; i++) {
      const curr = list[i];
      if (i > 0) {
        const prev = list[i - 1];
        const prevMs = Date.parse(prev.workDate + 'T00:00:00Z');
        const currMs = Date.parse(curr.workDate + 'T00:00:00Z');
        const dayDiff = Math.round((currMs - prevMs) / 86400000);
        if (
          dayDiff === 1 &&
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
            suggestedFix: 'Alterar uma das duas folgas para outro dia da semana com ao menos 1 dia trabalhado entre elas.',
            resolved: false,
          });
        }
      }

      // Check 35h continuous rest around rest day (24h DSR + 11h Art. 66 CLT)
      if (isRestAssignmentType(curr.assignmentType) && i > 0 && i + 1 < list.length) {
        const before = list[i - 1];
        const after = list[i + 1];
        if (
          before.assignmentType === 'work' &&
          after.assignmentType === 'work' &&
          before.shiftStart &&
          before.shiftEnd &&
          after.shiftStart
        ) {
          const bDiff = Math.round(
            (Date.parse(curr.workDate + 'T00:00:00Z') - Date.parse(before.workDate + 'T00:00:00Z')) / 86400000
          );
          const aDiff = Math.round(
            (Date.parse(after.workDate + 'T00:00:00Z') - Date.parse(curr.workDate + 'T00:00:00Z')) / 86400000
          );
          if (bDiff === 1 && aDiff === 1) {
            const bStart = parseTimeToMinutes(before.shiftStart) ?? 0;
            let bEnd = parseTimeToMinutes(before.shiftEnd) ?? 0;
            if (bEnd <= bStart) bEnd += 1440;
            const aStart = (parseTimeToMinutes(after.shiftStart) ?? 0) + 2880;
            const totalRestGap = aStart - bEnd;
            if (totalRestGap < 2100) {
              // 35h = 2100 min
              validations.push({
                employeeId: emp.id,
                employeeName: emp.fullName,
                sectorName: emp.sectorName || null,
                workDate: curr.workDate,
                severity: 'warning',
                ruleCategory: 'legal',
                ruleCode: 'CLT-DSR-35H-CHECK',
                message: `${emp.fullName} (${curr.workDate}): descanso total ao redor da folga é de ${(totalRestGap / 60).toFixed(1)}h (abaixo de 35h = 24h DSR + 11h entrejornada).`,
                suggestedFix: 'Atrasar a entrada após a folga ou antecipar a saída anterior para atingir 35h contínuas.',
                resolved: false,
              });
            }
          }
        }
      }

      if (curr.assignmentType !== 'work') continue;
      const datePhase = getActiveTransitionPhase(curr.workDate, params.rules);
      const minInterShift = datePhase.minInterShiftRestMinutes;
      const minBreakOver6h = datePhase.minBreakMinutesForOver6h;

      // 1. Store closed & operating hours boundary check
      if (params.operatingHours && params.operatingHours.length > 0) {
        const win = getOperatingWindowForDate(
          curr.workDate,
          params.operatingHours,
          params.specialDates
        );
        if (win.isClosed) {
          validations.push({
            employeeId: emp.id,
            employeeName: emp.fullName,
            sectorName: emp.sectorName || null,
            workDate: curr.workDate,
            severity: 'mandatory_violation',
            ruleCategory: 'mandatory_operational',
            ruleCode: 'UNIT-CLOSED-SHIFT',
            message: `${emp.fullName} (${curr.workDate}): escalado em dia em que a unidade está fechada.`,
            suggestedFix: 'Converter o dia para Feriado / Loja fechada e redistribuir a jornada em dia aberto.',
            resolved: false,
          });
        } else if (win.openTime && win.closeTime && curr.shiftStart && curr.shiftEnd) {
          const stOpen = parseTimeToMinutes(win.openTime) ?? 0;
          let stClose = parseTimeToMinutes(win.closeTime) ?? 1440;
          if (stClose <= stOpen) stClose += 1440;
          const sMinShift = parseTimeToMinutes(curr.shiftStart) ?? 0;
          let eMinShift = parseTimeToMinutes(curr.shiftEnd) ?? 0;
          if (eMinShift <= sMinShift) eMinShift += 1440;
          if (sMinShift < stOpen - 60 || eMinShift > stClose + 60) {
            validations.push({
              employeeId: emp.id,
              employeeName: emp.fullName,
              sectorName: emp.sectorName || null,
              workDate: curr.workDate,
              severity: 'warning',
              ruleCategory: 'mandatory_operational',
              ruleCode: 'UNIT-OUTSIDE-HOURS',
              message: `${emp.fullName} (${curr.workDate}): turno ${curr.shiftStart}–${curr.shiftEnd} ultrapassa em mais de 1h o horário comercial (${win.openTime}–${win.closeTime}).`,
              suggestedFix: 'Ajustar horário do turno para o período comercial da loja.',
              resolved: false,
            });
          }
        }

        const specialHoliday = params.specialDates?.find(
          (s) =>
            s.specialDate === curr.workDate &&
            !s.isClosed &&
            (s.dateCategory === 'national_holiday' ||
              s.dateCategory === 'state_holiday' ||
              s.dateCategory === 'municipal_holiday')
        );
        if (specialHoliday) {
          validations.push({
            employeeId: emp.id,
            employeeName: emp.fullName,
            sectorName: emp.sectorName || null,
            workDate: curr.workDate,
            severity: 'pending_legal_validation',
            ruleCategory: 'legal',
            ruleCode: 'LEI-10101-ART6A-HOLIDAY',
            message: `${emp.fullName} (${curr.workDate} — ${specialHoliday.description}): trabalho em feriado no comércio exige previsão em Convenção Coletiva e observância à lei municipal (Art. 6º-A, Lei 10.101/2000).`,
            suggestedFix: 'Confirmar autorização em Convenção Coletiva vigente ou conceder folga no feriado.',
            resolved: false,
          });
        }
      }

      // 2. Justified unavailability check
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
          suggestedFix: 'Alocar folga na data de indisponibilidade e realocar trabalho para dia disponível.',
          resolved: false,
        });
      }

      // 3. Individual shift restrictions
      const sMin = parseTimeToMinutes(curr.shiftStart);
      const eMin = parseTimeToMinutes(curr.shiftEnd);
      const utcDay = new Date(curr.workDate + 'T12:00:00Z').getUTCDay();
      if (emp.shiftRestriction === 'no_sundays' && utcDay === 0) {
        validations.push({
          employeeId: emp.id,
          employeeName: emp.fullName,
          sectorName: emp.sectorName || null,
          workDate: curr.workDate,
          severity: 'mandatory_violation',
          ruleCategory: 'mandatory_operational',
          ruleCode: 'EMP-RESTRICTION-SUNDAY',
          message: `${emp.fullName} (${curr.workDate}): possui restrição individual para trabalho aos domingos.`,
          suggestedFix: 'Conceder folga dominical respeitando o limite de folgas não consecutivas.',
          resolved: false,
        });
      }
      const adjE = eMin !== null && sMin !== null && eMin <= sMin ? eMin + 1440 : eMin;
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
          suggestedFix: 'Manter entrada até 09:30 e saída até 17:30 (ou definir horário máximo de saída personalizado).',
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
          suggestedFix: 'Ajustar entrada do turno para a partir das 11:00.',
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

      // Break inside shift check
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
              message: `${emp.fullName} (${curr.workDate}): intervalo ${curr.breakStart}–${curr.breakEnd} está fora da janela do turno (${curr.shiftStart}–${curr.shiftEnd}).`,
              suggestedFix: 'Posicionar o intervalo dentro do horário do turno.',
              resolved: false,
            });
          }
        }
      }

      // 4. Daily hours limit (no >8h without formal compensation agreement)
      const worked = computeWorkedMinutes(curr.shiftStart, curr.shiftEnd, curr.breakMinutes);
      const maxDaily = Math.min(emp.dailyHoursLimit * 60, datePhase.dailyLimitMinutes);

      if (worked > 480 && !emp.hasCompensationAgreement) {
        validations.push({
          employeeId: emp.id,
          employeeName: emp.fullName,
          sectorName: emp.sectorName || null,
          workDate: curr.workDate,
          severity: 'mandatory_violation',
          ruleCategory: 'legal',
          ruleCode: 'CLT-MAX-DAILY-8H',
          message: `${emp.fullName} (${curr.workDate}): jornada de ${(worked / 60).toFixed(2)}h excede 8h diárias sem acordo de compensação.`,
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
          message: `${emp.fullName} (${curr.workDate}): jornada de ${(worked / 60).toFixed(2)}h excede o limite diário configurado de ${(maxDaily / 60).toFixed(1)}h.`,
          suggestedFix: 'Reduzir o turno ou ajustar o limite diário contratual.',
          resolved: false,
        });
      }

      // 5. Intrajornada break check (Art. 71 CLT)
      if (worked > 360 && curr.breakMinutes < minBreakOver6h) {
        validations.push({
          employeeId: emp.id,
          employeeName: emp.fullName,
          sectorName: emp.sectorName || null,
          workDate: curr.workDate,
          severity: 'mandatory_violation',
          ruleCategory: 'legal',
          ruleCode: 'CLT-ART71-BREAK',
          message: `${emp.fullName} (${curr.workDate}): intervalo de ${curr.breakMinutes}min é inferior aos ${minBreakOver6h}min exigidos para >6h.`,
          suggestedFix: `Garantir ao menos ${minBreakOver6h}min de intervalo intrajornada.`,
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
          ruleCode: 'CLT-ART71-BREAK-15M',
          message: `${emp.fullName} (${curr.workDate}): intervalo de ${curr.breakMinutes}min inferior a 15min exigidos para jornada entre 4h e 6h.`,
          suggestedFix: 'Incluir intervalo mínimo de 15min.',
          resolved: false,
        });
      }

      // 6. Inter-shift rest check (Art. 66 CLT: 11h minimum)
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
            if (restMinutes < minInterShift) {
              validations.push({
                employeeId: emp.id,
                employeeName: emp.fullName,
                sectorName: emp.sectorName || null,
                workDate: curr.workDate,
                severity: 'mandatory_violation',
                ruleCategory: 'legal',
                ruleCode: 'CLT-ART66-INTERSHIFT-11H',
                message: `${emp.fullName} (${curr.workDate}): intervalo entrejornadas de ${(restMinutes / 60).toFixed(1)}h é menor que ${(minInterShift / 60).toFixed(1)}h (Art. 66 CLT).`,
                suggestedFix: `Atrasar entrada em ${curr.workDate} ou antecipar saída em ${prev.workDate} para atingir ${minInterShift / 60}h.`,
                resolved: false,
              });
            }
          }
        }
      }
    }

    // 7. Weekly 5x2 & hours check per 7-day block (evaluating per-week normative phase)
    for (let start = 0; start < list.length; start += 7) {
      const week = list.slice(start, start + 7);
      if (week.length < 7) continue;
      const weekPhase = getWeekTransitionPhase(
        week.map((w) => w.workDate),
        params.rules
      );
      const requiredWeeklyRests = weekPhase.weeklyRestDaysRequired;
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
          message: `${emp.fullName}: ${(weeklyWorked / 60).toFixed(1)}h na semana ${week[0].workDate} excede limite de ${(effectiveWeeklyLimit / 60).toFixed(1)}h.`,
          suggestedFix: 'Reduzir jornada semanal para respeitar o teto normativo/contratual.',
          resolved: false,
        });
      }
      if (restDays.length < requiredWeeklyRests) {
        validations.push({
          employeeId: emp.id,
          employeeName: emp.fullName,
          sectorName: emp.sectorName || null,
          workDate: week[0].workDate,
          severity: 'mandatory_violation',
          ruleCategory: 'legal',
          ruleCode: '5X2-TWO-REST-DAYS',
          message: `${emp.fullName}: regime 5x2 exige ${requiredWeeklyRests} folgas semanais (possui ${restDays.length} na semana ${week[0].workDate}).`,
          suggestedFix: 'Alocar 2 folgas não consecutivas na semana.',
          resolved: false,
        });
      }
    }

    // 8. Consecutive workdays check
    const maxConsecDays = basePhase.maxConsecutiveWorkDays;
    let consecutive = 0;
    for (const d of list) {
      if (d.assignmentType === 'work') {
        consecutive++;
        if (consecutive > maxConsecDays) {
          validations.push({
            employeeId: emp.id,
            employeeName: emp.fullName,
            sectorName: emp.sectorName || null,
            workDate: d.workDate,
            severity: 'mandatory_violation',
            ruleCategory: 'legal',
            ruleCode: 'MAX-CONSECUTIVE-6-DAYS',
            message: `${emp.fullName} (${d.workDate}): excede ${maxConsecDays} dias consecutivos trabalhados.`,
            suggestedFix: 'Inserir folga antes do 7º dia consecutivo.',
            resolved: false,
          });
        }
      } else {
        consecutive = 0;
      }
    }

    // 9. Sunday rotation check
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
              sectorName: emp.sectorName || null,
              workDate: win[win.length - 1].workDate,
              severity: 'mandatory_violation',
              ruleCategory: 'legal',
              ruleCode: 'SUNDAY-ROTATION-RULE',
              message: `${emp.fullName}: escalado em ${win.length} domingos consecutivos sem folga dominical.`,
              suggestedFix: 'Conceder folga em um dos domingos do bloco.',
              resolved: false,
            });
          }
        }
      }
    }
  }

  return validations;
}
