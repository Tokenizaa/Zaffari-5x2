import React, { useMemo, useState } from 'react';
import { Plus, Pencil, Copy, Trash2, Search, X, Check, HelpCircle } from 'lucide-react';
import type { Employee, Sector, Unit } from '../types/smartshift';
import { computeWorkedMinutes, minutesToTime, parseTimeToMinutes } from '../engine/laborEngine';

interface EmployeesPageProps {
  employees: Employee[];
  units: Unit[];
  sectors: Sector[];
  defaultUnitId: string;
  dataMode: 'real' | 'demo';
  onAddEmployee: (emp: Employee) => void;
  onUpdateEmployee: (emp: Employee) => void;
  onDeleteEmployee: (empId: string) => void;
  onGoToGenerate: () => void;
  onOpenHelp?: (moduleId: number) => void;
}

const WEEK_DAYS = [
  { idx: 0, label: 'Seg' },
  { idx: 1, label: 'Ter' },
  { idx: 2, label: 'Qua' },
  { idx: 3, label: 'Qui' },
  { idx: 4, label: 'Sex' },
  { idx: 5, label: 'Sáb' },
  { idx: 6, label: 'Dom' },
];

interface EmployeeFormState {
  id?: string;
  registrationCode: string;
  fullName: string;
  unitId: string;
  sectorName: string;
  roleTitle: string;
  weeklyHoursLimit: number;
  dailyHoursLimit: number;
  hasCompensationAgreement: boolean;
  habitualStart: string;
  habitualEnd: string;
  breakStart: string;
  breakEnd: string;
  workingDays: number[];
  preferredRestDays: number[];
  shiftRestriction: NonNullable<Employee['shiftRestriction']>;
  maxEndTime: string;
  unavailableDatesText: string;
  notes: string;
}

function emptyForm(unitId: string, sectorName: string): EmployeeFormState {
  return {
    registrationCode: '',
    fullName: '',
    unitId,
    sectorName,
    roleTitle: 'Operador de Caixa',
    weeklyHoursLimit: 40,
    dailyHoursLimit: 8,
    hasCompensationAgreement: false,
    habitualStart: '08:00',
    habitualEnd: '17:00',
    breakStart: '12:00',
    breakEnd: '13:00',
    workingDays: [0, 1, 2, 3, 4, 5],
    preferredRestDays: [6],
    shiftRestriction: 'none',
    maxEndTime: '20:00',
    unavailableDatesText: '',
    notes: '',
  };
}

