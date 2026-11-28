import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.ts';
import { AuthRequest, canUserAccessUnit, recordAuditLog, requireAuth, requireRoles } from '../auth.ts';
import {
  clearDemoOrganizationData,
  seedDemoOrganization,
  seedLaborRulesForOrg,
  seedZaffariOfficialUnits,
  ZAFFARI_ORG_ID,
} from '../seeds/seedRunner.ts';
import { ZAFFARI_CONSULTED_AT, ZAFFARI_SOURCE_URL } from '../seeds/zaffariData.ts';

const router = Router();

// List organizations
router.get('/organizations', requireAuth, (req: AuthRequest, res) => {
  const db = getDb();
  const orgs = db
    .prepare(
      `SELECT o.*,
        (SELECT COUNT(*) FROM units u WHERE u.organization_id = o.id AND u.active = 1) as unit_count,
        (SELECT COUNT(*) FROM employees e WHERE e.organization_id = o.id AND e.active = 1) as employee_count
       FROM organizations o ORDER BY o.is_demo ASC, o.name ASC`
    )
    .all() as Array<Record<string, unknown>>;

  res.json(
    orgs.map((o) => ({
      id: o.id,
      name: o.name,
      cnpj: o.cnpj,
      slug: o.slug,
      isDemo: Boolean(o.is_demo),
      timezone: o.timezone,
      currency: o.currency,
      unitCount: Number(o.unit_count || 0),
      employeeCount: Number(o.employee_count || 0),
      createdAt: o.created_at,
    }))
  );
});

const createOrgSchema = z.object({
  name: z.string().min(2).max(160),
  cnpj: z.string().max(32).optional().default(''),
});

router.post(
  '/organizations',
  requireAuth,
  requireRoles(['admin_geral', 'gestor_rh']),
  (req: AuthRequest, res) => {
    const parsed = createOrgSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Dados inválidos para organização.' });
    }
    const db = getDb();
    const id = crypto.randomUUID();
    const slug = `${parsed.data.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')}-${id.slice(0, 6)}`;

    db.prepare(
      `INSERT INTO organizations (id, name, cnpj, slug, is_demo, timezone, currency)
       VALUES (?, ?, ?, ?, 0, 'America/Sao_Paulo', 'BRL')`
    ).run(id, parsed.data.name, parsed.data.cnpj, slug);

    seedLaborRulesForOrg(id);

    recordAuditLog({
      organizationId: id,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      entityType: 'organization',
      entityId: id,
      action: 'created',
      newValue: parsed.data,
    });

    res.status(201).json({ id, name: parsed.data.name, cnpj: parsed.data.cnpj, slug, isDemo: false });
  }
);

// Network monitoring & Zaffari seed endpoints
router.get('/units/network-monitoring', requireAuth, (req: AuthRequest, res) => {
  const db = getDb();
  const orgId = (req.query.organizationId as string) || ZAFFARI_ORG_ID;

  const units = db
    .prepare(
      'SELECT brand_group, verification_status, user_modified, is_demo FROM units WHERE organization_id = ? AND active = 1'
    )
    .all(orgId) as Array<{
    brand_group: string;
    verification_status: string;
    user_modified: number;
    is_demo: number;
  }>;

  res.json({
    totalUnits: units.length,
    zaffariBourbonCount: units.filter((u) => u.brand_group === 'Zaffari/Bourbon').length,
    cesttoCount: units.filter((u) => u.brand_group === 'Cestto').length,
    demoCount: units.filter((u) => u.is_demo === 1).length,
    verifiedOperationalCount: units.filter((u) => u.verification_status === 'verified_operational').length,
    pendingConfirmationCount: units.filter(
      (u) => u.verification_status === 'public_initial_pending_operational_confirmation'
    ).length,
    userModifiedCount: units.filter((u) => u.user_modified === 1).length,
    sourceUrl: ZAFFARI_SOURCE_URL,
    consultedAt: ZAFFARI_CONSULTED_AT,
  });
});

router.post(
  '/units/reseed-zaffari',
  requireAuth,
  requireRoles(['admin_geral', 'gestor_rh']),
  (req: AuthRequest, res) => {
    const result = seedZaffariOfficialUnits();
    recordAuditLog({
      organizationId: ZAFFARI_ORG_ID,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      entityType: 'unit_seed',
      entityId: 'zaffari-47',
      action: 'idempotent_reseed',
      newValue: result,
    });
    res.json(result);
  }
);

