import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.ts';
import { AuthRequest, recordAuditLog, requireAuth, requireRoles } from '../auth.ts';
import {
  calculateSectorCoverage,
  defaultWeightsForStrategy,
  finalizeSolution,
  runOptimizationEngine,
} from '../optimizer/engine.ts';
import { computeWorkedMinutes, validateScheduleCompliance } from '../compliance/laborEngine.ts';
import type {
  Employee,
  LaborRuleVersion,
  ScheduleAssignment,
  Sector,
  UnitOperatingHour,
} from '../../src/types/smartshift.ts';

const router = Router();

function enumerateDates(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  let curr = Date.parse(startDate + 'T12:00:00Z');
  const end = Date.parse(endDate + 'T12:00:00Z');
  while (curr <= end && dates.length < 35) {
    dates.push(new Date(curr).toISOString().slice(0, 10));
    curr += 86400000;
  }
  return dates;
}

function loadUnitSchedulingContext(unitId: string, organizationId: string) {
  const db = getDb();
  const sectorRows = db.prepare('SELECT * FROM sectors WHERE unit_id = ? AND active = 1').all(unitId) as Array<
    Record<string, unknown>
  >;
  const reqRows = db
    .prepare(
      `SELECT r.* FROM sector_staffing_requirements r
       JOIN sectors s ON s.id = r.sector_id WHERE s.unit_id = ?`
    )
    .all(unitId) as Array<Record<string, unknown>>;

  const sectors: Sector[] = sectorRows.map((s) => ({
    id: String(s.id),
    unitId: String(s.unit_id),
    code: String(s.code),
    name: String(s.name),
    supervisorName: s.supervisor_name ? String(s.supervisor_name) : null,
    openTime: String(s.open_time),
    closeTime: String(s.close_time),
    active: Boolean(s.active),
    requirements: reqRows
      .filter((r) => String(r.sector_id) === String(s.id))
      .map((r) => ({
        id: String(r.id),
        sectorId: String(r.sector_id),
        dayType: r.day_type as Sector['requirements'][number]['dayType'],
        slotStart: String(r.slot_start),
        slotEnd: String(r.slot_end),
        minStaff: Number(r.min_staff),
        idealStaff: Number(r.ideal_staff),
      })),
  }));

  const empRows = db.prepare('SELECT * FROM employees WHERE unit_id = ? AND active = 1').all(unitId) as Array<
    Record<string, unknown>
  >;
  const employees: Employee[] = empRows.map((e) => ({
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
    currentRestDays: JSON.parse(String(e.current_rest_days || '[]')),
    preferredRestDays: JSON.parse(String(e.preferred_rest_days || '[]')),
    restrictions: JSON.parse(String(e.restrictions || '[]')),
    skills: JSON.parse(String(e.skills || '[]')),
    isDemo: Boolean(e.is_demo),
    active: Boolean(e.active),
  }));

  const ohRows = db.prepare('SELECT * FROM unit_operating_hours WHERE unit_id = ?').all(unitId) as Array<
    Record<string, unknown>
  >;
  const operatingHours: UnitOperatingHour[] = ohRows.map((h) => ({
    id: String(h.id),
    unitId: String(h.unit_id),
    dayType: h.day_type as UnitOperatingHour['dayType'],
    isClosed: Boolean(h.is_closed),
    openTime: h.open_time ? String(h.open_time) : null,
    closeTime: h.close_time ? String(h.close_time) : null,
    closesNextDay: Boolean(h.closes_next_day),
  }));

  const ruleRows = db
    .prepare('SELECT * FROM labor_rule_versions WHERE organization_id = ? ORDER BY effective_from ASC')
    .all(organizationId) as Array<Record<string, unknown>>;

  const laborRules: LaborRuleVersion[] = ruleRows.map((r) => ({
    id: String(r.id),
    organizationId: String(r.organization_id),
    ruleCode: String(r.rule_code),
    title: String(r.title),
    normativeSource: String(r.normative_source),
    articleRef: String(r.article_ref),
    effectiveFrom: String(r.effective_from),
    effectiveTo: r.effective_to ? String(r.effective_to) : null,
    applicability: String(r.applicability),
    maxDailyMinutes: Number(r.max_daily_minutes),
    maxWeeklyMinutes: Number(r.max_weekly_minutes),
    minInterShiftRestMinutes: Number(r.min_inter_shift_rest_minutes),
    weeklyRestDaysRequired: Number(r.weekly_rest_days_required),
    sundayRule: r.sunday_rule as LaborRuleVersion['sundayRule'],
    requiresCompensationInstrumentOver8h: Boolean(r.requires_compensation_over_8h),
    validationStatus: r.validation_status as LaborRuleVersion['validationStatus'],
    validatedBy: r.validated_by ? String(r.validated_by) : null,
    validatedAt: r.validated_at ? String(r.validated_at) : null,
  }));

  return { sectors, employees, operatingHours, laborRules };
}

