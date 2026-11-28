-- SmartShift PostgreSQL / Supabase Migration 0002: Row Level Security (RLS) Policies
-- Ensures multi-tenant isolation by organization_id and unit-level RBAC scoping.

ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.unit_operating_hours ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.unit_special_dates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sectors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sector_operating_hours ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sector_staffing_requirements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_availability ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_restrictions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schedule_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.labor_rule_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collective_agreements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schedule_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schedule_scenarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schedule_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schedule_breaks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schedule_rest_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schedule_validations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schedule_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schedule_publications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.spreadsheet_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.spreadsheet_import_rows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.holidays ENABLE ROW LEVEL SECURITY;

-- Helper function: verify membership in organization
CREATE OR REPLACE FUNCTION public.is_org_member(org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_members m
    WHERE m.organization_id = org_id
      AND m.user_id = auth.uid()
      AND m.active = TRUE
  );
$$;

-- Helper function: verify unit access (admin_geral / gestor_rh / gerente_regional or explicitly allowed unit)
CREATE OR REPLACE FUNCTION public.can_access_unit(target_unit_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.units u
    JOIN public.organization_members m ON m.organization_id = u.organization_id
    WHERE u.id = target_unit_id
      AND m.user_id = auth.uid()
      AND m.active = TRUE
      AND (
        m.role IN ('admin_geral', 'gestor_rh', 'gerente_regional')
        OR target_unit_id = ANY(m.allowed_unit_ids)
      )
  );
$$;

-- Organizations
CREATE POLICY "org_select" ON public.organizations
  FOR SELECT USING (public.is_org_member(id));

CREATE POLICY "org_manage_admin" ON public.organizations
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.organization_members m
      WHERE m.organization_id = id AND m.user_id = auth.uid() AND m.role = 'admin_geral'
    )
  );

-- Units
CREATE POLICY "units_select" ON public.units
  FOR SELECT USING (public.can_access_unit(id));

CREATE POLICY "units_modify" ON public.units
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.organization_members m
      WHERE m.organization_id = organization_id
        AND m.user_id = auth.uid()
        AND m.role IN ('admin_geral', 'gestor_rh', 'gerente_unidade')
        AND (m.role IN ('admin_geral', 'gestor_rh') OR id = ANY(m.allowed_unit_ids))
    )
  );

-- Unit Operating Hours & Special Dates
CREATE POLICY "unit_hours_select" ON public.unit_operating_hours
  FOR SELECT USING (public.can_access_unit(unit_id));

CREATE POLICY "unit_special_dates_select" ON public.unit_special_dates
  FOR SELECT USING (public.can_access_unit(unit_id));

-- Sectors
CREATE POLICY "sectors_select" ON public.sectors
  FOR SELECT USING (public.can_access_unit(unit_id));

-- Employees
CREATE POLICY "employees_select" ON public.employees
  FOR SELECT USING (public.can_access_unit(unit_id));

CREATE POLICY "employees_write" ON public.employees
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.organization_members m
      WHERE m.organization_id = organization_id
        AND m.user_id = auth.uid()
        AND m.role IN ('admin_geral', 'gestor_rh', 'gerente_unidade')
    )
  );

-- Schedule Periods, Scenarios, Assignments, Validations, Approvals, Publications
CREATE POLICY "schedule_periods_select" ON public.schedule_periods
  FOR SELECT USING (public.can_access_unit(unit_id));

CREATE POLICY "schedule_scenarios_select" ON public.schedule_scenarios
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.schedule_periods p
      WHERE p.id = period_id AND public.can_access_unit(p.unit_id)
    )
  );

CREATE POLICY "schedule_assignments_select" ON public.schedule_assignments
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.schedule_scenarios s
      JOIN public.schedule_periods p ON p.id = s.period_id
      WHERE s.id = scenario_id AND public.can_access_unit(p.unit_id)
    )
  );

CREATE POLICY "audit_logs_select" ON public.audit_logs
  FOR SELECT USING (public.is_org_member(organization_id));
