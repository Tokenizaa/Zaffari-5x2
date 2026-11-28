-- SmartShift PostgreSQL / Supabase Migration 0001: Initial Schema (28 Core Tables)
-- Timezone: America/Sao_Paulo

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. organizations
CREATE TABLE IF NOT EXISTS public.organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  cnpj TEXT,
  slug TEXT UNIQUE NOT NULL,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  timezone TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
  currency TEXT NOT NULL DEFAULT 'BRL',
  journey_policy JSONB NOT NULL DEFAULT '{"default_regime":"5x2","transition_phase":"phase_2026_42h"}'::jsonb,
  operational_rules JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. organization_members
CREATE TABLE IF NOT EXISTS public.organization_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin_geral','gestor_rh','gerente_regional','gerente_unidade','supervisor_setor','visualizador')),
  allowed_unit_ids UUID[] DEFAULT '{}',
  allowed_sector_ids UUID[] DEFAULT '{}',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, user_id)
);

-- 3. units
CREATE TABLE IF NOT EXISTS public.units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  internal_code TEXT NOT NULL,
  name TEXT NOT NULL,
  commercial_format TEXT NOT NULL CHECK (commercial_format IN ('Supermercado','Hipermercado','Atacadista')),
  brand_group TEXT NOT NULL DEFAULT 'Zaffari/Bourbon',
  address TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  region_group TEXT NOT NULL DEFAULT '',
  cnpj TEXT,
  manager_name TEXT,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  source_name TEXT NOT NULL DEFAULT 'Cadastro Manual',
  source_url TEXT,
  consulted_at DATE,
  verification_status TEXT NOT NULL DEFAULT 'public_initial_pending_operational_confirmation'
    CHECK (verification_status IN ('public_initial_pending_operational_confirmation','verified_operational','divergent','pending_review')),
  user_modified BOOLEAN NOT NULL DEFAULT FALSE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, internal_code)
);

-- 4. unit_operating_hours (commercial store hours - distinct from employee shifts)
CREATE TABLE IF NOT EXISTS public.unit_operating_hours (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id UUID NOT NULL REFERENCES public.units(id) ON DELETE CASCADE,
  day_type TEXT NOT NULL CHECK (day_type IN ('monday','tuesday','wednesday','thursday','friday','saturday','sunday','holiday')),
  is_closed BOOLEAN NOT NULL DEFAULT FALSE,
  open_time TEXT, -- HH:MM format
  close_time TEXT, -- HH:MM format (supports 00:00 or past-midnight e.g. 02:00)
  closes_next_day BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (unit_id, day_type)
);

-- 5. unit_special_dates
CREATE TABLE IF NOT EXISTS public.unit_special_dates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id UUID NOT NULL REFERENCES public.units(id) ON DELETE CASCADE,
  special_date DATE NOT NULL,
  description TEXT NOT NULL,
  date_category TEXT NOT NULL CHECK (date_category IN ('national_holiday','state_holiday','municipal_holiday','special_date','exceptional_override')),
  is_closed BOOLEAN NOT NULL DEFAULT FALSE,
  open_time TEXT,
  close_time TEXT,
  closes_next_day BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (unit_id, special_date)
);

-- 6. sectors
CREATE TABLE IF NOT EXISTS public.sectors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id UUID NOT NULL REFERENCES public.units(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  supervisor_name TEXT,
  required_roles JSONB NOT NULL DEFAULT '[]'::jsonb,
  specific_rules JSONB NOT NULL DEFAULT '{}'::jsonb,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (unit_id, code)
);

-- 7. sector_operating_hours
CREATE TABLE IF NOT EXISTS public.sector_operating_hours (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sector_id UUID NOT NULL REFERENCES public.sectors(id) ON DELETE CASCADE,
  day_type TEXT NOT NULL CHECK (day_type IN ('monday','tuesday','wednesday','thursday','friday','saturday','sunday','holiday')),
  is_closed BOOLEAN NOT NULL DEFAULT FALSE,
  open_time TEXT,
  close_time TEXT,
  UNIQUE (sector_id, day_type)
);

-- 8. sector_staffing_requirements
CREATE TABLE IF NOT EXISTS public.sector_staffing_requirements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sector_id UUID NOT NULL REFERENCES public.sectors(id) ON DELETE CASCADE,
  day_type TEXT NOT NULL CHECK (day_type IN ('weekday','saturday','sunday','holiday','monday','tuesday','wednesday','thursday','friday')),
  slot_start TEXT NOT NULL, -- HH:MM
  slot_end TEXT NOT NULL,   -- HH:MM
  min_staff INTEGER NOT NULL DEFAULT 1 CHECK (min_staff >= 0),
  ideal_staff INTEGER NOT NULL DEFAULT 1 CHECK (ideal_staff >= 0),
  UNIQUE (sector_id, day_type, slot_start, slot_end)
);

