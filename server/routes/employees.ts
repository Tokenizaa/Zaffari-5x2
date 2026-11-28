import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.ts';
import { AuthRequest, canUserAccessUnit, recordAuditLog, requireAuth, requireRoles } from '../auth.ts';

const router = Router();

router.get('/employees', requireAuth, (req: AuthRequest, res) => {
  const db = getDb();
  const orgId = req.query.organizationId as string | undefined;
  const unitId = req.query.unitId as string | undefined;
  const sectorId = req.query.sectorId as string | undefined;
  const search = (req.query.search as string | undefined)?.trim().toLowerCase();

  let sql = `
    SELECT e.*, u.name as unit_name, s.name as sector_name
    FROM employees e
    JOIN units u ON u.id = e.unit_id
    JOIN sectors s ON s.id = e.sector_id
    WHERE e.active = 1
  `;
  const params: string[] = [];
  if (orgId) {
    sql += ' AND e.organization_id = ?';
    params.push(orgId);
  }
  if (unitId) {
    sql += ' AND e.unit_id = ?';
    params.push(unitId);
  }
  if (sectorId) {
    sql += ' AND e.sector_id = ?';
    params.push(sectorId);
  }
  sql += ' ORDER BY e.full_name ASC';

  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;

  const mapped = rows
    .filter((r) => canUserAccessUnit(req.user!, String(r.unit_id)))
    .filter((r) => {
      if (!search) return true;
      return (
        String(r.full_name).toLowerCase().includes(search) ||
        String(r.registration_code).toLowerCase().includes(search) ||
        String(r.role_title).toLowerCase().includes(search)
      );
    })
    .map((r) => ({
      id: r.id,
      organizationId: r.organization_id,
      unitId: r.unit_id,
      unitName: r.unit_name,
      sectorId: r.sector_id,
      sectorName: r.sector_name,
      registrationCode: r.registration_code,
      fullName: r.full_name,
      roleTitle: r.role_title,
      jobFunction: r.job_function,
      contractType: r.contract_type,
      weeklyHoursLimit: Number(r.weekly_hours_limit),
      dailyHoursLimit: Number(r.daily_hours_limit),
      hasCompensationAgreement: Boolean(r.has_compensation_agreement),
      habitualStart: r.habitual_start,
      habitualEnd: r.habitual_end,
      breakMinutes: Number(r.break_minutes),
      currentRegime: r.current_regime,
      currentRestDays: JSON.parse(String(r.current_rest_days || '[]')),
      preferredRestDays: JSON.parse(String(r.preferred_rest_days || '[]')),
      restrictions: JSON.parse(String(r.restrictions || '[]')),
      skills: JSON.parse(String(r.skills || '[]')),
      admissionDate: r.admission_date,
      isDemo: Boolean(r.is_demo),
      active: Boolean(r.active),
    }));

  res.json(mapped);
});

const employeeSchema = z.object({
  organizationId: z.string().min(1),
  unitId: z.string().min(1),
  sectorId: z.string().min(1),
  registrationCode: z.string().min(1).max(40),
  fullName: z.string().min(2).max(160),
  roleTitle: z.string().min(2).max(120),
  jobFunction: z.string().max(120).optional(),
  contractType: z.string().default('CLT Padrão'),
  weeklyHoursLimit: z.number().min(10).max(44).default(42),
  dailyHoursLimit: z.number().min(4).max(10).default(8),
  hasCompensationAgreement: z.boolean().default(false),
  habitualStart: z.string().regex(/^\d{2}:\d{2}$/),
  habitualEnd: z.string().regex(/^\d{2}:\d{2}$/),
  breakMinutes: z.number().int().min(0).max(180).default(60),
  currentRegime: z.string().default('6x1'),
  preferredRestDays: z.array(z.number().int().min(0).max(6)).default([]),
});