// List schedule periods & scenarios
router.get('/schedules/periods', requireAuth, (req: AuthRequest, res) => {
  const db = getDb();
  const orgId = req.query.organizationId as string | undefined;
  const unitId = req.query.unitId as string | undefined;

  let sql = `
    SELECT p.*, u.name as unit_name
    FROM schedule_periods p
    JOIN units u ON u.id = p.unit_id
    WHERE 1=1
  `;
  const params: string[] = [];
  if (orgId) {
    sql += ' AND p.organization_id = ?';
    params.push(orgId);
  }
  if (unitId) {
    sql += ' AND p.unit_id = ?';
    params.push(unitId);
  }
  sql += ' ORDER BY p.created_at DESC';

  const periods = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  const scenarios = db
    .prepare(
      `SELECT sc.*, u.name as unit_name
       FROM schedule_scenarios sc
       JOIN units u ON u.id = sc.unit_id
       ORDER BY sc.created_at DESC`
    )
    .all() as Array<Record<string, unknown>>;

  res.json(
    periods.map((p) => ({
      id: p.id,
      organizationId: p.organization_id,
      unitId: p.unit_id,
      unitName: p.unit_name,
      name: p.name,
      startDate: p.start_date,
      endDate: p.end_date,
      status: p.status,
      createdBy: p.created_by,
      createdAt: p.created_at,
      scenarios: scenarios
        .filter((sc) => sc.period_id === p.id)
        .map((sc) => ({
          id: sc.id,
          periodId: sc.period_id,
          unitId: sc.unit_id,
          unitName: sc.unit_name,
          name: sc.name,
          strategy: sc.strategy,
          weights: JSON.parse(String(sc.weights || '{}')),
          engineStatus: sc.engine_status,
          engineUsed: sc.engine_used,
          summaryMetrics: JSON.parse(String(sc.summary_metrics || '{}')),
          infeasibilityReport: sc.infeasibility_report
            ? JSON.parse(String(sc.infeasibility_report))
            : null,
          isSelected: Boolean(sc.is_selected),
          createdAt: sc.created_at,
        })),
    }))
  );
});

// Run 5x2 optimization & create/update scenario
const runOptimizeSchema = z.object({
  organizationId: z.string().min(1),
  unitId: z.string().min(1),
  periodId: z.string().optional(),
  periodName: z.string().min(2).max(120).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  scenarioName: z.string().min(2).max(120),
  strategy: z.enum(['coverage_first', 'fairness_first', 'preserve_current', 'peak_reinforcement']),
  weights: z
    .object({
      coverage: z.number().min(0).max(200),
      fairness: z.number().min(0).max(200),
      preserveCurrent: z.number().min(0).max(200),
      peakReinforcement: z.number().min(0).max(200),
    })
    .optional(),
});