-- 9. employees
CREATE TABLE IF NOT EXISTS public.employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  unit_id UUID NOT NULL REFERENCES public.units(id) ON DELETE CASCADE,
  sector_id UUID NOT NULL REFERENCES public.sectors(id) ON DELETE CASCADE,
  registration_code TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role_title TEXT NOT NULL,
  job_function TEXT NOT NULL,
  habitual_start TEXT NOT NULL DEFAULT '08:00',
  habitual_end TEXT NOT NULL DEFAULT '16:20',
  break_minutes INTEGER NOT NULL DEFAULT 60,
  current_regime TEXT NOT NULL DEFAULT '6x1',
  current_rest_days TEXT[] DEFAULT '{}',
  admission_date DATE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, registration_code)
);

-- 10. employee_contracts
CREATE TABLE IF NOT EXISTS public.employee_contracts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  contract_type TEXT NOT NULL DEFAULT 'CLT Padrão',
  weekly_hours_limit NUMERIC(5,2) NOT NULL DEFAULT 42.0,
  daily_hours_limit NUMERIC(5,2) NOT NULL DEFAULT 8.0,
  requires_compensation_agreement BOOLEAN NOT NULL DEFAULT FALSE,
  collective_agreement_id UUID,
  valid_from DATE NOT NULL DEFAULT CURRENT_DATE,
  valid_to DATE,
  UNIQUE (employee_id, valid_from)
);

-- 11. employee_skills
CREATE TABLE IF NOT EXISTS public.employee_skills (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  skill_name TEXT NOT NULL,
  proficiency_level INTEGER NOT NULL DEFAULT 1,
  UNIQUE (employee_id, skill_name)
);

-- 12. employee_availability
CREATE TABLE IF NOT EXISTS public.employee_availability (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  available_from TEXT NOT NULL DEFAULT '06:00',
  available_to TEXT NOT NULL DEFAULT '23:59',
  preferred_rest BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (employee_id, day_of_week)
);

-- 13. employee_restrictions
CREATE TABLE IF NOT EXISTS public.employee_restrictions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  restriction_type TEXT NOT NULL,
  day_of_week INTEGER,
  blocked_start TEXT,
  blocked_end TEXT,
  mandatory BOOLEAN NOT NULL DEFAULT TRUE,
  reason TEXT
);

-- 14. labor_rule_versions
CREATE TABLE IF NOT EXISTS public.labor_rule_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  rule_code TEXT NOT NULL,
  title TEXT NOT NULL,
  normative_source TEXT NOT NULL,
  article_ref TEXT NOT NULL,
  effective_from DATE NOT NULL,
  effective_to DATE,
  applicability TEXT NOT NULL,
  parameters JSONB NOT NULL,
  validation_status TEXT NOT NULL CHECK (validation_status IN ('homologated','pending_legal_validation','archived')),
  validated_by TEXT,
  validated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. collective_agreements
CREATE TABLE IF NOT EXISTS public.collective_agreements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  union_name TEXT NOT NULL,
  city TEXT,
  state TEXT,
  allows_daily_compensation BOOLEAN NOT NULL DEFAULT FALSE,
  max_daily_minutes INTEGER NOT NULL DEFAULT 480,
  sunday_rule TEXT NOT NULL DEFAULT '1_in_3',
  effective_from DATE NOT NULL,
  effective_to DATE,
  validation_status TEXT NOT NULL DEFAULT 'pending_legal_validation',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. schedule_rules
