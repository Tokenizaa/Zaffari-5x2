import React, { useEffect, useState } from 'react';
import { Plus, Save } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Sector, StaffingRequirement, Unit } from '../types/smartshift';

interface SectorsPageProps {
  units: Unit[];
}

export function SectorsPage({ units }: SectorsPageProps) {
  const [selectedUnitId, setSelectedUnitId] = useState<string>(units[0]?.id || '');
  const [sectors, setSectors] = useState<Sector[]>([]);
  const [selectedSectorId, setSelectedSectorId] = useState<string>('');
  const [dayType, setDayType] = useState<'weekday' | 'saturday' | 'sunday'>('weekday');
  const [reqs, setReqs] = useState<StaffingRequirement[]>([]);
  const [newSectorName, setNewSectorName] = useState('');
  const [newSectorCode, setNewSectorCode] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedUnitId && units.length > 0) {
      setSelectedUnitId(units[0].id);
    }
  }, [units]);

  async function loadSectors(unitId: string) {
    if (!unitId) return;
    const list = await apiFetch<Sector[]>(`/sectors?unitId=${unitId}`);
    setSectors(list);
    if (list.length > 0 && !list.some((s) => s.id === selectedSectorId)) {
      setSelectedSectorId(list[0].id);
    }
  }

  useEffect(() => {
    if (selectedUnitId) loadSectors(selectedUnitId);
  }, [selectedUnitId]);

  const activeSector = sectors.find((s) => s.id === selectedSectorId);

  useEffect(() => {
    if (!activeSector) {
      setReqs([]);
      return;
    }
    const existingForDay = activeSector.requirements.filter((r) => r.dayType === dayType);
    if (existingForDay.length > 0) {
      setReqs(existingForDay);
    } else {
      setReqs([
        { dayType, slotStart: '07:00', slotEnd: '09:00', minStaff: 2, idealStaff: 3 },
        { dayType, slotStart: '09:00', slotEnd: '12:00', minStaff: 3, idealStaff: 4 },
        { dayType, slotStart: '12:00', slotEnd: '14:00', minStaff: 2, idealStaff: 3 },
        { dayType, slotStart: '14:00', slotEnd: '17:00', minStaff: 3, idealStaff: 4 },
        { dayType, slotStart: '17:00', slotEnd: '20:00', minStaff: 4, idealStaff: 5 },
        { dayType, slotStart: '20:00', slotEnd: '22:00', minStaff: 2, idealStaff: 3 },
      ]);
    }
  }, [selectedSectorId, dayType, sectors]);

  async function handleSaveRequirements() {
    if (!activeSector) return;
    const otherDays = activeSector.requirements.filter((r) => r.dayType !== dayType);
    const merged = [...otherDays, ...reqs];
    await apiFetch(`/sectors/${activeSector.id}/requirements`, {
      method: 'PUT',
      body: JSON.stringify({
        requirements: merged.map((r) => ({
          dayType: r.dayType,
          slotStart: r.slotStart,
          slotEnd: r.slotEnd,
          minStaff: Number(r.minStaff),
          idealStaff: Number(r.idealStaff),
        })),
      }),
    });
    setFeedback(`Demanda horária do setor "${activeSector.name}" (${dayType}) salva.`);
    loadSectors(selectedUnitId);
  }

  async function handleCreateSector(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedUnitId) return;
    await apiFetch('/sectors', {
      method: 'POST',
      body: JSON.stringify({
        unitId: selectedUnitId,
        code: newSectorCode,
        name: newSectorName,
      }),
    });
    setNewSectorCode('');
    setNewSectorName('');
    loadSectors(selectedUnitId);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Setores e Demanda por Faixa Horária
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Configure o mínimo operacional e ideal por intervalo horário e dia da semana em cada loja.
          </p>
        </div>

        <select
          value={selectedUnitId}
          onChange={(e) => setSelectedUnitId(e.target.value)}
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md min-w-[260px]"
        >
          {units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.internalCode} · {u.name}
            </option>
          ))}
        </select>
      </div>

      {feedback && (
        <div className="p-3 bg-blue-50 border border-blue-200 rounded-md text-xs text-blue-900">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Sector list & create form */}
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
            <div className="px-4 py-3 bg-slate-50 text-xs font-medium text-slate-500">
              Setores da Unidade ({sectors.length})
            </div>
            {sectors.map((s) => (
              <button
                key={s.id}
                onClick={() => setSelectedSectorId(s.id)}
                className={`w-full text-left px-4 py-3 flex items-center justify-between text-sm transition-colors ${
                  s.id === selectedSectorId ? 'bg-blue-50/70 text-blue-900 font-semibold' : 'hover:bg-slate-50'
                }`}
              >
                <span>
                  <span className="font-mono text-xs text-slate-400 mr-2">{s.code}</span>
                  {s.name}
                </span>
                <span className="font-mono text-xs text-slate-500 tabular-nums">
                  {s.employeeCount ?? 0} colab.
                </span>
              </button>
            ))}
          </div>

          <form onSubmit={handleCreateSector} className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <h3 className="text-xs font-semibold text-slate-800">Adicionar setor personalizado</h3>
            <div className="flex gap-2">
              <input
                required
                placeholder="Cód."
                maxLength={8}
                value={newSectorCode}
                onChange={(e) => setNewSectorCode(e.target.value)}
                className="w-20 px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded"
              />
              <input
                required
                placeholder="Nome do setor (ex.: Rotisseria)"
                value={newSectorName}
                onChange={(e) => setNewSectorName(e.target.value)}
                className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded"
              />
            </div>
            <button
              type="submit"
              className="w-full py-1.5 px-3 text-xs font-medium text-blue-900 border border-blue-200 hover:bg-blue-50 rounded inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              Criar Setor
            </button>
          </form>
        </div>

        {/* Hourly staffing table */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Demanda operacional — {activeSector?.name || 'Selecione um setor'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Valores independentes por dia (não presume que domingo repete segunda-feira).
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
              {(['weekday', 'saturday', 'sunday'] as const).map((dt) => (
                <button
                  key={dt}
                  onClick={() => setDayType(dt)}
                  className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    dayType === dt ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {dt === 'weekday' ? 'Seg–Sex' : dt === 'saturday' ? 'Sábado' : 'Domingo/Feriado'}
                </button>
              ))}
            </div>
          </div>

          <div className="border border-slate-200 rounded-md overflow-hidden">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2 px-3">Início</th>
                  <th className="py-2 px-3">Fim</th>
                  <th className="py-2 px-3">Mínimo necessário</th>
                  <th className="py-2 px-3">Ideal operacional</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reqs.map((r, idx) => (
                  <tr key={idx}>
                    <td className="py-2 px-3">
                      <input
                        type="time"
                        value={r.slotStart}
                        onChange={(e) => {
                          const next = [...reqs];
                          next[idx] = { ...r, slotStart: e.target.value };
                          setReqs(next);
                        }}
                        className="px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="time"
                        value={r.slotEnd}
                        onChange={(e) => {
                          const next = [...reqs];
                          next[idx] = { ...r, slotEnd: e.target.value };
                          setReqs(next);
                        }}
                        className="px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={r.minStaff}
                        onChange={(e) => {
                          const next = [...reqs];
                          next[idx] = { ...r, minStaff: Number(e.target.value) };
                          setReqs(next);
                        }}
                        className="w-20 px-2 py-1 text-xs font-mono border border-slate-300 rounded tabular-nums"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={r.idealStaff}
                        onChange={(e) => {
                          const next = [...reqs];
                          next[idx] = { ...r, idealStaff: Number(e.target.value) };
                          setReqs(next);
                        }}
                        className="w-20 px-2 py-1 text-xs font-mono border border-slate-300 rounded tabular-nums"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() =>
                setReqs([
                  ...reqs,
                  { dayType, slotStart: '08:00', slotEnd: '10:00', minStaff: 2, idealStaff: 3 },
                ])
              }
              className="text-xs font-medium text-blue-900 hover:underline"
            >
              + Adicionar faixa horária
            </button>
            <button
              type="button"
              onClick={handleSaveRequirements}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-900 hover:bg-blue-800 rounded-md inline-flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              Salvar Demanda do Setor
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
