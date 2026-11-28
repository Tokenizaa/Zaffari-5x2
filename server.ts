import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import { getDb } from './server/db.ts';
import {
  AuthRequest,
  getUserById,
  hasAdminConfigured,
  hashPassword,
  recordAuditLog,
  requireAuth,
  requireRoles,
  signToken,
  verifyPassword,
} from './server/auth.ts';
import { getSupabaseStatus } from './server/supabase.ts';
import { runInitialSeeds, ZAFFARI_ORG_ID } from './server/seeds/seedRunner.ts';
import unitsRouter from './server/routes/units.ts';
import employeesRouter from './server/routes/employees.ts';
import schedulesRouter from './server/routes/schedules.ts';

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  const legacyDbEnabled = process.env.ENABLE_LEGACY_DB === 'true';

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      mode: legacyDbEnabled ? 'legacy-db' : 'browser-local',
      sqliteActive: legacyDbEnabled,
      supabaseActive: false,
    });
  });

  if (!legacyDbEnabled) {
    return app;
  }

  // Legacy backend routes (preserved for future reactivation via ENABLE_LEGACY_DB=true)
  getDb();
  runInitialSeeds();

  // Auth & Bootstrap routes
  app.get('/api/auth/status', (_req, res) => {
    res.json({
      adminConfigured: hasAdminConfigured(),
      envPasscodeActive: Boolean(process.env.ADMIN_PASSCODE?.trim()),
    });
  });

  app.post('/api/auth/bootstrap', (req, res) => {
    if (hasAdminConfigured()) {
      return res.status(409).json({ error: 'Conta administrativa inicial já configurada.' });
    }
    const schema = z.object({
      email: z.string().email().default('admin@smartshift.com.br'),
      fullName: z.string().min(2).default('Administrador Geral'),
      password: z.string().min(6),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Informe um e-mail válido e senha com ao menos 6 caracteres.' });
    }

    const db = getDb();
    const id = crypto.randomUUID();
    const hash = hashPassword(parsed.data.password);

    db.prepare(
      `INSERT INTO users (id, email, full_name, password_hash, role, organization_id, allowed_unit_ids, allowed_sector_ids, active)
       VALUES (?, ?, ?, ?, 'admin_geral', ?, '[]', '[]', 1)`
    ).run(id, parsed.data.email.toLowerCase(), parsed.data.fullName, hash, ZAFFARI_ORG_ID);

    const user = getUserById(id)!;
    const token = signToken(user);
    res.status(201).json({ token, user });
  });

  app.post('/api/auth/login', (req, res) => {
    const schema = z.object({
      email: z.string().min(3),
      password: z.string().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Credenciais inválidas.' });
    }

    const email = parsed.data.email.toLowerCase().trim();
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();

    const db = getDb();
    const row = db.prepare('SELECT * FROM users WHERE email = ? AND active = 1').get(email) as
      | { id: string; password_hash: string }
      | undefined;

    if (envPasscode && parsed.data.password === envPasscode) {
      // Allow login via configured ADMIN_PASSCODE
      if (row) {
        const user = getUserById(row.id)!;
        return res.json({ token: signToken(user), user });
      }
      const id = crypto.randomUUID();
      db.prepare(
        `INSERT INTO users (id, email, full_name, password_hash, role, organization_id, active)
         VALUES (?, ?, 'Administrador Geral', ?, 'admin_geral', ?, 1)`
      ).run(id, email, hashPassword(envPasscode), ZAFFARI_ORG_ID);
      const user = getUserById(id)!;
      return res.json({ token: signToken(user), user });
    }

    if (!row || !verifyPassword(parsed.data.password, row.password_hash)) {
      return res.status(401).json({ error: 'E-mail ou senha incorretos.' });
    }

    const user = getUserById(row.id)!;
    res.json({ token: signToken(user), user });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthRequest, res) => {
    res.json({ user: req.user });
  });

  // RBAC User management
  app.get('/api/users', requireAuth, requireRoles(['admin_geral', 'gestor_rh']), (_req, res) => {
    const db = getDb();
    const rows = db
      .prepare('SELECT id, email, full_name, role, organization_id, allowed_unit_ids, active, created_at FROM users')
      .all() as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        id: r.id,
        email: r.email,
        fullName: r.full_name,
        role: r.role,
        organizationId: r.organization_id,
        allowedUnitIds: JSON.parse(String(r.allowed_unit_ids || '[]')),
        active: Boolean(r.active),
        createdAt: r.created_at,
      }))
    );
  });

  app.post('/api/users', requireAuth, requireRoles(['admin_geral', 'gestor_rh']), (req: AuthRequest, res) => {
    const schema = z.object({
      email: z.string().email(),
      fullName: z.string().min(2),
      password: z.string().min(6),
      role: z.enum([
        'admin_geral',
        'gestor_rh',
        'gerente_regional',
        'gerente_unidade',
        'supervisor_setor',
        'visualizador',
      ]),
      organizationId: z.string().min(1),
      allowedUnitIds: z.array(z.string()).default([]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Dados inválidos para usuário.' });

    const d = parsed.data;
    const db = getDb();
    const id = crypto.randomUUID();
    try {
      db.prepare(
        `INSERT INTO users (id, email, full_name, password_hash, role, organization_id, allowed_unit_ids, active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
      ).run(
        id,
        d.email.toLowerCase(),
        d.fullName,
        hashPassword(d.password),
        d.role,
        d.organizationId,
        JSON.stringify(d.allowedUnitIds)
      );
      recordAuditLog({
        organizationId: d.organizationId,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        entityType: 'user',
        entityId: id,
        action: 'created',
        newValue: { email: d.email, role: d.role },
      });
      res.status(201).json({ id, email: d.email, role: d.role });
    } catch {
      res.status(409).json({ error: 'E-mail já cadastrado.' });
    }
  });

  // Dashboard Executive KPIs
  app.get('/api/dashboard', requireAuth, (req: AuthRequest, res) => {
    const orgId = req.query.organizationId as string | undefined;
    const unitId = req.query.unitId as string | undefined;
    const db = getDb();

    const unitFilter = unitId ? 'AND u.id = ?' : '';
    const orgFilter = orgId ? 'AND u.organization_id = ?' : '';
    const params: string[] = [];
    if (orgId) params.push(orgId);
    if (unitId) params.push(unitId);

    const totalUnits = (
      db
        .prepare(`SELECT COUNT(*) as cnt FROM units u WHERE u.active = 1 ${orgFilter} ${unitFilter}`)
        .get(...params) as { cnt: number }
    ).cnt;

    const totalEmployees = (
      db
        .prepare(
          `SELECT COUNT(*) as cnt FROM employees e
           JOIN units u ON u.id = e.unit_id
           WHERE e.active = 1 ${orgFilter} ${unitFilter}`
        )
        .get(...params) as { cnt: number }
    ).cnt;

    const periods = db
      .prepare(
        `SELECT p.* FROM schedule_periods p
         JOIN units u ON u.id = p.unit_id
         WHERE 1=1 ${orgFilter} ${unitFilter}`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const scenarios = db
      .prepare(
        `SELECT sc.* FROM schedule_scenarios sc
         JOIN units u ON u.id = sc.unit_id
         WHERE 1=1 ${orgFilter} ${unitFilter}
         ORDER BY sc.created_at DESC`
      )
      .all(...params) as Array<Record<string, unknown>>;

    let avgCoverage = 0;
    let totalPlannedHours = 0;
    let totalOvertimeHours = 0;
    let totalViolations = 0;
    let totalDeficitSlots = 0;

    const selectedOrLatest = scenarios.filter((s) => s.is_selected === 1);
    const sample = selectedOrLatest.length > 0 ? selectedOrLatest : scenarios.slice(0, 5);

    if (sample.length > 0) {
      for (const s of sample) {
        const m = JSON.parse(String(s.summary_metrics || '{}'));
        avgCoverage += Number(m.averageCoveragePct || 0);
        totalPlannedHours += Number(m.totalPlannedHours || 0);
        totalOvertimeHours += Number(m.totalOvertimeHours || 0);
        totalViolations += Number(m.mandatoryViolationsCount || 0);
        totalDeficitSlots += Number(m.totalDeficitSlots || 0);
      }
      avgCoverage = Math.round(avgCoverage / sample.length);
    }

    const pendingApprovals = periods.filter((p) =>
      ['simulating', 'validated'].includes(String(p.status))
    ).length;

    const pendingRules = (
      db
        .prepare(
          `SELECT COUNT(*) as cnt FROM labor_rule_versions WHERE validation_status = 'pending_legal_validation' ${
            orgId ? 'AND organization_id = ?' : ''
          }`
        )
        .get(...(orgId ? [orgId] : [])) as { cnt: number }
    ).cnt;

    res.json({
      totalUnits,
      totalEmployees,
      schedulesGenerated: scenarios.length,
      pendingApprovals,
      averageCoveragePct: avgCoverage,
      totalPlannedHours: Math.round(totalPlannedHours * 10) / 10,
      totalOvertimeHours: Math.round(totalOvertimeHours * 10) / 10,
      mandatoryViolations: totalViolations,
      deficitSlots: totalDeficitSlots,
      pendingLegalRules: pendingRules,
    });
  });

  // System & Supabase honest status
  app.get('/api/system/status', requireAuth, async (_req, res) => {
    const supabase = await getSupabaseStatus();
    const optimizerUrl = process.env.OPTIMIZER_SERVICE_URL?.trim() || null;
    res.json({
      supabase,
      localDatabase: 'SQLite Persistente (data/smartshift.db)',
      optimizerEngine: optimizerUrl
        ? `Microsserviço Python OR-Tools (${optimizerUrl})`
        : 'Motor Matemático Determinístico Integrado (TypeScript 5x2)',
      migrationsAvailable: [
        'supabase/migrations/0001_initial_schema.sql',
        'supabase/migrations/0002_rls_policies.sql',
      ],
    });
  });

  // Audit logs
  app.get('/api/audit-logs', requireAuth, (req: AuthRequest, res) => {
    const orgId = req.query.organizationId as string | undefined;
    const db = getDb();
    const rows = orgId
      ? db
          .prepare('SELECT * FROM audit_logs WHERE organization_id = ? ORDER BY created_at DESC LIMIT 100')
          .all(orgId)
      : db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 100').all();
    res.json(
      (rows as Array<Record<string, unknown>>).map((r) => ({
        id: r.id,
        organizationId: r.organization_id,
        actorEmail: r.actor_email,
        actorRole: r.actor_role,
        entityType: r.entity_type,
        entityId: r.entity_id,
        action: r.action,
        previousValue: r.previous_value ? JSON.parse(String(r.previous_value)) : null,
        newValue: r.new_value ? JSON.parse(String(r.new_value)) : null,
        createdAt: r.created_at,
      }))
    );
  });

  // Mount domain routers
  app.use('/api', unitsRouter);
  app.use('/api', employeesRouter);
  app.use('/api', schedulesRouter);

  return app;
}

async function startServer() {
  const app = createApp();
  const PORT = Number(process.env.PORT || 3000);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Zaffari 5x2 server running on http://0.0.0.0:${PORT} (browser-local mode)`);
  });
}

// Only auto-start HTTP listener when executed directly (not imported by Vitest)
const isDirectRun =
  process.argv[1] &&
  (process.argv[1].endsWith('server.ts') || process.argv[1].endsWith('server.js'));

if (isDirectRun) {
  startServer();
}
