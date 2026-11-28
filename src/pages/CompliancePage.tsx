import React, { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Plus } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Organization } from '../types/smartshift';

interface CompliancePageProps {
  organization: Organization | undefined;
}

export function CompliancePage({ organization }: CompliancePageProps) {
  const [rules, setRules] = useState<Array<Record<string, unknown>>>([]);
  const [agreements, setAgreements] = useState<Array<Record<string, unknown>>>([]);
  const [agreementForm, setAgreementForm] = useState({
    title: '',
    unionName: '',
    city: 'Porto Alegre',
    state: 'RS',
    allowsDailyCompensation: true,
    maxDailyMinutes: 504,
    effectiveFrom: '2026-12-16',
  });
  const [feedback, setFeedback] = useState<string | null>(null);

  async function load() {
    if (!organization) return;
    const data = await apiFetch<{
      rules: Array<Record<string, unknown>>;
      agreements: Array<Record<string, unknown>>;
    }>(`/compliance/rules?organizationId=${organization.id}`);
    setRules(data.rules);
    setAgreements(data.agreements);
  }

  useEffect(() => {
    load();
  }, [organization?.id]);

  async function handleHomologate(ruleId: string) {
    await apiFetch(`/compliance/rules/${ruleId}/homologate`, { method: 'POST' });
    setFeedback('Regra trabalhista homologada e registrada no histórico de validação.');
    load();
  }

  async function handleAddAgreement(e: React.FormEvent) {
    e.preventDefault();
    if (!organization) return;
    await apiFetch('/compliance/agreements', {
      method: 'POST',
      body: JSON.stringify({ organizationId: organization.id, ...agreementForm }),
    });
    setAgreementForm((prev) => ({ ...prev, title: '', unionName: '' }));
    setFeedback('Convenção / Acordo Coletivo cadastrado e vinculado à organização.');
    load();
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-semibold text-slate-900">
          Compliance Trabalhista e Regras Versionadas
        </h2>
        <p className="text-sm text-slate-600 mt-1">
          Decreto nº 13.173/2026, Portaria MTE nº 2.041/2026, CLT e Convenções Coletivas. Regras não homologadas ficam sinalizadas como pendentes de validação jurídica.
        </p>
      </div>

      {feedback && (
        <div className="p-3 bg-blue-50 border border-blue-200 rounded-md text-xs text-blue-900">
          {feedback}
        </div>
      )}

      {/* Legislative phases */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Versões Normativas e Fases de Transição (44h → 42h → 40h)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <th className="py-2.5 px-4">Código / Título</th>
                <th className="py-2.5 px-4">Fonte Normativa / Artigo</th>
                <th className="py-2.5 px-3">Vigência</th>
                <th className="py-2.5 px-3">Limites (Dia / Sem)</th>
                <th className="py-2.5 px-3">Situação Jurídica</th>
                <th className="py-2.5 px-4 text-right">Validação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rules.map((r) => {
                const isHomologated = r.validation_status === 'homologated';
                return (
                  <tr key={String(r.id)}>
                    <td className="py-3 px-4">
                      <div className="font-mono text-[11px] text-slate-500">{String(r.rule_code)}</div>
                      <div className="font-medium text-slate-900">{String(r.title)}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700">
                      <div>{String(r.normative_source)}</div>
                      <div className="text-[11px] text-slate-500">{String(r.article_ref)}</div>
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-700 tabular-nums whitespace-nowrap">
                      {String(r.effective_from)} → {r.effective_to ? String(r.effective_to) : 'Indeterminado'}
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-800 tabular-nums whitespace-nowrap">
                      {Number(r.max_daily_minutes) / 60}h/dia · {Number(r.max_weekly_minutes) / 60}h/sem ·{' '}
                      {String(r.weekly_rest_days_required)} folga(s)
                    </td>
                    <td className="py-3 px-3">
                      {isHomologated ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Homologada ({String(r.validated_by || 'Jurídico')})
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                          <Clock className="w-3.5 h-3.5" />
                          Pendente de validação jurídica
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {!isHomologated && (
                        <button
                          onClick={() => handleHomologate(String(r.id))}
                          className="px-2.5 py-1 text-xs font-medium text-blue-900 border border-blue-200 hover:bg-blue-50 rounded"
                        >
                          Homologar
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Collective agreements */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Convenções e Acordos Coletivos Aplicáveis
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Jornadas superiores a 8h/dia exigem instrumento coletivo ou individual válido (ex.: 42h em 5 dias não autoriza 8h24 automaticamente).
            </p>
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <th className="py-2 px-4">Instrumento / Sindicato</th>
                <th className="py-2 px-3">Localidade</th>
                <th className="py-2 px-3">Compensação &gt;8h</th>
                <th className="py-2 px-3">Vigência</th>
                <th className="py-2 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {agreements.map((a) => (
                <tr key={String(a.id)}>
                  <td className="py-2.5 px-4">
                    <div className="font-medium text-slate-900">{String(a.title)}</div>
                    <div className="text-[11px] text-slate-500">{String(a.union_name)}</div>
                  </td>
                  <td className="py-2.5 px-3">
                    {String(a.city || 'Todas')}/{String(a.state || 'BR')}
                  </td>
                  <td className="py-2.5 px-3 font-mono">
                    {a.allows_daily_compensation
                      ? `Sim (até ${(Number(a.max_daily_minutes) / 60).toFixed(2)}h)`
                      : 'Não (máx 8h)'}
                  </td>
                  <td className="py-2.5 px-3 font-mono">{String(a.effective_from)}</td>
                  <td className="py-2.5 px-4">
                    {a.validation_status === 'homologated' ? 'Homologado' : 'Pendente validação'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <form onSubmit={handleAddAgreement} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Cadastrar Acordo / CCT
          </h3>
          <input
            required
            placeholder="Título (ex.: ACT Compensação 2026/2027)"
            value={agreementForm.title}
            onChange={(e) => setAgreementForm({ ...agreementForm, title: e.target.value })}
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
          />
          <input
            required
            placeholder="Sindicato (ex.: Sindec-POA)"
            value={agreementForm.unionName}
            onChange={(e) => setAgreementForm({ ...agreementForm, unionName: e.target.value })}
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              placeholder="Cidade"
              value={agreementForm.city}
              onChange={(e) => setAgreementForm({ ...agreementForm, city: e.target.value })}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
            />
            <input
              placeholder="UF"
              value={agreementForm.state}
              onChange={(e) => setAgreementForm({ ...agreementForm, state: e.target.value })}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">Máx. diário (min)</label>
              <input
                type="number"
                value={agreementForm.maxDailyMinutes}
                onChange={(e) =>
                  setAgreementForm({ ...agreementForm, maxDailyMinutes: Number(e.target.value) })
                }
                className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">Vigência inicial</label>
              <input
                type="date"
                value={agreementForm.effectiveFrom}
                onChange={(e) => setAgreementForm({ ...agreementForm, effectiveFrom: e.target.value })}
                className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={agreementForm.allowsDailyCompensation}
              onChange={(e) =>
                setAgreementForm({ ...agreementForm, allowsDailyCompensation: e.target.checked })
              }
            />
            Autoriza compensação diária &gt; 8h
          </label>
          <button
            type="submit"
            className="w-full py-2 px-3 bg-blue-900 text-white text-xs font-medium rounded-md inline-flex items-center justify-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            Registrar Instrumento Coletivo
          </button>
        </form>
      </div>
    </div>
  );
}
