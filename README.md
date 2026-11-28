# SmartShift — Plataforma Inteligente de Gestão e Otimização de Escalas 5x2

Plataforma SaaS multiunidade para redes de supermercados, hipermercados e atacadistas, com separação estrita entre **horário comercial da loja** e **jornada de trabalho individual dos colaboradores**.

## Arquitetura do Projeto

- **Frontend (`src/`)**: React 19, TypeScript, Tailwind CSS v4, Lucide Icons, SheetJS (`xlsx`), ExcelJS, jsPDF.
- **Backend (`server.ts`, `server/`)**: Express + API REST tipada com autenticação (`scrypt` + token HMAC em memória), RBAC por organização/unidade, trilha de auditoria e persistência SQLite (`data/smartshift.db`).
- **Supabase (`supabase/migrations/`)**:
  - `0001_initial_schema.sql`: 28 tabelas relacionais completas para PostgreSQL.
  - `0002_rls_policies.sql`: Políticas de Row Level Security (RLS) por organização e unidade.
- **Motor de Otimização (`optimizer/solver.py` e `server/optimizer/engine.ts`)**:
  - Microsserviço independente Python + FastAPI + Google OR-Tools CP-SAT em `optimizer/solver.py`.
  - Motor matemático integrado equivalente em TypeScript quando `OPTIMIZER_SERVICE_URL` não estiver configurado.
- **Base Oficial Grupo Zaffari (`server/seeds/zaffariData.ts`)**:
  - Seed idempotente das **47 unidades reais** (42 supermercados/hipermercados Zaffari e Bourbon + 5 atacadistas Cestto), preservando horários editados manualmente (`user_modified`).

## Instalação e Execução Local

```bash
npm install
npm run dev
```

Para executar os testes automatizados:

```bash
npm test
```

## Configuração de Serviços Externos

Copie `.env.example` e configure as variáveis no painel de segredos:

- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`: habilitam a conexão remota com o Supabase. Enquanto não configuradas, a aplicação opera sobre SQLite local persistente e informa explicitamente na aba **Configurações** que o Supabase remoto não está conectado.
- `OPTIMIZER_SERVICE_URL`: URL do microsserviço Python OR-Tools (`cd optimizer && pip install -r requirements.txt && uvicorn solver:app --port 8001`).
- `ADMIN_PASSCODE`: opcional para definir previamente a senha administrativa; se vazio, o primeiro acesso exibe o formulário de criação do Administrador Geral.
