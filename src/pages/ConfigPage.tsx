import React, { useState } from 'react';
import { Clock, Scale, Layers, ArrowLeft, Plus, Trash2 } from 'lucide-react';
import type { DayType, Sector, Unit, UnitOperatingHour } from '../types/smartshift';
import type { LaborConfigState, TransitionPhaseKey } from '../types/zaffari5x2';

interface ConfigPageProps {
  unit: Unit;
  onUpdateOperatingHours: (unitId: string, hours: UnitOperatingHour[]) => void;
  laborConfig: LaborConfigState;
  onChangeLaborConfig: (next: LaborConfigState) => void;
  sectors: Sector[];
  onChangeSectors: (next: Sector[]) => void;
  onBackToGenerate: () => void;
}

const DAY_LABELS: Array<{ dayType: DayType; label: string }> = [
  { dayType: 'monday', label: 'Segunda-feira' },
  { dayType: 'tuesday', label: 'Terça-feira' },
  { dayType: 'wednesday', label: 'Quarta-feira' },
  { dayType: 'thursday', label: 'Quinta-feira' },
  { dayType: 'friday', label: 'Sexta-feira' },
  { dayType: 'saturday', label: 'Sábado' },
  { dayType: 'sunday', label: 'Domingo' },
  { dayType: 'holiday', label: 'Feriados' },
];

