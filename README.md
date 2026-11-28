# Zaffari 5x2 — Gerador Inteligente de Escalas

Ferramenta operacional especializada para **conversão e otimização de escalas 6x1 para o regime 5x2** nas unidades do **Grupo Zaffari** (42 lojas Zaffari/Bourbon) e **Cestto** (5 unidades atacadistas), mantendo separação estrita entre **horário comercial da loja** e **jornada individual dos colaboradores**.

## Fluxo Principal (Modo Provisório Local em Navegador)

A interface abre diretamente na tela principal, sem login, senha ou dependências externas obrigatórias:

1. **Gerar escala (`src/pages/GeneratePage.tsx`)**:
   - Seletor com todas as **47 unidades reais** do Grupo Zaffari e Cestto (`src/engine/zaffariUnits.ts`).
   - Botão **Baixar planilha padrão** (`Zaffari_5x2_Modelo_Importacao.xlsx` com abas `Funcionarios`, `Funcionamento`, `Demanda` e `Instrucoes`).
   - Upload de `.xlsx` ou `.csv` via ExcelJS + parser CSV com detecção automática e mapeamento manual de colunas.
   - Botão **GERAR NOVA ESCALA**, executando o motor matemático 5x2 em TypeScript diretamente no navegador (`src/engine/optimizerEngine.ts`).
2. **Configurações (`src/pages/ConfigPage.tsx`)**:
   - Horário comercial por dia da semana e feriados (incluindo fechamentos após `00:00`), regras trabalhistas (CLT e transição Decreto nº 13.173/2026 / Portaria MTE nº 2.041/2026: `44h -> 42h -> 40h`) e demanda mínima/ideal por setor.
3. **Resultados (`src/pages/ResultsPage.tsx`)**:
   - Grade Funcionário × Dia com edição manual inline e revalidação trabalhista instantânea, comparativo **Original (6x1) vs Nova (5x2)**, cobertura operacional com desconto de intervalo intrajornada e botão único **EXPORTAR ESCALA** (`Baixar em PDF` / `Baixar em Excel`).
4. **Histórico (`src/pages/HistoryPage.tsx`)**:
   - Registro temporário em memória da sessão atual do navegador para reabrir escalas geradas.

## Infraestrutura Preservada (Desativada no Fluxo Ativo)

Para futura reativação de persistência e backend corporativo sem retrabalho, permanecem preservados no repositório:

- **Supabase (`supabase/migrations/`)**: `0001_initial_schema.sql` e `0002_rls_policies.sql`, além do cliente `@supabase/supabase-js` e `server/supabase.ts`.
- **Backend (`server.ts`, `server/`)**: API Express, autenticação/RBAC e camada SQLite (`server/db.ts`).
- **Microsserviço OR-Tools (`optimizer/solver.py`)**: Solver Python FastAPI + CP-SAT para execução server-side quando habilitado.

## Execução e Testes

```bash
npm install
npm run dev
```

Para executar os testes automatizados (`vitest`):

```bash
npm test
```
