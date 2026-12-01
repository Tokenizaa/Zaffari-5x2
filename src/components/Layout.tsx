import React, { useState } from 'react';
import {
  CalendarPlus,
  Users,
  SlidersHorizontal,
  Table2,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
  Sun,
  Moon,
  Info,
  HelpCircle,
} from 'lucide-react';
import type { NavTab, ThemeMode } from '../types/zaffari5x2';

interface LayoutProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  selectedUnitName: string;
  employeeCount: number;
  dataMode: 'real' | 'demo';
  hasActiveResult: boolean;
  theme: ThemeMode;
  onToggleTheme: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  key: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'generate', label: 'Gerar escala', icon: CalendarPlus },
  { key: 'employees', label: 'Funcionários', icon: Users },
  { key: 'config', label: 'Configurações', icon: SlidersHorizontal },
  { key: 'results', label: 'Resultados', icon: Table2 },
  { key: 'help', label: 'Central de Ajuda', icon: HelpCircle },
];

export function Layout({
  activeTab,
  onSelectTab,
  selectedUnitName,
  employeeCount,
  dataMode,
  hasActiveResult,
  theme,
  onToggleTheme,
  children,
}: LayoutProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);

  const activeItem = NAV_ITEMS.find((n) => n.key === activeTab) || NAV_ITEMS[0];

  const renderSidebarInner = (isMobile: boolean) => {
    const isCompact = !isMobile && collapsed;
    return (
      <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
        {/* Identity */}
        <div
          className={`h-16 px-4 flex items-center border-b border-slate-200 dark:border-slate-800 shrink-0 ${
            isCompact ? 'justify-center' : 'justify-between'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-md bg-blue-900 dark:bg-blue-700 text-white flex items-center justify-center font-display font-bold text-sm shrink-0">
              Z5
            </div>
            {!isCompact && (
              <div className="min-w-0">
                <div className="font-display font-bold text-base text-slate-900 dark:text-slate-100 leading-tight whitespace-nowrap truncate">
                  Zaffari 5x2
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 leading-tight whitespace-nowrap truncate">
                  Conversor 6x1 → 5x2
                </div>
              </div>
            )}
          </div>

          {isMobile ? (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded-md"
              aria-label="Fechar menu lateral"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            !isCompact && (
              <button
                type="button"
                onClick={() => setCollapsed(true)}
                className="p-1.5 text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 rounded-md"
                title="Recolher menu"
                aria-label="Recolher sidebar"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            )
          )}
        </div>

        {isCompact && (
          <div className="px-2 pt-3 flex justify-center">
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              className="p-2 text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 rounded-md"
              title="Expandir menu"
              aria-label="Expandir sidebar"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Primary Navigation */}
        <nav className="flex-1 px-2.5 py-4 space-y-1 overflow-y-auto" aria-label="Menu principal">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            const badgeCount =
              item.key === 'employees' && employeeCount > 0 ? ` (${employeeCount})` : '';
            return (
              <button
                key={item.key}
                type="button"
                title={isCompact ? item.label : undefined}
                onClick={() => {
                  onSelectTab(item.key);
                  setMobileOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm transition-colors whitespace-nowrap ${
                  isCompact ? 'justify-center px-2' : ''
                } ${
                  active
                    ? 'bg-blue-900 text-white dark:bg-blue-700 font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 font-medium'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-white' : 'text-slate-400 dark:text-slate-500'
                  }`}
                />
                {!isCompact && (
                  <span className="truncate">
                    {item.label}
                    {badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Footer */}
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'Alternar para modo claro' : 'Alternar para modo escuro'}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap ${
              isCompact ? 'justify-center' : ''
            }`}
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400 shrink-0" />
            ) : (
              <Moon className="w-4 h-4 text-slate-500 shrink-0" />
            )}
            {!isCompact && <span>{theme === 'dark' ? 'Modo claro' : 'Modo escuro'}</span>}
          </button>

          <button
            type="button"
            onClick={() => setAboutOpen(true)}
            title="Informações sobre o funcionamento da ferramenta"
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap ${
              isCompact ? 'justify-center' : ''
            }`}
          >
            <Info className="w-4 h-4 shrink-0" />
            {!isCompact && <span>Sobre o funcionamento</span>}
          </button>

          {!isCompact && (
            <div className="px-2.5 pt-1 text-xs text-slate-500 dark:text-slate-400 space-y-0.5">
              <div className="font-mono tabular-nums">Zaffari 5x2 · v3.1</div>
              <div>Configurações salvas neste dispositivo</div>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Fixed Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 sticky top-0 h-screen transition-all duration-150 ${
          collapsed ? 'w-16' : 'w-72'
        }`}
      >
        {renderSidebarInner(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-64 h-full">{renderSidebarInner(true)}</div>
        </div>
      )}

      {/* Main Content Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact context bar (mobile trigger + active context, NOT a navigation bar) */}
        <div className="h-14 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-md"
              aria-label="Abrir menu lateral"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0">
              <span className="font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                {activeItem.label}
              </span>
              <span aria-hidden="true">/</span>
              <span className="truncate">{selectedUnitName}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs shrink-0">
            {dataMode === 'demo' && (
              <span className="font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap">
                MODO DE DEMONSTRAÇÃO
              </span>
            )}
            <span className="hidden sm:inline text-slate-500 dark:text-slate-400 whitespace-nowrap">
              {hasActiveResult ? 'Resultado disponível nesta sessão' : 'Configurações salvas no dispositivo · escalas temporárias'}
            </span>
          </div>
        </div>

        <main className="flex-1 px-4 sm:px-6 py-6 max-w-[1320px] w-full mx-auto">{children}</main>
      </div>

      {/* About / How It Works Modal */}
      {aboutOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                Sobre o Zaffari 5x2 (Modo Local)
              </h2>
              <button
                type="button"
                onClick={() => setAboutOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                aria-label="Fechar informações"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-2.5 leading-relaxed">
              <p>
                <strong>Processamento 100% local:</strong> todas as planilhas importadas, cadastros manuais, cálculos matemáticos de escala 5x2, validações trabalhistas e exportações em PDF/Excel são processados diretamente no seu navegador, sem envio de dados para servidores externos.
              </p>
              <p>
                <strong>O que fica salvo:</strong> horários de funcionamento, setores, demanda por faixa horária e regras da unidade são gravados neste dispositivo e permanecem após atualizar a página. <strong>Funcionários, planilhas importadas e escalas geradas ainda são temporários:</strong> permanecem apenas durante a sessão; exporte a escala finalizada antes de fechar a página.
              </p>
              <p>
                <strong>Separação de dados demonstrativos:</strong> ao acionar o modo de demonstração, os dados fictícios ficam isolados e identificados em todas as telas e arquivos exportados, sem misturar com seus dados reais.
              </p>
            </div>
            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setAboutOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-900 hover:bg-blue-800 dark:bg-blue-700 dark:hover:bg-blue-600 rounded-md"
              >
                Entendi
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
