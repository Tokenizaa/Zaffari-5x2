import React, { useState } from 'react';
import {
  LayoutDashboard,
  Building2,
  Store,
  Layers,
  Users,
  FileSpreadsheet,
  CalendarDays,
  Sliders,
  Activity,
  Scale,
  FileBarChart,
  CheckSquare,
  Settings,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import type { AuthUser, Organization } from '../types/smartshift';

export type NavKey =
  | 'overview'
  | 'organizations'
  | 'units'
  | 'sectors'
  | 'employees'
  | 'import'
  | 'schedules'
  | 'simulator'
  | 'coverage'
  | 'compliance'
  | 'reports'
  | 'approvals'
  | 'settings';

export const NAV_ITEMS: Array<{ key: NavKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'overview', label: 'Visão geral', icon: LayoutDashboard },
  { key: 'organizations', label: 'Organizações', icon: Building2 },
  { key: 'units', label: 'Unidades da Rede', icon: Store },
  { key: 'sectors', label: 'Setores e Demanda', icon: Layers },
  { key: 'employees', label: 'Funcionários', icon: Users },
  { key: 'import', label: 'Importar Planilha', icon: FileSpreadsheet },
  { key: 'schedules', label: 'Escalas', icon: CalendarDays },
  { key: 'simulator', label: 'Simulador 5x2', icon: Sliders },
  { key: 'coverage', label: 'Cobertura Operacional', icon: Activity },
  { key: 'compliance', label: 'Compliance Trabalhista', icon: Scale },
  { key: 'reports', label: 'Relatórios', icon: FileBarChart },
  { key: 'approvals', label: 'Aprovações', icon: CheckSquare },
  { key: 'settings', label: 'Configurações', icon: Settings },
];

interface LayoutProps {
  activeNav: NavKey;
  onSelectNav: (key: NavKey) => void;
  user: AuthUser;
  organizations: Organization[];
  selectedOrgId: string;
  onChangeOrg: (orgId: string) => void;
  onLogout: () => void;
  children: React.ReactNode;
}

export function Layout({
  activeNav,
  onSelectNav,
  user,
  organizations,
  selectedOrgId,
  onChangeOrg,
  onLogout,
  children,
}: LayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const activeItem = NAV_ITEMS.find((n) => n.key === activeNav);
  const selectedOrg = organizations.find((o) => o.id === selectedOrgId);

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200 w-64">
      <div className="px-5 h-16 flex items-center justify-between border-b border-slate-200 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-md bg-blue-900 text-white flex items-center justify-center font-display font-bold text-sm">
            S
          </div>
          <span className="font-display font-bold text-base text-slate-900 tracking-tight whitespace-nowrap">
            SmartShift
          </span>
        </div>
        <button
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900"
          aria-label="Fechar menu"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="px-4 py-3 border-b border-slate-100">
        <label className="block text-xs font-medium text-slate-500 mb-1.5">Organização ativa</label>
        <select
          value={selectedOrgId}
          onChange={(e) => onChangeOrg(e.target.value)}
          className="w-full px-2.5 py-1.5 text-xs font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:border-blue-900"
        >
          {organizations.map((org) => (
            <option key={org.id} value={org.id}>
              {org.isDemo ? `[DEMO] ${org.name.replace(/^DEMO — /, '')}` : org.name}
            </option>
          ))}
        </select>
        {selectedOrg?.isDemo && (
          <p className="mt-1.5 text-[11px] font-medium text-amber-700">
            Ambiente DEMO · Dados simulados separados da base real
          </p>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = item.key === activeNav;
          return (
            <button
              key={item.key}
              onClick={() => {
                onSelectNav(item.key);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm rounded-md transition-colors whitespace-nowrap ${
                active
                  ? 'bg-blue-900/10 text-blue-900 font-semibold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 font-medium'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-900' : 'text-slate-400'}`} />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-200 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 truncate">{user.fullName}</div>
            <div className="text-[11px] text-slate-500 truncate">{user.role}</div>
          </div>
          <button
            onClick={onLogout}
            title="Sair"
            className="p-2 text-slate-400 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block shrink-0 sticky top-0 h-screen">{sidebarContent}</aside>

      {/* Mobile drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/30" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}

      {/* Main viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-6 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 text-slate-600 hover:text-slate-900"
              aria-label="Abrir navegação"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 truncate hidden sm:inline">
                {selectedOrg?.name || 'SmartShift'}
              </span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <h1 className="font-display font-semibold text-slate-900 truncate">
                {activeItem?.label || 'Visão geral'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={() => onSelectNav('simulator')}
              className="px-3.5 py-2 text-xs font-medium text-white bg-blue-900 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              Gerar Escala 5x2
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
