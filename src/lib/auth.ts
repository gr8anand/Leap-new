import { cookies } from "next/headers";
import { randomBytes } from "node:crypto";
import { sql } from "./db";
import { hashPassword, verifyPassword } from "./password";

const COOKIE = "leap_sid";
const SESSION_DAYS = 7;

export type Role = "leap_admin" | "account_manager" | "client_user";

export interface SessionUser {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  client_id: string | null;
  is_active: boolean;
}

export function isPractice(u: SessionUser | null): boolean {
  return !!u && (u.role === "leap_admin" || u.role === "account_manager");
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const token = cookies().get(COOKIE)?.value;
  if (!token) return null;
  const rows = await sql(
    `SELECT u.id, u.email, u.full_name, u.role, u.client_id, u.is_active, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token = $1`,
    [token]
  );
  const row = rows[0];
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await sql(`DELETE FROM sessions WHERE token = $1`, [token]).catch(() => {});
    return null;
  }
  if (!row.is_active) return null;
  // sliding expiry (fire and forget is fine)
  sql(`UPDATE sessions SET last_seen_at = now(), expires_at = now() + ($1 || ' days')::interval WHERE token = $2`, [
    String(SESSION_DAYS),
    token,
  ]).catch(() => {});
  return {
    id: row.id,
    email: row.email,
    full_name: row.full_name,
    role: row.role as Role,
    client_id: row.client_id,
    is_active: row.is_active,
  };
}

export async function login(email: string, password: string): Promise<SessionUser | null> {
  const rows = await sql(
    `SELECT id, email, full_name, role, client_id, is_active, password_hash
       FROM users WHERE lower(email) = lower($1) LIMIT 1`,
    [email.trim()]
  );
  const u = rows[0];
  if (!u || !u.is_active) return null;
  if (!verifyPassword(password, u.password_hash)) return null;

  const token = randomBytes(32).toString("hex");
  await sql(
    `INSERT INTO sessions (token, user_id, expires_at)
     VALUES ($1, $2, now() + ($3 || ' days')::interval)`,
    [token, u.id, String(SESSION_DAYS)]
  );
  await sql(`UPDATE users SET last_login_at = now() WHERE id = $1`, [u.id]);
  cookies().set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_DAYS * 86400,
  });
  return { id: u.id, email: u.email, full_name: u.full_name, role: u.role, client_id: u.client_id, is_active: u.is_active };
}

export async function logout(): Promise<void> {
  const token = cookies().get(COOKIE)?.value;
  if (token) await sql(`DELETE FROM sessions WHERE token = $1`, [token]).catch(() => {});
  cookies().set(COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
}

export async function createUser(opts: {
  email: string;
  password: string;
  fullName: string;
  role: Role;
  clientId?: string | null;
  jobTitle?: string | null;
  createdBy?: string | null;
}): Promise<{ id: string }> {
  const rows = await sql(
    `INSERT INTO users (email, password_hash, full_name, role, client_id, job_title)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [
      opts.email.trim().toLowerCase(),
      hashPassword(opts.password),
      opts.fullName.trim(),
      opts.role,
      opts.clientId ?? null,
      opts.jobTitle ?? null,
    ]
  );
  return rows[0] as unknown as { id: string };
}