router.post(
  '/schedules/optimize',
  requireAuth,
  requireRoles(['admin_geral', 'gestor_rh', 'gerente_regional', 'gerente_unidade']),
  async (req: AuthRequest, res) => {
    const parsed = runOptimizeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Parâmetros inválidos para geração da escala.' });
    }
    const d = parsed.data;
    const db = getDb();

    let periodId = d.periodId;
    if (!periodId) {
      periodId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO schedule_periods (id, organization_id, unit_id, name, start_date, end_date, status, created_by)
         VALUES (?, ?, ?, ?, ?, ?, 'simulating', ?)`
      ).run(
        periodId,
        d.organizationId,
        d.unitId,
        d.periodName || `Escala ${d.startDate} a ${d.endDate}`,
        d.startDate,
        d.endDate,
        req.user!.email
      );
    }

    const dates = enumerateDates(d.startDate, d.endDate);
    const ctx = loadUnitSchedulingContext(d.unitId, d.organizationId);
    const scenarioId = crypto.randomUUID();
    const weights = { ...defaultWeightsForStrategy(d.strategy), ...d.weights };

    const result = await runOptimizationEngine({
      unitId: d.unitId,
      scenarioId,
      dates,
      sectors: ctx.sectors,
      employees: ctx.employees,
      operatingHours: ctx.operatingHours,
      laborRules: ctx.laborRules,
      strategy: d.strategy,
      weights,
    });

    db.prepare(
      `INSERT INTO schedule_scenarios (
        id, period_id, unit_id, name, strategy, weights, engine_status,
        engine_used, summary_metrics, infeasibility_report, is_selected
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
    ).run(
      scenarioId,
      periodId,
      d.unitId,
      d.scenarioName,
      d.strategy,
      JSON.stringify(weights),
      result.status,
      result.engineUsed,
      JSON.stringify(result.metrics),
      result.infeasibilityReport ? JSON.stringify(result.infeasibilityReport) : null
    );

    const insAssign = db.prepare(
      `INSERT INTO schedule_assignments (
        id, scenario_id, employee_id, sector_id, work_date, assignment_type,
        shift_start, shift_end, break_start, break_end, break_minutes, worked_minutes, is_manual_override
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const a of result.assignments) {
      insAssign.run(
        a.id,
        scenarioId,
        a.employeeId,
        a.sectorId,
        a.workDate,
        a.assignmentType,
        a.shiftStart,
        a.shiftEnd,
        a.breakStart,
        a.breakEnd,
        a.breakMinutes,
        a.workedMinutes,
        a.isManualOverride ? 1 : 0
      );
    }

    const insVal = db.prepare(
      `INSERT INTO schedule_validations (id, scenario_id, employee_id, employee_name, work_date, severity, rule_code, message, resolved)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`
    );
    for (const v of result.validations) {
      insVal.run(
        crypto.randomUUID(),
        scenarioId,
        v.employeeId || null,
        v.employeeName || null,
        v.workDate || null,
        v.severity,
        v.ruleCode,
        v.message
      );
    }

    recordAuditLog({
      organizationId: d.organizationId,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      entityType: 'schedule_scenario',
      entityId: scenarioId,
      action: 'optimized',
      newValue: { strategy: d.strategy, status: result.status, metrics: result.metrics },
    });

    res.status(201).json({
      periodId,
      scenarioId,
      status: result.status,
      engineUsed: result.engineUsed,
      summaryMetrics: result.metrics,
      infeasibilityReport: result.infeasibilityReport,
      validations: result.validations,
    });
  }
);

// Get full scenario details (assignments, coverage at requested granularity, validations)
router.get('/schedules/scenarios/:scenarioId', requireAuth, (req: AuthRequest, res) => {
  const scenarioId = String(req.params.scenarioId);
  const gran = Number(req.query.granularity || 60) as 15 | 30 | 60;
  const db = getDb();

  const sc = db
    .prepare(
      `SELECT sc.*, p.start_date, p.end_date, p.organization_id, p.status as period_status, u.name as unit_name
       FROM schedule_scenarios sc
       JOIN schedule_periods p ON p.id = sc.period_id
       JOIN units u ON u.id = sc.unit_id
       WHERE sc.id = ?`
    )
    .get(scenarioId) as Record<string, unknown> | undefined;

  if (!sc) return res.status(404).json({ error: 'Cenário não encontrado.' });

  const assignRows = db
    .prepare(
      `SELECT a.*, e.full_name as employee_name, e.registration_code, s.name as sector_name
       FROM schedule_assignments a
       JOIN employees e ON e.id = a.employee_id
       JOIN sectors s ON s.id = a.sector_id
       WHERE a.scenario_id = ?
       ORDER BY e.full_name ASC, a.work_date ASC`
    )
    .all(scenarioId) as Array<Record<string, unknown>>;

  const assignments: ScheduleAssignment[] = assignRows.map((a) => ({
    id: String(a.id),
    scenarioId: String(a.scenario_id),
    employeeId: String(a.employee_id),
    employeeName: String(a.employee_name),
    registrationCode: String(a.registration_code),
    sectorId: String(a.sector_id),
    sectorName: String(a.sector_name),
    workDate: String(a.work_date),
    assignmentType: a.assignment_type as ScheduleAssignment['assignmentType'],
    shiftStart: a.shift_start ? String(a.shift_start) : null,
    shiftEnd: a.shift_end ? String(a.shift_end) : null,
    breakStart: a.break_start ? String(a.break_start) : null,
    breakEnd: a.break_end ? String(a.break_end) : null,
    breakMinutes: Number(a.break_minutes),
    workedMinutes: Number(a.worked_minutes),
    isManualOverride: Boolean(a.is_manual_override),
  }));

  const validations = db
    .prepare('SELECT * FROM schedule_validations WHERE scenario_id = ?')
    .all(scenarioId) as Array<Record<string, unknown>>;

  const ctx = loadUnitSchedulingContext(String(sc.unit_id), String(sc.organization_id));
  const dates = enumerateDates(String(sc.start_date), String(sc.end_date));
  const coverage = calculateSectorCoverage({
    dates,
    sectors: ctx.sectors,
    assignments,
    granularityMinutes: gran === 15 || gran === 30 ? gran : 60,
  });

  res.json({
    id: sc.id,
    periodId: sc.period_id,
    periodStatus: sc.period_status,
    organizationId: sc.organization_id,
    unitId: sc.unit_id,
    unitName: sc.unit_name,
    startDate: sc.start_date,
    endDate: sc.end_date,
    name: sc.name,
    strategy: sc.strategy,
    weights: JSON.parse(String(sc.weights || '{}')),
    engineStatus: sc.engine_status,
    engineUsed: sc.engine_used,
    summaryMetrics: JSON.parse(String(sc.summary_metrics || '{}')),
    infeasibilityReport: sc.infeasibility_report ? JSON.parse(String(sc.infeasibility_report)) : null,
    isSelected: Boolean(sc.is_selected),
    createdAt: sc.created_at,
    assignments,
    coverage,
    validations: validations.map((v) => ({
      id: v.id,
      scenarioId: v.scenario_id,
      employeeId: v.employee_id,
      employeeName: v.employee_name,
      workDate: v.work_date,
      severity: v.severity,
      ruleCode: v.rule_code,
      message: v.message,
      resolved: Boolean(v.resolved),
    })),
  });
});

// Duplicate or delete scenario
router.post('/schedules/scenarios/:scenarioId/duplicate', requireAuth, (req: AuthRequest, res) => {
  const sourceId = String(req.params.scenarioId);
  const db = getDb();
  const sc = db.prepare('SELECT * FROM schedule_scenarios WHERE id = ?').get(sourceId) as
    | Record<string, unknown>
    | undefined;
  if (!sc) return res.status(404).json({ error: 'Cenário não encontrado.' });

  const newId = crypto.randomUUID();
  db.prepare(
    `INSERT INTO schedule_scenarios (id, period_id, unit_id, name, strategy, weights, engine_status, engine_used, summary_metrics, infeasibility_report, is_selected)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
  ).run(
    newId,
    String(sc.period_id),
    String(sc.unit_id),
    `${String(sc.name)} (Cópia)`,
    String(sc.strategy),
    String(sc.weights || '{}'),
    String(sc.engine_status),
    String(sc.engine_used),
    String(sc.summary_metrics || '{}'),
    sc.infeasibility_report ? String(sc.infeasibility_report) : null
  );

  const assigns = db.prepare('SELECT * FROM schedule_assignments WHERE scenario_id = ?').all(sourceId) as Array<
    Record<string, unknown>
  >;
  const ins = db.prepare(
    `INSERT INTO schedule_assignments (id, scenario_id, employee_id, sector_id, work_date, assignment_type, shift_start, shift_end, break_start, break_end, break_minutes, worked_minutes, is_manual_override)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const a of assigns) {
    ins.run(
      crypto.randomUUID(),
      newId,
      String(a.employee_id),
      String(a.sector_id),
      String(a.work_date),
      String(a.assignment_type),
      a.shift_start ? String(a.shift_start) : null,
      a.shift_end ? String(a.shift_end) : null,
      a.break_start ? String(a.break_start) : null,
      a.break_end ? String(a.break_end) : null,
      Number(a.break_minutes || 0),
      Number(a.worked_minutes || 0),
      Number(a.is_manual_override || 0)
    );
  }

  res.status(201).json({ id: newId });
});

router.delete('/schedules/scenarios/:scenarioId', requireAuth, (req: AuthRequest, res) => {
  const db = getDb();
  db.prepare('DELETE FROM schedule_scenarios WHERE id = ?').run(String(req.params.scenarioId));
  res.json({ ok: true });
});

// Manual schedule edit + automatic re-validation + audit log
const updateAssignmentSchema = z.object({
  assignmentType: z.enum(['work', 'rest', 'vacation', 'absence', 'holiday_off']),
  shiftStart: z.string().nullable(),
  shiftEnd: z.string().nullable(),
  breakStart: z.string().nullable(),
  breakEnd: z.string().nullable(),
  breakMinutes: z.number().int().min(0).max(180).default(60),
});

router.put(
  '/schedules/assignments/:assignmentId',
  requireAuth,
  requireRoles(['admin_geral', 'gestor_rh', 'gerente_regional', 'gerente_unidade', 'supervisor_setor']),
  (req: AuthRequest, res) => {
    const assignmentId = String(req.params.assignmentId);
    const parsed = updateAssignmentSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Dados inválidos para edição de turno.' });

    const db = getDb();
    const existing = db.prepare('SELECT * FROM schedule_assignments WHERE id = ?').get(assignmentId) as
      | Record<string, unknown>
      | undefined;
    if (!existing) return res.status(404).json({ error: 'Alocação não encontrada.' });

    const sc = db
      .prepare(
        `SELECT sc.*, p.start_date, p.end_date, p.organization_id
         FROM schedule_scenarios sc JOIN schedule_periods p ON p.id = sc.period_id
         WHERE sc.id = ?`
      )
      .get(String(existing.scenario_id)) as Record<string, unknown>;

    const d = parsed.data;
    const workedMinutes =
      d.assignmentType === 'work' ? computeWorkedMinutes(d.shiftStart, d.shiftEnd, d.breakMinutes) : 0;

    db.prepare(
      `UPDATE schedule_assignments SET
        assignment_type = ?, shift_start = ?, shift_end = ?,
        break_start = ?, break_end = ?, break_minutes = ?,
        worked_minutes = ?, is_manual_override = 1
       WHERE id = ?`
    ).run(
      d.assignmentType,
      d.assignmentType === 'work' ? d.shiftStart : null,
      d.assignmentType === 'work' ? d.shiftEnd : null,
      d.assignmentType === 'work' ? d.breakStart : null,
      d.assignmentType === 'work' ? d.breakEnd : null,
      d.assignmentType === 'work' ? d.breakMinutes : 0,
      workedMinutes,
      assignmentId
    );

    // Re-validate entire scenario!
    const allAssignRows = db
      .prepare('SELECT * FROM schedule_assignments WHERE scenario_id = ?')
      .all(String(existing.scenario_id)) as Array<Record<string, unknown>>;

    const ctx = loadUnitSchedulingContext(String(sc.unit_id), String(sc.organization_id));
    const dates = enumerateDates(String(sc.start_date), String(sc.end_date));

    const assignments: ScheduleAssignment[] = allAssignRows.map((a) => ({
      id: String(a.id),
      scenarioId: String(a.scenario_id),
      employeeId: String(a.employee_id),
      sectorId: String(a.sector_id),
      workDate: String(a.work_date),
      assignmentType: a.assignment_type as ScheduleAssignment['assignmentType'],
      shiftStart: a.shift_start ? String(a.shift_start) : null,
      shiftEnd: a.shift_end ? String(a.shift_end) : null,
      breakStart: a.break_start ? String(a.break_start) : null,
      breakEnd: a.break_end ? String(a.break_end) : null,
      breakMinutes: Number(a.break_minutes),
      workedMinutes: Number(a.worked_minutes),
      isManualOverride: Boolean(a.is_manual_override),
    }));

    const finalized = finalizeSolution(
      {
        unitId: String(sc.unit_id),
        scenarioId: String(sc.id),
        dates,
        sectors: ctx.sectors,
        employees: ctx.employees,
        operatingHours: ctx.operatingHours,
        laborRules: ctx.laborRules,
        strategy: 'preserve_current',
      },
      assignments,
      String(sc.engine_used)
    );

    db.prepare('DELETE FROM schedule_validations WHERE scenario_id = ?').run(String(sc.id));
    const insVal = db.prepare(
      `INSERT INTO schedule_validations (id, scenario_id, employee_id, employee_name, work_date, severity, rule_code, message, resolved)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`
    );
    for (const v of finalized.validations) {
      insVal.run(
        crypto.randomUUID(),
        String(sc.id),
        v.employeeId || null,
        v.employeeName || null,
        v.workDate || null,
        v.severity,
        v.ruleCode,
        v.message
      );
    }

    db.prepare('UPDATE schedule_scenarios SET summary_metrics = ? WHERE id = ?').run(
      JSON.stringify(finalized.metrics),
      String(sc.id)
    );

    recordAuditLog({
      organizationId: String(sc.organization_id),
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      entityType: 'schedule_assignment',
      entityId: assignmentId,
      action: 'manual_override',
      previousValue: {
        assignmentType: existing.assignment_type,
        shiftStart: existing.shift_start,
        shiftEnd: existing.shift_end,
      },
      newValue: d,
    });

    res.json({
      ok: true,
      validations: finalized.validations,
      summaryMetrics: finalized.metrics,
    });
  }
);

// Labor Compliance Rules & Collective Agreements
router.get('/compliance/rules', requireAuth, (req: AuthRequest, res) => {
  const orgId = (req.query.organizationId as string) || req.user!.organizationId;
  const db = getDb();
  const rules = db
    .prepare('SELECT * FROM labor_rule_versions WHERE organization_id = ? ORDER BY effective_from ASC')
    .all(orgId);
  const agreements = db
    .prepare('SELECT * FROM collective_agreements WHERE organization_id = ? ORDER BY effective_from DESC')
    .all(orgId);
  res.json({ rules, agreements });
});

router.post(
  '/compliance/rules/:ruleId/homologate',
  requireAuth,
  requireRoles(['admin_geral', 'gestor_rh']),
  (req: AuthRequest, res) => {
    const ruleId = String(req.params.ruleId);
    const db = getDb();
    db.prepare(
      `UPDATE labor_rule_versions SET validation_status = 'homologated', validated_by = ?, validated_at = datetime('now') WHERE id = ?`
    ).run(req.user!.email, ruleId);

    recordAuditLog({
      organizationId: req.user!.organizationId,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      entityType: 'labor_rule_version',
      entityId: ruleId,
      action: 'homologated',
    });
    res.json({ ok: true });
  }
);

router.post(
  '/compliance/agreements',
  requireAuth,
  requireRoles(['admin_geral', 'gestor_rh']),
  (req: AuthRequest, res) => {
    const schema = z.object({
      organizationId: z.string().min(1),
      title: z.string().min(3),
      unionName: z.string().min(2),
      city: z.string().optional(),
      state: z.string().optional(),
      allowsDailyCompensation: z.boolean(),
      maxDailyMinutes: z.number().int().min(360).max(600),
      effectiveFrom: z.string(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Dados inválidos para acordo coletivo.' });

    const d = parsed.data;
    const db = getDb();
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO collective_agreements (id, organization_id, title, union_name, city, state, allows_daily_compensation, max_daily_minutes, effective_from, validation_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'homologated')`
    ).run(
      id,
      d.organizationId,
      d.title,
      d.unionName,
      d.city || null,
      d.state || null,
      d.allowsDailyCompensation ? 1 : 0,
      d.maxDailyMinutes,
      d.effectiveFrom
    );
    res.status(201).json({ id, ...d });
  }
);

