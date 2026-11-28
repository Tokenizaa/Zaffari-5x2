# Zaffari 5x2 — Gerador Inteligente de Escalas (Homologação 4ª Rodada)

Ferramenta operacional especializada para **conversão e otimização de escalas 6x1 para o regime 5x2** nas unidades do **Grupo Zaffari** (42 lojas Zaffari/Bourbon) e **Cestto** (5 unidades atacadistas), mantendo separação estrita entre **horário comercial da unidade** e **jornada individual dos colaboradores**.

## Base Trabalhista Verificada

- **CLT Arts. 58, 59, 66, 67 e 71**: limite padrão de 8h/dia (excedentes apenas mediante acordo/convenção), mínimo de **11h consecutivas** entre jornadas, descanso semanal de **24h** e intervalo intrajornada mínimo de **1h** (>6h) ou **15min** (4h–6h).
- **Lei nº 10.101/2000 (Arts. 6º e 6º-A)**: trabalho aos domingos no comércio autorizado observada a legislação municipal, com coincidência do repouso semanal no domingo ao menos **1 vez a cada 3 semanas**; trabalho em feriados exige convenção coletiva (CCT) e legislação municipal (sinalizado automaticamente para validação jurídica quando programado).
- **Cenários parametrizados (42h / 40h)**: mantidos explicitamente como *pendentes de validação jurídica* até homologação formal pela empresa.

## Arquitetura Operacional (100% Local em Memória)

A aplicação abre diretamente na tela operacional, sem login, banco de dados ativo ou upload de dados pessoais para servidores externos:

- **Sidebar fixa recolhível (desktop) e menu lateral responsivo (mobile)** com **Modo Claro / Modo Escuro**:
  1. **Gerar escala (`src/pages/GeneratePage.tsx`)**:
     - Seletor com todas as **47 unidades reais** do Grupo Zaffari e Cestto (`src/engine/zaffariUnits.ts`).
     - Botão **TESTAR GERAÇÃO COM DADOS DE EXEMPLO** (`src/engine/demoScenario.ts`) para testar imediatamente um cenário completo de demonstração (4 setores, jornadas de 36h/40h, demanda de domingo e um setor intencionalmente subdimensionado para validar o diagnóstico de déficit), com isolamento completo e botão **Limpar dados demonstrativos**.
     - Importação de planilhas `.xlsx` e `.csv` (com rejeição explícita para `.xls` legado binário, arquivos vazios e `.xlsx` corrompidos), detecção automática + mapeamento manual de colunas, extração automática de folgas das colunas semanais, geração de matrícula `TMP-xxx` quando ausente e correção inline completa (nome, setor, entrada, saída, intervalo e folgas) antes da confirmação.
  2. **Funcionários (`src/pages/EmployeesPage.tsx`)**:
     - Cadastro manual completo (adicionar, editar, duplicar, excluir com confirmação), matrícula opcional, jornada habitual, dias trabalhados/folgas atuais, restrições individuais (`morning_only`, `afternoon_only`, `no_sundays`, `custom_max_end`), datas de indisponibilidade e notas operacionais.
  3. **Configurações (`src/pages/ConfigPage.tsx`)**:
     - Edição isolada por unidade (`realSectorsByUnit`) dos horários de funcionamento (Seg–Sáb, Domingo, Feriados, incluindo fechamentos após `00:00`) e datas especiais.
     - Criação/exclusão de setores e faixas de demanda mínima/ideal.
     - Regras trabalhistas parametrizáveis com rastreabilidade normativa explícita (`homologated` vs `pending_legal_validation`) e opção para tratar cobertura mínima como restrição rígida.
  4. **Resultados (`src/pages/ResultsPage.tsx`)**:
     - Classificação explícita de estado: `Solução válida`, `Solução válida com ressalvas`, `Solução inviável`, `Dados insuficientes` ou `Erro no processamento`.
     - Grade Funcionário × Dia com edição manual inline e pré-visualização imediata do impacto em violações e cobertura antes e após revalidação (`finalizeLocalSolution`).
     - Aba **Cobertura** com cálculo por sub-faixas de 30min considerando intervalo intrajornada e indicação `Atendido` / `Déficit`.
     - Aba **Comparativo & Explicabilidade** (6x1 vs 5x2, domingos, folgas, restrições verificadas e estimativa de reforço em setores deficitários).
     - Aba **Sessão** (histórico temporário em memória local) e botão único **EXPORTAR ESCALA** (`Baixar em PDF` com tabela de déficits e `Baixar em Excel` com 5 abas: `Escala`, `Funcionarios`, `Cobertura`, `Validacoes`, `Parametros`).

## Infraestrutura Preservada (Desativada no Fluxo Ativo)

Por padrão (`npm run dev`), `server.ts` inicializa apenas o Vite e o endpoint `/api/health` (`sqliteActive: false`, `supabaseActive: false`). Os arquivos de reativação futura permanecem intactos:

- **Supabase (`supabase/migrations/`)**: `0001_initial_schema.sql`, `0002_rls_policies.sql` e `server/supabase.ts`.
- **Backend (`server.ts`, `server/`)**: reativável apenas com `ENABLE_LEGACY_DB=true`.
- **Microsserviço OR-Tools (`optimizer/solver.py`)**: preservado para execução server-side futura quando um ambiente Python com `ortools` estiver disponível (no ambiente atual sem `ortools`, o motor determinístico com busca local 2-swap e escalonamento de intervalos em TypeScript executa integralmente no navegador).

## Limitações Conhecidas

- **Persistência em memória**: recarregar ou fechar o navegador descarta dados da sessão; utilize **EXPORTAR ESCALA** para salvar os resultados em Excel/PDF.
- **Formato `.xls` legado binário**: não suportado diretamente; salve a planilha como `.xlsx` ou `.csv`.
- **Regras em transição (42h / 40h)**: exibidas explicitamente como *pendentes de validação jurídica* até homologação formal pela equipe jurídica.

## Execução e Testes

```bash
npm install
npm run dev
```

Para executar a suíte de testes automatizados (`vitest`):

```bash
npm test
```