// List units with operating hours and counts
router.get('/units', requireAuth, (req: AuthRequest, res) => {
  const db = getDb();
  const orgId = req.query.organizationId as string | undefined;
  const search = (req.query.search as string | undefined)?.trim().toLowerCase();
  const city = req.query.city as string | undefined;
  const format = req.query.format as string | undefined;

  let sql = `
    SELECT u.*,
      (SELECT COUNT(*) FROM sectors s WHERE s.unit_id = u.id AND s.active = 1) as sector_count,
      (SELECT COUNT(*) FROM employees e WHERE e.unit_id = u.id AND e.active = 1) as employee_count
    FROM units u WHERE u.active = 1
  `;
  const params: (string | number)[] = [];
  if (orgId) {
    sql += ' AND u.organization_id = ?';
    params.push(orgId);
  }
  if (city) {
    sql += ' AND u.city = ?';
    params.push(city);
  }
  if (format) {
    sql += ' AND u.commercial_format = ?';
    params.push(format);
  }
  sql += ' ORDER BY u.is_demo ASC, u.brand_group DESC, u.name ASC';

  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  const hoursRows = db.prepare('SELECT * FROM unit_operating_hours').all() as Array<Record<string, unknown>>;
  const specialRows = db.prepare('SELECT * FROM unit_special_dates ORDER BY special_date ASC').all() as Array<
    Record<string, unknown>
  >;

  const hoursMap = new Map<string, unknown[]>();
  for (const h of hoursRows) {
    const uid = String(h.unit_id);
    const list = hoursMap.get(uid) || [];
    list.push({
      id: h.id,
      unitId: uid,
      dayType: h.day_type,
      isClosed: Boolean(h.is_closed),
      openTime: h.open_time,
      closeTime: h.close_time,
      closesNextDay: Boolean(h.closes_next_day),
      notes: h.notes,
      updatedAt: h.updated_at,
    });
    hoursMap.set(uid, list);
  }

  const specialMap = new Map<string, unknown[]>();
  for (const s of specialRows) {
    const uid = String(s.unit_id);
    const list = specialMap.get(uid) || [];
    list.push({
      id: s.id,
      unitId: uid,
      specialDate: s.special_date,
      description: s.description,
      dateCategory: s.date_category,
      isClosed: Boolean(s.is_closed),
      openTime: s.open_time,
      closeTime: s.close_time,
      closesNextDay: Boolean(s.closes_next_day),
    });
    specialMap.set(uid, list);
  }

  const mapped = rows
    .filter((r) => canUserAccessUnit(req.user!, String(r.id)))
    .filter((r) => {
      if (!search) return true;
      return (
        String(r.name).toLowerCase().includes(search) ||
        String(r.internal_code).toLowerCase().includes(search) ||
        String(r.city).toLowerCase().includes(search)
      );
    })
    .map((r) => ({
      id: r.id,
      organizationId: r.organization_id,
      internalCode: r.internal_code,
      name: r.name,
      commercialFormat: r.commercial_format,
      brandGroup: r.brand_group,
      address: r.address,
      city: r.city,
      state: r.state,
      regionGroup: r.region_group,
      cnpj: r.cnpj,
      managerName: r.manager_name,
      isDemo: Boolean(r.is_demo),
      sourceName: r.source_name,
      sourceUrl: r.source_url,
      consultedAt: r.consulted_at,
      verificationStatus: r.verification_status,
      userModified: Boolean(r.user_modified),
      active: Boolean(r.active),
      updatedAt: r.updated_at,
      sectorCount: Number(r.sector_count || 0),
      employeeCount: Number(r.employee_count || 0),
      operatingHours: hoursMap.get(String(r.id)) || [],
      specialDates: specialMap.get(String(r.id)) || [],
    }));

  res.json(mapped);
});

