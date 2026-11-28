import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

let dbInstance: DatabaseSync | null = null;

export function getDbPath(): string {
  if (process.env.SMARTSHIFT_DB_PATH) {
    return process.env.SMARTSHIFT_DB_PATH;
  }
  const dataDir = path.resolve(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  return path.join(dataDir, 'smartshift.db');
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;

  const dbPath = getDbPath();
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  dbInstance = db;
  return dbInstance;
}

export function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      allowed_unit_ids TEXT NOT NULL DEFAULT '[]',
      allowed_sector_ids TEXT NOT NULL DEFAULT '[]',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS organizations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      cnpj TEXT NOT NULL DEFAULT '',
      slug TEXT UNIQUE NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      timezone TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
      currency TEXT NOT NULL DEFAULT 'BRL',
      journey_policy TEXT NOT NULL DEFAULT '{}',
      operational_rules TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS units (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      internal_code TEXT NOT NULL,
      name TEXT NOT NULL,
      commercial_format TEXT NOT NULL,
      brand_group TEXT NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL,
      state TEXT NOT NULL,
      region_group TEXT NOT NULL DEFAULT '',
      cnpj TEXT,
      manager_name TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      source_name TEXT NOT NULL DEFAULT 'Cadastro Manual',
      source_url TEXT,
      consulted_at TEXT,
      verification_status TEXT NOT NULL DEFAULT 'public_initial_pending_operational_confirmation',
      user_modified INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (organization_id, internal_code)
    );

    CREATE TABLE IF NOT EXISTS unit_operating_hours (
      id TEXT PRIMARY KEY,
      unit_id TEXT NOT NULL REFERENCES units(id) ON DELETE CASCADE,
      day_type TEXT NOT NULL,
      is_closed INTEGER NOT NULL DEFAULT 0,
      open_time TEXT,
      close_time TEXT,
      closes_next_day INTEGER NOT NULL DEFAULT 0,
      notes TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (unit_id, day_type)
    );

    CREATE TABLE IF NOT EXISTS unit_special_dates (
      id TEXT PRIMARY KEY,
      unit_id TEXT NOT NULL REFERENCES units(id) ON DELETE CASCADE,
      special_date TEXT NOT NULL,
      description TEXT NOT NULL,
      date_category TEXT NOT NULL,
      is_closed INTEGER NOT NULL DEFAULT 0,
      open_time TEXT,
      close_time TEXT,
      closes_next_day INTEGER NOT NULL DEFAULT 0,
      UNIQUE (unit_id, special_date)
    );

    CREATE TABLE IF NOT EXISTS sectors (
      id TEXT PRIMARY KEY,
      unit_id TEXT NOT NULL REFERENCES units(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      supervisor_name TEXT,
      open_time TEXT NOT NULL DEFAULT '07:00',
      close_time TEXT NOT NULL DEFAULT '22:00',
      active INTEGER NOT NULL DEFAULT 1,
      UNIQUE (unit_id, code)
    );

    CREATE TABLE IF NOT EXISTS sector_staffing_requirements (
      id TEXT PRIMARY KEY,
      sector_id TEXT NOT NULL REFERENCES sectors(id) ON DELETE CASCADE,
      day_type TEXT NOT NULL,
      slot_start TEXT NOT NULL,
      slot_end TEXT NOT NULL,
      min_staff INTEGER NOT NULL DEFAULT 1,
      ideal_staff INTEGER NOT NULL DEFAULT 1,
      UNIQUE (sector_id, day_type, slot_start, slot_end)
    );

    CREATE TABLE IF NOT EXISTS employees (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      unit_id TEXT NOT NULL REFERENCES units(id) ON DELETE CASCADE,
      sector_id TEXT NOT NULL REFERENCES sectors(id) ON DELETE CASCADE,
      registration_code TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role_title TEXT NOT NULL,
      job_function TEXT NOT NULL,
      contract_type TEXT NOT NULL DEFAULT 'CLT Padrão',
      weekly_hours_limit REAL NOT NULL DEFAULT 42.0,
      daily_hours_limit REAL NOT NULL DEFAULT 8.0,
      has_compensation_agreement INTEGER NOT NULL DEFAULT 0,
      habitual_start TEXT NOT NULL DEFAULT '08:00',
      habitual_end TEXT NOT NULL DEFAULT '16:20',
      break_minutes INTEGER NOT NULL DEFAULT 60,
      current_regime TEXT NOT NULL DEFAULT '6x1',
      current_rest_days TEXT NOT NULL DEFAULT '[]',
      preferred_rest_days TEXT NOT NULL DEFAULT '[]',
      restrictions TEXT NOT NULL DEFAULT '[]',
      skills TEXT NOT NULL DEFAULT '[]',
      admission_date TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (organization_id, registration_code)
    );

    CREATE TABLE IF NOT EXISTS labor_rule_versions (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      rule_code TEXT NOT NULL,
      title TEXT NOT NULL,
      normative_source TEXT NOT NULL,
      article_ref TEXT NOT NULL,
      effective_from TEXT NOT NULL,
      effective_to TEXT,
      applicability TEXT NOT NULL,
      max_daily_minutes INTEGER NOT NULL,
      max_weekly_minutes INTEGER NOT NULL,
      min_inter_shift_rest_minutes INTEGER NOT NULL DEFAULT 660,
      weekly_rest_days_required INTEGER NOT NULL DEFAULT 2,
      sunday_rule TEXT NOT NULL DEFAULT '1_in_3',
      requires_compensation_over_8h INTEGER NOT NULL DEFAULT 1,
      validation_status TEXT NOT NULL DEFAULT 'pending_legal_validation',
      validated_by TEXT,
      validated_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS collective_agreements (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      union_name TEXT NOT NULL,
      city TEXT,
      state TEXT,
      allows_daily_compensation INTEGER NOT NULL DEFAULT 0,
      max_daily_minutes INTEGER NOT NULL DEFAULT 480,
      sunday_rule TEXT NOT NULL DEFAULT '1_in_3',
      effective_from TEXT NOT NULL,
      effective_to TEXT,
      validation_status TEXT NOT NULL DEFAULT 'pending_legal_validation',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS schedule_periods (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      unit_id TEXT NOT NULL REFERENCES units(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS schedule_scenarios (
      id TEXT PRIMARY KEY,
      period_id TEXT NOT NULL REFERENCES schedule_periods(id) ON DELETE CASCADE,
      unit_id TEXT NOT NULL REFERENCES units(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      strategy TEXT NOT NULL,
      weights TEXT NOT NULL DEFAULT '{}',
      engine_status TEXT NOT NULL DEFAULT 'completed',
      engine_used TEXT NOT NULL DEFAULT 'ts-cp-sat-equivalent',
      summary_metrics TEXT NOT NULL DEFAULT '{}',
      infeasibility_report TEXT,
      is_selected INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS schedule_assignments (
      id TEXT PRIMARY KEY,
      scenario_id TEXT NOT NULL REFERENCES schedule_scenarios(id) ON DELETE CASCADE,
      employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      sector_id TEXT NOT NULL REFERENCES sectors(id) ON DELETE CASCADE,
      work_date TEXT NOT NULL,
      assignment_type TEXT NOT NULL,
      shift_start TEXT,
      shift_end TEXT,
      break_start TEXT,
      break_end TEXT,
      break_minutes INTEGER NOT NULL DEFAULT 60,
      worked_minutes INTEGER NOT NULL DEFAULT 0,
      is_manual_override INTEGER NOT NULL DEFAULT 0,
      UNIQUE (scenario_id, employee_id, work_date)
    );

    CREATE TABLE IF NOT EXISTS schedule_validations (
      id TEXT PRIMARY KEY,
      scenario_id TEXT NOT NULL REFERENCES schedule_scenarios(id) ON DELETE CASCADE,
      employee_id TEXT,
      employee_name TEXT,
      work_date TEXT,
      severity TEXT NOT NULL,
      rule_code TEXT NOT NULL,
      message TEXT NOT NULL,
      resolved INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS schedule_approvals (
      id TEXT PRIMARY KEY,
      period_id TEXT NOT NULL REFERENCES schedule_periods(id) ON DELETE CASCADE,
      scenario_id TEXT NOT NULL REFERENCES schedule_scenarios(id) ON DELETE CASCADE,
      action TEXT NOT NULL,
      actor_email TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      comments TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS schedule_publications (
      id TEXT PRIMARY KEY,
      period_id TEXT NOT NULL REFERENCES schedule_periods(id) ON DELETE CASCADE,
      scenario_id TEXT NOT NULL REFERENCES schedule_scenarios(id) ON DELETE CASCADE,
      version_number INTEGER NOT NULL,
      valid_from TEXT NOT NULL,
      valid_to TEXT NOT NULL,
      published_by TEXT NOT NULL,
      published_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS spreadsheet_imports (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      unit_id TEXT,
      file_name TEXT NOT NULL,
      sheet_name TEXT NOT NULL,
      total_rows INTEGER NOT NULL,
      imported_rows INTEGER NOT NULL,
      failed_rows INTEGER NOT NULL,
      column_mapping TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'completed',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS import_templates (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      column_mapping TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      organization_id TEXT,
      actor_email TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      action TEXT NOT NULL,
      previous_value TEXT,
      new_value TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS holidays (
      id TEXT PRIMARY KEY,
      organization_id TEXT,
      holiday_date TEXT NOT NULL,
      name TEXT NOT NULL,
      scope TEXT NOT NULL,
      state TEXT,
      city TEXT
    );
  `);
}

export function resetDbForTests(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
