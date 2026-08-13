"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin, requirePractice, logAudit } from "@/lib/access";
import { createUser } from "@/lib/auth";
import { sql } from "@/lib/db";
import { ensureChartOfAccounts } from "@/lib/chart";

/** Create a client company with modules, account managers and an initial admin user. */
export async function createClientAction(formData: FormData) {
  const actor = await requireAdmin();
  const name = String(formData.get("name") ?? "").trim();
  if (!name) throw new Error("Client name is required");

  const client = (
    await sql(
      `INSERT INTO clients (name, company_number, utr, vat_number, email, phone, address_line_1, city, postcode,
                            incorporation_date, industry, accounting_reference_month, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
      [
        name,
        strOrNull(formData.get("company_number")),
        strOrNull(formData.get("utr")),
        strOrNull(formData.get("vat_number")),
        strOrNull(formData.get("email")),
        strOrNull(formData.get("phone")),
        strOrNull(formData.get("address_line_1")),
        strOrNull(formData.get("city")),
        strOrNull(formData.get("postcode")),
        strOrNull(formData.get("incorporation_date")),
        strOrNull(formData.get("industry")),
        Number(formData.get("accounting_reference_month") || 3),
        actor.id,
      ]
    )
  )[0];
  const clientId = client.id;

  // Modules
  await sql(`INSERT INTO client_modules (client_id, module, enabled, enabled_by) VALUES ($1,'accounting',true,$2)`, [clientId, actor.id]);
  for (const mod of ["crm", "outsourcing", "payroll"]) {
    if (formData.get(`module_${mod}`) === "on") {
      await sql(`INSERT INTO client_modules (client_id, module, enabled, enabled_by) VALUES ($1,$2,true,$3)
                 ON CONFLICT (client_id,module) DO UPDATE SET enabled = true, enabled_by = $3`, [clientId, mod, actor.id]);
    }
  }

  // Account managers
  const managers = formData.getAll("account_managers") as string[];
  for (let i = 0; i < managers.length; i++) {
    if (!managers[i]) continue;
    await sql(`INSERT INTO client_account_managers (client_id, user_id, is_primary) VALUES ($1,$2,$3)
               ON CONFLICT DO NOTHING`, [clientId, managers[i], i === 0]);
  }

  // Default VAT settings + chart of accounts + bank account
  if (strOrNull(formData.get("vat_number"))) {
    await sql(
      `INSERT INTO vat_settings (client_id, vat_number, registered_on, stagger_month) VALUES ($1,$2,COALESCE($3, now()::date), $4)
       ON CONFLICT (client_id) DO NOTHING`,
      [clientId, formData.get("vat_number"), strOrNull(formData.get("vat_registered_on")), Number(formData.get("vat_stagger_month") || 3)]
    );
  }
  await ensureChartOfAccounts(clientId);
  await sql(`INSERT INTO bank_accounts (client_id, name, account_number_4) VALUES ($1,'Business Bank Account','0000')`, [clientId]);

  // First client user (optional)
  const userEmail = String(formData.get("user_email") ?? "").trim();
  if (userEmail) {
    await createUser({
      email: userEmail,
      password: String(formData.get("user_password") || randomTempPassword()),
      fullName: String(formData.get("user_name") || name + " Admin"),
      role: "client_user",
      clientId,
    });
  }

  await logAudit({ clientId, userId: actor.id, action: "client.created", entity: "clients", entityId: clientId, meta: { name } });
  revalidatePath("/admin/clients");
  revalidatePath("/admin");
  redirect(`/admin/clients/${clientId}`);
}

function randomTempPassword() {
  return "Leap-" + Math.random().toString(36).slice(2, 10);
}

export async function updateClientAction(clientId: string, formData: FormData) {
  const actor = await requirePractice();
  await sql(
    `UPDATE clients SET name=$2, company_number=$3, utr=$4, vat_number=$5, email=$6, phone=$7,
           address_line_1=$8, city=$9, postcode=$10, industry=$11, accounting_reference_month=$12, status=$13
      WHERE id=$1`,
    [
      clientId,
      String(formData.get("name") ?? ""),
      strOrNull(formData.get("company_number")),
      strOrNull(formData.get("utr")),
      strOrNull(formData.get("vat_number")),
      strOrNull(formData.get("email")),
      strOrNull(formData.get("phone")),
      strOrNull(formData.get("address_line_1")),
      strOrNull(formData.get("city")),
      strOrNull(formData.get("postcode")),
      strOrNull(formData.get("industry")),
      Number(formData.get("accounting_reference_month") || 3),
      String(formData.get("status") || "active"),
    ]
  );
  await sql(
    `INSERT INTO vat_settings (client_id, vat_number, stagger_month) VALUES ($1,$2,$3)
     ON CONFLICT (client_id) DO UPDATE SET vat_number = EXCLUDED.vat_number, stagger_month = EXCLUDED.stagger_month`,
    [clientId, strOrNull(formData.get("vat_number")), Number(formData.get("vat_stagger_month") || 3)]
  );
  await logAudit({ clientId, userId: actor.id, action: "client.updated", entity: "clients", entityId: clientId });
  revalidatePath(`/admin/clients/${clientId}`);
}

/** Toggle a module on/off for a client. */
export async function toggleModuleAction(clientId: string, module: string, enabled: boolean) {
  const actor = await requireAdmin();
  await sql(
    `INSERT INTO client_modules (client_id, module, enabled, enabled_by) VALUES ($1,$2,$3,$4)
     ON CONFLICT (client_id,module) DO UPDATE SET enabled = $3, enabled_by = $4, enabled_at = now()`,
    [clientId, module, enabled, actor.id]
  );
  await logAudit({ clientId, userId: actor.id, action: enabled ? "module.enabled" : "module.disabled", entity: "client_modules", meta: { module } });
  revalidatePath(`/admin/clients/${clientId}`);
}

export async function assignManagerAction(clientId: string, userId: string, isPrimary: boolean) {
  const actor = await requireAdmin();
  await sql(
    `INSERT INTO client_account_managers (client_id, user_id, is_primary) VALUES ($1,$2,$3)
     ON CONFLICT (client_id,user_id) DO UPDATE SET is_primary = $3`,
    [clientId, userId, isPrimary]
  );
  if (isPrimary) await sql(`UPDATE client_account_managers SET is_primary=false WHERE client_id=$1 AND user_id<>$2`, [clientId, userId]);
  await logAudit({ clientId, userId: actor.id, action: "manager.assigned", meta: { manager: userId } });
  revalidatePath(`/admin/clients/${clientId}`);
}

export async function unassignManagerAction(clientId: string, userId: string) {
  const actor = await requireAdmin();
  await sql(`DELETE FROM client_account_managers WHERE client_id=$1 AND user_id=$2`, [clientId, userId]);
  await logAudit({ clientId, userId: actor.id, action: "manager.unassigned", meta: { manager: userId } });
  revalidatePath(`/admin/clients/${clientId}`);
}

export async function createLeapUserAction(formData: FormData) {
  const actor = await requireAdmin();
  const email = String(formData.get("email") ?? "").trim();
  const role = String(formData.get("role") ?? "account_manager");
  if (!email) throw new Error("Email required");
  await createUser({
    email,
    password: String(formData.get("password") || randomTempPassword()),
    fullName: String(formData.get("full_name") ?? email),
    role: role === "leap_admin" ? "leap_admin" : "account_manager",
    jobTitle: strOrNull(formData.get("job_title")),
    createdBy: actor.id,
  });
  await logAudit({ userId: actor.id, action: "user.created", meta: { email, role } });
  revalidatePath("/admin/team");
}

export async function setUserActiveAction(userId: string, active: boolean) {
  const actor = await requireAdmin();
  await sql(`UPDATE users SET is_active = $2 WHERE id = $1 AND id <> $3`, [userId, active, actor.id]);
  await logAudit({ userId: actor.id, action: active ? "user.activated" : "user.deactivated", meta: { target: userId } });
  revalidatePath("/admin/team");
  revalidatePath("/admin/clients");
}

export async function createClientUserAction(clientId: string, formData: FormData) {
  const actor = await requirePractice();
  await createUser({
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") || randomTempPassword()),
    fullName: String(formData.get("full_name") ?? ""),
    role: "client_user",
    clientId,
    jobTitle: strOrNull(formData.get("job_title")),
  });
  await logAudit({ clientId, userId: actor.id, action: "client_user.created", meta: { email: String(formData.get("email")) } });
  revalidatePath(`/admin/clients/${clientId}`);
  revalidatePath("/portal/settings");
}

export async function createPartnerTeamAction(formData: FormData) {
  const actor = await requirePractice();
  await sql(
    `INSERT INTO partner_teams (client_id, name, partner_org, email, speciality) VALUES ($1,$2,$3,$4,$5)`,
    [
      strOrNull(formData.get("client_id")),
      String(formData.get("name") ?? ""),
      String(formData.get("partner_org") ?? ""),
      strOrNull(formData.get("email")),
      strOrNull(formData.get("speciality")),
    ]
  );
  await logAudit({ userId: actor.id, action: "partner_team.created" });
  revalidatePath("/portal/tasks");
}

function strOrNull(v: FormDataEntryValue | null): string | null {
  const s = String(v ?? "").trim();
  return s === "" ? null : s;
}
