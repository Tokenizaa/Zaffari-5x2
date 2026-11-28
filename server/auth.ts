import crypto from 'node:crypto';
import { Request, Response, NextFunction } from 'express';
import { getDb } from './db.ts';
import type { AuthUser, UserRole } from '../src/types/smartshift.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  return process.env.SESSION_SECRET?.trim() || EPHEMERAL_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function signToken(user: AuthUser): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      role: user.role,
      org: user.organizationId,
      exp: Date.now() + 1000 * 60 * 60 * 12,
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyToken(token: string): { sub: string; email: string; role: UserRole; org: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export interface AuthRequest extends Request {
  user?: AuthUser;
}

export function hasAdminConfigured(): boolean {
  if (process.env.ADMIN_PASSCODE?.trim()) return true;
  const db = getDb();
  const row = db.prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'admin_geral' AND active = 1").get() as {
    cnt: number;
  };
  return row.cnt > 0;
}

export function getUserById(userId: string): AuthUser | null {
  const db = getDb();
  const row = db
    .prepare(
      'SELECT id, email, full_name, role, organization_id, allowed_unit_ids, allowed_sector_ids, active FROM users WHERE id = ?'
    )
    .get(userId) as
    | {
        id: string;
        email: string;
        full_name: string;
        role: UserRole;
        organization_id: string;
        allowed_unit_ids: string;
        allowed_sector_ids: string;
        active: number;
      }
    | undefined;

  if (!row || !row.active) return null;
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    organizationId: row.organization_id,
    allowedUnitIds: JSON.parse(row.allowed_unit_ids || '[]'),
    allowedSectorIds: JSON.parse(row.allowed_sector_ids || '[]'),
  };
}

export function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Autenticação necessária.' });
  }
  const token = authHeader.slice(7).trim();
  const decoded = verifyToken(token);
  if (!decoded) {
    return res.status(401).json({ error: 'Sessão expirada ou inválida.' });
  }
  const user = getUserById(decoded.sub);
  if (!user) {
    return res.status(401).json({ error: 'Usuário não encontrado ou inativo.' });
  }
  req.user = user;
  next();
}

export function requireRoles(allowedRoles: UserRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Autenticação necessária.' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Permissão insuficiente para esta operação.' });
    }
    next();
  };
}

export function canUserAccessUnit(user: AuthUser, unitId: string): boolean {
  if (['admin_geral', 'gestor_rh', 'gerente_regional'].includes(user.role)) {
    return true;
  }
  if (user.allowedUnitIds.length === 0) return true; // when empty on viewer/scoped demo
  return user.allowedUnitIds.includes(unitId);
}

export function recordAuditLog(params: {
  organizationId: string | null;
  actorEmail: string;
  actorRole: string;
  entityType: string;
  entityId: string;
  action: string;
  previousValue?: unknown;
  newValue?: unknown;
}): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO audit_logs (id, organization_id, actor_email, actor_role, entity_type, entity_id, action, previous_value, new_value)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    params.organizationId,
    params.actorEmail,
    params.actorRole,
    params.entityType,
    params.entityId,
    params.action,
    params.previousValue !== undefined ? JSON.stringify(params.previousValue) : null,
    params.newValue !== undefined ? JSON.stringify(params.newValue) : null
  );
}