CREATE TABLE IF NOT EXISTS public.schedule_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  unit_id UUID REFERENCES public.units(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  rule_category TEXT NOT NULL CHECK (rule_category IN ('mandatory_legal','operational_preference')),
  config JSONB NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. schedule_periods
CREATE TABLE IF NOT EXISTS public.schedule_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  unit_id UUID NOT NULL REFERENCES public.units(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','simulating','validated','approved','published','archived')),
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. schedule_scenarios
CREATE TABLE IF NOT EXISTS public.schedule_scenarios (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period_id UUID NOT NULL REFERENCES public.schedule_periods(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  strategy TEXT NOT NULL CHECK (strategy IN ('coverage_first','fairness_first','preserve_current','peak_reinforcement','custom')),
  weights JSONB NOT NULL DEFAULT '{}'::jsonb,
  engine_status TEXT NOT NULL DEFAULT 'pending' CHECK (engine_status IN ('pending','processing','completed','failed','infeasible')),
  summary_metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
  infeasibility_report JSONB,
  is_selected BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 19. schedule_assignments
CREATE TABLE IF NOT EXISTS public.schedule_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scenario_id UUID NOT NULL REFERENCES public.schedule_scenarios(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  sector_id UUID NOT NULL REFERENCES public.sectors(id) ON DELETE CASCADE,
  work_date DATE NOT NULL,
  assignment_type TEXT NOT NULL CHECK (assignment_type IN ('work','rest','vacation','absence','holiday_off')),
  shift_start TEXT,
  shift_end TEXT,
  worked_minutes INTEGER NOT NULL DEFAULT 0,
  is_manual_override BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (scenario_id, employee_id, work_date)
);

-- 20. schedule_breaks
CREATE TABLE IF NOT EXISTS public.schedule_breaks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id UUID NOT NULL REFERENCES public.schedule_assignments(id) ON DELETE CASCADE,
  break_start TEXT NOT NULL,
  break_end TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL
);

-- 21. schedule_rest_days
CREATE TABLE IF NOT EXISTS public.schedule_rest_days (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scenario_id UUID NOT NULL REFERENCES public.schedule_scenarios(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  rest_date DATE NOT NULL,
  rest_type TEXT NOT NULL DEFAULT 'weekly_5x2_dsr',
  duration_hours INTEGER NOT NULL DEFAULT 24,
  UNIQUE (scenario_id, employee_id, rest_date)
);

-- 22. schedule_validations
CREATE TABLE IF NOT EXISTS public.schedule_validations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scenario_id UUID NOT NULL REFERENCES public.schedule_scenarios(id) ON DELETE CASCADE,
  employee_id UUID REFERENCES public.employees(id) ON DELETE CASCADE,
  work_date DATE,
  severity TEXT NOT NULL CHECK (severity IN ('mandatory_violation','warning','pending_legal_validation')),
  rule_code TEXT NOT NULL,
  message TEXT NOT NULL,
  resolved BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 23. schedule_approvals
CREATE TABLE IF NOT EXISTS public.schedule_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period_id UUID NOT NULL REFERENCES public.schedule_periods(id) ON DELETE CASCADE,
  scenario_id UUID NOT NULL REFERENCES public.schedule_scenarios(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('submitted','validated','approved','rejected','published')),
  actor_email TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  comments TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 24. schedule_publications
CREATE TABLE IF NOT EXISTS public.schedule_publications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period_id UUID NOT NULL REFERENCES public.schedule_periods(id) ON DELETE CASCADE,
  scenario_id UUID NOT NULL REFERENCES public.schedule_scenarios(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL DEFAULT 1,
  valid_from DATE NOT NULL,
  valid_to DATE NOT NULL,
  published_by TEXT NOT NULL,
  published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  snapshot JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- 25. spreadsheet_imports
CREATE TABLE IF NOT EXISTS public.spreadsheet_imports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  unit_id UUID REFERENCES public.units(id) ON DELETE SET NULL,
  file_name TEXT NOT NULL,
  sheet_name TEXT NOT NULL,
  total_rows INTEGER NOT NULL DEFAULT 0,
  imported_rows INTEGER NOT NULL DEFAULT 0,
  failed_rows INTEGER NOT NULL DEFAULT 0,
  column_mapping JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'completed',
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 26. spreadsheet_import_rows
CREATE TABLE IF NOT EXISTS public.spreadsheet_import_rows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  import_id UUID NOT NULL REFERENCES public.spreadsheet_imports(id) ON DELETE CASCADE,
  row_index INTEGER NOT NULL,
  raw_data JSONB NOT NULL,
  validation_status TEXT NOT NULL CHECK (validation_status IN ('valid','duplicate','invalid_time','missing_field','conflict')),
  error_message TEXT
);

-- 27. audit_logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  actor_email TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  previous_value JSONB,
  new_value JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 28. holidays
CREATE TABLE IF NOT EXISTS public.holidays (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  holiday_date DATE NOT NULL,
  name TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('national','state','municipal')),
  state TEXT,
  city TEXT
);

CREATE INDEX IF NOT EXISTS idx_units_org ON public.units(organization_id);
CREATE INDEX IF NOT EXISTS idx_employees_unit_sector ON public.employees(unit_id, sector_id);
CREATE INDEX IF NOT EXISTS idx_assignments_scenario_date ON public.schedule_assignments(scenario_id, work_date);
CREATE INDEX IF NOT EXISTS idx_audit_org_created ON public.audit_logs(organization_id, created_at DESC);
