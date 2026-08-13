"use client";

import { useFormState, useFormStatus } from "react-dom";
import { loginAction } from "@/actions/auth";
import { IconBolt } from "@/components/icons";

export default function LoginPage() {
  const [state, formAction] = useFormState(loginAction, null);

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(60%_50%_at_50%_0%,rgba(99,102,241,0.25),transparent)]" />
      <div className="relative w-full max-w-md">
        <div className="mb-8 flex flex-col items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500 text-white shadow-xl shadow-indigo-500/40">
            <IconBolt width={26} height={26} />
          </span>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Leap<span className="text-indigo-400">.</span> Practice Cloud
          </h1>
          <p className="text-sm text-slate-400">Accounting, CRM &amp; HMRC filing for your practice and clients.</p>
        </div>

        <form action={formAction} className="card space-y-4 p-6 sm:p-8">
          <div>
            <label className="label">Email</label>
            <input name="email" type="email" required autoComplete="email" className="input" placeholder="you@company.co.uk" />
          </div>
          <div>
            <label className="label">Password</label>
            <input name="password" type="password" required autoComplete="current-password" className="input" placeholder="••••••••" />
          </div>
          {state?.error ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{state.error}</p> : null}
          <SubmitButton />
          <p className="text-center text-xs text-slate-400">
            Trouble signing in? Contact your Leap account manager.
          </p>
        </form>
      </div>
    </div>
  );
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button className="btn-primary w-full" disabled={pending}>
      {pending ? "Signing in…" : "Sign in"}
    </button>
  );
}