const createUnitSchema = z.object({
  organizationId: z.string().min(1),
  internalCode: z.string().min(2).max(40),
  name: z.string().min(2).max(160),
  commercialFormat: z.enum(['Supermercado', 'Hipermercado', 'Atacadista']),
  brandGroup: z.string().min(1).max(80).default('Zaffari/Bourbon'),
  address: z.string().max(240).default(''),
  city: z.string().min(2).max(100),
  state: z.string().min(2).max(2),
  regionGroup: z.string().max(100).default(''),
  managerName: z.string().max(120).optional(),
  monSatOpen: z.string().default('07:30'),
  monSatClose: z.string().default('22:00'),
  sunOpen: z.string().default('08:00'),
  sunClose: z.string().default('21:00'),
});

router.post(
  '/units',
  requireAuth,
  requireRoles(['admin_geral', 'gestor_rh', 'gerente_regional']),
  (req: AuthRequest, res) => {
    const parsed = createUnitSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Dados inválidos para criação de unidade.' });
    }
    const d = parsed.data;
    const db = getDb();
    const id = crypto.randomUUID();

    try {
      db.prepare(
        `INSERT INTO units (
          id, organization_id, internal_code, name, commercial_format, brand_group,
          address, city, state, region_group, manager_name, is_demo,
          source_name, verification_status, user_modified, active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'Cadastro Operacional Interno', 'verified_operational', 1, 1)`
      ).run(
        id,
        d.organizationId,
        d.internalCode,
        d.name,
        d.commercialFormat,
        d.brandGroup,
        d.address,
        d.city,
        d.state.toUpperCase(),
        d.regionGroup || `${d.city} — ${d.state.toUpperCase()}`,
        d.managerName || null
      );

      const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
      for (const dt of days) {
        db.prepare(
          `INSERT INTO unit_operating_hours (id, unit_id, day_type, is_closed, open_time, close_time, closes_next_day)
           VALUES (?, ?, ?, 0, ?, ?, ?)`
        ).run(crypto.randomUUID(), id, dt, d.monSatOpen, d.monSatClose, d.monSatClose <= d.monSatOpen ? 1 : 0);
      }
      for (const dt of ['sunday', 'holiday']) {
        db.prepare(
          `INSERT INTO unit_operating_hours (id, unit_id, day_type, is_closed, open_time, close_time, closes_next_day)
           VALUES (?, ?, ?, 0, ?, ?, ?)`
        ).run(crypto.randomUUID(), id, dt, d.sunOpen, d.sunClose, d.sunClose <= d.sunOpen ? 1 : 0);
      }

      // Default sectors
      const defaultSectors = [
        { code: 'CX', name: 'Frente de Caixa' },
        { code: 'ACG', name: 'Açougue' },
        { code: 'PAD', name: 'Padaria' },
        { code: 'HRT', name: 'Hortifrúti' },
        { code: 'REP', name: 'Reposição' },
      ];
      for (const sec of defaultSectors) {
        db.prepare(
          'INSERT INTO sectors (id, unit_id, code, name, open_time, close_time) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(crypto.randomUUID(), id, sec.code, sec.name, d.monSatOpen, d.monSatClose);
      }

      recordAuditLog({
        organizationId: d.organizationId,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        entityType: 'unit',
        entityId: id,
        action: 'created',
        newValue: d,
      });

      res.status(201).json({ id, ...d });
    } catch (err: unknown) {
      res.status(409).json({
        error: `Código interno já existente ou erro ao cadastrar unidade: ${err instanceof Error ? err.message : ''}`,
      });
    }
  }
);

// Update unit operating hours & verification status (preserves user edits against future re-seeds!)
const updateHoursSchema = z.object({
  verificationStatus: z
    .enum([
      'public_initial_pending_operational_confirmation',
      'verified_operational',
      'divergent',
      'pending_review',
    ])
    .optional(),
  managerName: z.string().max(120).optional(),
  address: z.string().max(240).optional(),
  hours: z.array(
    z.object({
      dayType: z.enum([
        'monday',
        'tuesday',
        'wednesday',
        'thursday',
        'friday',
        'saturday',
        'sunday',
        'holiday',
      ]),
      isClosed: z.boolean(),
      openTime: z.string().nullable(),
      closeTime: z.string().nullable(),
      closesNextDay: z.boolean().default(false),
      notes: z.string().nullable().optional(),
    })
  ),
});

