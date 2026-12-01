import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Scale,
  Layers,
  ArrowLeft,
  Plus,
  Trash2,
  Calendar,
  HelpCircle,
  AlertTriangle,
  ShieldCheck,
} from 'lucide-react';
import type {
  DayType,
  Employee,
  LaborRuleVersion,
  Sector,
  Unit,
  UnitOperatingHour,
  UnitSpecialDate,
} from '../types/smartshift';
import type { LaborConfigState, TransitionPhaseKey } from '../types/zaffari5x2';
import {
  DEFAULT_LABOR_RULES,
  PORTARIA_2041_RULES,
  evaluateJourneyConsistency,
} from '../engine/laborEngine';

interface ConfigPageProps {
  units: Unit[];
  unit: Unit;
  onSelectUnit: (unitId: string) => void;
  onUpdateOperatingHours: (unitId: string, hours: UnitOperatingHour[]) => void;
  onUpdateSpecialDates: (unitId: string, dates: UnitSpecialDate[]) => void;
  laborConfig: LaborConfigState;
  onChangeLaborConfig: (next: LaborConfigState) => void;
  sectors: Sector[];
  employees: Employee[];
  onChangeSectors: (next: Sector[]) => void;
  onBackToGenerate: () => void;
  onOpenHelp?: (moduleId: number) => void;
}

const DAY_LABELS: Array<{ dayType: DayType; label: string }> = [
  { dayType: 'monday', label: 'Segunda-feira' },
  { dayType: 'tuesday', label: 'Terça-feira' },
  { dayType: 'wednesday', label: 'Quarta-feira' },
  { dayType: 'thursday', label: 'Quinta-feira' },
  { dayType: 'friday', label: 'Sexta-feira' },
  { dayType: 'saturday', label: 'Sábado' },
  { dayType: 'sunday', label: 'Domingo' },
  { dayType: 'holiday', label: 'Feriados (regra geral)' },
];