// Approval & Publication Workflow (blocks publication on mandatory violations!)
router.get('/approvals', requireAuth, (req: AuthRequest, res) => {
  const orgId = req.query.organizationId as string | undefined;
  const db = getDb();
  const approvals = db.prepare('SELECT * FROM schedule_approvals ORDER BY created_at DESC LIMIT 50').all();
  const publications = db
    .prepare(
      `SELECT pub.*, p.name as period_name, u.name as unit_name
       FROM schedule_publications pub
       JOIN schedule_periods p ON p.id = pub.period_id
       JOIN units u ON u.id = p.unit_id
       ${orgId ? 'WHERE p.organization_id = ?' : ''}
       ORDER BY pub.published_at DESC`
    )
    .all(...(orgId ? [orgId] : []));
  res.json({ approvals, publications });
});

router.post(
  '/schedules/periods/:periodId/transition',
  requireAuth,
  requireRoles(['admin_geral', 'gestor_rh', 'gerente_regional', 'gerente_unidade']),
  (req: AuthRequest, res) => {
    const periodId = String(req.params.periodId);
    const schema = z.object({
      scenarioId: z.string().min(1),
      action: z.enum(['submitted', 'validated', 'approved', 'rejected', 'published']),
      comments: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Transição inválida.' });

    const d = parsed.data;
    const db = getDb();
    const period = db.prepare('SELECT * FROM schedule_periods WHERE id = ?').get(periodId) as
      | Record<string, unknown>
      | undefined;
    if (!period) return res.status(404).json({ error: 'Período não encontrado.' });

    if (d.action === 'published') {
      const violations = db
        .prepare(
          "SELECT COUNT(*) as cnt FROM schedule_validations WHERE scenario_id = ? AND severity = 'mandatory_violation' AND resolved = 0"
        )
        .get(d.scenarioId) as { cnt: number };

      if (violations.cnt > 0) {
        return res.status(422).json({
          error: `Publicação bloqueada: existem ${violations.cnt} violação(ões) trabalhista(s) obrigatória(s) não resolvida(s).`,
        });
      }
    }

    const statusMap: Record<string, string> = {
      submitted: 'simulating',
      validated: 'validated',
      approved: 'approved',
      rejected: 'draft',
      published: 'published',
    };

    db.prepare('UPDATE schedule_periods SET status = ? WHERE id = ?').run(statusMap[d.action], periodId);
    db.prepare(
      `INSERT INTO schedule_approvals (id, period_id, scenario_id, action, actor_email, actor_role, comments)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      periodId,
      d.scenarioId,
      d.action,
      req.user!.email,
      req.user!.role,
      d.comments || null
    );

    if (d.action === 'published') {
      const prevPub = db
        .prepare('SELECT COALESCE(MAX(version_number), 0) as max_v FROM schedule_publications WHERE period_id = ?')
        .get(periodId) as { max_v: number };

      db.prepare(
        `INSERT INTO schedule_publications (id, period_id, scenario_id, version_number, valid_from, valid_to, published_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        crypto.randomUUID(),
        periodId,
        d.scenarioId,
        prevPub.max_v + 1,
        String(period.start_date),
        String(period.end_date),
        req.user!.email
      );
    }

    recordAuditLog({
      organizationId: String(period.organization_id),
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      entityType: 'schedule_period',
      entityId: periodId,
      action: d.action,
      newValue: { scenarioId: d.scenarioId, comments: d.comments },
    });

    res.json({ ok: true, newStatus: statusMap[d.action] });
  }
);

export default router;
