import React from 'react';
import { CalendarPlus, SlidersHorizontal, Table2, History } from 'lucide-react';
import type { NavTab } from '../types/zaffari5x2';

interface LayoutProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  selectedUnitName: string;
  hasActiveResult: boolean;
  historyCount: number;
  children: React.ReactNode;
}

const TABS: Array<{
  key: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'generate', label: 'Gerar escala', icon: CalendarPlus },
  { key: 'config', label: 'Configurações', icon: SlidersHorizontal },
  { key: 'results', label: 'Resultados', icon: Table2 },
  { key: 'history', label: 'Histórico', icon: History },
];

export function Layout({
  activeTab,
  onSelectTab,
  selectedUnitName,
  hasActiveResult,
  historyCount,
  children,
}: LayoutProps) {
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 shrink-0">
            <div className="w-8 h-8 rounded-md bg-blue-900 text-white flex items-center justify-center font-display font-bold text-sm tracking-tight">
              Z5
            </div>
            <div>
              <div className="font-display font-bold text-base text-slate-900 leading-tight whitespace-nowrap">
                Zaffari 5x2
              </div>
              <div className="text-[11px] text-slate-500 leading-tight whitespace-nowrap hidden sm:block">
                Gerador inteligente de escalas
              </div>
            </div>
          </div>

          <nav className="flex items-center gap-1 overflow-x-auto" aria-label="Navegação principal">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.key;
              const countSuffix =
                tab.key === 'history' && historyCount > 0 ? ` (${historyCount})` : '';
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => onSelectTab(tab.key)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-blue-900 text-white font-semibold'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 font-medium'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`} />
                  <span>
                    {tab.label}
                    {countSuffix}
                  </span>
                </button>
              );
            })}
          </nav>

          <div className="hidden md:flex items-center gap-3 text-right shrink-0">
            <div>
              <div className="text-xs font-medium text-slate-900 whitespace-nowrap max-w-[240px] truncate">
                {selectedUnitName}
              </div>
              <div className="text-[11px] text-slate-500 whitespace-nowrap">
                {hasActiveResult ? 'Escala pronta para conferência' : 'Processamento local em navegador'}
              </div>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1360px] w-full mx-auto px-4 sm:px-6 py-6">{children}</main>
    </div>
  );
}
