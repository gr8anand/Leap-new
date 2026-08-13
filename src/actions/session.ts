"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requirePractice } from "@/lib/access";
import { ACTIVE_CLIENT_COOKIE } from "@/lib/access";
import { sql } from "@/lib/db";

/** Practice staff pick the client whose workspace they want to open. */
export async function setActiveClientAction(clientId: string) {
  const user = await requirePractice();
  if (user.role === "account_manager") {
    const rows = await sql(`SELECT 1 FROM client_account_managers WHERE client_id=$1 AND user_id=$2`, [clientId, user.id]);
    if (!rows.length) redirect("/admin");
  }
  cookies().set(ACTIVE_CLIENT_COOKIE, clientId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 30 * 86400 });
  redirect("/portal");
}

export async function setActiveClientFormAction(formData: FormData) {
  await setActiveClientAction(String(formData.get("client_id")));
}
