import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getSessionUser, isPractice, type SessionUser } from "./auth";
import { sql } from "./db";

export const ACTIVE_CLIENT_COOKIE = "leap_active_client";

/** Require any signed-in user; redirect to /login otherwise. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return user;
}

/** Require practice staff (leap_admin or account_manager). */
export async function requirePractice(): Promise<SessionUser> {
  const user = await requireUser();
  if (!isPractice(user)) redirect("/portal");
  return user;
}

/** Require a leap_admin specifically. */
export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role !== "leap_admin") redirect("/admin");
  return user;
}

export interface ClientScope {
  /** Client id the current request operates on. */
  clientId: string;
  /** Whether the caller is practice staff. */
  practice: boolean;
  user: SessionUser;
}

/**
 * Resolve the client scope for a request.
 * - client_user  -> locked to their own client
 * - leap_admin   -> any client (?clientId=...)
 * - account_manager -> only clients they are assigned to
 */
export async function requireClientScope(requestedClientId?: string | null): Promise<ClientScope> {
  const user = await requireUser();

  if (!isPractice(user)) {
    if (!user.client_id) redirect("/login");
    return { clientId: user.client_id!, practice: false, user };
  }

  const cookieClient = cookies().get(ACTIVE_CLIENT_COOKIE)?.value ?? null;
  const clientId = requestedClientId ?? cookieClient ?? (await firstAssignedClient(user));
  if (!clientId) redirect("/admin");

  if (user.role === "account_manager") {
    const rows = await sql(`SELECT 1 FROM client_account_managers WHERE client_id = $1 AND user_id = $2`, [
      clientId,
      user.id,
    ]);
    if (!rows.length) redirect("/admin");
  }
  return { clientId, practice: true, user };
}

async function firstAssignedClient(user: SessionUser): Promise<string | null> {
  if (user.role === "leap_admin") {
    const rows = await sql(`SELECT id FROM clients ORDER BY created_at LIMIT 1`);
    return rows[0]?.id ?? null;
  }
  const rows = await sql(`SELECT client_id FROM client_account_managers WHERE user_id = $1 ORDER BY assigned_at LIMIT 1`, [
    user.id,
  ]);
  return rows[0]?.client_id ?? null;
}

/** Can this practice user file (VAT/CT/SA) for this client? */
export function canFile(user: SessionUser): boolean {
  return isPractice(user);
}

export async function logAudit(opts: {
  clientId?: string | null;
  userId?: string | null;
  action: string;
  entity?: string | null;
  entityId?: string | null;
  meta?: Record<string, unknown> | null;
}) {
  try {
    await sql(
      `INSERT INTO audit_log (client_id, user_id, action, entity, entity_id, meta)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [opts.clientId ?? null, opts.userId ?? null, opts.action, opts.entity ?? null, opts.entityId ?? null, opts.meta ? JSON.stringify(opts.meta) : null]
    );
  } catch {
    /* audit must never break the main flow */
  }
}
