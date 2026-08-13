"use server";

import { redirect } from "next/navigation";
import { login as doLogin, logout as doLogout, isPractice } from "@/lib/auth";

export async function loginAction(_prev: { error?: string } | null, formData: FormData) {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { error: "Enter your email and password." };
  const user = await doLogin(email, password);
  if (!user) return { error: "Invalid credentials, or the account is deactivated." };
  redirect(isPractice(user) ? "/admin" : "/portal");
}

export async function logoutAction() {
  await doLogout();
  redirect("/login");
}