export function ConfigPage({
  units,
  unit,
  onSelectUnit,
  onUpdateOperatingHours,
  onUpdateSpecialDates,
  laborConfig,
  onChangeLaborConfig,
  sectors,
  employees,
  onChangeSectors,
  onBackToGenerate,
  onOpenHelp,
}: ConfigPageProps) {
  const [selectedSectorId, setSelectedSectorId] = useState<string>(sectors[0]?.id || '');
  const [newSectorName, setNewSectorName] = useState('');
  const [spDate, setSpDate] = useState('2026-12-25');
  const [spDesc, setSpDesc] = useState('Natal');
  const [spClosed, setSpClosed] = useState(true);
  const [spOpen, setSpOpen] = useState('08:00');
  const [spClose, setSpClose] = useState('18:00');

  const hours = unit.operatingHours || [];
  const specialDates = unit.specialDates || [];

  useEffect(() => {
    if (sectors.length > 0 && !sectors.some((s) => s.id === selectedSectorId)) {
      setSelectedSectorId(sectors[0].id);
    }
  }, [sectors, selectedSectorId]);

  const activeSector = sectors.find((s) => s.id === selectedSectorId) || sectors[0];
  const unitActiveEmployees = employees.filter((employee) => employee.active && employee.unitId === unit.id);
  const activeSectorEmployees = activeSector
    ? unitActiveEmployees.filter((employee) => employee.sectorId === activeSector.id)
    : [];

  const isCeilingMode =
    laborConfig.transitionPhase === 'auto_normative' ||
    laborConfig.transitionPhase === 'base_44' ||
    laborConfig.transitionPhase === 'phase1_42' ||
    laborConfig.transitionPhase === 'phase2_40';

  const journeyConsistency = useMemo(
    () =>
      evaluateJourneyConsistency({
        maxWeeklyHours: laborConfig.maxWeeklyHours,
        maxDailyHours: laborConfig.maxDailyHours,
        weeklyRestDaysRequired: laborConfig.weeklyRestDaysRequired,
        isCeilingMode,
      }),
    [laborConfig.maxWeeklyHours, laborConfig.maxDailyHours, laborConfig.weeklyRestDaysRequired, isCeilingMode]
  );

  const activeRuleTemplate: LaborRuleVersion =
    laborConfig.transitionPhase === 'auto_normative'
      ? PORTARIA_2041_RULES[1]
      : laborConfig.transitionPhase === 'base_44'
        ? DEFAULT_LABOR_RULES[0]
        : laborConfig.transitionPhase === 'phase1_42'
          ? DEFAULT_LABOR_RULES[1]
          : laborConfig.transitionPhase === 'phase2_40'
            ? DEFAULT_LABOR_RULES[2]
            : {
                ...DEFAULT_LABOR_RULES[0],
                id: 'rule-custom',
                ruleCode: 'CUSTOM-PARAM',
                title: 'Regra Parametrizada Manualmente',
                description:
                  'Parâmetros ajustados manualmente pelo usuário para simulação ou convenção específica.',
                normativeSource: 'Parametrização do Usuário (sujeita à revisão jurídica)',
                articleRef: 'Configuração manual',
                validationStatus: laborConfig.customRuleValidationStatus,
              };

  function handlePhaseSelect(phase: TransitionPhaseKey) {
    if (phase === 'auto_normative') {
      onChangeLaborConfig({
        ...laborConfig,
        transitionPhase: 'auto_normative',
        maxWeeklyHours: 42,
        maxDailyHours: 8,
        minInterShiftHours: 11,
        minBreakMinutesForOver6h: 60,
        maxConsecutiveWorkDays: 6,
        weeklyRestDaysRequired: 2,
        sundayRule: '1_in_3',
        customRuleValidationStatus: 'homologated',
      });
    } else if (phase === 'base_44') {
      onChangeLaborConfig({
        ...laborConfig,
        transitionPhase: 'base_44',
        maxWeeklyHours: 44,
        maxDailyHours: 8,
        minInterShiftHours: 11,
        minBreakMinutesForOver6h: 60,
        maxConsecutiveWorkDays: 6,
        weeklyRestDaysRequired: 2,
        customRuleValidationStatus: 'homologated',
      });
    } else if (phase === 'phase1_42') {
      onChangeLaborConfig({
        ...laborConfig,
        transitionPhase: 'phase1_42',
        maxWeeklyHours: 42,
        maxDailyHours: 8,
        minInterShiftHours: 11,
        minBreakMinutesForOver6h: 60,
        maxConsecutiveWorkDays: 6,
        weeklyRestDaysRequired: 2,
        customRuleValidationStatus: 'pending_legal_validation',
      });
    } else if (phase === 'phase2_40') {
      onChangeLaborConfig({
        ...laborConfig,
        transitionPhase: 'phase2_40',
        maxWeeklyHours: 40,
        maxDailyHours: 8,
        minInterShiftHours: 11,
        minBreakMinutesForOver6h: 60,
        maxConsecutiveWorkDays: 6,
        weeklyRestDaysRequired: 2,
        customRuleValidationStatus: 'pending_legal_validation',
      });
    } else {
      onChangeLaborConfig({
        ...laborConfig,
        transitionPhase: 'custom',
        customRuleValidationStatus: 'pending_legal_validation',
      });
    }
  }

  function updateDayHour(dayType: DayType, patch: Partial<UnitOperatingHour>) {
    const updatedList: UnitOperatingHour[] = DAY_LABELS.map(({ dayType: dt }) => {
      const curr = hours.find((h) => h.dayType === dt) || {
        unitId: unit.id,
        dayType: dt,
        isClosed: false,
        openTime: '07:30',
        closeTime: '22:00',
        closesNextDay: false,
      };
      if (dt !== dayType) return curr;
      const merged = { ...curr, ...patch };
      if (merged.openTime && merged.closeTime) {
        merged.closesNextDay = merged.closeTime <= merged.openTime;
      }
      return merged;
    });
    onUpdateOperatingHours(unit.id, updatedList);
  }

  function handleAddSpecialDate(e: React.FormEvent) {
    e.preventDefault();
    if (!spDate) return;
    const next: UnitSpecialDate = {
      id: `sp-${Date.now()}`,
      unitId: unit.id,
      specialDate: spDate,
      description: spDesc.trim() || 'Data especial',
      dateCategory: 'national_holiday',
      isClosed: spClosed,
      openTime: spClosed ? null : spOpen,
      closeTime: spClosed ? null : spClose,
      closesNextDay: !spClosed && spClose <= spOpen,
    };
    onUpdateSpecialDates(unit.id, [...specialDates.filter((d) => d.specialDate !== spDate), next]);
  }

  function handleRemoveSpecialDate(id: string) {
    onUpdateSpecialDates(
      unit.id,
      specialDates.filter((d) => d.id !== id)
    );
  }

  function handleCreateSector(e: React.FormEvent) {
    e.preventDefault();
    const clean = newSectorName.trim();
    if (!clean) return;
    if (sectors.some((s) => s.name.toLowerCase() === clean.toLowerCase())) return;
    const newSec: Sector = {
      id: `sec-custom-${Date.now()}`,
      unitId: unit.id,
      code: clean.slice(0, 3).toUpperCase(),
      name: clean,
      openTime: hours.find((h) => h.dayType === 'monday')?.openTime || '07:30',
      closeTime: hours.find((h) => h.dayType === 'monday')?.closeTime || '22:00',
      active: true,
      requirements: [],
    };
    onChangeSectors([...sectors, newSec]);
    setSelectedSectorId(newSec.id);
    setNewSectorName('');
  }

  function updateSectorName(sectorId: string, name: string) {
    onChangeSectors(sectors.map((sector) => sector.id === sectorId ? { ...sector, name } : sector));
  }

  function handleDeleteSector(secId: string) {
    if (sectors.length === 0 || employees.some((employee) => employee.active && employee.unitId === unit.id && employee.sectorId === secId)) return;
    const next = sectors.filter((s) => s.id !== secId);
    onChangeSectors(next);
    if (selectedSectorId === secId) setSelectedSectorId(next[0]?.id || '');
  }

  function updateRequirement(
    sectorId: string,
    reqIdx: number,
    field: 'minStaff' | 'idealStaff' | 'slotStart' | 'slotEnd' | 'dayType',
    value: string | number
  ) {
    onChangeSectors(
      sectors.map((sec) => {
        if (sec.id !== sectorId) return sec;
        const nextReqs = sec.requirements.map((r, i) => {
          if (i !== reqIdx) return r;
          const next = { ...r, [field]: value };
          if (field === 'minStaff' && Number(value) > next.idealStaff) {
            next.idealStaff = Number(value);
          }
          if (field === 'idealStaff' && Number(value) < next.minStaff) {
            next.minStaff = Number(value);
          }
          return next;
        });
        return { ...sec, requirements: nextReqs };
      })
    );
  }

  function addRequirementSlot(sectorId: string) {
    onChangeSectors(
      sectors.map((sec) =>
        sec.id === sectorId
          ? {
              ...sec,
              requirements: [
                ...sec.requirements,
                {
                  dayType: 'weekday',
                  slotStart: activeSector?.openTime || hours.find((h) => h.dayType === 'monday')?.openTime || '07:30',
                  slotEnd: activeSector?.closeTime || hours.find((h) => h.dayType === 'monday')?.closeTime || '22:00',
                  minStaff: 0,
                  idealStaff: 0,
                },
              ],
            }
          : sec
      )
    );
  }

  function removeRequirementSlot(sectorId: string, reqIdx: number) {
    onChangeSectors(
      sectors.map((sec) =>
        sec.id === sectorId
          ? { ...sec, requirements: sec.requirements.filter((_, i) => i !== reqIdx) }
          : sec
      )
    );
  }

  return (
    <div className="config-page min-w-0 space-y-4 sm:space-y-6">
      <div className="flex min-w-0 flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight break-words">
            Configuração da loja
          </h1>
          <p className="text-sm leading-5 text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
            Defina horários, setores, quantidade de pessoas por período e regras desta unidade.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenHelp && (
            <button
              type="button"
              onClick={() => onOpenHelp(6)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-900 dark:text-blue-400 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              Ajuda
            </button>
          )}
          <button
            type="button"
            onClick={onBackToGenerate}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            Voltar para Gerar escala
          </button>
        </div>
      </div>

      {/* Unit Selector bar inside Configurações */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="text-xs">
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            Unidade em edição (alterações ficam isoladas nesta loja)
          </div>
          <div className="text-slate-500 dark:text-slate-400 leading-5 break-words">
            {unit.commercialFormat} · {unit.city}/{unit.state} · Fonte: {unit.sourceName} ·{' '}
            {unit.verificationStatus === 'verified_operational' ? 'Horários confirmados' : 'Horários de referência — confirme com a unidade'} ·{' '}
            {unit.userModified ? 'Editado manualmente' : 'Sem edição manual'}
          </div>
          <p className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-400">Horários, setores e demanda salvos automaticamente neste dispositivo.</p>
        </div>
        <select
          value={unit.id}
          onChange={(e) => onSelectUnit(e.target.value)}
          className="px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md min-w-[260px]"
        >
          {units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name} — {u.city}/{u.state}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-6">
        {/* Operating Hours + Special Dates */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3 sm:p-5 space-y-4 sm:space-y-5">
          <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <Clock className="w-4 h-4 text-blue-900 dark:text-blue-400 shrink-0" />
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                1. Horário de funcionamento da loja
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Informe quando esta loja abre e fecha em cada dia. Isso limita os turnos possíveis, mas não define a jornada dos funcionários.
              </p>
            </div>
          </div>

          <div className="w-full overflow-x-auto overscroll-x-contain rounded-md">
            <p className="mb-2 text-[11px] text-slate-500 sm:hidden">Deslize a tabela para ver todos os horários.</p>
            <table className="min-w-[600px] w-full text-left text-xs border-collapse">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                <tr>
                  <th className="py-2 pr-3 font-semibold">Dia</th>
                  <th className="py-2 px-2 font-semibold">Abertura</th>
                  <th className="py-2 px-2 font-semibold">Fechamento</th>
                  <th className="py-2 px-2 font-semibold">Fechada</th>
                  <th className="py-2 pl-2 font-semibold">Observação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {DAY_LABELS.map(({ dayType, label }) => {
                  const row = hours.find((h) => h.dayType === dayType);
                  const isClosed = Boolean(row?.isClosed);
                  return (
                    <tr key={dayType}>
                      <td className="py-2 pr-3 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {label}
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="time"
                          disabled={isClosed}
                          value={row?.openTime || ''}
                          onChange={(e) => updateDayHour(dayType, { openTime: e.target.value || null })}
                          className="px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-xs font-mono tabular-nums disabled:opacity-40"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="time"
                          disabled={isClosed}
                          value={row?.closeTime || ''}
                          onChange={(e) => updateDayHour(dayType, { closeTime: e.target.value || null })}
                          className="px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-xs font-mono tabular-nums disabled:opacity-40"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="checkbox"
                          checked={isClosed}
                          onChange={(e) => updateDayHour(dayType, { isClosed: e.target.checked })}
                          className="h-4 w-4 accent-blue-900"
                        />
                      </td>
                      <td className="py-2 pl-2 text-xs text-slate-500 dark:text-slate-400">
                        {row?.closesNextDay
                          ? 'Fecha após 00:00 (+1 dia)'
                          : row?.notes || (dayType === 'holiday' && !row?.openTime ? 'Não publicado' : '—')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Special Dates / Holidays */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
              <Calendar className="w-3.5 h-3.5 text-blue-900 dark:text-blue-400" />
              Datas especiais e feriados específicos desta unidade
            </div>

            <form onSubmit={handleAddSpecialDate} className="flex flex-wrap items-end gap-2 text-xs">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Data</label>
                <input
                  type="date"
                  value={spDate}
                  onChange={(e) => setSpDate(e.target.value)}
                  className="px-2 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Descrição</label>
                <input
                  type="text"
                  value={spDesc}
                  onChange={(e) => setSpDesc(e.target.value)}
                  className="px-2 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded w-36"
                />
              </div>
              <label className="inline-flex items-center gap-1.5 pb-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={spClosed}
                  onChange={(e) => setSpClosed(e.target.checked)}
                  className="accent-blue-900"
                />
                Fechada
              </label>
              {!spClosed && (
                <>
                  <input
                    type="time"
                    value={spOpen}
                    onChange={(e) => setSpOpen(e.target.value)}
                    className="px-2 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono"
                  />
                  <input
                    type="time"
                    value={spClose}
                    onChange={(e) => setSpClose(e.target.value)}
                    className="px-2 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono"
                  />
                </>
              )}
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-900 hover:bg-blue-800 dark:bg-blue-700 rounded"
              >
                Adicionar data
              </button>
            </form>

            {specialDates.length > 0 && (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded text-xs">
                {specialDates.map((sd) => (
                  <div key={sd.id} className="flex items-center justify-between px-3 py-2">
                    <div className="font-mono tabular-nums">
                      <strong>{sd.specialDate}</strong> · {sd.description} ·{' '}
                      {sd.isClosed ? 'Loja fechada' : `${sd.openTime}–${sd.closeTime}`}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveSpecialDate(sd.id)}
                      className="text-slate-400 hover:text-red-700 dark:hover:text-red-400 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

      </div>

      {/* Sectors & Demand Configuration */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-blue-900 dark:text-blue-400 shrink-0" />
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                2. Setores e pessoas necessárias por horário
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Lista inicial sugerida para o formato desta loja. Remova os setores que não existem aqui e ajuste os nomes conforme a operação.
                Os números de funcionários não são presumidos: informe o mínimo e o ideal reais por faixa horária.
              </p>
              <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                <span>Setores cadastrados nesta loja: <strong className="text-slate-900 dark:text-slate-100">{sectors.length}</strong></span>
                <span>Funcionários ativos nesta loja: <strong className="text-slate-900 dark:text-slate-100">{unitActiveEmployees.length}</strong></span>
              </div>
            </div>
          </div>

          <form onSubmit={handleCreateSector} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={newSectorName}
              onChange={(e) => setNewSectorName(e.target.value)}
              placeholder="Novo setor (ex.: Hortifrúti)"
              className="px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-blue-900 hover:bg-blue-800 dark:bg-blue-700 rounded-md whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" /> Criar setor
            </button>
          </form>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {sectors.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelectedSectorId(s.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                  activeSector?.id === s.id
                    ? 'bg-blue-900 text-white border-blue-900 dark:bg-blue-700 dark:border-blue-700'
                    : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {s.name} · {employees.filter((employee) => employee.active && employee.unitId === unit.id && employee.sectorId === s.id).length} pessoas
              </button>
            ))}
          </div>

          {activeSector && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => addRequirementSlot(activeSector.id)}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-blue-900 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 rounded-md whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" /> Nova faixa horária
              </button>
              {sectors.length > 0 && (
                <button
                  type="button"
                  disabled={activeSectorEmployees.length > 0}
                  onClick={() => handleDeleteSector(activeSector.id)}
                  title={activeSectorEmployees.length > 0 ? 'Mova ou remova os funcionários deste setor antes de excluí-lo.' : 'Excluir setor'}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-red-700 dark:text-red-400 border border-red-200 dark:border-red-900 rounded-md whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Excluir setor
                </button>
              )}
            </div>
          )}
        </div>

        {activeSector && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3">
              <div className="flex flex-wrap items-center gap-3">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">Nome do setor
                  <input value={activeSector.name} onChange={(e) => updateSectorName(activeSector.id, e.target.value)} className="ml-2 w-44 px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded" />
                </label>
                <div className="text-xs text-slate-600 dark:text-slate-400"><strong className="text-slate-900 dark:text-slate-100">{activeSectorEmployees.length}</strong> funcionários ativos cadastrados</div>
                <div className="text-xs text-slate-600 dark:text-slate-400"><strong className="text-slate-900 dark:text-slate-100">{activeSector.requirements.length}</strong> faixas de demanda</div>
              </div>
            </div>
            {activeSector.requirements.length === 0 && (
              <div className="rounded-md border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-950 dark:text-amber-200">
                A necessidade de pessoal deste setor ainda não foi configurada. Nenhuma quantidade será presumida. Clique em “Nova faixa horária” e informe o mínimo e o ideal reais.
              </div>
            )}
            <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                <tr>
                  <th className="py-2 pr-3 font-semibold">Dias</th>
                  <th className="py-2 px-2 font-semibold">Início da faixa</th>
                  <th className="py-2 px-2 font-semibold">Fim da faixa</th>
                  <th className="py-2 px-2 font-semibold">Pessoas mínimas</th>
                  <th className="py-2 px-2 font-semibold">Pessoas desejadas</th>
                  <th className="py-2 pl-2 font-semibold text-right">Remover</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {activeSector.requirements.map((req, idx) => (
                  <tr key={idx}>
                    <td className="py-2 pr-3">
                      <select
                        value={req.dayType}
                        onChange={(e) => updateRequirement(activeSector.id, idx, 'dayType', e.target.value)}
                        className="px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-xs"
                      >
                        <option value="weekday">Dia útil (Seg–Sex)</option>
                        <option value="saturday">Sábado</option>
                        <option value="sunday">Domingo</option>
                      </select>
                    </td>
                    <td className="py-2 px-2">
                      <input
                        type="time"
                        value={req.slotStart}
                        onChange={(e) => updateRequirement(activeSector.id, idx, 'slotStart', e.target.value)}
                        className="px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <input
                        type="time"
                        value={req.slotEnd}
                        onChange={(e) => updateRequirement(activeSector.id, idx, 'slotEnd', e.target.value)}
                        className="px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <input
                        type="number"
                        min={0}
                        max={50}
                        value={req.minStaff}
                        onChange={(e) =>
                          updateRequirement(activeSector.id, idx, 'minStaff', Math.max(0, Number(e.target.value) || 0))
                        }
                        className="w-20 px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <input
                        type="number"
                        min={0}
                        max={50}
                        value={req.idealStaff}
                        onChange={(e) =>
                          updateRequirement(activeSector.id, idx, 'idealStaff', Math.max(0, Number(e.target.value) || 0))
                        }
                        className="w-20 px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums"
                      />
                    </td>
                    <td className="py-2 pl-2 text-right">
                      <button
                        type="button"
                        onClick={() => removeRequirementSlot(activeSector.id, idx)}
                        className="p-1.5 text-slate-400 hover:text-red-700 dark:hover:text-red-400 rounded"
                        title="Remover faixa"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Se todas as faixas estiverem com mínimo 0 e desejado 0, a demanda continua como não configurada. Informe as quantidades reais para calcular a cobertura.</p>
          </div>
        )}
        {!activeSector && (
          <div className="rounded-md border border-dashed border-slate-300 dark:border-slate-700 p-5 text-sm text-slate-600 dark:text-slate-400">
            Nenhum setor cadastrado nesta loja. Crie os setores reais acima ou importe uma planilha de funcionários; os setores identificados na importação serão cadastrados automaticamente.
          </div>
        )}
      </section>

        {/* Parameterized Labor Rules */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <Scale className="w-4 h-4 text-blue-900 dark:text-blue-400 shrink-0" />
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                3. Regras trabalhistas
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Defina jornada, intervalos e descanso. As folgas não consecutivas permanecem como regra fixa.
              </p>
            </div>
          </div>

          <div className="space-y-3.5 text-xs">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Conjunto normativo / fase de referência
              </label>
              <select
                value={laborConfig.transitionPhase}
                onChange={(e) => handlePhaseSelect(e.target.value as TransitionPhaseKey)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              >
                <option value="auto_normative">
                  Automático por data — Portaria MTE nº 2.041/2026 (44h → 42h → 40h)
                </option>
                <option value="base_44">Regime Base CLT/CF (até 44h/sem · Homologada)</option>
                <option value="phase1_42">Cenário Parametrizado 42h/sem (Pendente validação jurídica)</option>
                <option value="phase2_40">Cenário Parametrizado 40h/sem (Pendente validação jurídica)</option>
                <option value="custom">Configuração manual personalizada</option>
              </select>
            </div>

            {/* Provenance Summary */}
            <div
              className={`p-3 rounded-md border text-xs space-y-1 ${
                activeRuleTemplate.validationStatus === 'homologated'
                  ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-950 dark:text-emerald-200'
                  : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-200'
              }`}
            >
              <div className="font-semibold">
                {laborConfig.transitionPhase === 'auto_normative'
                  ? 'PORTARIA MTE Nº 2.041/2026 — Regra vigente por data do período'
                  : `${activeRuleTemplate.ruleCode} — ${
                      activeRuleTemplate.validationStatus === 'homologated'
                        ? 'Regra vigente homologada'
                        : 'PENDENTE DE VALIDAÇÃO JURÍDICA'
                    }`}
              </div>
              {laborConfig.transitionPhase === 'auto_normative' ? (
                <>
                  <div>
                    Fonte: EC nº 141/2026 · Decreto nº 13.173/2026 · Portaria MTE nº 2.041/2026 (DOU 23/11/2026)
                  </div>
                  <div>
                    Cronograma automático por data: até 15/12/2026 (44h) · 16/12/2026 a 15/12/2027 (42h · 2 RSR) · a partir de 16/12/2027 (40h · 2 RSR).
                  </div>
                </>
              ) : (
                <>
                  <div>
                    Fonte: {activeRuleTemplate.normativeSource} ({activeRuleTemplate.articleRef})
                  </div>
                  <div>Abrangência: {activeRuleTemplate.applicability}</div>
                  {activeRuleTemplate.description && <div>{activeRuleTemplate.description}</div>}
                </>
              )}
            </div>

            {/* Journey Consistency Check */}
            {!journeyConsistency.consistent ? (
              <div className="flex items-start gap-2 p-3 rounded-md border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200 text-xs">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">Regra matematicamente inconsistente ({journeyConsistency.ruleCode})</div>
                  <div>{journeyConsistency.message}</div>
                </div>
              </div>
            ) : (
              <div className="text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md px-3 py-2 font-mono tabular-nums">
                {journeyConsistency.effectiveNote}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Limite semanal (h)
                </label>
                <input
                  type="number"
                  min={20}
                  max={44}
                  step="any"
                  value={laborConfig.maxWeeklyHours}
                  onChange={(e) =>
                    onChangeLaborConfig({
                      ...laborConfig,
                      transitionPhase: 'custom',
                      maxWeeklyHours: Math.max(20, Math.min(44, Number(e.target.value) || 40)),
                    })
                  }
                  className="w-full px-3 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md font-mono tabular-nums"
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
                  step="any"
                  value={laborConfig.maxDailyHours}
                  onChange={(e) =>
                    onChangeLaborConfig({
                      ...laborConfig,
                      transitionPhase: 'custom',
                      maxDailyHours: Math.max(4, Math.min(10, Number(e.target.value) || 8)),
                    })
                  }
                  className="w-full px-3 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md font-mono tabular-nums"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Descanso mínimo entre turnos (h)
                </label>
                <input
                  type="number"
                  min={11}
                  max={14}
                  value={laborConfig.minInterShiftHours}
                  onChange={(e) =>
                    onChangeLaborConfig({
                      ...laborConfig,
                      minInterShiftHours: Math.max(11, Number(e.target.value) || 11),
                    })
                  }
                  className="w-full px-3 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md font-mono tabular-nums"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Intervalo para jornadas acima de 6h (min)
                </label>
                <input
                  type="number"
                  min={30}
                  max={120}
                  step={15}
                  value={laborConfig.minBreakMinutesForOver6h}
                  onChange={(e) =>
                    onChangeLaborConfig({
                      ...laborConfig,
                      minBreakMinutesForOver6h: Math.max(30, Number(e.target.value) || 60),
                    })
                  }
                  className="w-full px-3 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md font-mono tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Rodízio aos domingos
              </label>
              <select
                value={laborConfig.sundayRule}
                onChange={(e) =>
                  onChangeLaborConfig({
                    ...laborConfig,
                    sundayRule: e.target.value as LaborConfigState['sundayRule'],
                  })
                }
                className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              >
                <option value="1_in_3">Mínimo 1 domingo de folga a cada 3 semanas (1x3)</option>
                <option value="alternate">Domingos alternados (1x1)</option>
                <option value="none">Sem exigência automática de domingo</option>
              </select>
            </div>

            <div className="space-y-2.5 pt-1">
              <div className="flex items-start gap-2.5 p-3 rounded-md border border-blue-200 dark:border-blue-900 bg-blue-50/60 dark:bg-blue-950/30 text-xs text-slate-800 dark:text-slate-200">
                <ShieldCheck className="w-4 h-4 text-blue-900 dark:text-blue-400 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold text-blue-950 dark:text-blue-200">
                    Folgas semanais não consecutivas (regra obrigatória Zaffari 5x2)
                  </div>
                  <div className="text-slate-600 dark:text-slate-400 mt-0.5">
                    Restrição rígida permanente: as 2 folgas de cada semana nunca ocorrem em dias seguidos — inclusive sábado/domingo, virada de semana (Dom→Seg) e continuidade com período anterior.
                  </div>
                </div>
              </div>

              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={laborConfig.requireMandatoryCoverage}
                  onChange={(e) =>
                    onChangeLaborConfig({
                      ...laborConfig,
                      requireMandatoryCoverage: e.target.checked,
                    })
                  }
                  className="h-4 w-4 accent-blue-900 mt-0.5"
                />
                <span className="text-slate-700 dark:text-slate-300">
                  Tratar falta de cobertura mínima como impedimento para gerar a escala
                </span>
              </label>
              <p className="ml-6 text-xs text-slate-500 dark:text-slate-400">Desativado: a escala pode ser gerada com cobertura pendente para ajuste. Ativado: qualquer déficit mínimo impede a geração como solução viável.</p>
            </div>
          </div>
        </section>

    </div>
  );
}
