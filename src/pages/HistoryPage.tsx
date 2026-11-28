import React from 'react';
import { ExternalLink, Trash2, ArrowLeft } from 'lucide-react';
import type { ScheduleRunRecord } from '../types/zaffari5x2';

interface HistoryPageProps {
  history: ScheduleRunRecord[];
  activeRunId: string | null;
  onOpenRun: (runId: string) => void;
  onDeleteRun: (runId: string) => void;
  onBackToGenerate: () => void;
}

export function HistoryPage({
  history,
  activeRunId,
  onOpenRun,
  onDeleteRun,
  onBackToGenerate,
}: HistoryPageProps) {
  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
            Histórico da sessão
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Registro temporário em memória local desta sessão de trabalho (sem envio a servidor externo).
          </p>
        </div>

        <button
          type="button"
          onClick={onBackToGenerate}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
          Nova geração
        </button>
      </div>

      {history.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-10 text-center max-w-lg mx-auto my-8">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Nenhuma escala registrada nesta sessão
          </h2>
          <p className="text-xs text-slate-600 mt-2">
            Assim que você executar GERAR NOVA ESCALA, o resultado ficará disponível aqui para reabertura rápida ou exportação.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr>
                <th className="py-3 px-4 font-semibold text-slate-700">Gerado em</th>
                <th className="py-3 px-4 font-semibold text-slate-700">Unidade</th>
                <th className="py-3 px-4 font-semibold text-slate-700">Planilha importada</th>
                <th className="py-3 px-4 font-semibold text-slate-700">Período</th>
                <th className="py-3 px-4 font-semibold text-slate-700 text-right font-mono">
                  Funcionários
                </th>
                <th className="py-3 px-4 font-semibold text-slate-700">Situação</th>
                <th className="py-3 px-4 font-semibold text-slate-700 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {history.map((item) => {
                const isActive = item.id === activeRunId;
                return (
                  <tr key={item.id} className={isActive ? 'bg-blue-50/40' : 'hover:bg-slate-50'}>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {new Date(item.createdAt).toLocaleString('pt-BR')}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900">{item.unitName}</td>
                    <td className="py-3 px-4 font-mono text-slate-700">{item.importedFileName}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {item.startDate} a {item.endDate}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 font-semibold">
                      {item.employeeCount}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-semibold ${
                          item.status === 'completed'
                            ? 'text-emerald-700'
                            : item.status === 'has_violations'
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }`}
                      >
                        {item.status === 'completed'
                          ? 'Conforme 5x2'
                          : item.status === 'has_violations'
                            ? 'Com pendências'
                            : 'Inviável'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenRun(item.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-blue-900 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded transition-colors whitespace-nowrap"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Abrir resultado
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteRun(item.id)}
                          className="p-1.5 text-slate-400 hover:text-red-700 rounded"
                          title="Remover da sessão"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
