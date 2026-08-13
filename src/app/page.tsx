import { redirect } from "next/navigation";
import { getSessionUser, isPractice } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function Home() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  redirect(isPractice(user) ? "/admin" : "/portal");
}
