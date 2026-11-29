import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useClerk, useUser } from "@clerk/react";
import { useQueryClient } from "@tanstack/react-query";
import {
  accountAccessGeneration, accountAccessSnapshot, denyAccountAccess, getAccountStatus,
  resetAccountAccess, subscribeAccountAccess,
} from "@workspace/api-client-react";

const explanations: Record<string, [string, string]> = {
  pending: ["Awaiting approval", "Your account is waiting for a global application administrator to approve access. You do not need another account."],
  rejected: ["Application not approved", "Your application was declined. An administrator can return it to pending review."],
  banned: ["Account access suspended", "Your application access has been suspended. An administrator can reinstate it."],
  deleted: ["Account deactivated", "Your account was deactivated in this app. Your identity and saved records have been retained."],
};

// Deliberately above every protected route, including standalone photo review.
export function AccountStatusBoundary({ children }: { children: ReactNode }) {
  const { user, isSignedIn, isLoaded } = useUser();
  if (!isLoaded || !isSignedIn) return <>{children}</>;
  return <SignedInAccountBoundary key={user!.id}>{children}</SignedInAccountBoundary>;
}

export function SignedInAccountBoundary({ children }: { children: ReactNode }) {
  const { signOut } = useClerk();
  const client = useQueryClient();
  const failure = useSyncExternalStore(subscribeAccountAccess, accountAccessSnapshot, accountAccessSnapshot);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const checking = useRef(false);
  const mounted = useRef(true);
  const lastCheck = useRef(0);
  const check = useCallback(async () => {
    if (checking.current) return;
    checking.current = true;
    lastCheck.current = Date.now();
    setBusy(true);
    const generation = accountAccessGeneration();
    try {
      const result = await getAccountStatus({ signal: AbortSignal.timeout(10000) });
      if (!mounted.current || generation !== accountAccessGeneration()) return;
      if (result.status === "active") { resetAccountAccess(); setReady(true); }
      else { denyAccountAccess({ status: result.status }); setReady(false); }
    } catch {
      if (mounted.current) { denyAccountAccess({ unavailable: true }); setReady(false); }
    } finally {
      checking.current = false;
      if (mounted.current) setBusy(false);
    }
  }, []);
  useEffect(() => {
    mounted.current = true;
    // A new identity cannot reuse another identity's cached protected records.
    client.clear();
    resetAccountAccess();
    void check();
    const focus = () => { if (Date.now() - lastCheck.current >= 5000) void check(); };
    window.addEventListener("focus", focus);
    return () => { mounted.current = false; window.removeEventListener("focus", focus); client.clear(); };
  }, [check, client]);
  useEffect(() => {
    if (failure) {
      void client.cancelQueries();
      client.clear();
      setReady(false);
    }
  }, [failure, client]);
  if (ready && !failure) return <>{children}</>;
  const [title, text] = failure?.status && explanations[failure.status]
    ? explanations[failure.status]
    : failure ? ["Access could not be checked", "Application access is unavailable. Check again before continuing."]
    : ["Checking account access", "Please wait while we confirm your application access."];
  return <main className="yard-grid flex min-h-[100dvh] items-center justify-center bg-[#eae9e1] p-5" data-testid="account-status-screen">
    <section className="w-full max-w-lg rounded-2xl border border-[#d5d2c8] bg-[#fffefa] p-6 text-[#26332f]" aria-live="polite">
      <p className="mb-3 text-xs font-bold uppercase tracking-widest text-[#315e45]">ConduitCount · Application access</p>
      <h1 className="brand text-2xl font-bold">{title}</h1><p className="my-4 text-sm leading-6">{text}</p>
      <p className="mb-5 text-xs leading-5">Shared Yard roles do not grant application approval. Your existing Yard permissions apply again when access is restored.</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={busy} onClick={() => void check()} className="min-h-11 rounded-lg bg-[#315e45] px-4 font-bold text-white disabled:opacity-50">{busy ? "Checking…" : "Check status again"}</button>
        <button type="button" onClick={() => void signOut()} className="min-h-11 rounded-lg border border-[#d5d2c8] px-4 font-bold">Sign out</button>
      </div>
    </section>
  </main>;
}