export function EmployeesPage({
  employees,
  units,
  sectors,
  defaultUnitId,
  dataMode,
  onAddEmployee,
  onUpdateEmployee,
  onDeleteEmployee,
  onGoToGenerate,
  onOpenHelp,
}: EmployeesPageProps) {
  const [search, setSearch] = useState('');
  const [unitFilter, setUnitFilter] = useState('all');
  const [sectorFilter, setSectorFilter] = useState('all');
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<EmployeeFormState>(() =>
    emptyForm(defaultUnitId, sectors[0]?.name || 'Frente de Caixa')
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const sectorSuggestions = useMemo(() => {
    const names = new Set<string>(sectors.map((s) => s.name));
    employees.forEach((e) => {
      if (e.sectorName) names.add(e.sectorName);
    });
    return Array.from(names);
  }, [sectors, employees]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((e) => {
      if (unitFilter !== 'all' && e.unitId !== unitFilter) return false;
      if (sectorFilter !== 'all' && (e.sectorName || e.sectorId) !== sectorFilter) return false;
      if (
        q &&
        !e.fullName.toLowerCase().includes(q) &&
        !e.registrationCode.toLowerCase().includes(q) &&
        !(e.sectorName || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [employees, search, unitFilter, sectorFilter]);

  function openNewForm() {
    setFormError(null);
    setForm(emptyForm(defaultUnitId, sectors[0]?.name || 'Frente de Caixa'));
    setFormOpen(true);
  }

  function openEditForm(emp: Employee) {
    setFormError(null);
    const sMin = parseTimeToMinutes(emp.habitualStart) ?? 480;
    const eMin = parseTimeToMinutes(emp.habitualEnd) ?? 1020;
    const span = eMin > sMin ? eMin - sMin : eMin + 1440 - sMin;
    const mid = sMin + Math.floor(span / 2) - Math.floor(emp.breakMinutes / 2);
    const bStart = emp.breakMinutes > 0 ? minutesToTime(mid) : '';
    const bEnd = emp.breakMinutes > 0 ? minutesToTime(mid + emp.breakMinutes) : '';

    setForm({
      id: emp.id,
      registrationCode: emp.registrationCode,
      fullName: emp.fullName,
      unitId: emp.unitId,
      sectorName: emp.sectorName || 'Geral',
      roleTitle: emp.roleTitle,
      weeklyHoursLimit: emp.weeklyHoursLimit,
      dailyHoursLimit: emp.dailyHoursLimit,
      hasCompensationAgreement: emp.hasCompensationAgreement,
      habitualStart: emp.habitualStart,
      habitualEnd: emp.habitualEnd,
      breakStart: bStart,
      breakEnd: bEnd,
      workingDays: emp.workingDays || [0, 1, 2, 3, 4, 5],
      preferredRestDays: emp.preferredRestDays || [6],
      shiftRestriction: emp.shiftRestriction || 'none',
      maxEndTime: emp.maxEndTime || '20:00',
      unavailableDatesText: (emp.unavailableDates || []).join(', '),
      notes: emp.notes || '',
    });
    setFormOpen(true);
  }

  function duplicateEmployee(emp: Employee) {
    const tmpCode = `TMP-${String(employees.length + 1).padStart(3, '0')}`;
    const copy: Employee = {
      ...emp,
      id: `emp-man-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      registrationCode: tmpCode,
      fullName: `${emp.fullName} (Cópia)`,
    };
    onAddEmployee(copy);
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!form.fullName.trim()) {
      setFormError('Informe o nome completo do colaborador.');
      return;
    }
    if (!form.sectorName.trim()) {
      setFormError('Informe o setor de atuação.');
      return;
    }
    if (parseTimeToMinutes(form.habitualStart) === null || parseTimeToMinutes(form.habitualEnd) === null) {
      setFormError('Informe horários válidos de entrada e saída (HH:MM).');
      return;
    }

    let breakMinutes = 0;
    if (form.breakStart && form.breakEnd) {
      breakMinutes = computeWorkedMinutes(form.breakStart, form.breakEnd, 0);
    }

    const unit = units.find((u) => u.id === form.unitId) || units[0];
    const matchedSector = sectors.find(
      (s) => s.name.toLowerCase() === form.sectorName.trim().toLowerCase()
    );
    const sectorId =
      matchedSector?.id ||
      `sec-${form.sectorName
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')}`;

    const regCode =
      form.registrationCode.trim() || `TMP-${String(employees.length + 1).padStart(3, '0')}`;

    const unavailableDates = form.unavailableDatesText
      .split(/[,;\s]+/)
      .map((d) => d.trim())
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));

    const currentRestDays = WEEK_DAYS.filter((wd) => !form.workingDays.includes(wd.idx)).map(
      (wd) => wd.label
    );

    const payload: Employee = {
      id: form.id || `emp-man-${Date.now()}`,
      organizationId: dataMode === 'demo' ? 'demo-local' : 'zaffari-local',
      unitId: unit?.id || form.unitId,
      unitName: unit?.name || '',
      sectorId,
      sectorName: form.sectorName.trim(),
      registrationCode: regCode,
      fullName: form.fullName.trim(),
      roleTitle: form.roleTitle.trim() || 'Operador',
      jobFunction: form.roleTitle.trim() || 'Operador',
      contractType: 'CLT',
      weeklyHoursLimit: form.weeklyHoursLimit,
      dailyHoursLimit: form.dailyHoursLimit,
      hasCompensationAgreement: form.hasCompensationAgreement,
      habitualStart: form.habitualStart,
      habitualEnd: form.habitualEnd,
      breakMinutes,
      currentRegime: form.workingDays.length >= 6 ? '6x1' : '5x2',
      currentRestDays,
      preferredRestDays: form.preferredRestDays,
      workingDays: form.workingDays,
      unavailableDates,
      shiftRestriction: form.shiftRestriction,
      maxEndTime: form.shiftRestriction === 'custom_max_end' ? form.maxEndTime : null,
      notes: form.notes.trim(),
      restrictions: form.shiftRestriction !== 'none' ? [form.shiftRestriction] : [],
      skills: [],
      isDemo: dataMode === 'demo',
      active: true,
    };

    if (form.id) {
      onUpdateEmployee(payload);
    } else {
      onAddEmployee(payload);
    }
    setFormOpen(false);
  }

  function toggleArrayDay(list: number[], dayIdx: number): number[] {
    return list.includes(dayIdx)
      ? list.filter((d) => d !== dayIdx)
      : [...list, dayIdx].sort((a, b) => a - b);
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            Funcionários ({employees.length})
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Cadastro manual, edição e revisão do quadro da sessão antes de gerar a escala 5x2.{' '}
            <span className="text-slate-500 dark:text-slate-400">
              · Origem:{' '}
              {dataMode === 'demo'
                ? 'Dados demonstrativos fictícios'
                : 'Dados importados de planilha e/ou informados manualmente na sessão'}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {onOpenHelp && (
            <button
              type="button"
              onClick={() => onOpenHelp(5)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-900 dark:text-blue-400 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              Ajuda
            </button>
          )}
          <button
            type="button"
            onClick={openNewForm}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-900 hover:bg-blue-800 dark:bg-blue-700 dark:hover:bg-blue-600 rounded-md transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Adicionar funcionário
          </button>
          {employees.length > 0 && (
            <button
              type="button"
              onClick={onGoToGenerate}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap"
            >
              Ir para Gerar escala
            </button>
          )}
        </div>
      </div>

      {/* Add/Edit Inline Panel */}
      {formOpen && (
        <form
          onSubmit={handleSave}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5"
        >
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              {form.id ? 'Editar colaborador' : 'Novo colaborador (sessão local)'}
            </h2>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
              aria-label="Cancelar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {formError && (
            <div className="p-3 text-xs text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-md">
              {formError}
            </div>
          )}

          {/* Identification */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Matrícula (opcional)
              </label>
              <input
                type="text"
                value={form.registrationCode}
                onChange={(e) => setForm({ ...form, registrationCode: e.target.value })}
                placeholder="Auto (TMP-001)"
                className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md font-mono"
              />
            </div>

            <div className="lg:col-span-2">
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nome completo *
              </label>
              <input
                type="text"
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                placeholder="Ex.: Maria Clara Souza"
                className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Unidade
              </label>
              <select
                value={form.unitId}
                onChange={(e) => setForm({ ...form, unitId: e.target.value })}
                className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              >
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Setor *
              </label>
              <input
                list="sector-suggestions"
                value={form.sectorName}
                onChange={(e) => setForm({ ...form, sectorName: e.target.value })}
                placeholder="Ex.: Frente de Caixa"
                className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              />
              <datalist id="sector-suggestions">
                {sectorSuggestions.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
          </div>

          {/* Journey */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 text-xs">
            <div className="col-span-2 sm:col-span-1">
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Cargo
              </label>
              <input
                type="text"
                value={form.roleTitle}
                onChange={(e) => setForm({ ...form, roleTitle: e.target.value })}
                className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Jornada semanal (h)
              </label>
              <input
                type="number"
                min={20}
                max={44}
                value={form.weeklyHoursLimit}
                onChange={(e) => setForm({ ...form, weeklyHoursLimit: Number(e.target.value) || 40 })}
                className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Limite diário (h)
              </label>
              <input
                type="number"
                min={4}
                max={10}
                value={form.dailyHoursLimit}
                onChange={(e) => setForm({ ...form, dailyHoursLimit: Number(e.target.value) || 8 })}
                className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Entrada habitual *
              </label>
              <input
                type="time"
                value={form.habitualStart}
                onChange={(e) => setForm({ ...form, habitualStart: e.target.value })}
                className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Saída habitual *
              </label>
              <input
                type="time"
                value={form.habitualEnd}
                onChange={(e) => setForm({ ...form, habitualEnd: e.target.value })}
                className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Intervalo início
              </label>
              <input
                type="time"
                value={form.breakStart}
                onChange={(e) => setForm({ ...form, breakStart: e.target.value })}
                className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Intervalo fim
              </label>
              <input
                type="time"
                value={form.breakEnd}
                onChange={(e) => setForm({ ...form, breakEnd: e.target.value })}
                className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md font-mono tabular-nums"
              />
            </div>
          </div>

          {/* Working days & Preferred rest days */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <div className="font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Dias atualmente trabalhados (escala atual)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {WEEK_DAYS.map((wd) => {
                  const active = form.workingDays.includes(wd.idx);
                  return (
                    <button
                      key={wd.idx}
                      type="button"
                      onClick={() =>
                        setForm({ ...form, workingDays: toggleArrayDay(form.workingDays, wd.idx) })
                      }
                      className={`px-2.5 py-1 rounded border text-xs font-medium transition-colors ${
                        active
                          ? 'bg-blue-900 text-white border-blue-900 dark:bg-blue-700 dark:border-blue-700'
                          : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {wd.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Folgas atuais / preferenciais (motor garante folgas nunca consecutivas)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {WEEK_DAYS.map((wd) => {
                  const active = form.preferredRestDays.includes(wd.idx);
                  return (
                    <button
                      key={wd.idx}
                      type="button"
                      onClick={() =>
                        setForm({
                          ...form,
                          preferredRestDays: toggleArrayDay(form.preferredRestDays, wd.idx),
                        })
                      }
                      className={`px-2.5 py-1 rounded border text-xs font-medium transition-colors ${
                        active
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {wd.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Restrictions & Notes */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Restrição de horário
              </label>
              <select
                value={form.shiftRestriction}
                onChange={(e) =>
                  setForm({
                    ...form,
                    shiftRestriction: e.target.value as NonNullable<Employee['shiftRestriction']>,
                  })
                }
                className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              >
                <option value="none">Sem restrição específica</option>
                <option value="morning_only">Somente manhã (saída até 15:00)</option>
                <option value="afternoon_only">Somente tarde (entrada após 11:00)</option>
                <option value="no_sundays">Não trabalha aos domingos</option>
                <option value="custom_max_end">Horário máximo de saída</option>
              </select>
              {form.shiftRestriction === 'custom_max_end' && (
                <input
                  type="time"
                  value={form.maxEndTime}
                  onChange={(e) => setForm({ ...form, maxEndTime: e.target.value })}
                  className="mt-2 w-full px-3 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md font-mono"
                />
              )}
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Indisponibilidades justificadas (datas YYYY-MM-DD)
              </label>
              <input
                type="text"
                value={form.unavailableDatesText}
                onChange={(e) => setForm({ ...form, unavailableDatesText: e.target.value })}
                placeholder="Ex.: 2026-12-10, 2026-12-11"
                className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md font-mono"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Observações operacionais
              </label>
              <input
                type="text"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Ex.: Estudante noturno, cobertura de caixa rápido"
                className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={form.hasCompensationAgreement}
                onChange={(e) => setForm({ ...form, hasCompensationAgreement: e.target.checked })}
                className="accent-blue-900"
              />
              Possui acordo individual/coletivo de compensação para jornada acima de 8h/dia
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-md"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-900 hover:bg-blue-800 dark:bg-blue-700 dark:hover:bg-blue-600 rounded-md"
              >
                {form.id ? 'Salvar alterações' : 'Salvar colaborador'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Filters + Employee Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por nome ou matrícula..."
                className="pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md w-56"
              />
            </div>

            <select
              value={unitFilter}
              onChange={(e) => setUnitFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
            >
              <option value="all">Todas as unidades</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>

            <select
              value={sectorFilter}
              onChange={(e) => setSectorFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
            >
              <option value="all">Todos os setores</option>
              {sectorSuggestions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Exibindo {filtered.length} de {employees.length}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <div className="text-sm font-medium text-slate-800 dark:text-slate-200">
              Nenhum colaborador cadastrado ou encontrado
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Adicione colaboradores manualmente acima, importe uma planilha na aba Gerar escala ou acione o teste demonstrativo.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 px-3 font-semibold">Matrícula</th>
                  <th className="py-2.5 px-3 font-semibold">Colaborador</th>
                  <th className="py-2.5 px-3 font-semibold">Setor / Cargo</th>
                  <th className="py-2.5 px-3 font-semibold">Jornada habitual</th>
                  <th className="py-2.5 px-3 font-semibold">Contrato</th>
                  <th className="py-2.5 px-3 font-semibold">Restrições / Folgas</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {emp.registrationCode}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {emp.fullName}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[220px]">
                        {emp.unitName || 'Unidade padrão'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="text-slate-800 dark:text-slate-200">
                        {emp.sectorName || emp.sectorId}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{emp.roleTitle}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {emp.habitualStart}–{emp.habitualEnd} ({emp.breakMinutes}m int.)
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {emp.weeklyHoursLimit}h/sem · {emp.dailyHoursLimit}h/dia
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">
                      <div>
                        {emp.shiftRestriction && emp.shiftRestriction !== 'none'
                          ? emp.shiftRestriction === 'no_sundays'
                            ? 'Sem domingos'
                            : emp.shiftRestriction === 'morning_only'
                              ? 'Somente manhã'
                              : emp.shiftRestriction === 'afternoon_only'
                                ? 'Somente tarde'
                                : `Saída até ${emp.maxEndTime}`
                          : 'Sem restrição'}
                      </div>
                      {emp.currentRestDays.length > 0 && (
                        <div className="text-[11px]">Folgas atuais: {emp.currentRestDays.join(', ')}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {confirmDeleteId === emp.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteEmployee(emp.id);
                              setConfirmDeleteId(null);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-white bg-red-700 hover:bg-red-800 rounded"
                          >
                            <Check className="w-3 h-3" /> Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 text-[11px] text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditForm(emp)}
                            title="Editar"
                            className="p-1.5 text-slate-500 hover:text-blue-900 dark:text-slate-400 dark:hover:text-blue-400 rounded"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => duplicateEmployee(emp)}
                            title="Duplicar cadastro"
                            className="p-1.5 text-slate-500 hover:text-blue-900 dark:text-slate-400 dark:hover:text-blue-400 rounded"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(emp.id)}
                            title="Excluir"
                            className="p-1.5 text-slate-500 hover:text-red-700 dark:text-slate-400 dark:hover:text-red-400 rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
