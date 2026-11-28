import React, { useEffect, useState } from 'react';
import {
  Search,
  Download,
  FileText,
  RefreshCw,
  Plus,
  Edit3,
  CalendarPlus,
  ExternalLink,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { exportZaffariUnitsCsv, exportZaffariUnitsPdf } from '../lib/exporters';
import type {
  CommercialFormat,
  DayType,
  NetworkMonitoringStats,
  Organization,
  Unit,
  UnitOperatingHour,
} from '../types/smartshift';

const DAY_LABELS: Record<DayType, string> = {
  monday: 'Segunda-feira',
  tuesday: 'Terça-feira',
  wednesday: 'Quarta-feira',
  thursday: 'Quinta-feira',
  friday: 'Sexta-feira',
  saturday: 'Sábado',
  sunday: 'Domingo',
  holiday: 'Feriados',
};

const ALL_DAYS: DayType[] = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
  'holiday',
];

interface NetworkUnitsPageProps {
  organization: Organization | undefined;
  units: Unit[];
  onRefresh: () => void;
}

export function NetworkUnitsPage({ organization, units, onRefresh }: NetworkUnitsPageProps) {
  const [search, setSearch] = useState('');
  const [cityFilter, setCityFilter] = useState('');
  const [formatFilter, setFormatFilter] = useState('');
  const [brandFilter, setBrandFilter] = useState('');
  const [monitoring, setMonitoring] = useState<NetworkMonitoringStats | null>(null);
  const [editingUnit, setEditingUnit] = useState<Unit | null>(null);
  const [editHours, setEditHours] = useState<UnitOperatingHour[]>([]);
  const [editVerification, setEditVerification] = useState<Unit['verificationStatus']>(
    'public_initial_pending_operational_confirmation'
  );
  const [editManager, setEditManager] = useState('');
  const [showNewModal, setShowNewModal] = useState(false);
  const [newUnit, setNewUnit] = useState({
    internalCode: '',
    name: '',
    commercialFormat: 'Supermercado' as CommercialFormat,
    brandGroup: 'Zaffari/Bourbon',
    city: 'Porto Alegre',
    state: 'RS',
    address: '',
    monSatOpen: '07:30',
    monSatClose: '22:00',
    sunOpen: '08:00',
    sunClose: '21:00',
  });
  const [specialDateForm, setSpecialDateForm] = useState({
    specialDate: '2026-12-25',
    description: 'Natal',
    dateCategory: 'national_holiday' as const,
    isClosed: true,
    openTime: '08:00',
    closeTime: '18:00',
  });
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!organization) return;
    apiFetch<NetworkMonitoringStats>(`/units/network-monitoring?organizationId=${organization.id}`)
      .then(setMonitoring)
      .catch(() => setMonitoring(null));
  }, [organization?.id, units.length]);

  const cities = Array.from(new Set(units.map((u) => u.city))).sort();

  const filtered = units.filter((u) => {
    if (cityFilter && u.city !== cityFilter) return false;
    if (formatFilter && u.commercialFormat !== formatFilter) return false;
    if (brandFilter && u.brandGroup !== brandFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        u.name.toLowerCase().includes(q) ||
        u.internalCode.toLowerCase().includes(q) ||
        u.city.toLowerCase().includes(q)
      );
    }
    return true;
  });

  function openEditModal(u: Unit) {
    setEditingUnit(u);
    setEditVerification(u.verificationStatus);
    setEditManager(u.managerName || '');
    const mapped = ALL_DAYS.map((dayType) => {
      const found = u.operatingHours?.find((h) => h.dayType === dayType);
      return (
        found || {
          unitId: u.id,
          dayType,
          isClosed: false,
          openTime: null,
          closeTime: null,
          closesNextDay: false,
          notes: null,
        }
      );
    });
    setEditHours(mapped);
  }

  async function saveUnitHours(e: React.FormEvent) {
    e.preventDefault();
    if (!editingUnit) return;
    await apiFetch(`/units/${editingUnit.id}/hours`, {
      method: 'PUT',
      body: JSON.stringify({
        verificationStatus: editVerification,
        managerName: editManager,
        hours: editHours.map((h) => ({
          dayType: h.dayType,
          isClosed: h.isClosed,
          openTime: h.openTime,
          closeTime: h.closeTime,
          closesNextDay: h.closesNextDay,
          notes: h.notes,
        })),
      }),
    });
    setFeedback(`Horários comerciais da unidade "${editingUnit.name}" atualizados e protegidos contra sobrescrita.`);
    setEditingUnit(null);
    onRefresh();
  }

  async function addSpecialDate() {
    if (!editingUnit) return;
    await apiFetch(`/units/${editingUnit.id}/special-dates`, {
      method: 'POST',
      body: JSON.stringify(specialDateForm),
    });
    setFeedback(`Data especial "${specialDateForm.description}" adicionada em ${editingUnit.name}.`);
    onRefresh();
  }

  async function handleCreateUnit(e: React.FormEvent) {
    e.preventDefault();
    if (!organization) return;
    await apiFetch('/units', {
      method: 'POST',
      body: JSON.stringify({ organizationId: organization.id, ...newUnit }),
    });
    setShowNewModal(false);
    setNewUnit({
      internalCode: '',
      name: '',
      commercialFormat: 'Supermercado',
      brandGroup: 'Zaffari/Bourbon',
      city: 'Porto Alegre',
      state: 'RS',
      address: '',
      monSatOpen: '07:30',
      monSatClose: '22:00',
      sunOpen: '08:00',
      sunClose: '21:00',
    });
    setFeedback('Nova unidade operacional cadastrada.');
    onRefresh();
  }

  async function handleReseed() {
    const res = await apiFetch<{ inserted: number; skippedUserModified: number; total: number }>(
      '/units/reseed-zaffari',
      { method: 'POST' }
    );
    setFeedback(
      `Sincronização idempotente executada: ${res.total} unidades verificadas, ${res.inserted} novas inseridas, ${res.skippedUserModified} preservada(s) por edição manual.`
    );
    onRefresh();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Unidades da Rede — Sincronização e Horários Comerciais
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Horário comercial da loja mantido separado da jornada individual dos colaboradores.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            onClick={() => exportZaffariUnitsCsv(filtered)}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar CSV (BI)
          </button>
          <button
            onClick={() => exportZaffariUnitsPdf(filtered)}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" />
            Exportar PDF
          </button>
          <button
            onClick={handleReseed}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Sincronizar Seed
          </button>
          <button
            onClick={() => setShowNewModal(true)}
            className="px-3.5 py-2 text-xs font-medium text-white bg-blue-900 hover:bg-blue-800 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Nova Unidade
          </button>
        </div>
      </div>

      {/* Monitoramento da Rede */}
      {monitoring && (
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900">Monitoramento da rede</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Base pública identificada em{' '}
                <span className="font-mono">{monitoring.consultedAt}</span> ·{' '}
                <a
                  href={monitoring.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-blue-900 hover:underline inline-flex items-center gap-1"
                >
                  Localizador Oficial Grupo Zaffari
                  <ExternalLink className="w-3 h-3" />
                </a>
              </p>
            </div>
            <div className="text-xs text-slate-600">
              Base pública inicial — ainda não representa confirmação operacional ou quadro de funcionários.
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 pt-4">
            <div>
              <div className="text-xs text-slate-500">Unidades identificadas</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {monitoring.totalUnits}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Zaffari / Bourbon</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {monitoring.zaffariBourbonCount}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Cestto (Atacadista)</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {monitoring.cesttoCount}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Confirmadas operacionalmente</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
                {monitoring.verifiedOperationalCount}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Editadas manualmente</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-blue-900 tabular-nums">
                {monitoring.userModifiedCount}
              </div>
            </div>
          </div>
        </div>
      )}

      {feedback && (
        <div className="p-3 bg-blue-50 border border-blue-200 rounded-md text-xs text-blue-900">
          {feedback}
        </div>
      )}

      {/* Search & Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome, código ou cidade..."
            className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-900"
          />
        </div>

        <select
          value={cityFilter}
          onChange={(e) => setCityFilter(e.target.value)}
          className="px-3 py-1.5 text-sm border border-slate-300 rounded-md bg-white text-slate-700"
        >
          <option value="">Todas as cidades</option>
          {cities.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <select
          value={formatFilter}
          onChange={(e) => setFormatFilter(e.target.value)}
          className="px-3 py-1.5 text-sm border border-slate-300 rounded-md bg-white text-slate-700"
        >
          <option value="">Todos os formatos</option>
          <option value="Supermercado">Supermercado</option>
          <option value="Hipermercado">Hipermercado</option>
          <option value="Atacadista">Atacadista (Cestto)</option>
        </select>

        <select
          value={brandFilter}
          onChange={(e) => setBrandFilter(e.target.value)}
          className="px-3 py-1.5 text-sm border border-slate-300 rounded-md bg-white text-slate-700"
        >
          <option value="">Todas as bandeiras</option>
          <option value="Zaffari/Bourbon">Zaffari / Bourbon</option>
          <option value="Cestto">Cestto</option>
        </select>
      </div>

      {/* Units Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Código</th>
                <th className="py-2.5 px-4">Unidade</th>
                <th className="py-2.5 px-4">Formato / Bandeira</th>
                <th className="py-2.5 px-4">Município</th>
                <th className="py-2.5 px-4">Seg–Sáb</th>
                <th className="py-2.5 px-4">Domingo</th>
                <th className="py-2.5 px-4">Situação Verificação</th>
                <th className="py-2.5 px-4">Atualização</th>
                <th className="py-2.5 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.map((u) => {
                const mon = u.operatingHours?.find((h) => h.dayType === 'monday');
                const sun = u.operatingHours?.find((h) => h.dayType === 'sunday');
                return (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {u.internalCode}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{u.name}</div>
                      <div className="text-xs text-slate-500">{u.regionGroup}</div>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                      <span>{u.commercialFormat}</span>
                      <span className="text-slate-300 mx-1.5">·</span>
                      <span className="text-slate-500">{u.brandGroup}</span>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                      {u.city}/{u.state}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-800 tabular-nums whitespace-nowrap">
                      {mon?.openTime || '--'}–{mon?.closeTime || '--'}
                      {mon?.closesNextDay ? ' (+1d)' : ''}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-800 tabular-nums whitespace-nowrap">
                      {sun?.openTime || '--'}–{sun?.closeTime || '--'}
                    </td>
                    <td className="py-2.5 px-4 text-xs">
                      {u.verificationStatus === 'verified_operational' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Confirmada
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                          <Clock className="w-3.5 h-3.5" />
                          Pendente confirmação
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {u.consultedAt || u.updatedAt.slice(0, 10)}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <button
                        onClick={() => openEditModal(u)}
                        className="text-xs font-medium text-blue-900 hover:underline inline-flex items-center gap-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Horários
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Operating Hours Modal */}
      {editingUnit && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h3 className="font-display text-lg font-semibold text-slate-900">
                  {editingUnit.name} ({editingUnit.internalCode})
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  {editingUnit.commercialFormat} · {editingUnit.city}/{editingUnit.state} · Fonte:{' '}
                  {editingUnit.sourceName}
                </p>
              </div>
              <button
                onClick={() => setEditingUnit(null)}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                Fechar
              </button>
            </div>

            <form onSubmit={saveUnitHours} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Situação de verificação operacional
                  </label>
                  <select
                    value={editVerification}
                    onChange={(e) => setEditVerification(e.target.value as Unit['verificationStatus'])}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  >
                    <option value="public_initial_pending_operational_confirmation">
                      Dado público inicial (pendente de confirmação operacional)
                    </option>
                    <option value="verified_operational">Confirmado operacionalmente</option>
                    <option value="divergent">Divergente da fonte pública</option>
                    <option value="pending_review">Em revisão pelo gestor</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Responsável pela unidade
                  </label>
                  <input
                    type="text"
                    value={editManager}
                    onChange={(e) => setEditManager(e.target.value)}
                    placeholder="Nome do gerente"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                      <th className="py-2 px-3">Dia / Categoria</th>
                      <th className="py-2 px-3">Fechado</th>
                      <th className="py-2 px-3">Abertura</th>
                      <th className="py-2 px-3">Fechamento</th>
                      <th className="py-2 px-3">Passa meia-noite</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {editHours.map((h, idx) => (
                      <tr key={h.dayType}>
                        <td className="py-2 px-3 font-medium text-slate-800">{DAY_LABELS[h.dayType]}</td>
                        <td className="py-2 px-3">
                          <input
                            type="checkbox"
                            checked={h.isClosed}
                            onChange={(e) => {
                              const next = [...editHours];
                              next[idx] = { ...h, isClosed: e.target.checked };
                              setEditHours(next);
                            }}
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="time"
                            disabled={h.isClosed}
                            value={h.openTime || ''}
                            onChange={(e) => {
                              const next = [...editHours];
                              next[idx] = { ...h, openTime: e.target.value || null };
                              setEditHours(next);
                            }}
                            className="px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="time"
                            disabled={h.isClosed}
                            value={h.closeTime || ''}
                            onChange={(e) => {
                              const next = [...editHours];
                              next[idx] = { ...h, closeTime: e.target.value || null };
                              setEditHours(next);
                            }}
                            className="px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="checkbox"
                            disabled={h.isClosed}
                            checked={h.closesNextDay}
                            onChange={(e) => {
                              const next = [...editHours];
                              next[idx] = { ...h, closesNextDay: e.target.checked };
                              setEditHours(next);
                            }}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="border-t border-slate-200 pt-4">
                <h4 className="text-xs font-semibold text-slate-800 mb-2">
                  Cadastrar data especial / feriado específico desta unidade
                </h4>
                <div className="flex flex-wrap items-end gap-2">
                  <input
                    type="date"
                    value={specialDateForm.specialDate}
                    onChange={(e) =>
                      setSpecialDateForm({ ...specialDateForm, specialDate: e.target.value })
                    }
                    className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded"
                  />
                  <input
                    type="text"
                    value={specialDateForm.description}
                    onChange={(e) =>
                      setSpecialDateForm({ ...specialDateForm, description: e.target.value })
                    }
                    placeholder="Descrição (ex.: Natal)"
                    className="px-2.5 py-1.5 text-xs border border-slate-300 rounded flex-1 min-w-[140px]"
                  />
                  <label className="flex items-center gap-1.5 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={specialDateForm.isClosed}
                      onChange={(e) =>
                        setSpecialDateForm({ ...specialDateForm, isClosed: e.target.checked })
                      }
                    />
                    Loja fechada
                  </label>
                  <button
                    type="button"
                    onClick={addSpecialDate}
                    className="px-3 py-1.5 text-xs font-medium text-blue-900 border border-blue-200 hover:bg-blue-50 rounded inline-flex items-center gap-1"
                  >
                    <CalendarPlus className="w-3.5 h-3.5" />
                    Adicionar data
                  </button>
                </div>
                {editingUnit.specialDates && editingUnit.specialDates.length > 0 && (
                  <div className="mt-2 text-xs text-slate-600 space-y-1">
                    {editingUnit.specialDates.map((sd) => (
                      <div key={sd.id} className="font-mono">
                        {sd.specialDate} · {sd.description} ·{' '}
                        {sd.isClosed ? 'Fechada' : `${sd.openTime}–${sd.closeTime}`}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingUnit(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-900 hover:bg-blue-800 rounded-md"
                >
                  Salvar Horários Comerciais
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* New Unit Modal */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateUnit}
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4"
          >
            <h3 className="font-display text-lg font-semibold text-slate-900">Cadastrar Nova Unidade</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Código interno</label>
                <input
                  required
                  value={newUnit.internalCode}
                  onChange={(e) => setNewUnit({ ...newUnit, internalCode: e.target.value })}
                  placeholder="Ex.: ZAF-POA-031"
                  className="w-full px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Formato comercial</label>
                <select
                  value={newUnit.commercialFormat}
                  onChange={(e) =>
                    setNewUnit({ ...newUnit, commercialFormat: e.target.value as CommercialFormat })
                  }
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md"
                >
                  <option value="Supermercado">Supermercado</option>
                  <option value="Hipermercado">Hipermercado</option>
                  <option value="Atacadista">Atacadista</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nome da unidade</label>
              <input
                required
                value={newUnit.name}
                onChange={(e) => setNewUnit({ ...newUnit, name: e.target.value })}
                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Cidade</label>
                <input
                  required
                  value={newUnit.city}
                  onChange={(e) => setNewUnit({ ...newUnit, city: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">UF</label>
                <input
                  required
                  maxLength={2}
                  value={newUnit.state}
                  onChange={(e) => setNewUnit({ ...newUnit, state: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md"
                />
              </div>
            </div>
            <div className="grid grid-cols-4 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Seg–Sáb Abre</label>
                <input
                  type="time"
                  value={newUnit.monSatOpen}
                  onChange={(e) => setNewUnit({ ...newUnit, monSatOpen: e.target.value })}
                  className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Seg–Sáb Fecha</label>
                <input
                  type="time"
                  value={newUnit.monSatClose}
                  onChange={(e) => setNewUnit({ ...newUnit, monSatClose: e.target.value })}
                  className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Dom Abre</label>
                <input
                  type="time"
                  value={newUnit.sunOpen}
                  onChange={(e) => setNewUnit({ ...newUnit, sunOpen: e.target.value })}
                  className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Dom Fecha</label>
                <input
                  type="time"
                  value={newUnit.sunClose}
                  onChange={(e) => setNewUnit({ ...newUnit, sunClose: e.target.value })}
                  className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-blue-900 rounded-md"
              >
                Salvar Unidade
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
