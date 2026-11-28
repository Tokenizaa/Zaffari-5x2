import React, { useEffect, useState } from 'react';
import { apiFetch, setAuthToken } from './lib/api';
import { AuthGate } from './components/AuthGate';
import { Layout, NavKey } from './components/Layout';
import { DashboardPage } from './pages/DashboardPage';
import { OrganizationsPage } from './pages/OrganizationsPage';
import { NetworkUnitsPage } from './pages/NetworkUnitsPage';
import { SectorsPage } from './pages/SectorsPage';
import { EmployeesPage } from './pages/EmployeesPage';
import { ImportPage } from './pages/ImportPage';
import { SchedulesPage } from './pages/SchedulesPage';
import { SimulatorPage } from './pages/SimulatorPage';
import { CoveragePage } from './pages/CoveragePage';
import { CompliancePage } from './pages/CompliancePage';
import { ReportsPage } from './pages/ReportsPage';
import { ApprovalsPage } from './pages/ApprovalsPage';
import { SettingsPage } from './pages/SettingsPage';
import type { AuthUser, Organization, Unit } from './types/smartshift';

export default function App() {
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [adminConfigured, setAdminConfigured] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activeNav, setActiveNav] = useState<NavKey>('overview');
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState<string>('');
  const [units, setUnits] = useState<Unit[]>([]);

  useEffect(() => {
    apiFetch<{ adminConfigured: boolean }>('/auth/status')
      .then((res) => setAdminConfigured(res.adminConfigured))
      .catch(() => {})
      .finally(() => setCheckingAuth(false));
  }, []);

  async function loadOrganizations() {
    const orgs = await apiFetch<Organization[]>('/organizations');
    setOrganizations(orgs);
    if (orgs.length > 0 && (!selectedOrgId || !orgs.some((o) => o.id === selectedOrgId))) {
      setSelectedOrgId(orgs[0].id);
    }
  }

  async function loadUnits(orgId: string) {
    if (!orgId) return;
    const list = await apiFetch<Unit[]>(`/units?organizationId=${orgId}`);
    setUnits(list);
  }

  useEffect(() => {
    if (user) {
      loadOrganizations();
    }
  }, [user]);

  useEffect(() => {
    if (user && selectedOrgId) {
      loadUnits(selectedOrgId);
    }
  }, [user, selectedOrgId]);

  function handleLogout() {
    setAuthToken(null);
    setUser(null);
    setAdminConfigured(true);
  }

  if (checkingAuth) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
        Carregando SmartShift...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        adminConfigured={adminConfigured}
        onAuthenticated={(u) => {
          setAdminConfigured(true);
          setUser(u);
        }}
      />
    );
  }

  const activeOrg = organizations.find((o) => o.id === selectedOrgId);

  return (
    <Layout
      activeNav={activeNav}
      onSelectNav={setActiveNav}
      user={user}
      organizations={organizations}
      selectedOrgId={selectedOrgId}
      onChangeOrg={setSelectedOrgId}
      onLogout={handleLogout}
    >
      {activeNav === 'overview' && (
        <DashboardPage
          organization={activeOrg}
          units={units}
          onNavigate={setActiveNav}
          onSwitchToDemo={() => {
            const demo = organizations.find((o) => o.isDemo);
            if (demo) setSelectedOrgId(demo.id);
          }}
        />
      )}

      {activeNav === 'organizations' && (
        <OrganizationsPage
          organizations={organizations}
          selectedOrgId={selectedOrgId}
          onSelectOrg={setSelectedOrgId}
          onRefresh={loadOrganizations}
        />
      )}

      {activeNav === 'units' && (
        <NetworkUnitsPage
          organization={activeOrg}
          units={units}
          onRefresh={() => {
            loadOrganizations();
            loadUnits(selectedOrgId);
          }}
        />
      )}

      {activeNav === 'sectors' && <SectorsPage units={units} />}

      {activeNav === 'employees' && <EmployeesPage organization={activeOrg} units={units} />}

      {activeNav === 'import' && <ImportPage organization={activeOrg} units={units} />}

      {activeNav === 'schedules' && <SchedulesPage organization={activeOrg} />}

      {activeNav === 'simulator' && (
        <SimulatorPage
          organization={activeOrg}
          units={units}
          onOpenSchedule={() => setActiveNav('schedules')}
        />
      )}

      {activeNav === 'coverage' && <CoveragePage organization={activeOrg} />}

      {activeNav === 'compliance' && <CompliancePage organization={activeOrg} />}

      {activeNav === 'reports' && <ReportsPage organization={activeOrg} />}

      {activeNav === 'approvals' && <ApprovalsPage organization={activeOrg} />}

      {activeNav === 'settings' && <SettingsPage organization={activeOrg} units={units} />}
    </Layout>
  );
}