router.put(
  '/units/:unitId/hours',
  requireAuth,
  requireRoles(['admin_geral', 'gestor_rh', 'gerente_regional', 'gerente_unidade']),
  (req: AuthRequest, res) => {
    const unitId = String(req.params.unitId);
    if (!canUserAccessUnit(req.user!, unitId)) {
      return res.status(403).json({ error: 'Acesso negado a esta unidade.' });
    }
    const parsed = updateHoursSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Formato inválido para programação de horários.' });
    }

    const db = getDb();
    const unit = db.prepare('SELECT * FROM units WHERE id = ?').get(unitId) as
      | Record<string, unknown>
      | undefined;
    if (!unit) return res.status(404).json({ error: 'Unidade não encontrada.' });

    const prevHours = db.prepare('SELECT * FROM unit_operating_hours WHERE unit_id = ?').all(unitId);

    const upsert = db.prepare(`
      INSERT INTO unit_operating_hours (id, unit_id, day_type, is_closed, open_time, close_time, closes_next_day, notes, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(unit_id, day_type) DO UPDATE SET
        is_closed = excluded.is_closed,
        open_time = excluded.open_time,
        close_time = excluded.close_time,
        closes_next_day = excluded.closes_next_day,
        notes = excluded.notes,
        updated_at = datetime('now')
    `);

    for (const h of parsed.data.hours) {
      const closesNext =
        h.closesNextDay ||
        Boolean(h.openTime && h.closeTime && h.closeTime <= h.openTime && !h.isClosed);
      upsert.run(
        `${unitId}-${h.dayType}`,
        unitId,
        h.dayType,
        h.isClosed ? 1 : 0,
        h.isClosed ? null : h.openTime,
        h.isClosed ? null : h.closeTime,
        closesNext ? 1 : 0,
        h.notes || null
      );
    }

    db.prepare(
      `UPDATE units SET
        user_modified = 1,
        verification_status = COALESCE(?, verification_status),
        manager_name = COALESCE(?, manager_name),
        address = COALESCE(?, address),
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      parsed.data.verificationStatus || null,
      parsed.data.managerName || null,
      parsed.data.address || null,
      unitId
    );

    recordAuditLog({
      organizationId: String(unit.organization_id),
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      entityType: 'unit_operating_hours',
      entityId: unitId,
      action: 'updated',
      previousValue: prevHours,
      newValue: parsed.data,
    });

    res.json({ ok: true, unitId });
  }
);

// Special dates & holidays per unit
const specialDateSchema = z.object({
  specialDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().min(2).max(160),
  dateCategory: z.enum([
    'national_holiday',
    'state_holiday',
    'municipal_holiday',
    'special_date',
    'exceptional_override',
  ]),
  isClosed: z.boolean(),
  openTime: z.string().nullable(),
  closeTime: z.string().nullable(),
});

router.post(
  '/units/:unitId/special-dates',
  requireAuth,
  requireRoles(['admin_geral', 'gestor_rh', 'gerente_regional', 'gerente_unidade']),
  (req: AuthRequest, res) => {
    const unitId = String(req.params.unitId);
    const parsed = specialDateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Data especial inválida.' });

    const d = parsed.data;
    const db = getDb();
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO unit_special_dates (id, unit_id, special_date, description, date_category, is_closed, open_time, close_time, closes_next_day)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(unit_id, special_date) DO UPDATE SET
         description = excluded.description,
         date_category = excluded.date_category,
         is_closed = excluded.is_closed,
         open_time = excluded.open_time,
         close_time = excluded.close_time`
    ).run(
      id,
      unitId,
      d.specialDate,
      d.description,
      d.dateCategory,
      d.isClosed ? 1 : 0,
      d.isClosed ? null : d.openTime,
      d.isClosed ? null : d.closeTime,
      d.openTime && d.closeTime && d.closeTime <= d.openTime ? 1 : 0
    );

    res.status(201).json({ id, unitId, ...d });
  }
);

