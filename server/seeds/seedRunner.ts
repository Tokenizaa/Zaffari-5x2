import crypto from 'node:crypto';
import { getDb } from '../db.ts';
import {
  ZAFFARI_OFFICIAL_UNITS,
  ZAFFARI_SOURCE_NAME,
  ZAFFARI_SOURCE_URL,
  ZAFFARI_CONSULTED_AT,
} from './zaffariData.ts';
import type { DayType } from '../../src/types/smartshift.ts';

export const ZAFFARI_ORG_ID = 'org-grupo-zaffari-001';
export const DEMO_ORG_ID = 'org-demo-smartshift-001';

const MON_SAT_DAYS: DayType[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

export function seedLaborRulesForOrg(organizationId: string): void {
  const db = getDb();
  const existing = db
    .prepare('SELECT COUNT(*) as cnt FROM labor_rule_versions WHERE organization_id = ?')
    .get(organizationId) as { cnt: number };

  if (existing.cnt > 0) return;

  const insertRule = db.prepare(`
    INSERT INTO labor_rule_versions (
      id, organization_id, rule_code, title, normative_source, article_ref,
      effective_from, effective_to, applicability, max_daily_minutes, max_weekly_minutes,
      min_inter_shift_rest_minutes, weekly_rest_days_required, sunday_rule,
      requires_compensation_over_8h, validation_status, validated_by, validated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertRule.run(
    crypto.randomUUID(),
    organizationId,
    'CLT-TRANS-2026-BASE',
    'Regime Vigente Anterior à Transição (até 15/12/2026)',
    'CLT / Constituição Federal',
    'Art. 7º XIII CF/88 e Art. 58 CLT',
    '2020-01-01',
    '2026-12-15',
    'Geral - Comércio Varejista',
    480,
    2640, // 44h
    660,
    1,
    '1_in_3',
    1,
    'homologated',
    'Jurídico Trabalhista Padrão',
    '2026-01-10T10:00:00Z'
  );

  insertRule.run(
    crypto.randomUUID(),
    organizationId,
    'DEC-13173-FASE1-42H',
    'Transição Fase 1: Limite 8h diárias e 42h semanais (5x2)',
    'Decreto nº 13.173/2026 e Portaria MTE nº 2.041/2026',
    'Art. 2º, §1º e retificações Portaria MTE 2.041/2026',
    '2026-12-16',
    '2027-12-15',
    'Comércio - Supermercados, Hipermercados e Atacadistas',
    480,
    2520, // 42h
    660,
    2,
    '1_in_3',
    1,
    'pending_legal_validation',
    null,
    null
  );

  insertRule.run(
    crypto.randomUUID(),
    organizationId,
    'DEC-13173-FASE2-40H',
    'Transição Fase 2: Limite 8h diárias e 40h semanais (5x2)',
    'Decreto nº 13.173/2026 e Portaria MTE nº 2.041/2026',
    'Art. 2º, §2º',
    '2027-12-16',
    null,
    'Comércio - Supermercados, Hipermercados e Atacadistas',
    480,
    2400, // 40h
    660,
    2,
    '1_in_3',
    1,
    'pending_legal_validation',
    null,
    null
  );

  const insertAgreement = db.prepare(`
    INSERT INTO collective_agreements (
      id, organization_id, title, union_name, city, state,
      allows_daily_compensation, max_daily_minutes, sunday_rule,
      effective_from, effective_to, validation_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertAgreement.run(
    crypto.randomUUID(),
    organizationId,
    'CCT Comércio Varejista de Gêneros Alimentícios - Porto Alegre (Base Referência)',
    'Sindec-POA / Sindigêneros-RS',
    'Porto Alegre',
    'RS',
    1,
    504, // 8h24 somente com instrumento coletivo validado
    '1_in_3',
    '2026-01-01',
    '2027-12-31',
    'pending_legal_validation'
  );
}

export function seedZaffariOfficialUnits(): { inserted: number; skippedUserModified: number; total: number } {
  const db = getDb();

  // Ensure Grupo Zaffari organization exists idempotently
  db.prepare(`
    INSERT OR IGNORE INTO organizations (id, name, cnpj, slug, is_demo, timezone, currency)
    VALUES (?, ?, ?, ?, 0, 'America/Sao_Paulo', 'BRL')
  `).run(ZAFFARI_ORG_ID, 'Grupo Zaffari (Base Oficial)', '93.015.006/0001-13', 'grupo-zaffari');

  seedLaborRulesForOrg(ZAFFARI_ORG_ID);

  let inserted = 0;
  let skippedUserModified = 0;

  const findUnit = db.prepare(
    'SELECT id, user_modified FROM units WHERE organization_id = ? AND internal_code = ?'
  );

  const insertUnit = db.prepare(`
    INSERT INTO units (
      id, organization_id, internal_code, name, commercial_format, brand_group,
      address, city, state, region_group, is_demo, source_name, source_url,
      consulted_at, verification_status, user_modified, active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 'public_initial_pending_operational_confirmation', 0, 1)
  `);

  const upsertHour = db.prepare(`
    INSERT INTO unit_operating_hours (
      id, unit_id, day_type, is_closed, open_time, close_time, closes_next_day, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(unit_id, day_type) DO UPDATE SET
      is_closed = excluded.is_closed,
      open_time = excluded.open_time,
      close_time = excluded.close_time,
      closes_next_day = excluded.closes_next_day,
      notes = excluded.notes,
      updated_at = datetime('now')
  `);

  const insertSector = db.prepare(`
    INSERT OR IGNORE INTO sectors (id, unit_id, code, name, open_time, close_time)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  for (const item of ZAFFARI_OFFICIAL_UNITS) {
    const existing = findUnit.get(ZAFFARI_ORG_ID, item.internalCode) as
      | { id: string; user_modified: number }
      | undefined;

    if (existing && existing.user_modified === 1) {
      skippedUserModified++;
      continue;
    }

    const unitId = existing?.id || `unit-${item.internalCode.toLowerCase()}`;

    if (!existing) {
      insertUnit.run(
        unitId,
        ZAFFARI_ORG_ID,
        item.internalCode,
        item.name,
        item.commercialFormat,
        item.brandGroup,
        item.address,
        item.city,
        item.state,
        item.regionGroup,
        ZAFFARI_SOURCE_NAME,
        ZAFFARI_SOURCE_URL,
        ZAFFARI_CONSULTED_AT
      );
      inserted++;
    }

    // Populate Monday..Saturday hours
    for (const dayType of MON_SAT_DAYS) {
      upsertHour.run(
        `${unitId}-${dayType}`,
        unitId,
        dayType,
        0,
        item.monSatOpen,
        item.monSatClose,
        item.monSatClosesNextDay ? 1 : 0,
        'Horário comercial público (Seg-Sáb)'
      );
    }

    // Sunday
    upsertHour.run(
      `${unitId}-sunday`,
      unitId,
      'sunday',
      0,
      item.sunOpen,
      item.sunClose,
      0,
      'Horário comercial público (Domingo)'
    );

    // Holiday: only populate if source explicitly groups Domingo/Feriado; for Cestto preserve null without inventing
    if (item.holidaySameAsSunday) {
      upsertHour.run(
        `${unitId}-holiday`,
        unitId,
        'holiday',
        0,
        item.sunOpen,
        item.sunClose,
        0,
        'Publicado em conjunto com domingos na fonte oficial'
      );
    } else {
      upsertHour.run(
        `${unitId}-holiday`,
        unitId,
        'holiday',
        0,
        null,
        null,
        0,
        'Horário de feriado não informado separadamente na fonte pública (pendente de confirmação)'
      );
    }

    // Seed core supermarket sectors for operational readiness (no fictional employees!)
    const defaultSectors = [
      { code: 'CX', name: 'Frente de Caixa' },
      { code: 'ACG', name: 'Açougue' },
      { code: 'PAD', name: 'Padaria' },
      { code: 'HRT', name: 'Hortifrúti' },
      { code: 'REP', name: 'Reposição' },
    ];
    for (const sec of defaultSectors) {
      insertSector.run(
        `${unitId}-sec-${sec.code.toLowerCase()}`,
        unitId,
        sec.code,
        sec.name,
        item.monSatOpen,
        item.monSatClose
      );
    }
  }

  return { inserted, skippedUserModified, total: ZAFFARI_OFFICIAL_UNITS.length };
}

export function seedDemoOrganization(): void {
  const db = getDb();
  const existingOrg = db.prepare('SELECT id FROM organizations WHERE id = ?').get(DEMO_ORG_ID);
  if (existingOrg) return;

  db.prepare(`
    INSERT INTO organizations (id, name, cnpj, slug, is_demo, timezone, currency)
    VALUES (?, ?, ?, ?, 1, 'America/Sao_Paulo', 'BRL')
  `).run(DEMO_ORG_ID, 'DEMO — Rede Supermercado Modelo (Simulação)', '00.000.000/0001-00', 'demo-supermercados');

  seedLaborRulesForOrg(DEMO_ORG_ID);

  const demoUnits = [
    {
      id: 'demo-unit-a',
      code: 'DEMO-01',
      name: 'DEMO Loja Centro (07h–22h)',
      format: 'Supermercado',
      city: 'Porto Alegre',
      state: 'RS',
      monSatOpen: '07:00',
      monSatClose: '22:00',
      sunOpen: '08:00',
      sunClose: '20:00',
    },
    {
      id: 'demo-unit-b',
      code: 'DEMO-02',
      name: 'DEMO Hiper Zona Norte (08h–23h)',
      format: 'Hipermercado',
      city: 'Canoas',
      state: 'RS',
      monSatOpen: '08:00',
      monSatClose: '23:00',
      sunOpen: '09:00',
      sunClose: '21:00',
    },
    {
      id: 'demo-unit-c',
      code: 'DEMO-03',
      name: 'DEMO Loja Bairro Sul (09h–21h)',
      format: 'Supermercado',
      city: 'Caxias do Sul',
      state: 'RS',
      monSatOpen: '09:00',
      monSatClose: '21:00',
      sunOpen: '09:00',
      sunClose: '20:00',
    },
  ];

  const demoSectors = [
    { code: 'CX', name: 'Frente de Caixa' },
    { code: 'ACG', name: 'Açougue' },
    { code: 'PAD', name: 'Padaria' },
    { code: 'HRT', name: 'Hortifrúti' },
    { code: 'REP', name: 'Reposição' },
  ];

  const shifts = [
    { start: '07:00', end: '15:20', brk: 60 },
    { start: '09:00', end: '17:20', brk: 60 },
    { start: '13:40', end: '22:00', brk: 60 },
  ];

  const sampleNames = [
    'Ana Paula Ferreira',
    'Bruno Henrique Silva',
    'Camila Costa Ribeiro',
    'Daniel Oliveira Santos',
    'Eduarda Almeida Lima',
    'Felipe Souza Martins',
    'Gabriela Rocha Dias',
    'Henrique Barbosa Nunes',
    'Isabela Mendes Cardoso',
    'João Pedro Teixeira',
    'Karina Gomes Carvalho',
    'Lucas Pereira Azevedo',
    'Mariana Duarte Castro',
    'Natália Vieira Moreira',
    'Otávio Campos Correia',
  ];

  let empCounter = 1;

  for (const u of demoUnits) {
    db.prepare(`
      INSERT INTO units (
        id, organization_id, internal_code, name, commercial_format, brand_group,
        address, city, state, region_group, is_demo, source_name, verification_status
      ) VALUES (?, ?, ?, ?, ?, 'Rede Demo', 'Endereço Demonstrativo', ?, ?, 'Ambiente DEMO', 1, 'Dados Demonstrativos DEMO', 'verified_operational')
    `).run(u.id, DEMO_ORG_ID, u.code, u.name, u.format, u.city, u.state);

    for (const d of MON_SAT_DAYS) {
      db.prepare(`
        INSERT INTO unit_operating_hours (id, unit_id, day_type, is_closed, open_time, close_time, closes_next_day)
        VALUES (?, ?, ?, 0, ?, ?, 0)
      `).run(`${u.id}-${d}`, u.id, d, u.monSatOpen, u.monSatClose);
    }
    db.prepare(`
      INSERT INTO unit_operating_hours (id, unit_id, day_type, is_closed, open_time, close_time, closes_next_day)
      VALUES (?, ?, 'sunday', 0, ?, ?, 0)
    `).run(`${u.id}-sunday`, u.id, u.sunOpen, u.sunClose);
    db.prepare(`
      INSERT INTO unit_operating_hours (id, unit_id, day_type, is_closed, open_time, close_time, closes_next_day)
      VALUES (?, ?, 'holiday', 0, ?, ?, 0)
    `).run(`${u.id}-holiday`, u.id, u.sunOpen, u.sunClose);

    for (let sIdx = 0; sIdx < demoSectors.length; sIdx++) {
      const s = demoSectors[sIdx];
      const sectorId = `${u.id}-sec-${s.code.toLowerCase()}`;
      db.prepare(`
        INSERT INTO sectors (id, unit_id, code, name, open_time, close_time)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(sectorId, u.id, s.code, s.name, u.monSatOpen, u.monSatClose);

      // Hourly staffing requirements (distinct weekday vs sunday)
      const slots = [
        { start: '07:00', end: '09:00', minW: s.code === 'CX' ? 2 : 1, idealW: 3, minS: 1, idealS: 2 },
        { start: '09:00', end: '12:00', minW: s.code === 'CX' ? 3 : 2, idealW: 4, minS: 2, idealS: 3 },
        { start: '12:00', end: '14:00', minW: s.code === 'CX' ? 2 : 1, idealW: 3, minS: 2, idealS: 3 },
        { start: '14:00', end: '17:00', minW: s.code === 'CX' ? 3 : 2, idealW: 4, minS: 2, idealS: 3 },
        { start: '17:00', end: '20:00', minW: s.code === 'CX' ? 4 : 2, idealW: 5, minS: 2, idealS: 3 },
        { start: '20:00', end: '22:00', minW: s.code === 'CX' ? 2 : 1, idealW: 3, minS: 1, idealS: 2 },
      ];
      for (const sl of slots) {
        db.prepare(`
          INSERT INTO sector_staffing_requirements (id, sector_id, day_type, slot_start, slot_end, min_staff, ideal_staff)
          VALUES (?, ?, 'weekday', ?, ?, ?, ?)
        `).run(crypto.randomUUID(), sectorId, sl.start, sl.end, sl.minW, sl.idealW);

        db.prepare(`
          INSERT INTO sector_staffing_requirements (id, sector_id, day_type, slot_start, slot_end, min_staff, ideal_staff)
          VALUES (?, ?, 'sunday', ?, ?, ?, ?)
        `).run(crypto.randomUUID(), sectorId, sl.start, sl.end, sl.minS, sl.idealS);
      }

      // 4 employees per sector in DEMO Unit A, 3 in B and C = 50 demo employees
      const countPerSector = u.id === 'demo-unit-a' ? 4 : 3;
      for (let i = 0; i < countPerSector; i++) {
        const sh = shifts[(i + sIdx) % shifts.length];
        const name = sampleNames[(empCounter - 1) % sampleNames.length];
        const reg = `DEMO-${String(empCounter).padStart(4, '0')}`;
        db.prepare(`
          INSERT INTO employees (
            id, organization_id, unit_id, sector_id, registration_code, full_name,
            role_title, job_function, contract_type, weekly_hours_limit, daily_hours_limit,
            has_compensation_agreement, habitual_start, habitual_end, break_minutes,
            current_regime, current_rest_days, preferred_rest_days, is_demo
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'CLT Padrão', 42.0, 8.0, 0, ?, ?, ?, '6x1', '["Dom"]', ?, 1)
        `).run(
          `demo-emp-${empCounter}`,
          DEMO_ORG_ID,
          u.id,
          sectorId,
          reg,
          `${name} (${u.code})`,
          s.code === 'CX' ? 'Operador(a) de Caixa' : `Atendente de ${s.name}`,
          s.name,
          sh.start,
          sh.end,
          sh.brk,
          JSON.stringify([(empCounter + i) % 7])
        );
        empCounter++;
      }
    }
  }
}

export function clearDemoOrganizationData(): { removed: boolean } {
  const db = getDb();
  const res = db.prepare('DELETE FROM organizations WHERE is_demo = 1').run();
  return { removed: Number(res.changes) > 0 };
}

export function runInitialSeeds(): void {
  seedZaffariOfficialUnits();
  seedDemoOrganization();
}
