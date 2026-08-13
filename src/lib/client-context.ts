import { sql } from "./db";

export interface PortalClient {
  id: string;
  name: string;
  company_number: string | null;
  utr: string | null;
  vat_number: string | null;
  email: string | null;
  phone: string | null;
  address_line_1: string | null;
  city: string | null;
  postcode: string | null;
  status: string;
  industry: string | null;
  accounting_reference_month: number;
  modules: Record<string, boolean>;
  accountManagers: Array<{ id: string; full_name: string; email: string; is_primary: boolean }>;
}

export async function getPortalClient(clientId: string): Promise<PortalClient | null> {
  const rows = await sql(`SELECT * FROM clients WHERE id = $1`, [clientId]);
  const c = rows[0];
  if (!c) return null;
  const mods = await sql(`SELECT module, enabled FROM client_modules WHERE client_id = $1`, [clientId]);
  const managers = await sql(
    `SELECT u.id, u.full_name, u.email, cam.is_primary
       FROM client_account_managers cam JOIN users u ON u.id = cam.user_id
      WHERE cam.client_id = $1 ORDER BY cam.is_primary DESC, u.full_name`,
    [clientId]
  );
  const modules: Record<string, boolean> = { accounting: true };
  for (const m of mods) modules[m.module] = m.enabled;
  return { ...c, modules, accountManagers: managers };
}

export async function getClientName(clientId: string): Promise<string> {
  const rows = await sql(`SELECT name FROM clients WHERE id = $1`, [clientId]);
  return rows[0]?.name ?? "Unknown client";
}

export interface ClientListRow {
  id: string;
  name: string;
  company_number: string | null;
  city: string | null;
  status: string;
  vat_number: string | null;
  user_count: number;
  managers: string | null;
  modules: string | null;
  [key: string]: any;
}

/** Admin view of all clients with counts and managers (for leap staff). */
export async function listClients(opts?: { forUserId?: string; includeArchived?: boolean }): Promise<ClientListRow[]> {
  const where: string[] = [];
  const params: any[] = [];
  if (!opts?.includeArchived) where.push(`c.status <> 'archived'`);
  if (opts?.forUserId) {
    params.push(opts.forUserId);
    where.push(`EXISTS (SELECT 1 FROM client_account_managers cam WHERE cam.client_id = c.id AND cam.user_id = $${params.length})`);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  return sql(
    `SELECT c.*, 
            (SELECT count(*) FROM users u WHERE u.client_id = c.id AND u.is_active)::int AS user_count,
            (SELECT string_agg(u.full_name, ', ' ORDER BY cam.is_primary DESC)
               FROM client_account_managers cam JOIN users u ON u.id = cam.user_id
              WHERE cam.client_id = c.id) AS managers,
            (SELECT string_agg(cm.module, ', ') FROM client_modules cm WHERE cm.client_id = c.id AND cm.enabled) AS modules
       FROM clients c ${whereSql}
      ORDER BY c.created_at DESC`,
    params
  );
}
