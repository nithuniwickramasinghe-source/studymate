import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';
import { hashToken } from './auth.ts';

export interface AuthenticatedAdmin {
  id: string;
  name: string;
  email: string;
  role: string;
  createdAt: string;
}

export interface AdminAuthenticatedRequest extends Request {
  admin?: AuthenticatedAdmin;
  adminSessionId?: string;
}

export const AUTHORIZED_ADMIN_EMAIL = 'nithuniwickramasinghe@gmail.com';

export function isAuthorizedAdminEmail(email: string): boolean {
  return email.trim().toLowerCase() === AUTHORIZED_ADMIN_EMAIL;
}

export function pruneUnauthorizedAdmins(): void {
  db.prepare('DELETE FROM admin_users WHERE LOWER(email) != ?').run(AUTHORIZED_ADMIN_EMAIL);
}

export function getEnvAdminConfig(): { email: string; passcode: string } | null {
  const passcode = (process.env.ADMIN_PASSCODE || '').trim();
  if (!passcode) return null;
  const email = (process.env.ADMIN_EMAIL || AUTHORIZED_ADMIN_EMAIL).trim().toLowerCase();
  if (!isAuthorizedAdminEmail(email)) return null;
  return { email: AUTHORIZED_ADMIN_EMAIL, passcode };
}

export function hasRegisteredAdmins(): boolean {
  const row = db
    .prepare('SELECT COUNT(*) as c FROM admin_users WHERE is_active = 1 AND LOWER(email) = ?')
    .get(AUTHORIZED_ADMIN_EMAIL) as {
    c: number;
  };
  return (row?.c || 0) > 0;
}

export function hasAuthorizedUserAccount(): boolean {
  const row = db
    .prepare('SELECT COUNT(*) as c FROM users WHERE LOWER(email) = ?')
    .get(AUTHORIZED_ADMIN_EMAIL) as {
    c: number;
  };
  return (row?.c || 0) > 0;
}

export function isAdminBootstrapRequired(): boolean {
  pruneUnauthorizedAdmins();
  if (getEnvAdminConfig()) {
    return false;
  }
  if (hasRegisteredAdmins()) {
    return false;
  }
  if (hasAuthorizedUserAccount()) {
    return false;
  }
  return true;
}

export function createAdminSession(adminId: string): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 12 * 60 * 60 * 1000).toISOString();

  db.prepare(
    'INSERT INTO admin_sessions (id, admin_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, adminId, expiresAt, now.toISOString());

  return rawToken;
}

export function revokeAdminSession(rawToken: string): void {
  const tokenHash = hashToken(rawToken);
  db.prepare('DELETE FROM admin_sessions WHERE id = ?').run(tokenHash);
}

export function recordAdminAuditLog(params: {
  adminId: string;
  adminEmail: string;
  actionType:
    | 'ADMIN_CREATED'
    | 'ADMIN_LOGIN'
    | 'APPROVE_PAYMENT'
    | 'REJECT_PAYMENT'
    | 'ACTIVATE_SUBSCRIPTION'
    | 'DEACTIVATE_SUBSCRIPTION'
    | 'EXTEND_SUBSCRIPTION'
    | 'SIMULATE_EXPIRY'
    | 'UPDATE_STUDENT_PROFILE'
    | 'SUSPEND_STUDENT'
    | 'REACTIVATE_STUDENT'
    | 'SET_STUDENT_PENDING'
    | 'DELETE_STUDENT';
  targetUserId?: string | null;
  targetPaymentRequestId?: string | null;
  details?: Record<string, unknown>;
}): void {
  db.prepare(
    `INSERT INTO admin_audit_logs
     (id, admin_id, admin_email, action_type, target_user_id, target_payment_request_id, details_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    params.adminId,
    params.adminEmail,
    params.actionType,
    params.targetUserId ?? null,
    params.targetPaymentRequestId ?? null,
    JSON.stringify(params.details ?? {}),
    new Date().toISOString()
  );
}

export function requireAdmin(
  req: AdminAuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Administrator authentication required.' });
    return;
  }

  const rawToken = authHeader.slice('Bearer '.length).trim();
  if (!rawToken || rawToken.length < 16) {
    res.status(401).json({ error: 'Invalid administrator session token.' });
    return;
  }

  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT s.id as session_id, s.expires_at, a.id, a.name, a.email, a.role, a.is_active, a.created_at
       FROM admin_sessions s
       JOIN admin_users a ON a.id = s.admin_id
       WHERE s.id = ?`
    )
    .get(tokenHash) as
    | {
        session_id: string;
        expires_at: string;
        id: string;
        name: string;
        email: string;
        role: string;
        is_active: number;
        created_at: string;
      }
    | undefined;

  if (!row || !row.is_active) {
    res.status(401).json({ error: 'Administrator session invalid or revoked. Please sign in.' });
    return;
  }

  if (!isAuthorizedAdminEmail(row.email)) {
    db.prepare('DELETE FROM admin_sessions WHERE id = ?').run(tokenHash);
    res.status(403).json({
      error: 'Admin access is restricted to the authorized administrator account.',
    });
    return;
  }

  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM admin_sessions WHERE id = ?').run(tokenHash);
    res.status(401).json({ error: 'Administrator session expired. Please sign in again.' });
    return;
  }

  req.adminSessionId = row.session_id;
  req.admin = {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    createdAt: row.created_at,
  };
  next();
}
