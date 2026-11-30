import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const { chromium } = await import(
  pathToFileURL('/usr/local/share/bun-global/node_modules/playwright/index.mjs').href
);
const { MsEdgeTTS, OUTPUT_FORMAT } = await import(
  pathToFileURL('/tmp/tts_node/node_modules/msedge-tts/dist/index.js').href
);

const ROOT = '/app/applet';
const MODULES_DIR = path.join(ROOT, 'public/tutorial/modules');
const VIDEO_PATH = path.join(ROOT, 'public/tutorial/zaffari-5x2-guia-completo.mp4');
const POSTER_PATH = path.join(ROOT, 'public/tutorial/video-poster.png');
const VTT_PATH = path.join(ROOT, 'public/tutorial/zaffari-5x2-guia-completo.vtt');
const CHROME_PATH =
  '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell';

fs.mkdirSync(MODULES_DIR, { recursive: true });
fs.mkdirSync('/tmp/tutorial_raw', { recursive: true });

// 1. Parse HELP_MODULES and VIDEO_CHAPTERS from src/data/helpModules.ts via tsx/esbuild or simple regex eval
const tsSrc = fs.readFileSync(path.join(ROOT, 'src/data/helpModules.ts'), 'utf8');
const modMatch = tsSrc.match(/export const HELP_MODULES[^=]*=\s*(\[[\s\S]*?\n\]);/);
const chapMatch = tsSrc.match(/export const VIDEO_CHAPTERS[^=]*=\s*(\[[\s\S]*?\n\]);/);
if (!modMatch || !chapMatch) {
  throw new Error('Could not parse HELP_MODULES / VIDEO_CHAPTERS from src/data/helpModules.ts');
}
const HELP_MODULES = new Function(`return (${modMatch[1]});`)();
const VIDEO_CHAPTERS = new Function(`return (${chapMatch[1]});`)();

console.log(`Parsed ${HELP_MODULES.length} modules and ${VIDEO_CHAPTERS.length} video chapters.`);

