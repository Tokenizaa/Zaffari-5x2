import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Circle,
  ChevronLeft,
  ChevronRight,
  PlayCircle,
  Maximize2,
  X,
  Download,
  ExternalLink,
  AlertCircle,
} from 'lucide-react';
import { HELP_MODULES, VIDEO_CHAPTERS } from '../data/helpModules';
import type { NavTab } from '../types/zaffari5x2';

interface HelpPageProps {
  selectedModuleId: number;
  onSelectModuleId: (id: number) => void;
  onNavigateTab: (tab: NavTab) => void;
}

const STORAGE_KEY = 'zaffari5x2_help_completed_v1';

function moduleTargetTab(moduleId: number): { tab: NavTab; label: string } {
  if (moduleId === 5) return { tab: 'employees', label: 'Abrir aba Funcionários' };
  if (moduleId === 6) return { tab: 'config', label: 'Abrir aba Configurações' };
  if (moduleId >= 8) return { tab: 'results', label: 'Abrir aba Resultados' };
  return { tab: 'generate', label: 'Abrir aba Gerar escala' };
}

function buildSrtContent(): string {
  const fmt = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},000`;
  };
  return VIDEO_CHAPTERS.map(
    (ch, idx) => `${idx + 1}\n${fmt(ch.startSeconds)} --> ${fmt(ch.endSeconds)}\n${ch.narrationText}\n`
  ).join('\n');
}

function buildScriptTxtContent(): string {
  return [
    'ZAFFARI 5x2 — GUIA COMPLETO DE UTILIZAÇÃO (ROTEIRO DE NARRAÇÃO)',
    '====================================================================',
    '',
    ...VIDEO_CHAPTERS.map(
      (ch) => `[${ch.timestamp}] ${ch.title}\n${ch.narrationText}\n`
    ),
  ].join('\n');
}

export function HelpPage({
  selectedModuleId,
  onSelectModuleId,
  onNavigateTab,
}: HelpPageProps) {
  const [completedIds, setCompletedIds] = useState<number[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((n) => typeof n === 'number') : [];
    } catch {
      return [];
    }
  });
  const [zoomedImg, setZoomedImg] = useState<{ src: string; alt: string; caption: string } | null>(
    null
  );
  const [activeChapterId, setActiveChapterId] = useState<number>(selectedModuleId);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(completedIds));
    } catch {
      // Ignore storage quota errors in restricted browser contexts
    }
  }, [completedIds]);

  const activeModule = HELP_MODULES.find((m) => m.id === selectedModuleId) || HELP_MODULES[0];
  const isCompleted = completedIds.includes(activeModule.id);
  const targetNav = moduleTargetTab(activeModule.id);

  function toggleComplete(id: number) {
    setCompletedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id].sort((a, b) => a - b)
    );
  }

  function jumpVideoToChapter(moduleId: number, startSeconds: number) {
    setActiveChapterId(moduleId);
    if (videoRef.current) {
      videoRef.current.currentTime = startSeconds;
      void videoRef.current.play().catch(() => {
        // Autoplay may require direct interaction in headless/strict policies
      });
    }
  }

  function downloadTextFile(content: string, fileName: string, mime: string) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            CENTRAL DE AJUDA — COMO UTILIZAR O ZAFFARI 5x2
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Tutorial passo a passo em 10 módulos com capturas reais anotadas da interface e vídeo demonstrativo completo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs shrink-0">
          <div className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md font-mono tabular-nums text-slate-700 dark:text-slate-300">
            Progresso:{' '}
            <strong className="text-blue-900 dark:text-blue-400">
              {completedIds.length}/{HELP_MODULES.length}
            </strong>{' '}
            módulos concluídos
          </div>
        </div>
      </div>

      {/* Interactive 10-Module Manual */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Sidebar Index */}
        <aside className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-blue-900 dark:text-blue-400 shrink-0" />
            <h2 className="font-display text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300">
              Índice de Módulos (1 a 10)
            </h2>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {HELP_MODULES.map((mod) => {
              const active = mod.id === activeModule.id;
              const done = completedIds.includes(mod.id);
              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => onSelectModuleId(mod.id)}
                  className={`w-full px-4 py-2.5 text-left flex items-center justify-between gap-2 text-xs transition-colors ${
                    active
                      ? 'bg-blue-900 text-white dark:bg-blue-700 font-semibold'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono tabular-nums text-[11px] opacity-80 shrink-0">
                      {String(mod.id).padStart(2, '0')}.
                    </span>
                    <span className="truncate">{mod.shortTitle}</span>
                  </div>
                  {done ? (
                    <CheckCircle2
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-emerald-200' : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    />
                  ) : (
                    <Circle
                      className={`w-3.5 h-3.5 shrink-0 ${
                        active ? 'text-blue-200' : 'text-slate-300 dark:text-slate-600'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right Module Content */}
        <article className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div>
              <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Módulo {activeModule.id} de {HELP_MODULES.length} · Vídeo em {activeModule.videoTimestampLabel}
              </div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                {activeModule.title}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                <strong>Objetivo:</strong> {activeModule.objective}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onNavigateTab(targetNav.tab)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-900 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-md hover:bg-blue-100 dark:hover:bg-blue-950/70 whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {targetNav.label}
              </button>
              <button
                type="button"
                onClick={() => toggleComplete(activeModule.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap ${
                  isCompleted
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {isCompleted ? 'Concluído' : 'Marcar como concluído'}
              </button>
            </div>
          </div>

          <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            {activeModule.summary}
          </p>

          {/* Real Annotated Screenshot */}
          <figure className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-slate-50 dark:bg-slate-950">
            <div className="relative group">
              <img
                src={activeModule.screenshotSrc}
                alt={activeModule.screenshotAlt}
                className="w-full h-auto block object-contain max-h-[460px] mx-auto"
              />
              <button
                type="button"
                onClick={() =>
                  setZoomedImg({
                    src: activeModule.screenshotSrc,
                    alt: activeModule.screenshotAlt,
                    caption: activeModule.screenshotCaption,
                  })
                }
                className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold bg-slate-900/85 text-white rounded hover:bg-slate-900 transition-colors"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                Ampliar imagem
              </button>
            </div>
            <figcaption className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-400 border-t border-slate-200 dark:border-slate-800">
              {activeModule.screenshotCaption}
            </figcaption>
          </figure>

          {/* Step-by-step instructions */}
          <div className="space-y-2">
            <h3 className="font-display text-xs font-semibold uppercase tracking-wide text-slate-800 dark:text-slate-200">
              Passo a passo operacional
            </h3>
            <ol className="space-y-2 text-xs text-slate-700 dark:text-slate-300 list-decimal pl-5 leading-relaxed">
              {activeModule.steps.map((step, idx) => (
                <li key={idx}>{step}</li>
              ))}
            </ol>
          </div>

          {/* Attention notes */}
          <div className="p-3.5 rounded-md border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-amber-950 dark:text-amber-200 space-y-1.5">
            <div className="font-semibold flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              Pontos de atenção e regras aplicáveis
            </div>
            <ul className="list-disc pl-5 space-y-1">
              {activeModule.attentionNotes.map((note, idx) => (
                <li key={idx}>{note}</li>
              ))}
            </ul>
          </div>

          {/* Footer Navigation */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={activeModule.id <= 1}
              onClick={() => onSelectModuleId(Math.max(1, activeModule.id - 1))}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4" />
              Módulo anterior
            </button>

            <button
              type="button"
              onClick={() => jumpVideoToChapter(activeModule.id, activeModule.videoStartSeconds)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-900 dark:text-blue-400 hover:underline"
            >
              <PlayCircle className="w-4 h-4" />
              Ver este trecho no vídeo ({activeModule.videoTimestampLabel})
            </button>

            <button
              type="button"
              disabled={activeModule.id >= HELP_MODULES.length}
              onClick={() => onSelectModuleId(Math.min(HELP_MODULES.length, activeModule.id + 1))}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-900 hover:bg-blue-800 dark:bg-blue-700 dark:hover:bg-blue-600 rounded-md disabled:opacity-40"
            >
              Próximo módulo
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </article>
      </div>

      {/* Video Tutorial Section */}
      <section
        id="video-tutorial-section"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <PlayCircle className="w-5 h-5 text-blue-900 dark:text-blue-400 shrink-0" />
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                ZAFFARI 5x2 — GUIA COMPLETO DE UTILIZAÇÃO (Vídeo Tutorial 1080p)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Demonstração completa em 10 capítulos com capturas reais da plataforma e legendas em português sincronizadas.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  buildSrtContent(),
                  'Zaffari_5x2_Guia_Completo_Legendas.srt',
                  'text/plain;charset=utf-8'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Download className="w-3.5 h-3.5" />
              Baixar legendas (.srt)
            </button>
            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  buildScriptTxtContent(),
                  'Zaffari_5x2_Roteiro_Narracao.txt',
                  'text/plain;charset=utf-8'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Download className="w-3.5 h-3.5" />
              Baixar roteiro (.txt)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <div className="xl:col-span-7 space-y-3">
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-slate-950">
              <video
                ref={videoRef}
                controls
                preload="metadata"
                poster="/tutorial/video-poster.png"
                src="/tutorial/zaffari-5x2-guia-completo.mp4"
                onTimeUpdate={(e) => {
                  const t = e.currentTarget.currentTime;
                  const ch = VIDEO_CHAPTERS.find((c) => t >= c.startSeconds && t < c.endSeconds);
                  if (ch && ch.moduleId !== activeChapterId) {
                    setActiveChapterId(ch.moduleId);
                  }
                }}
                className="w-full aspect-video block"
              >
                <track
                  kind="subtitles"
                  srcLang="pt"
                  label="Português (Brasil)"
                  src="/tutorial/zaffari-5x2-guia-completo.vtt"
                  default
                />
              </video>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Observação técnica: o arquivo MP4 reproduz capturas reais em 1920×1080 do aplicativo em operação com texto explicativo e legendas em português embutidas (o ambiente local de compilação não dispõe de sintetizador de voz TTS para trilha sonora falada; o roteiro completo cronometrado está disponível abaixo e nos downloads .srt/.txt).
            </p>
          </div>

          <div className="xl:col-span-5 border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800 max-h-[420px] overflow-y-auto">
            {VIDEO_CHAPTERS.map((ch) => {
              const active = ch.moduleId === activeChapterId;
              return (
                <button
                  key={ch.moduleId}
                  type="button"
                  onClick={() => jumpVideoToChapter(ch.moduleId, ch.startSeconds)}
                  className={`w-full px-3.5 py-2.5 text-left transition-colors ${
                    active
                      ? 'bg-blue-50 dark:bg-blue-950/50'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span
                      className={`font-semibold ${
                        active ? 'text-blue-900 dark:text-blue-300' : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {ch.title}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                      {ch.timestamp}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    {ch.narrationText}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Lightbox Modal for Screenshot */}
      {zoomedImg && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80"
          onClick={() => setZoomedImg(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg max-w-6xl w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                {zoomedImg.caption}
              </div>
              <button
                type="button"
                onClick={() => setZoomedImg(null)}
                className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                aria-label="Fechar ampliação"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-2 bg-slate-100 dark:bg-slate-950">
              <img src={zoomedImg.src} alt={zoomedImg.alt} className="w-full h-auto max-h-[82vh] object-contain mx-auto" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
