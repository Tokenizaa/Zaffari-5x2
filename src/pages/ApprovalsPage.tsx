import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Organization, ScheduleApproval, SchedulePeriod, SchedulePublication } from '../types/smartshift';

interface ApprovalsPageProps {
  organization: Organization | undefined;
}

const STATUS_LABEL: Record<string, string> = {
  draft: 'Rascunho',
  simulating: 'Simulação',
  validated: 'Validada',
  approved: 'Aprovada',
  published: 'Publicada',
};

export function ApprovalsPage({ organization }: ApprovalsPageProps) {
  const [periods, setPeriods] = useState<SchedulePeriod[]>([]);
  const [approvals, setApprovals] = useState<ScheduleApproval[]>([]);
  const [publications, setPublications] = useState<SchedulePublication[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function load() {
    if (!organization) return;
    const [pList, aData] = await Promise.all([
      apiFetch<SchedulePeriod[]>(`/schedules/periods?organizationId=${organization.id}`),
      apiFetch<{ approvals: ScheduleApproval[]; publications: SchedulePublication[] }>(
        `/approvals?organizationId=${organization.id}`
      ),
    ]);
    setPeriods(pList);
    setApprovals(aData.approvals);
    setPublications(aData.publications);
  }

  useEffect(() => {
    load();
  }, [organization?.id]);

  async function transition(
    periodId: string,
    scenarioId: string,
    action: 'validated' | 'approved' | 'published' | 'rejected'
  ) {
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/schedules/periods/${periodId}/transition`, {
        method: 'POST',
        body: JSON.stringify({ scenarioId, action }),
      });
      setFeedback(`Transição "${action}" executada e registrada no histórico de publicações.`);
      load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao alterar estado da escala.');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-semibold text-slate-900">
          Fluxo de Aprovação e Publicação Versionada
        </h2>
        <p className="text-sm text-slate-600 mt-1">
          Fluxo governado: Rascunho → Simulação → Validação → Aprovação → Publicação. Escalas com violações obrigatórias não podem ser publicadas.
        </p>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {feedback}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 text-sm font-semibold text-slate-900">
          Períodos de Escala ({periods.length})
        </div>
        <div className="divide-y divide-slate-100">
          {periods.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Nenhum período de escala criado nesta organização.
            </div>
          ) : (
            periods.map((p) => {
              const primaryScenario = p.scenarios?.[0];
              return (
                <div
                  key={p.id}
                  className="p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
                >
                  <div>
                    <div className="font-medium text-slate-900">
                      {p.unitName} · {p.name}
                    </div>
                    <div className="text-xs text-slate-500 mt-1 font-mono">
                      {p.startDate} a {p.endDate} · Situação: {STATUS_LABEL[p.status] || p.status} ·
                      Violações:{' '}
                      {primaryScenario?.summaryMetrics?.mandatoryViolationsCount ?? 0}
                    </div>
                  </div>

                  {primaryScenario && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        onClick={() => transition(p.id, primaryScenario.id, 'validated')}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md"
                      >
                        Validar
                      </button>
                      <button
                        onClick={() => transition(p.id, primaryScenario.id, 'approved')}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md"
                      >
                        Aprovar
                      </button>
                      <button
                        onClick={() => transition(p.id, primaryScenario.id, 'published')}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-blue-900 hover:bg-blue-800 rounded-md"
                      >
                        Publicar Versão
                      </button>
                      <button
                        onClick={() => transition(p.id, primaryScenario.id, 'rejected')}
                        className="px-3 py-1.5 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-md"
                      >
                        Devolver Rascunho
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Publications history */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 text-xs font-semibold text-slate-900">
            Versões Publicadas
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <th className="py-2 px-4">Versão</th>
                <th className="py-2 px-3">Vigência</th>
                <th className="py-2 px-4">Publicado por</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {publications.length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-6 text-center text-slate-500">
                    Nenhuma publicação oficial ainda.
                  </td>
                </tr>
              ) : (
                publications.map((pub: any) => (
                  <tr key={pub.id}>
                    <td className="py-2 px-4 font-mono font-semibold">v{pub.version_number}</td>
                    <td className="py-2 px-3 font-mono">
                      {pub.valid_from} → {pub.valid_to}
                    </td>
                    <td className="py-2 px-4">
                      {pub.published_by} · {pub.unit_name}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 text-xs font-semibold text-slate-900">
            Histórico de Aprovações
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <th className="py-2 px-4">Ação</th>
                <th className="py-2 px-3">Responsável</th>
                <th className="py-2 px-4">Data</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {approvals.length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-6 text-center text-slate-500">
                    Sem eventos de aprovação registrados.
                  </td>
                </tr>
              ) : (
                approvals.map((ap: any) => (
                  <tr key={ap.id}>
                    <td className="py-2 px-4 font-medium text-slate-900">{ap.action}</td>
                    <td className="py-2 px-3">
                      {ap.actor_email} ({ap.actor_role})
                    </td>
                    <td className="py-2 px-4 font-mono text-slate-500">{ap.created_at}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