function fmtMMSS(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function fmtVTT(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.000`;
}

// 2. Synthesize PT-BR speech for all 10 chapters
async function synthesizeChapter(chapter, outFile) {
  const tts = new MsEdgeTTS({ connectionTimeoutMs: 15000, synthesisTimeoutMs: 60000 });
  await tts.setMetadata('pt-BR-AntonioNeural', OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
  await new Promise((resolve, reject) => {
    const { audioStream } = tts.toStream(chapter.narrationText, { rate: '0%' });
    const chunks = [];
    audioStream.on('data', (d) => chunks.push(d));
    audioStream.on('error', reject);
    audioStream.on('close', () => {
      fs.writeFileSync(outFile, Buffer.concat(chunks));
      resolve();
    });
  });
}

function probeDuration(file) {
  const out = execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file],
    { encoding: 'utf8' }
  ).trim();
  return parseFloat(out);
}

console.log('--- Synthesizing spoken PT-BR voice narration (pt-BR-AntonioNeural) ---');
const chapterTiming = [];
let cursorSec = 0;
for (let i = 0; i < VIDEO_CHAPTERS.length; i++) {
  const ch = VIDEO_CHAPTERS[i];
  const mp3Path = `/tmp/ch_${String(i + 1).padStart(2, '0')}.mp3`;
  await synthesizeChapter(ch, mp3Path);
  const audioDur = probeDuration(mp3Path);
  const slotDur = Math.ceil(audioDur + 1.4);
  const startSeconds = cursorSec;
  const endSeconds = cursorSec + slotDur;
  cursorSec = endSeconds;
  chapterTiming.push({
    moduleId: ch.moduleId,
    title: ch.title,
    timestamp: fmtMMSS(startSeconds),
    startSeconds,
    endSeconds,
    durationSec: slotDur,
    audioDur: Number(audioDur.toFixed(2)),
    narrationText: ch.narrationText,
    mp3Path,
  });
  console.log(
    `Chapter ${i + 1}: audio=${audioDur.toFixed(2)}s -> slot=${slotDur}s (${fmtMMSS(startSeconds)} - ${fmtMMSS(endSeconds)})`
  );
}
fs.writeFileSync('/tmp/chapters_timing.json', JSON.stringify(chapterTiming, null, 2));

// 3. Launch Chromium & capture real high-DPI screenshots of all 10 UI stages
console.log('--- Capturing live UI screenshots from http://localhost:3000 ---');
const browser = await chromium.launch({
  executablePath: CHROME_PATH,
  headless: true,
});

const context = await browser.newContext({
  viewport: { width: 1440, height: 820 },
  deviceScaleFactor: 1.5,
  acceptDownloads: true,
});
const page = await context.newPage();

const errors = [];
page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
});

await page.goto('http://localhost:3000', { waitUntil: 'networkidle' });
await page.waitForSelector('#unit-select');
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(300);

const rawScreenshots = {};
async function snap(num, label) {
  const p = `/tmp/tutorial_raw/raw_${String(num).padStart(2, '0')}_${label}.png`;
  await page.screenshot({ path: p, fullPage: false });
  rawScreenshots[num] = p;
  console.log(`Captured raw screenshot ${num}: ${p}`);
}

// Module 1: Visão geral (top of Gerar escala, enlarged sidebar + data provenance)
await page.evaluate(() => window.scrollTo(0, 0));
await page.waitForTimeout(200);
await snap(1, 'visao_geral');

// Module 2: Unidade e horários (ensure Hiper Zaffari Jardim Botânico selected, highlight unit selector + hours)
const unitOptions = await page.locator('#unit-select option').allTextContents();
const jbOption = unitOptions.find((t) => t.includes('Jardim Botânico'));
if (jbOption) {
  const val = await page
    .locator('#unit-select option', { hasText: 'Jardim Botânico' })
    .first()
    .getAttribute('value');
  if (val) await page.selectOption('#unit-select', val);
}
await page.waitForTimeout(250);
await snap(2, 'unidade_horarios');

// Module 3: Período e regras (2026-12-14 + 14d to trigger real normative transition banner!)
await page.fill('#start-date', '2026-12-14');
await page.click('button:has-text("14d")');
await page.waitForTimeout(300);
await snap(3, 'periodo_regras');

// Reset to critical 8-employee reproduction period: 2026-12-21 to 2026-12-27 (7d)
await page.fill('#start-date', '2026-12-21');
await page.click('button:has-text("7d")');
await page.waitForTimeout(200);

// Module 4: Importação de planilhas (download template and upload it!)
const downloadPromise = page.waitForEvent('download');
await page.click('button:has-text("Baixar planilha padrão")');
const download = await downloadPromise;
const templatePath = '/tmp/Zaffari_5x2_Modelo_Importacao.xlsx';
await download.saveAs(templatePath);

await page.setInputFiles('input[type="file"]', templatePath);
await page.waitForSelector('button:has-text("Confirmar importação")', { timeout: 10000 });
await page.evaluate(() => window.scrollTo(0, 420));
await page.waitForTimeout(350);
await snap(4, 'importacao_planilha');

// Confirm import of the 8 real employees
await page.click('button:has-text("Confirmar importação")');
await page.waitForTimeout(300);

// Module 5: Funcionários (open manual form above the 8-employee table!)
await page.click('aside button:has-text("Funcionários")');
await page.waitForSelector('button:has-text("Adicionar funcionário")');
await page.click('button:has-text("Adicionar funcionário")');
await page.waitForTimeout(300);
await snap(5, 'funcionarios');
await page.click('button[aria-label="Cancelar"]');
await page.waitForTimeout(150);

// Module 6: Configurações (horários da unidade, feriados, regras, demanda)
await page.click('aside button:has-text("Configurações")');
await page.waitForSelector('text=Configurações operacionais e regras');
await page.evaluate(() => window.scrollTo(0, 120));
await page.waitForTimeout(300);
await snap(6, 'configuracoes');

// Module 7: Execução do motor 5x2 (Gerar escala scrolled to strategy & generate CTA)
await page.click('aside button:has-text("Gerar escala")');
await page.waitForSelector('button:has-text("GERAR NOVA ESCALA")');
await page.evaluate(() => window.scrollTo(0, 520));
await page.waitForTimeout(300);
await snap(7, 'execucao_motor');

// Module 8: Resultados & Auditoria (2026-12-21..2026-12-27 with 8 employees)
await page.click('button:has-text("GERAR NOVA ESCALA")');
await page.waitForSelector('button:has-text("EXPORTAR ESCALA")', { timeout: 15000 });
await page.evaluate(() => window.scrollTo(0, 0));
await page.waitForTimeout(400);

// Verify 0 mandatory violations and non-consecutive rest days in rendered grid!
const diag = await page.evaluate(() => {
  const bodyText = document.body.innerText;
  const rows = Array.from(document.querySelectorAll('table tbody tr'));
  const empRests = rows.map((tr) => {
    const tds = Array.from(tr.querySelectorAll('td'));
    const name = tds[0]?.innerText?.split('\n')[0] || '';
    const days = tds.slice(2, 9).map((td) => td.innerText.trim());
    const restIndices = days
      .map((txt, idx) => (txt.includes('Folga') ? idx : -1))
      .filter((i) => i >= 0);
    return { name, restIndices };
  });
  return {
    hasIncompleta: bodyText.includes('Escala incompleta'),
    empRests,
  };
});
console.log('Verified 8-employee schedule on Resultados:', JSON.stringify(diag));
if (!diag.hasIncompleta || diag.empRests.length !== 8) {
  throw new Error(`Expected Escala incompleta and 8 employees, got ${JSON.stringify(diag)}`);
}
for (const er of diag.empRests) {
  if (er.restIndices.length !== 2 || er.restIndices[1] === er.restIndices[0] + 1) {
    throw new Error(`Consecutive or missing rest detected on ${er.name}: ${JSON.stringify(er.restIndices)}`);
  }
}
await snap(8, 'resultados_cobertura');

// Module 9: Edição manual (click adjacent work cell of Ana Paula to trigger live NON-CONSECUTIVE-REST-DAYS preview!)
const firstEmpRests = diag.empRests[0].restIndices;
const targetDayIdx = firstEmpRests[0] > 0 ? firstEmpRests[0] - 1 : firstEmpRests[0] + 1;
const firstRowButtons = page.locator('table tbody tr').first().locator('td button');
await firstRowButtons.nth(targetDayIdx).click();
await page.waitForSelector('form select');
await page.selectOption('form select', 'rest');
await page.waitForTimeout(300);
await page.evaluate(() => window.scrollTo(0, 260));
await page.waitForTimeout(250);
const previewText = await page.locator('form').innerText();
if (!previewText.includes('NON-CONSECUTIVE-REST-DAYS')) {
  throw new Error(`Expected NON-CONSECUTIVE-REST-DAYS in live edit preview, got: ${previewText}`);
}
await snap(9, 'edicao_manual');

// Close edit form cleanly (keep valid-labor 0-violation Escala incompleta for Module 10 clean export menu)
await page.click('button[aria-label="Cancelar edição"]');
await page.evaluate(() => window.scrollTo(0, 0));
await page.waitForTimeout(250);

// Module 10: Exportação final (open EXPORTAR ESCALA menu showing PDF + Excel cleanly)
await page.click('button:has-text("EXPORTAR ESCALA")');
await page.waitForSelector('button:has-text("Baixar em Excel")');
await page.waitForTimeout(250);
await snap(10, 'exportacao');

if (errors.length > 0) {
  console.warn('Warnings/Errors during capture:', errors);
}

// 4. Compose 1920x1080 annotated module PNGs, video frames, and poster
console.log('--- Composing high-resolution annotated PNGs & 1920x1080 video frames ---');
const compPage = await context.newPage();
await compPage.setViewportSize({ width: 1920, height: 1080 });

const MODULE_CALLOUTS = {
  1: ['Sidebar lateral com navegação direta', 'Origem explícita de cada dado na interface'],
  2: ['47 unidades oficiais (42 Zaffari/Bourbon + 5 Cestto)', 'Horários individuais seg–sáb, domingo e feriado'],
  3: ['Atalhos 7d, 14d, 28d e 35d + transições MTE 2.041/2026', 'Trava rígida: 2 folgas semanais não consecutivas'],
  4: ['Modelo .xlsx pronto ou importação de .xlsx / .csv', 'Edição inline antes de confirmar o quadro'],
  5: ['Cadastro manual, edição e duplicação em sessão', 'Restrições individuais e indisponibilidades por data'],
  6: ['Horários isolados da loja + feriados específicos', 'Setor sem demanda mostra "Não configurado"'],
  7: ['4 critérios matemáticos de priorização 5x2', 'Teste demonstrativo isolado dos dados reais'],
  8: ['0 violações · todas as folgas são não consecutivas', 'Status claro: Escala incompleta quando falta cobertura'],
  9: ['Clique na célula + prévia imediata ao editar', 'Alerta ao vivo para folga consecutiva ou 11h'],
  10: ['Exportação unificada em PDF semanal e Excel (5 abas)', 'Escala inválida bloqueia envio operacional'],
};

function escapeHtml(s) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

for (let i = 0; i < 10; i++) {
  const num = i + 1;
  const mod = HELP_MODULES[i];
  const timing = chapterTiming[i];
  const rawBuf = fs.readFileSync(rawScreenshots[num]);
  const b64 = `data:image/png;base64,${rawBuf.toString('base64')}`;
  const callouts = MODULE_CALLOUTS[num] || [];

  const slideHtml = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1920px; height: 1080px; overflow: hidden;
    font-family: 'Inter', 'Liberation Sans', system-ui, -apple-system, sans-serif;
    background: #0f172a;
    color: #f8fafc;
    display: flex; flex-direction: column;
  }
  .topbar {
    height: 82px;
    padding: 0 36px;
    background: linear-gradient(90deg, #0b1b3a 0%, #1e3a8a 100%);
    border-bottom: 2px solid #3b82f6;
    display: flex; align-items: center; justify-content: space-between;
    flex-shrink: 0;
  }
  .brand { display: flex; align-items: center; gap: 16px; }
  .badge {
    background: #ffffff; color: #0f172a;
    font-weight: 800; font-size: 20px;
    padding: 6px 14px; border-radius: 8px;
    letter-spacing: -0.01em;
  }
  .title-wrap h1 { font-size: 25px; font-weight: 700; color: #ffffff; line-height: 1.2; }
  .title-wrap p { font-size: 16px; color: #cbd5e1; margin-top: 2px; }
  .time-pill {
    font-family: monospace; font-size: 20px; font-weight: 700;
    background: rgba(15, 23, 42, 0.72);
    border: 1px solid rgba(148, 163, 184, 0.45);
    padding: 8px 18px; border-radius: 8px; color: #e2e8f0;
  }
  .stage {
    flex: 1;
    padding: 18px 28px 14px 28px;
    display: flex; align-items: center; justify-content: center;
    background: #0f172a;
    min-height: 0;
  }
  .screen-frame {
    width: 100%; height: 100%;
    border-radius: 14px;
    border: 2px solid #334155;
    box-shadow: 0 22px 48px rgba(0, 0, 0, 0.55);
    overflow: hidden;
    background: #f8fafc;
    display: flex; align-items: center; justify-content: center;
  }
  .screen-frame img {
    width: 100%; height: 100%;
    object-fit: contain;
    object-position: top center;
  }
  .footer {
    height: 112px;
    padding: 14px 36px;
    background: #111827;
    border-top: 1px solid #334155;
    display: flex; align-items: center; justify-content: space-between; gap: 28px;
    flex-shrink: 0;
  }
  .narration {
    flex: 1;
    font-size: 21px; line-height: 1.38; color: #f1f5f9; font-weight: 500;
  }
  .callouts {
    display: flex; flex-direction: column; gap: 8px; width: 490px; flex-shrink: 0;
  }
  .callout-item {
    display: flex; align-items: center; gap: 10px;
    background: #1e293b; border: 1px solid #334155; border-left: 4px solid #3b82f6;
    padding: 7px 14px; border-radius: 6px;
    font-size: 16px; font-weight: 600; color: #e2e8f0;
  }
</style>
</head>
<body>
  <header class="topbar">
    <div class="brand">
      <span class="badge">Módulo ${num}/10</span>
      <div class="title-wrap">
        <h1>${escapeHtml(mod.title.replace(/^Módulo \d+\s+—\s+/, ''))}</h1>
        <p>${escapeHtml(mod.objective)}</p>
      </div>
    </div>
    <div class="time-pill">Capítulo ${num} · ${timing.timestamp}</div>
  </header>
  <main class="stage">
    <div class="screen-frame">
      <img src="${b64}" alt="" />
    </div>
  </main>
  <footer class="footer">
    <div class="narration">${escapeHtml(timing.narrationText)}</div>
    <div class="callouts">
      ${callouts.map((c, idx) => `<div class="callout-item"><span>${idx + 1}.</span><span>${escapeHtml(c)}</span></div>`).join('')}
    </div>
  </footer>
</body>
</html>`;

  await compPage.setContent(slideHtml, { waitUntil: 'load' });
  await compPage.waitForTimeout(80);
  const slugName = path.basename(mod.screenshotSrc);
  const modOutPath = path.join(MODULES_DIR, slugName);
  await compPage.screenshot({ path: modOutPath, fullPage: false });

  // Also save video frame PNG (identical high-readability 1920x1080 layout)
  const vframePath = `/tmp/vframe_${String(num).padStart(2, '0')}.png`;
  fs.copyFileSync(modOutPath, vframePath);
  console.log(`Rendered annotated slide ${num}: ${modOutPath}`);
}

// Render dedicated video poster frame from Module 8 (Verified 8-employee non-consecutive 5x2 grid)
const mod8Buf = fs.readFileSync(rawScreenshots[8]);
const mod8B64 = `data:image/png;base64,${mod8Buf.toString('base64')}`;
const posterHtml = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1920px; height: 1080px; overflow: hidden;
    font-family: 'Inter', 'Liberation Sans', system-ui, sans-serif;
    background: #0f172a; color: #ffffff;
    position: relative;
  }
  .bg-img {
    position: absolute; inset: 0; width: 100%; height: 100%;
    object-fit: cover; object-position: top center;
    opacity: 0.34;
  }
  .scrim {
    position: absolute; inset: 0;
    background: linear-gradient(135deg, rgba(11,27,58,0.94) 0%, rgba(15,23,42,0.84) 55%, rgba(30,58,138,0.78) 100%);
  }
  .content {
    position: relative; z-index: 2;
    height: 100%; padding: 90px 110px;
    display: flex; flex-direction: column; justify-content: space-between;
  }
  .pill {
    display: inline-flex; align-items: center; gap: 12px;
    background: rgba(59,130,246,0.22); border: 1px solid #60a5fa;
    padding: 10px 22px; border-radius: 999px;
    font-size: 22px; font-weight: 700; color: #dbeafe; width: fit-content;
  }
  h1 {
    font-size: 68px; font-weight: 800; line-height: 1.1; max-width: 1250px;
    letter-spacing: -0.02em; margin-top: 28px;
  }
  .sub {
    font-size: 30px; line-height: 1.4; color: #cbd5e1; max-width: 1180px; margin-top: 24px;
  }
  .stats {
    display: grid; grid-template-columns: repeat(4, 1fr); gap: 22px; margin-top: 40px;
  }
  .card {
    background: rgba(15,23,42,0.78); border: 1px solid rgba(148,163,184,0.35);
    border-radius: 14px; padding: 22px 24px;
  }
  .card .num { font-size: 34px; font-weight: 800; color: #60a5fa; }
  .card .lbl { font-size: 20px; color: #e2e8f0; margin-top: 6px; }
</style>
</head>
<body>
  <img class="bg-img" src="${mod8B64}" alt="" />
  <div class="scrim"></div>
  <div class="content">
    <div>
      <div class="pill">Zaffari 5x2 · Treinamento Operacional Narrado em Português</div>
      <h1>Guia Completo: Conversão 6x1 para 5x2 com Folgas Não Consecutivas</h1>
      <p class="sub">
        Passo a passo completo da importação de planilhas, regras da Portaria MTE nº 2.041/2026, auditoria de cobertura, edição manual ao vivo e exportação segura.
      </p>
    </div>
    <div class="stats">
      <div class="card"><div class="num">47 lojas</div><div class="lbl">Zaffari, Bourbon e Cestto</div></div>
      <div class="card"><div class="num">10 módulos</div><div class="lbl">Narração em áudio PT-BR</div></div>
      <div class="card"><div class="num">2 folgas</div><div class="lbl">Obrigatórias não consecutivas</div></div>
      <div class="card"><div class="num">Excel + PDF</div><div class="lbl">Exportação auditada</div></div>
    </div>
  </div>
</body>
</html>`;
await compPage.setContent(posterHtml, { waitUntil: 'load' });
await compPage.waitForTimeout(80);
await compPage.screenshot({ path: POSTER_PATH, fullPage: false });
console.log(`Rendered video poster: ${POSTER_PATH}`);

await browser.close();

// 5. Encode individual chapter MP4 clips with ffmpeg & concatenate into final MP4
console.log('--- Encoding spoken-audio MP4 tutorial video via ffmpeg ---');
const concatEntries = [];
for (let i = 0; i < chapterTiming.length; i++) {
  const num = i + 1;
  const ch = chapterTiming[i];
  const vframePath = `/tmp/vframe_${String(num).padStart(2, '0')}.png`;
  const segPath = `/tmp/seg_${String(num).padStart(2, '0')}.mp4`;
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-loop',
      '1',
      '-framerate',
      '30',
      '-t',
      String(ch.durationSec),
      '-i',
      vframePath,
      '-i',
      ch.mp3Path,
      '-af',
      `apad=whole_dur=${ch.durationSec}`,
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-tune',
      'stillimage',
      '-pix_fmt',
      'yuv420p',
      '-r',
      '30',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '44100',
      '-ac',
      '2',
      '-t',
      String(ch.durationSec),
      segPath,
    ],
    { stdio: 'pipe' }
  );
  concatEntries.push(`file '${segPath}'`);
}

fs.writeFileSync('/tmp/concat_list.txt', concatEntries.join('\n'));
execFileSync(
  'ffmpeg',
  ['-y', '-f', 'concat', '-safe', '0', '-i', '/tmp/concat_list.txt', '-c', 'copy', '-movflags', '+faststart', VIDEO_PATH],
  { stdio: 'pipe' }
);

// 6. Write exact synchronized WebVTT file
const vttLines = ['WEBVTT', ''];
for (const ch of chapterTiming) {
  vttLines.push(`${fmtVTT(ch.startSeconds)} --> ${fmtVTT(ch.endSeconds)}`);
  vttLines.push(`${ch.title} — ${ch.narrationText}`);
  vttLines.push('');
}
fs.writeFileSync(VTT_PATH, vttLines.join('\n'), 'utf8');

console.log(`Done! Total video duration = ${cursorSec}s (${fmtMMSS(cursorSec)}).`);
