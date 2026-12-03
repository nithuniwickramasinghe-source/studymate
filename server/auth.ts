import crypto from 'node:crypto';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { db, UPLOAD_ROOT } from './db.ts';
import type { AccountStatus, StudyLanguage } from '../src/types.ts';

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  preferredLanguage: StudyLanguage;
  accountStatus: AccountStatus;
  lastSignInAt: string | null;
  signInCount: number;
  createdAt: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
  sessionId?: string;
}

export function normalizeAccountStatus(val: unknown): AccountStatus {
  if (val === 'suspended' || val === 'pending') return val;
  return 'active';
}

export function recordStudentActivity(
  userId: string,
  action: string,
  details: Record<string, unknown> = {}
): void {
  try {
    db.prepare(
      `INSERT INTO student_activity_logs (id, user_id, action, details_json, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(crypto.randomUUID(), userId, action, JSON.stringify(details), new Date().toISOString());
  } catch (err) {
    console.warn('Student activity log skipped:', err);
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function createSession(userId: string): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();

  db.prepare(
    'INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, userId, expiresAt, nowIso);

  db.prepare(
    'UPDATE users SET last_sign_in_at = ?, sign_in_count = COALESCE(sign_in_count, 0) + 1 WHERE id = ?'
  ).run(nowIso, userId);

  return rawToken;
}

export function revokeSession(rawToken: string): void {
  const tokenHash = hashToken(rawToken);
  db.prepare('DELETE FROM sessions WHERE id = ?').run(tokenHash);
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const rawToken = authHeader.slice('Bearer '.length).trim();
  if (!rawToken || rawToken.length < 16) {
    res.status(401).json({ error: 'Invalid session token.' });
    return;
  }

  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT s.id as session_id, s.expires_at, u.id, u.name, u.email,
              COALESCE(u.phone, '') as phone,
              u.preferred_language,
              COALESCE(u.account_status, 'active') as account_status,
              u.last_sign_in_at,
              COALESCE(u.sign_in_count, 0) as sign_in_count,
              u.created_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.id = ?`
    )
    .get(tokenHash) as
    | {
        session_id: string;
        expires_at: string;
        id: string;
        name: string;
        email: string;
        phone: string;
        preferred_language: StudyLanguage;
        account_status: string;
        last_sign_in_at: string | null;
        sign_in_count: number;
        created_at: string;
      }
    | undefined;

  if (!row) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(tokenHash);
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }

  const status = normalizeAccountStatus(row.account_status);
  if (status === 'suspended') {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(tokenHash);
    res.status(403).json({
      error: 'Your account has been suspended by an administrator. Please contact support.',
    });
    return;
  }

  req.sessionId = row.session_id;
  req.user = {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone || '',
    preferredLanguage: row.preferred_language,
    accountStatus: status,
    lastSignInAt: row.last_sign_in_at,
    signInCount: row.sign_in_count || 0,
    createdAt: row.created_at,
  };
  next();
}

export function resolveSafeUserFilePath(userId: string, filename: string): string {
  const safeUserId = userId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeUserId) {
    throw new Error('Invalid user identifier');
  }
  const userDir = path.resolve(UPLOAD_ROOT, safeUserId);
  const safeFile = path.basename(filename);
  const resolved = path.resolve(userDir, safeFile);
  if (!resolved.startsWith(userDir + path.sep)) {
    throw new Error('Unsafe file path rejected');
  }
  return resolved;
}

export function verifyStoredFilePath(userId: string, storedPath: string): string {
  const safeUserId = userId.replace(/[^a-zA-Z0-9_-]/g, '');
  const userDir = path.resolve(UPLOAD_ROOT, safeUserId);
  const resolved = path.resolve(storedPath);
  if (!resolved.startsWith(userDir + path.sep)) {
    throw new Error('Unauthorized file path');
  }
  return resolved;
}