router.post(
  '/employees',
  requireAuth,
  requireRoles(['admin_geral', 'gestor_rh', 'gerente_regional', 'gerente_unidade']),
  (req: AuthRequest, res) => {
    const parsed = employeeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Dados inválidos para cadastro de funcionário.' });
    }
    const d = parsed.data;
    const db = getDb();
    const id = crypto.randomUUID();
    try {
      db.prepare(
        `INSERT INTO employees (
          id, organization_id, unit_id, sector_id, registration_code, full_name,
          role_title, job_function, contract_type, weekly_hours_limit, daily_hours_limit,
          has_compensation_agreement, habitual_start, habitual_end, break_minutes,
          current_regime, preferred_rest_days, is_demo
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
      ).run(
        id,
        d.organizationId,
        d.unitId,
        d.sectorId,
        d.registrationCode,
        d.fullName,
        d.roleTitle,
        d.jobFunction || d.roleTitle,
        d.contractType,
        d.weeklyHoursLimit,
        d.dailyHoursLimit,
        d.hasCompensationAgreement ? 1 : 0,
        d.habitualStart,
        d.habitualEnd,
        d.breakMinutes,
        d.currentRegime,
        JSON.stringify(d.preferredRestDays)
      );

      recordAuditLog({
        organizationId: d.organizationId,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        entityType: 'employee',
        entityId: id,
        action: 'created',
        newValue: d,
      });

      res.status(201).json({ id, ...d });
    } catch {
      res.status(409).json({ error: 'Matrícula já existente nesta organização.' });
    }
  }
);

// Bulk import validated rows from XLSX/CSV Importer
const bulkImportSchema = z.object({
  organizationId: z.string().min(1),
  unitId: z.string().min(1),
  fileName: z.string().min(1),
  sheetName: z.string().min(1),
  overwriteExisting: z.boolean().default(false),
  columnMapping: z.record(z.string(), z.string()),
  saveTemplateName: z.string().optional(),
  rows: z.array(
    z.object({
      registrationCode: z.string().min(1),
      fullName: z.string().min(2),
      sectorName: z.string().min(1),
      roleTitle: z.string().default('Operador de Loja'),
      weeklyHoursLimit: z.number().default(42),
      dailyHoursLimit: z.number().default(8),
      habitualStart: z.string().regex(/^\d{2}:\d{2}$/),
      habitualEnd: z.string().regex(/^\d{2}:\d{2}$/),
      breakMinutes: z.number().int().default(60),
      currentRegime: z.string().default('6x1'),
    })
  ),
});

router.post(
  '/employees/import',
  requireAuth,
  requireRoles(['admin_geral', 'gestor_rh', 'gerente_regional', 'gerente_unidade']),
  (req: AuthRequest, res) => {
    const parsed = bulkImportSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Payload de importação inválido.' });
    }
    const d = parsed.data;
    const db = getDb();

    // Load sectors for unit
    const unitSectors = db
      .prepare('SELECT id, name, code FROM sectors WHERE unit_id = ?')
      .all(d.unitId) as Array<{ id: string; name: string; code: string }>;

    let imported = 0;
    let skipped = 0;
    const errors: Array<{ registrationCode: string; reason: string }> = [];

    for (const row of d.rows) {
      // Match or create sector by name
      let sector = unitSectors.find(
        (s) =>
          s.name.toLowerCase() === row.sectorName.trim().toLowerCase() ||
          s.code.toLowerCase() === row.sectorName.trim().toLowerCase()
      );
      if (!sector) {
        const newSecId = crypto.randomUUID();
        const code = row.sectorName
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, '')
          .slice(0, 6) || 'SET';
        db.prepare('INSERT OR IGNORE INTO sectors (id, unit_id, code, name) VALUES (?, ?, ?, ?)').run(
          newSecId,
          d.unitId,
          `${code}${unitSectors.length + 1}`,
          row.sectorName.trim()
        );
        sector = { id: newSecId, name: row.sectorName.trim(), code };
        unitSectors.push(sector);
      }

      const existing = db
        .prepare('SELECT id FROM employees WHERE organization_id = ? AND registration_code = ?')
        .get(d.organizationId, row.registrationCode) as { id: string } | undefined;

      if (existing && !d.overwriteExisting) {
        skipped++;
        errors.push({
          registrationCode: row.registrationCode,
          reason: 'Matrícula já existe (não sobrescrita sem confirmação).',
        });
        continue;
      }

      if (existing && d.overwriteExisting) {
        db.prepare(
          `UPDATE employees SET
            unit_id = ?, sector_id = ?, full_name = ?, role_title = ?,
            weekly_hours_limit = ?, daily_hours_limit = ?, habitual_start = ?,
            habitual_end = ?, break_minutes = ?, current_regime = ?, updated_at = datetime('now')
           WHERE id = ?`
        ).run(
          d.unitId,
          sector.id,
          row.fullName,
          row.roleTitle,
          row.weeklyHoursLimit,
          row.dailyHoursLimit,
          row.habitualStart,
          row.habitualEnd,
          row.breakMinutes,
          row.currentRegime,
          existing.id
        );
        imported++;
      } else {
        db.prepare(
          `INSERT INTO employees (
            id, organization_id, unit_id, sector_id, registration_code, full_name,
            role_title, job_function, weekly_hours_limit, daily_hours_limit,
            habitual_start, habitual_end, break_minutes, current_regime, is_demo
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
        ).run(
          crypto.randomUUID(),
          d.organizationId,
          d.unitId,
          sector.id,
          row.registrationCode,
          row.fullName,
          row.roleTitle,
          row.roleTitle,
          row.weeklyHoursLimit,
          row.dailyHoursLimit,
          row.habitualStart,
          row.habitualEnd,
          row.breakMinutes,
          row.currentRegime
        );
        imported++;
      }
    }

    const importId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO spreadsheet_imports (
        id, organization_id, unit_id, file_name, sheet_name, total_rows,
        imported_rows, failed_rows, column_mapping, status, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?)`
    ).run(
      importId,
      d.organizationId,
      d.unitId,
      d.fileName,
      d.sheetName,
      d.rows.length,
      imported,
      skipped,
      JSON.stringify(d.columnMapping),
      req.user!.email
    );

    if (d.saveTemplateName?.trim()) {
      db.prepare(
        'INSERT INTO import_templates (id, organization_id, name, column_mapping) VALUES (?, ?, ?, ?)'
      ).run(crypto.randomUUID(), d.organizationId, d.saveTemplateName.trim(), JSON.stringify(d.columnMapping));
    }

    recordAuditLog({
      organizationId: d.organizationId,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      entityType: 'spreadsheet_import',
      entityId: importId,
      action: 'imported',
      newValue: { fileName: d.fileName, imported, skipped },
    });

    res.status(201).json({ importId, imported, skipped, errors });
  }
);

router.get('/imports/history', requireAuth, (req: AuthRequest, res) => {
  const orgId = req.query.organizationId as string | undefined;
  const db = getDb();
  const rows = orgId
    ? db
        .prepare('SELECT * FROM spreadsheet_imports WHERE organization_id = ? ORDER BY created_at DESC LIMIT 30')
        .all(orgId)
    : db.prepare('SELECT * FROM spreadsheet_imports ORDER BY created_at DESC LIMIT 30').all();

  const templates = orgId
    ? db.prepare('SELECT * FROM import_templates WHERE organization_id = ? ORDER BY created_at DESC').all(orgId)
    : db.prepare('SELECT * FROM import_templates ORDER BY created_at DESC').all();

  res.json({ imports: rows, templates });
});

export default router;