export function ConfigPage({
  unit,
  onUpdateOperatingHours,
  laborConfig,
  onChangeLaborConfig,
  sectors,
  onChangeSectors,
  onBackToGenerate,
}: ConfigPageProps) {
  const [selectedSectorId, setSelectedSectorId] = useState<string>(sectors[0]?.id || '');

  const hours = unit.operatingHours || [];
  const activeSector = sectors.find((s) => s.id === selectedSectorId) || sectors[0];

  function updateDayHour(dayType: DayType, patch: Partial<UnitOperatingHour>) {
    const existing = hours.find((h) => h.dayType === dayType);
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
    if (!existing && updatedList.length === 0) return;
    onUpdateOperatingHours(unit.id, updatedList);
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
                  slotStart: '08:00',
                  slotEnd: '18:00',
                  minStaff: 1,
                  idealStaff: 2,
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
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
            Configurações — {unit.name}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Horário comercial da unidade, parâmetros trabalhistas 5x2 e necessidade mínima por setor.
          </p>
        </div>

        <button
          type="button"
          onClick={onBackToGenerate}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
          Voltar para Gerar escala
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Unit Operating Hours */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Clock className="w-4 h-4 text-blue-900 shrink-0" />
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Horário comercial da unidade
              </h2>
              <p className="text-xs text-slate-500">
                {unit.commercialFormat} · {unit.city}/{unit.state} · Fonte: {unit.sourceName}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2 pr-3 font-semibold">Dia</th>
                  <th className="py-2 px-2 font-semibold">Abertura</th>
                  <th className="py-2 px-2 font-semibold">Fechamento</th>
                  <th className="py-2 px-2 font-semibold">Fechada</th>
                  <th className="py-2 pl-2 font-semibold">Observação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {DAY_LABELS.map(({ dayType, label }) => {
                  const row = hours.find((h) => h.dayType === dayType);
                  const isClosed = Boolean(row?.isClosed);
                  return (
                    <tr key={dayType}>
                      <td className="py-2 pr-3 font-medium text-slate-800 whitespace-nowrap">
                        {label}
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="time"
                          disabled={isClosed}
                          value={row?.openTime || ''}
                          onChange={(e) => updateDayHour(dayType, { openTime: e.target.value || null })}
                          className="px-2 py-1 border border-slate-300 rounded text-xs font-mono tabular-nums disabled:bg-slate-100"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="time"
                          disabled={isClosed}
                          value={row?.closeTime || ''}
                          onChange={(e) => updateDayHour(dayType, { closeTime: e.target.value || null })}
                          className="px-2 py-1 border border-slate-300 rounded text-xs font-mono tabular-nums disabled:bg-slate-100"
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
                      <td className="py-2 pl-2 text-[11px] text-slate-500">
                        {row?.closesNextDay
                          ? 'Fecha após 00:00 (dia seguinte)'
                          : row?.notes || (dayType === 'holiday' && !row?.openTime ? 'Não publicado' : '—')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Labor Rules */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Scale className="w-4 h-4 text-blue-900 shrink-0" />
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Regras trabalhistas e transição 5x2
              </h2>
              <p className="text-xs text-slate-500">
                CLT + Decreto nº 13.173/2026 e Portaria MTE nº 2.041/2026
              </p>
            </div>
          </div>

          <div className="space-y-4 text-xs">
            <div>
              <label className="block font-medium text-slate-700 mb-1.5">
                Fase da jornada semanal de referência
              </label>
              <select
                value={laborConfig.transitionPhase}
                onChange={(e) =>
                  onChangeLaborConfig({
                    ...laborConfig,
                    transitionPhase: e.target.value as TransitionPhaseKey,
                  })
                }
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
              >
                <option value="base_44">Regime Base (até 15/12/2026): 8h/dia · 44h/sem</option>
                <option value="phase1_42">Transição Fase 1 (16/12/2026+): 8h/dia · 42h/sem (5x2)</option>
                <option value="phase2_40">Transição Fase 2 (16/12/2027+): 8h/dia · 40h/sem (5x2)</option>
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1.5">
                Regra de rodízio aos domingos
              </label>
              <select
                value={laborConfig.sundayRule}
                onChange={(e) =>
                  onChangeLaborConfig({
                    ...laborConfig,
                    sundayRule: e.target.value as LaborConfigState['sundayRule'],
                  })
                }
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
              >
                <option value="1_in_3">Mínimo 1 folga dominical a cada 3 semanas (1x3)</option>
                <option value="alternate">Domingos alternados (1x1)</option>
                <option value="none">Sem exigência automática de rodízio dominical</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Limite diário padrão (h)
                </label>
                <input
                  type="number"
                  min={4}
                  max={10}
                  value={laborConfig.maxDailyHours}
                  onChange={(e) =>
                    onChangeLaborConfig({
                      ...laborConfig,
                      maxDailyHours: Math.max(4, Math.min(10, Number(e.target.value) || 8)),
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono tabular-nums"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Entrejornada mínima (h)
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
                  className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono tabular-nums"
                />
              </div>
            </div>

            <label className="flex items-start gap-2.5 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={laborConfig.preferConsecutiveRest}
                onChange={(e) =>
                  onChangeLaborConfig({
                    ...laborConfig,
                    preferConsecutiveRest: e.target.checked,
                  })
                }
                className="h-4 w-4 accent-blue-900 mt-0.5"
              />
              <span className="text-slate-700 leading-relaxed">
                Priorizar as 2 folgas semanais em dias consecutivos sempre que a cobertura permitir
              </span>
            </label>
          </div>
        </section>
      </div>

      {/* Sector Minimum & Ideal Demand */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-blue-900 shrink-0" />
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Cobertura mínima e ideal por setor
              </h2>
              <p className="text-xs text-slate-500">
                Funcionários em intervalo intrajornada são descontados automaticamente da cobertura ativa.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={activeSector?.id || ''}
              onChange={(e) => setSelectedSectorId(e.target.value)}
              className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
            >
              {sectors.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.requirements.length} faixas)
                </option>
              ))}
            </select>
            {activeSector && (
              <button
                type="button"
                onClick={() => addRequirementSlot(activeSector.id)}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-md whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Adicionar faixa
              </button>
            )}
          </div>
        </div>

        {activeSector && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2 pr-3 font-semibold">Tipo de dia</th>
                  <th className="py-2 px-2 font-semibold">Início</th>
                  <th className="py-2 px-2 font-semibold">Fim</th>
                  <th className="py-2 px-2 font-semibold">Mínimo</th>
                  <th className="py-2 px-2 font-semibold">Ideal</th>
                  <th className="py-2 pl-2 font-semibold text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeSector.requirements.map((req, idx) => (
                  <tr key={idx}>
                    <td className="py-2 pr-3">
                      <select
                        value={req.dayType}
                        onChange={(e) => updateRequirement(activeSector.id, idx, 'dayType', e.target.value)}
                        className="px-2 py-1 border border-slate-300 rounded bg-white text-xs"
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
                        className="px-2 py-1 border border-slate-300 rounded font-mono tabular-nums"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <input
                        type="time"
                        value={req.slotEnd}
                        onChange={(e) => updateRequirement(activeSector.id, idx, 'slotEnd', e.target.value)}
                        className="px-2 py-1 border border-slate-300 rounded font-mono tabular-nums"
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
                        className="w-20 px-2 py-1 border border-slate-300 rounded font-mono tabular-nums"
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
                        className="w-20 px-2 py-1 border border-slate-300 rounded font-mono tabular-nums"
                      />
                    </td>
                    <td className="py-2 pl-2 text-right">
                      <button
                        type="button"
                        onClick={() => removeRequirementSlot(activeSector.id, idx)}
                        className="p-1.5 text-slate-400 hover:text-red-700 rounded"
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
        )}
      </section>
    </div>
  );
}
