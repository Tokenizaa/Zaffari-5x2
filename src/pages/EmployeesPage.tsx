import React, { useEffect, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Employee, Organization, Sector, Unit } from '../types/smartshift';

interface EmployeesPageProps {
  organization: Organization | undefined;
  units: Unit[];
}

export function EmployeesPage({ organization, units }: EmployeesPageProps) {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [sectors, setSectors] = useState<Sector[]>([]);
  const [unitFilter, setUnitFilter] = useState('');
  const [search, setSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({
    unitId: units[0]?.id || '',
    sectorId: '',
    registrationCode: '',
    fullName: '',
    roleTitle: 'Operador de Caixa',
    weeklyHoursLimit: 42,
    dailyHoursLimit: 8,
    hasCompensationAgreement: false,
    habitualStart: '08:00',
    habitualEnd: '17:00',
    breakMinutes: 60,
    currentRegime: '6x1',
  });
  const [feedback, setFeedback] = useState<string | null>(null);

  async function loadEmployees() {
    if (!organization) return;
    const params = new URLSearchParams({ organizationId: organization.id });
    if (unitFilter) params.set('unitId', unitFilter);
    const list = await apiFetch<Employee[]>(`/employees?${params.toString()}`);
    setEmployees(list);
  }

  useEffect(() => {
    loadEmployees();
  }, [organization?.id, unitFilter]);

  useEffect(() => {
    const targetUnit = form.unitId || units[0]?.id;
    if (!targetUnit) return;
    apiFetch<Sector[]>(`/sectors?unitId=${targetUnit}`).then((list) => {
      setSectors(list);
      if (list.length > 0 && !list.some((s) => s.id === form.sectorId)) {
        setForm((prev) => ({ ...prev, unitId: targetUnit, sectorId: list[0].id }));
      }
    });
  }, [form.unitId, units.length]);

  const filtered = employees.filter((e) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      e.fullName.toLowerCase().includes(q) ||
      e.registrationCode.toLowerCase().includes(q) ||
      (e.sectorName || '').toLowerCase().includes(q)
    );
  });

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!organization) return;
    try {
      await apiFetch('/employees', {
        method: 'POST',
        body: JSON.stringify({ organizationId: organization.id, ...form }),
      });
      setShowModal(false);
      setForm((prev) => ({ ...prev, registrationCode: '', fullName: '' }));
      setFeedback('Colaborador cadastrado com sucesso.');
      loadEmployees();
    } catch (err: unknown) {
      setFeedback(err instanceof Error ? err.message : 'Erro ao cadastrar colaborador.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Quadro de Funcionários e Jornadas Contratuais
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Registre contratos, limites semanais/diários, horários habituais e intervalos intrajornada.
          </p>
        </div>

        <button
          onClick={() => setShowModal(true)}
          className="px-4 py-2 text-xs font-medium text-white bg-blue-900 hover:bg-blue-800 rounded-md inline-flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Cadastrar Funcionário
        </button>
      </div>

      {feedback && (
        <div className="p-3 bg-blue-50 border border-blue-200 rounded-md text-xs text-blue-900">
          {feedback}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por matrícula, nome ou setor..."
            className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-md"
          />
        </div>
        <select
          value={unitFilter}
          onChange={(e) => setUnitFilter(e.target.value)}
          className="px-3 py-1.5 text-sm border border-slate-300 rounded-md bg-white"
        >
          <option value="">Todas as unidades</option>
          {units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.internalCode} · {u.name}
            </option>
          ))}
        </select>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Matrícula</th>
                <th className="py-2.5 px-4">Nome</th>
                <th className="py-2.5 px-4">Unidade / Setor</th>
                <th className="py-2.5 px-4">Cargo</th>
                <th className="py-2.5 px-4">Jornada Habitual</th>
                <th className="py-2.5 px-4">Intervalo</th>
                <th className="py-2.5 px-4">Limite</th>
                <th className="py-2.5 px-4">Regime Atual</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-sm text-slate-500">
                    Nenhum funcionário encontrado nesta seleção. Use "Importar Planilha" ou cadastre manualmente.
                  </td>
                </tr>
              ) : (
                filtered.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-600 tabular-nums">
                      {emp.registrationCode}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{emp.fullName}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-700">
                      <div>{emp.unitName}</div>
                      <div className="text-slate-500">{emp.sectorName}</div>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-700">{emp.roleTitle}</td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-800 tabular-nums">
                      {emp.habitualStart}–{emp.habitualEnd}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-600 tabular-nums">
                      {emp.breakMinutes} min
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums">
                      {emp.weeklyHoursLimit}h/sem · {emp.dailyHoursLimit}h/dia
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-600">{emp.currentRegime}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreate}
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4"
          >
            <h3 className="font-display text-lg font-semibold text-slate-900">Cadastrar Funcionário</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Unidade</label>
                <select
                  value={form.unitId}
                  onChange={(e) => setForm({ ...form, unitId: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-md"
                >
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Setor</label>
                <select
                  value={form.sectorId}
                  onChange={(e) => setForm({ ...form, sectorId: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-md"
                >
                  {sectors.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Matrícula</label>
                <input
                  required
                  value={form.registrationCode}
                  onChange={(e) => setForm({ ...form, registrationCode: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Nome completo</label>
                <input
                  required
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-md"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Cargo</label>
                <input
                  required
                  value={form.roleTitle}
                  onChange={(e) => setForm({ ...form, roleTitle: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Entrada habitual</label>
                <input
                  type="time"
                  value={form.habitualStart}
                  onChange={(e) => setForm({ ...form, habitualStart: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Saída habitual</label>
                <input
                  type="time"
                  value={form.habitualEnd}
                  onChange={(e) => setForm({ ...form, habitualEnd: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded-md"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Intervalo (min)</label>
                <input
                  type="number"
                  value={form.breakMinutes}
                  onChange={(e) => setForm({ ...form, breakMinutes: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Limite Semanal (h)</label>
                <input
                  type="number"
                  value={form.weeklyHoursLimit}
                  onChange={(e) => setForm({ ...form, weeklyHoursLimit: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Regime atual</label>
                <select
                  value={form.currentRegime}
                  onChange={(e) => setForm({ ...form, currentRegime: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-md"
                >
                  <option value="6x1">6x1</option>
                  <option value="5x2">5x2</option>
                </select>
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={form.hasCompensationAgreement}
                onChange={(e) => setForm({ ...form, hasCompensationAgreement: e.target.checked })}
              />
              Possui instrumento legal de compensação (permite jornada diária superior a 8h)
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-blue-900 rounded-md"
              >
                Salvar Funcionário
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