// Sectors & hourly staffing requirements
router.get('/sectors', requireAuth, (req: AuthRequest, res) => {
  const unitId = req.query.unitId as string | undefined;
  const db = getDb();

  let sql = `
    SELECT s.*,
      (SELECT COUNT(*) FROM employees e WHERE e.sector_id = s.id AND e.active = 1) as employee_count
    FROM sectors s WHERE s.active = 1
  `;
  const params: string[] = [];
  if (unitId) {
    sql += ' AND s.unit_id = ?';
    params.push(unitId);
  }
  sql += ' ORDER BY s.name ASC';

  const sectors = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  const reqs = db.prepare('SELECT * FROM sector_staffing_requirements ORDER BY slot_start ASC').all() as Array<
    Record<string, unknown>
  >;

  const reqMap = new Map<string, unknown[]>();
  for (const r of reqs) {
    const sid = String(r.sector_id);
    const list = reqMap.get(sid) || [];
    list.push({
      id: r.id,
      sectorId: sid,
      dayType: r.day_type,
      slotStart: r.slot_start,
      slotEnd: r.slot_end,
      minStaff: Number(r.min_staff),
      idealStaff: Number(r.ideal_staff),
    });
    reqMap.set(sid, list);
  }

  res.json(
    sectors.map((s) => ({
      id: s.id,
      unitId: s.unit_id,
      code: s.code,
      name: s.name,
      supervisorName: s.supervisor_name,
      openTime: s.open_time,
      closeTime: s.close_time,
      active: Boolean(s.active),
      employeeCount: Number(s.employee_count || 0),
      requirements: reqMap.get(String(s.id)) || [],
    }))
  );
});

const createSectorSchema = z.object({
  unitId: z.string().min(1),
  code: z.string().min(1).max(20),
  name: z.string().min(2).max(120),
  supervisorName: z.string().max(120).optional(),
  openTime: z.string().default('07:30'),
  closeTime: z.string().default('22:00'),
});

router.post(
  '/sectors',
  requireAuth,
  requireRoles(['admin_geral', 'gestor_rh', 'gerente_regional', 'gerente_unidade']),
  (req: AuthRequest, res) => {
    const parsed = createSectorSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Dados inválidos para setor.' });

    const d = parsed.data;
    const db = getDb();
    const id = crypto.randomUUID();
    try {
      db.prepare(
        'INSERT INTO sectors (id, unit_id, code, name, supervisor_name, open_time, close_time) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).run(id, d.unitId, d.code.toUpperCase(), d.name, d.supervisorName || null, d.openTime, d.closeTime);
      res.status(201).json({ id, ...d, requirements: [] });
    } catch {
      res.status(409).json({ error: 'Código de setor já existente nesta unidade.' });
    }
  }
);

const requirementsSchema = z.object({
  requirements: z.array(
    z.object({
      dayType: z.enum(['weekday', 'saturday', 'sunday', 'holiday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday']),
      slotStart: z.string().regex(/^\d{2}:\d{2}$/),
      slotEnd: z.string().regex(/^\d{2}:\d{2}$/),
      minStaff: z.number().int().min(0).max(200),
      idealStaff: z.number().int().min(0).max(200),
    })
  ),
});

router.put(
  '/sectors/:sectorId/requirements',
  requireAuth,
  requireRoles(['admin_geral', 'gestor_rh', 'gerente_regional', 'gerente_unidade', 'supervisor_setor']),
  (req: AuthRequest, res) => {
    const sectorId = String(req.params.sectorId);
    const parsed = requirementsSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Faixas horárias inválidas.' });

    const db = getDb();
    db.prepare('DELETE FROM sector_staffing_requirements WHERE sector_id = ?').run(sectorId);
    const ins = db.prepare(
      `INSERT INTO sector_staffing_requirements (id, sector_id, day_type, slot_start, slot_end, min_staff, ideal_staff)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const r of parsed.data.requirements) {
      ins.run(crypto.randomUUID(), sectorId, r.dayType, r.slotStart, r.slotEnd, r.minStaff, r.idealStaff);
    }

    res.json({ ok: true, count: parsed.data.requirements.length });
  }
);

// Demo organization cleanup / restore
router.delete(
  '/demo',
  requireAuth,
  requireRoles(['admin_geral', 'gestor_rh']),
  (req: AuthRequest, res) => {
    const result = clearDemoOrganizationData();
    recordAuditLog({
      organizationId: null,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      entityType: 'demo_data',
      entityId: 'demo-org',
      action: 'cleared',
      newValue: result,
    });
    res.json(result);
  }
);

router.post(
  '/demo/restore',
  requireAuth,
  requireRoles(['admin_geral', 'gestor_rh']),
  (_req: AuthRequest, res) => {
    seedDemoOrganization();
    res.json({ restored: true });
  }
);

export default router;
