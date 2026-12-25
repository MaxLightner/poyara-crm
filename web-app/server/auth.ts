import { randomBytes, scryptSync, createHash, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import { db } from './db.ts';

export type AccountRole = 'owner' | 'member';
export interface User { email: string; name: string; role: AccountRole; }

db.exec(`
  CREATE TABLE IF NOT EXISTS auth_users (
    email TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('owner','member')),
    password_hash TEXT NOT NULL, disabled INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS auth_sessions (
    token_hash TEXT PRIMARY KEY, email TEXT NOT NULL, expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS auth_sessions_user ON auth_sessions(email);
  CREATE TABLE IF NOT EXISTS scope_grants (
    email TEXT NOT NULL, scope_type TEXT NOT NULL CHECK(scope_type IN ('notebook','project')),
    scope_id TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('viewer','editor','admin')),
    PRIMARY KEY(email, scope_type, scope_id)
  );
`);

export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
export const normalizeEmail = (email: unknown) => String(email || '').trim().toLowerCase();
const keyHash = (token: string) => createHash('sha256').update(token).digest('hex');
const COOKIE = 'poyara_session';
const MAX_AGE = 12 * 60 * 60 * 1000;

function passwordHash(password: string, salt = randomBytes(16).toString('hex')) {
  return salt + ':' + scryptSync(password, salt, 64).toString('hex');
}
function checkPassword(password: string, encoded: string) {
  const [salt, hash] = encoded.split(':');
  if (!salt || !hash || hash.length !== 128) return false;
  const attempt = scryptSync(password, salt, 64);
  return timingSafeEqual(attempt, Buffer.from(hash, 'hex'));
}

export function listAccounts(): User[] {
  return db.prepare('SELECT email,name,role FROM auth_users WHERE disabled=0 ORDER BY name').all() as unknown as User[];
}
export function getAccount(email: string): User | null {
  return (db.prepare('SELECT email,name,role FROM auth_users WHERE email=? AND disabled=0').get(email) as unknown as User | undefined) || null;
}
export function createAccount(input: { email: unknown; name: unknown; password: unknown; role?: AccountRole }): User {
  const email = normalizeEmail(input.email);
  const name = String(input.name || '').trim();
  const password = String(input.password || '');
  const role = input.role === 'owner' ? 'owner' : 'member';
  if (!/^[^\s@]{1,100}@[^\s@]{1,100}\.[^\s@]{1,20}$/.test(email) || !name || name.length > 100) {
    throw new HttpError(400, 'ایمیل و نام معتبر وارد کنید');
  }
  if (password.length < 12 || password.length > 128) throw new HttpError(400, 'رمز عبور باید ۱۲ تا ۱۲۸ نویسه باشد');
  if (db.prepare('SELECT email FROM auth_users WHERE email=?').get(email)) throw new HttpError(409, 'این حساب وجود دارد');
  db.prepare('INSERT INTO auth_users (email,name,role,password_hash) VALUES (?,?,?,?)').run(email,name,role,passwordHash(password));
  return { email, name, role };
}
export function bootstrapOwner(input: { email: unknown; name: unknown; password: unknown }): User {
  if (db.prepare('SELECT email FROM auth_users').get()) throw new HttpError(409, 'مالک اولیه قبلاً تنظیم شده است');
  return createAccount({ ...input, role:'owner' });
}

// Bounded in-process throttling; the HTTPS reverse proxy should also rate-limit.
const failures = new Map<string,{ count: number; resetAt: number }>();
const fakeHash = passwordHash('unused-random-' + randomBytes(16).toString('hex'));
function loginLimit(key: string, now = Date.now()) {
  for (const [id, value] of failures) if (value.resetAt <= now) failures.delete(id);
  if ((failures.get(key)?.count || 0) >= 6) throw new HttpError(429, 'تلاش زیاد؛ چند دقیقه دیگر امتحان کنید');
}
function failed(key: string) {
  const now = Date.now();
  if (failures.size > 10000) throw new HttpError(429, 'تلاش زیاد؛ چند دقیقه دیگر امتحان کنید');
  const item = failures.get(key);
  failures.set(key, { count:(item?.count || 0)+1, resetAt:item?.resetAt || now+10*60*1000 });
}
export function authenticate(emailInput: unknown, passwordInput: unknown, clientKey: string): User {
  const email = normalizeEmail(emailInput).slice(0,240);
  const password = String(passwordInput || '').slice(0,129);
  const key = clientKey.slice(0,100);
  loginLimit(key);
  loginLimit('account:' + email);
  const row = db.prepare('SELECT * FROM auth_users WHERE email=?').get(email) as Record<string,unknown> | undefined;
  const valid = checkPassword(password, row ? String(row.password_hash) : fakeHash);
  if (!row || !valid || Number(row.disabled)) {
    failed(key); failed('account:' + email);
    throw new HttpError(401, 'ایمیل یا رمز عبور نامعتبر');
  }
  failures.delete(key); failures.delete('account:' + email);
  db.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?').run(Date.now());
  return { email, name:String(row.name), role:row.role as AccountRole };
}
function readCookie(header: string | undefined) {
  for (const part of (header || '').split(';')) {
    const [key, value] = part.trim().split('=');
    if (key === COOKIE && /^[a-f0-9]{64}$/.test(value || '')) return value;
  }
  return null;
}
export function sessionUser(header: string | undefined): User | null {
  const token = readCookie(header);
  if (!token) return null;
  const row = db.prepare(`
    SELECT u.email,u.name,u.role FROM auth_sessions s JOIN auth_users u ON u.email=s.email
    WHERE s.token_hash=? AND s.expires_at>? AND u.disabled=0
  `).get(keyHash(token),Date.now()) as unknown as User | undefined;
  return row || null;
}
export function startSession(req: Request, res: Response, user: User, secure: boolean) {
  endSession(req,res,secure);
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO auth_sessions(token_hash,email,expires_at) VALUES (?,?,?)').run(keyHash(token),user.email,Date.now()+MAX_AGE);
  res.cookie(COOKIE,token,{ httpOnly:true, secure, sameSite:'strict', path:'/', maxAge:MAX_AGE });
}
export function endSession(req: Request, res: Response, secure: boolean) {
  const token = readCookie(req.headers.cookie);
  if (token) db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').run(keyHash(token));
  res.clearCookie(COOKIE,{ httpOnly:true, secure, sameSite:'strict', path:'/' });
}
export function currentUser(res: Response): User {
  const user = res.locals.user as User | undefined;
  if (!user) throw new HttpError(401,'ابتدا وارد شوید');
  return user;
}
