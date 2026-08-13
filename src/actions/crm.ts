"use server";

import { revalidatePath } from "next/cache";
import { requireClientScope, logAudit } from "@/lib/access";
import { sql } from "@/lib/db";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const strOrNull = (v: FormDataEntryValue | null) => (str(v) === "" ? null : str(v));
const numOr = (v: FormDataEntryValue | null, d = 0) => {
  const n = parseFloat(str(v));
  return Number.isFinite(n) ? n : d;
};

async function assertCrm(clientId: string) {
  const rows = await sql(`SELECT enabled FROM client_modules WHERE client_id=$1 AND module='crm'`, [clientId]);
  if (!rows[0]?.enabled) throw new Error("CRM module is not enabled for this client");
}

// --- Companies -------------------------------------------------------------
export async function saveCrmCompanyAction(formData: FormData) {
  const scope = await requireClientScope(strOrNull(formData.get("scope_client_id")));
  await assertCrm(scope.clientId);
  const id = strOrNull(formData.get("id"));
  const values = [
    scope.clientId,
    str(formData.get("name")),
    strOrNull(formData.get("company_number")),
    strOrNull(formData.get("website")),
    strOrNull(formData.get("industry")),
    str(formData.get("stage")) || "lead",
    formData.get("vat_registered") === "on",
    formData.get("accounting_reference_month") ? Number(formData.get("accounting_reference_month")) : null,
    strOrNull(formData.get("next_accounts_due")),
    strOrNull(formData.get("address_line_1")),
    strOrNull(formData.get("city")),
    strOrNull(formData.get("postcode")),
    strOrNull(formData.get("notes")),
  ];
  let companyId = id;
  if (id) {
    await sql(
      `UPDATE crm_companies SET name=$2, company_number=$3, website=$4, industry=$5, stage=$6, vat_registered=$7,
             accounting_reference_month=$8, next_accounts_due=$9, address_line_1=$10, city=$11, postcode=$12, notes=$13
        WHERE id=$1 AND client_id=$14`,
      [id, ...values.slice(1), scope.clientId]
    );
  } else {
    const rows = await sql(
      `INSERT INTO crm_companies (client_id, name, company_number, website, industry, stage, vat_registered,
                                  accounting_reference_month, next_accounts_due, address_line_1, city, postcode, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
      values
    );
    companyId = rows[0].id;
  }
  await logAudit({ clientId: scope.clientId, userId: scope.user.id, action: id ? "crm_company.updated" : "crm_company.created", entity: "crm_companies", entityId: companyId });
  revalidatePath("/portal/crm");
  revalidatePath("/portal/crm/companies");
  if (id) revalidatePath(`/portal/crm/companies/${id}`);
}

export async function addOfficerAction(formData: FormData) {
  const scope = await requireClientScope(strOrNull(formData.get("scope_client_id")));
  await assertCrm(scope.clientId);
  await sql(
    `INSERT INTO crm_officers (company_id, full_name, role, appointed_on, resigned_on, nationality, occupation)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [
      str(formData.get("company_id")),
      str(formData.get("full_name")),
      str(formData.get("role")) || "director",
      strOrNull(formData.get("appointed_on")),
      strOrNull(formData.get("resigned_on")),
      strOrNull(formData.get("nationality")),
      strOrNull(formData.get("occupation")),
    ]
  );
  revalidatePath("/portal/crm");
  revalidatePath("/portal/crm/companies");
}

export async function addCompanyPeriodAction(formData: FormData) {
  const scope = await requireClientScope(strOrNull(formData.get("scope_client_id")));
  await assertCrm(scope.clientId);
  await sql(
    `INSERT INTO crm_company_periods (company_id, label, starts_on, ends_on, status) VALUES ($1,$2,$3,$4,$5)`,
    [
      str(formData.get("company_id")),
      str(formData.get("label")),
      str(formData.get("starts_on")),
      str(formData.get("ends_on")),
      str(formData.get("status")) || "open",
    ]
  );
  revalidatePath("/portal/crm");
}

export async function setCompanyPeriodStatusAction(companyId: string, periodId: string, status: string) {
  const scope = await requireClientScope();
  await assertCrm(scope.clientId);
  await sql(
    `UPDATE crm_company_periods SET status=$2 WHERE id=$1 AND company_id=$3`,
    [periodId, status, companyId]
  );
  revalidatePath("/portal/crm");
}

// --- CRM contacts ----------------------------------------------------------
export async function saveCrmContactAction(formData: FormData) {
  const scope = await requireClientScope(strOrNull(formData.get("scope_client_id")));
  await assertCrm(scope.clientId);
  const id = strOrNull(formData.get("id"));
  const values = [
    scope.clientId,
    strOrNull(formData.get("company_id")),
    str(formData.get("first_name")),
    str(formData.get("last_name")),
    strOrNull(formData.get("job_title")),
    strOrNull(formData.get("email")),
    strOrNull(formData.get("phone")),
    strOrNull(formData.get("linked_contact_id")),
  ];
  if (!values[2]) throw new Error("First name required");
  if (id) {
    await sql(
      `UPDATE crm_contacts SET company_id=$2, first_name=$3, last_name=$4, job_title=$5, email=$6, phone=$7, linked_contact_id=$8
        WHERE id=$1 AND client_id=$9`,
      [...values.slice(1), id, scope.clientId]
    );
  } else {
    await sql(
      `INSERT INTO crm_contacts (client_id, company_id, first_name, last_name, job_title, email, phone, linked_contact_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      values
    );
  }
  revalidatePath("/portal/crm/contacts");
  revalidatePath("/portal/crm");
}

// --- Deals -----------------------------------------------------------------
export async function saveDealAction(formData: FormData) {
  const scope = await requireClientScope(strOrNull(formData.get("scope_client_id")));
  await assertCrm(scope.clientId);
  const id = strOrNull(formData.get("id"));
  const values = [
    scope.clientId,
    strOrNull(formData.get("company_id")),
    strOrNull(formData.get("crm_contact_id")),
    str(formData.get("title")),
    str(formData.get("stage")) || "lead",
    numOr(formData.get("value")),
    strOrNull(formData.get("expected_close_on")),
    strOrNull(formData.get("notes")),
  ];
  if (id) {
    await sql(
      `UPDATE crm_deals SET company_id=$2, crm_contact_id=$3, title=$4, stage=$5, value=$6, expected_close_on=$7, notes=$8
        WHERE id=$1 AND client_id=$9`,
      [...values.slice(1), id, scope.clientId]
    );
  } else {
    await sql(
      `INSERT INTO crm_deals (client_id, company_id, crm_contact_id, title, stage, value, expected_close_on, notes, owner_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [...values, scope.user.id]
    );
  }
  revalidatePath("/portal/crm/pipeline");
  revalidatePath("/portal/crm");
}

export async function moveDealAction(formData: FormData) {
  const scope = await requireClientScope();
  await assertCrm(scope.clientId);
  await sql(`UPDATE crm_deals SET stage=$2 WHERE id=$1 AND client_id=$3`, [
    str(formData.get("deal_id")),
    str(formData.get("stage")),
    scope.clientId,
  ]);
  revalidatePath("/portal/crm/pipeline");
  revalidatePath("/portal/crm");
}

// --- Activities ------------------------------------------------------------
export async function addActivityAction(formData: FormData) {
  const scope = await requireClientScope(strOrNull(formData.get("scope_client_id")));
  await assertCrm(scope.clientId);
  await sql(
    `INSERT INTO crm_activities (client_id, company_id, crm_contact_id, deal_id, kind, subject, body, due_on, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      scope.clientId,
      strOrNull(formData.get("company_id")),
      strOrNull(formData.get("crm_contact_id")),
      strOrNull(formData.get("deal_id")),
      str(formData.get("kind")) || "note",
      str(formData.get("subject")),
      strOrNull(formData.get("body")),
      strOrNull(formData.get("due_on")),
      scope.user.id,
    ]
  );
  revalidatePath("/portal/crm");
}

export async function toggleActivityAction(activityId: string, completed: boolean) {
  const scope = await requireClientScope();
  await assertCrm(scope.clientId);
  await sql(`UPDATE crm_activities SET completed=$2 WHERE id=$1 AND client_id=$3`, [activityId, completed, scope.clientId]);
  revalidatePath("/portal/crm");
}
