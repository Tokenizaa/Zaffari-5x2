import { createClient, SupabaseClient } from '@supabase/supabase-js';

let cachedAdminClient: SupabaseClient | null = null;

export interface SupabaseStatus {
  configured: boolean;
  urlPresent: boolean;
  anonKeyPresent: boolean;
  serviceRolePresent: boolean;
  connected: boolean;
  message: string;
}

export function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    return null;
  }
  if (!cachedAdminClient) {
    cachedAdminClient = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return cachedAdminClient;
}

export async function getSupabaseStatus(): Promise<SupabaseStatus> {
  const urlPresent = Boolean(process.env.SUPABASE_URL?.trim());
  const anonKeyPresent = Boolean(process.env.SUPABASE_ANON_KEY?.trim());
  const serviceRolePresent = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
  const configured = urlPresent && serviceRolePresent;

  if (!configured) {
    return {
      configured: false,
      urlPresent,
      anonKeyPresent,
      serviceRolePresent,
      connected: false,
      message:
        'Credenciais Supabase (SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY) não configuradas no ambiente. Operando com persistência local SQLite + migrations SQL prontas para aplicação remota.',
    };
  }

  try {
    const client = getSupabaseAdmin();
    if (!client) {
      return {
        configured: false,
        urlPresent,
        anonKeyPresent,
        serviceRolePresent,
        connected: false,
        message: 'Falha ao instanciar cliente Supabase.',
      };
    }
    const { error } = await client.from('organizations').select('id').limit(1);
    if (error) {
      return {
        configured: true,
        urlPresent,
        anonKeyPresent,
        serviceRolePresent,
        connected: false,
        message: `Supabase acessível, mas schema ainda não aplicado ou erro de consulta: ${error.message}`,
      };
    }
    return {
      configured: true,
      urlPresent,
      anonKeyPresent,
      serviceRolePresent,
      connected: true,
      message: 'Conectado ao Supabase PostgreSQL com migrations verificadas.',
    };
  } catch (err: unknown) {
    return {
      configured: true,
      urlPresent,
      anonKeyPresent,
      serviceRolePresent,
      connected: false,
      message: `Erro ao conectar no Supabase: ${err instanceof Error ? err.message : 'erro desconhecido'}`,
    };
  }
}
