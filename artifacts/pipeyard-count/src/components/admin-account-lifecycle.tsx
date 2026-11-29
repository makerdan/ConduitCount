import { useEffect, useRef, useState } from 'react';
import { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription } from './ui/alert-dialog';
import { Link } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, BarChart3, ChevronLeft, ChevronRight, History, Lock, Search, ShieldCheck, UserRound, X } from 'lucide-react';
import {
  getGetAccountLifecycleQueryKey, getListAccountLifecycleQueryKey,
  useGetAccountLifecycle, useListAccountLifecycle, useModerateAccount,
} from '@workspace/api-client-react';
import type { AccountDirectoryEntry, AccountModerationInputAction, AccountStatus, ListAccountLifecycleStatus, PipeyardAccount } from '@workspace/api-client-react';

type Action = AccountModerationInputAction;
type Filter = ListAccountLifecycleStatus;

const btn = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-3.5 text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50';
const filters: Filter[] = ['pending', 'active', 'rejected', 'banned', 'deleted', 'all'];
const statusStyle: Record<AccountStatus, string> = {
  pending: 'border-[#e2c98f] bg-[#f7ecd2] text-[#7a5a1c]',
  active: 'border-[#bcd2bf] bg-[#e6efe4] text-[#2f5a40]',
  rejected: 'border-[#d6c3b9] bg-[#f3e8e2] text-[#7a4b3b]',
  banned: 'border-[#d9a99f] bg-[#f8e3de] text-[#8a2f25]',
  deleted: 'border-[#cbc8be] bg-[#ebe9e1] text-[#5d625d]',
};
const label = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const actionsFor: Record<AccountStatus, Action[]> = {
  pending: ['approve', 'reject', 'delete'], active: ['ban', 'delete'],
  rejected: ['restore', 'delete'], banned: ['restore', 'delete'], deleted: ['restore'],
};
const actionLabel: Record<Action, string> = { approve: 'Approve', reject: 'Reject', ban: 'Ban', delete: 'Delete', restore: 'Restore' };
function effect(action: Action, from: AccountStatus) {
  switch (action) {
    case 'approve': return 'The account becomes active and can use Pipeyard with its existing Yard permissions.';
    case 'reject': return 'The account becomes rejected. It can be restored to pending later.';
    case 'ban': return 'The account becomes banned and loses access. It can be restored to active later.';
    case 'delete': return 'The account is soft-deleted and loses application access. Its Clerk identity, inventory, counts and Yard memberships are retained. Restore returns its prior status, not necessarily active.';
    case 'restore': return from === 'rejected' ? 'The account returns to pending for a new review.' : from === 'banned' ? 'The account returns to active.' : 'The account returns to the status the server recorded before deletion. This may not be active.';
  }
}
const danger = (a: Action) => a === 'ban' || a === 'delete' || a === 'reject';
const when = (d: string) => new Date(d).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

function StatusBadge({ status, id }: { status: AccountStatus; id: string }) {
  return <span className={`mono inline-flex shrink-0 items-center rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[.12em] ${statusStyle[status]}`} data-testid={`status-account-${id}`}>{status}</span>;
}

export function AdminAccountLifecycle({ onSelect }: { onSelect: (account: PipeyardAccount) => void }) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => { const timer = setTimeout(() => setSearch(query.trim().slice(0, 200)), 250); return () => clearTimeout(timer); }, [query]);
  const [status, setStatus] = useState<Filter>('pending');
  const [offsets, setOffsets] = useState<number[]>([0]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const offset = offsets[offsets.length - 1];
  const trimmed = search;
  const params = { ...(trimmed ? { query: trimmed } : {}), status, offset };
  const list = useListAccountLifecycle(params, { query: { queryKey: getListAccountLifecycleQueryKey(params) } });
  const reset = () => setOffsets([0]);
  const accounts = list.data?.accounts ?? [];
  const next = list.data?.nextOffset ?? null;

  return <div className="min-h-[100dvh] bg-[#f0efe8] text-[#26332f]">
    <header className="flex min-h-[76px] flex-wrap items-center justify-between gap-3 bg-[#202f2d] px-5 py-3 sm:px-9">
      <Link href="/" className="brand text-xl font-bold text-[#f7f2e7]" data-testid="link-admin-brand">pipeyard<span className="text-[#e4ae58]">.</span><span className="mono ml-3 text-[10px] font-normal uppercase tracking-[.15em] text-[#a6b2aa]">admin</span></Link>
      <nav className="flex flex-wrap gap-2" aria-label="Admin navigation">
        <Link href="/admin/analytics" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-white/20 px-3 text-sm font-semibold text-[#d0d8d1] hover:bg-white/10" data-testid="link-admin-analytics"><BarChart3 size={16}/>Global activity</Link>
        <Link href="/sessions" className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-[#d0d8d1] hover:text-white" data-testid="link-exit-admin">Personal Yard</Link>
      </nav>
    </header>
    <main className="yard-grid min-h-[calc(100dvh-76px)] px-4 py-8 sm:px-8 sm:py-12"><div className="mx-auto max-w-[1240px]">
      <div className="mb-7 max-w-2xl">
        <p className="mono text-xs uppercase tracking-[.17em] text-[#55705e]">Verified role · Pipeyard administrator</p>
        <h1 className="brand mt-2 text-4xl font-bold leading-tight sm:text-5xl">Account decisions.</h1>
        <p className="mt-3 text-sm leading-6 text-[#68736c]">Approve, reject, ban, delete or restore access to this application. Clerk sign-in identities are retained. This is separate from owner, admin and member roles inside shared Yards.</p>
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
        <section className="overflow-hidden rounded-2xl border border-[#d9d6cc] bg-[#fbfaf6] shadow-sm" aria-label="Account queue">
          <div className="space-y-4 border-b border-[#e4e1d8] p-4 sm:p-5">
            <label className="relative block text-sm font-bold">Search accounts
              <Search size={17} className="pointer-events-none absolute bottom-3.5 left-3 text-[#788079]"/>
              <input value={query} onChange={e => { setQuery(e.target.value); reset(); }} placeholder="Name, email or user ID (optional)" className="mt-2 min-h-12 w-full rounded-lg border border-[#d5d2c8] bg-[#fffefa] pl-10 pr-3 text-sm outline-none focus:border-[#537a5e] focus:ring-2 focus:ring-[#537a5e]/15" data-testid="input-lifecycle-search"/>
            </label>
            <div role="group" aria-label="Filter by account status" className="flex flex-wrap gap-1.5">
              {filters.map(f => <button key={f} type="button" aria-pressed={status === f} onClick={() => { setStatus(f); reset(); }} className={`min-h-10 rounded-lg border px-3 text-xs font-bold ${status === f ? 'border-[#315e45] bg-[#315e45] text-white' : 'border-[#d4d2c8] bg-[#fffefa] text-[#53645a] hover:bg-[#e9eee6]'}`} data-testid={`button-filter-${f}`}>{f === 'all' ? 'All statuses' : label(f)}</button>)}
            </div>
          </div>
          <div aria-live="polite">
            {list.isLoading ? <div className="space-y-2 p-4" role="status" aria-label="Loading accounts" data-testid="status-lifecycle-loading">{[0, 1, 2, 3].map(i => <div key={i} className="h-[68px] animate-pulse rounded-lg bg-[#eae8df]"/>)}</div> :
              list.isError ? <div className="m-4 rounded-xl border border-[#d9b8ae] bg-[#fbf1ed] p-5" role="alert" data-testid="status-lifecycle-error"><p className="font-bold text-[#7d352d]">The account directory could not be loaded.</p><p className="mt-1 text-sm text-[#7d625c]">The identity provider or server did not respond. Nothing was changed.</p><button type="button" onClick={() => list.refetch()} className={`${btn} mt-3 bg-[#315e45] text-white`} data-testid="button-retry-lifecycle">Retry</button></div> :
              accounts.length === 0 ? <div className="px-6 py-10 text-center" data-testid="empty-lifecycle"><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#e8ede5] text-[#315e45]"><UserRound size={21}/></div><p className="mt-3 font-bold">{next !== null ? 'No matches on this page' : status === 'pending' && !trimmed ? 'No accounts are waiting for review' : 'No accounts match'}</p><p className="mx-auto mt-1 max-w-sm text-sm text-[#7b827b]">{next !== null ? 'Each page scans 100 identities from the provider, then filters them. More identities remain — continue browsing to keep looking.' : 'Try another status or search.'}</p></div> :
              <ul className="divide-y divide-[#e7e4dc]">{accounts.map(a => <li key={a.userId}><button type="button" onClick={() => setSelectedId(a.userId)} aria-current={selectedId === a.userId} className={`flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors sm:px-5 ${selectedId === a.userId ? 'bg-[#eaf0e7] shadow-[inset_4px_0_0_#315e45]' : 'hover:bg-[#f4f3ec]'}`} data-testid={`button-lifecycle-account-${a.userId}`}>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#e6eee5] text-sm font-bold text-[#315e45]">{(a.name || a.email || '?').slice(0, 1).toUpperCase()}</span>
                <span className="min-w-0 flex-1"><span className="flex items-center gap-1.5 truncate font-bold">{a.name || 'Unnamed account'}{a.protectedAdministrator && <Lock size={13} className="shrink-0 text-[#8a6a2a]" aria-label="Protected administrator"/>}</span><span className="block truncate text-sm text-[#737d75]">{a.email}</span></span>
                <StatusBadge status={a.status} id={a.userId}/>
              </button></li>)}</ul>}
          </div>
          {!list.isLoading && !list.isError && (offsets.length > 1 || next !== null) && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e4e1d8] p-3 sm:px-5">
            <button type="button" disabled={offsets.length < 2} onClick={() => setOffsets(o => o.slice(0, -1))} className={`${btn} border border-[#d4d2c8] text-[#53645a]`} data-testid="button-lifecycle-prev"><ChevronLeft size={16}/>Previous</button>
            <span className="mono text-[11px] text-[#7b827b]" data-testid="text-lifecycle-page">Page {offsets.length}</span>
            <button type="button" disabled={next === null} onClick={() => next !== null && setOffsets(o => [...o, next])} className={`${btn} bg-[#315e45] text-white`} data-testid="button-lifecycle-next">Continue browsing<ChevronRight size={16}/></button>
          </div>}
        </section>
        <div className="lg:sticky lg:top-6 lg:self-start">
          {selectedId ? <AccountPanel key={selectedId} userId={selectedId} onSelect={onSelect} onClose={() => setSelectedId(null)}/> :
            <section className="rounded-2xl border border-dashed border-[#c9c6bb] bg-[#f8f7f1] px-6 py-14 text-center" data-testid="empty-lifecycle-selection"><ShieldCheck size={24} className="mx-auto text-[#55705e]"/><p className="brand mt-3 text-xl font-bold">Select an account</p><p className="mx-auto mt-1 max-w-xs text-sm text-[#7b827b]">Its current status, available decisions and history appear here.</p></section>}
        </div>
      </div>
    </div></main>
  </div>;
}

function AccountPanel({ userId, onSelect, onClose }: { userId: string; onSelect: (a: PipeyardAccount) => void; onClose: () => void }) {
  const client = useQueryClient();
  const detail = useGetAccountLifecycle(userId, { query: { queryKey: getGetAccountLifecycleQueryKey(userId) } });
  const moderate = useModerateAccount();
  const lock = useRef(false);
  const [confirm, setConfirm] = useState<Action | null>(null);
  const reviewedAccount = useRef<AccountDirectoryEntry | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const account = detail.data?.account;

  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: ['/api/yard/admin/account-lifecycle'] }),
    client.invalidateQueries({ queryKey: getGetAccountLifecycleQueryKey(userId) }),
  ]);
  const run = (action: Action, a: AccountDirectoryEntry) => {
    if (lock.current) return;
    lock.current = true; setError(''); setNotice('');
    moderate.mutate({ userId, data: { action, expectedVersion: a.version } }, {
      onSuccess: async res => { setConfirm(null); setNotice(`${actionLabel[action]} recorded. Status is now ${res.status}.`); await refresh(); },
      onError: async (e: unknown) => {
        const st = (e as { status?: number })?.status;
        setConfirm(null);
        setError(st === 409 ? 'This account changed before your decision was saved. The current status has been reloaded; review it and try again if needed.' : st === 403 ? 'The server refused this decision for this account.' : 'The decision could not be saved. No change was confirmed.');
        await refresh();
      },
      onSettled: () => { lock.current = false; },
    });
  };

  if (detail.isLoading) return <section className="rounded-2xl border border-[#d9d6cc] bg-[#fbfaf6] p-6" role="status" aria-label="Loading account" data-testid="status-account-detail-loading"><div className="h-6 w-48 animate-pulse rounded bg-[#e2e0d7]"/><div className="mt-3 h-4 w-64 animate-pulse rounded bg-[#e2e0d7]"/><div className="mt-6 h-24 animate-pulse rounded-lg bg-[#e8e6dd]"/></section>;
  if (detail.isError || !account) return <section className="rounded-2xl border border-[#d9b8ae] bg-[#fbf1ed] p-6" role="alert" data-testid="status-account-detail-error"><p className="font-bold text-[#7d352d]">Account details are unavailable.</p><p className="mt-1 text-sm text-[#7d625c]">The provider or server did not return this account.</p><div className="mt-3 flex gap-2"><button type="button" onClick={() => detail.refetch()} className={`${btn} bg-[#315e45] text-white`} data-testid="button-retry-account-detail">Retry</button><button type="button" onClick={onClose} className={`${btn} border border-[#d4d2c8]`} data-testid="button-close-account-detail">Close</button></div></section>;

  const actions = actionsFor[account.status];
  const name = account.name || account.email || account.userId;
  return <section className="overflow-hidden rounded-2xl border border-[#d9d6cc] bg-[#fbfaf6] shadow-sm" aria-labelledby="lifecycle-detail-title" data-testid="panel-account-detail">
    <div className="bg-[#202f2d] p-5 text-[#f3f1e7]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><p className="mono text-[10px] uppercase tracking-[.16em] text-[#a6b2aa]">Selected account</p><h2 id="lifecycle-detail-title" className="brand mt-1 truncate text-2xl font-bold" data-testid="text-detail-name">{account.name || 'Unnamed account'}</h2><p className="truncate text-sm text-[#c4cec6]" data-testid="text-detail-email">{account.email}</p><p className="mono mt-1 truncate text-[10px] text-[#8f9e94]">{account.userId} · v{account.version}</p></div>
        <button type="button" onClick={onClose} aria-label="Close account" className="rounded-md p-2 text-[#c4cec6] hover:bg-white/10" data-testid="button-close-detail"><X size={18}/></button>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2"><StatusBadge status={account.status} id={`detail-${account.userId}`}/>{account.protectedAdministrator && <span className="inline-flex items-center gap-1 rounded-full bg-[#d9a247] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.1em] text-[#21302d]" data-testid="badge-protected-admin"><Lock size={11}/>Protected administrator</span>}</div>
    </div>
    <div className="space-y-5 p-5">
      {notice && <p className="rounded-lg border border-[#c6d5c5] bg-[#edf4eb] px-4 py-3 text-sm font-semibold text-[#315e45]" role="status" data-testid="status-moderation-success">{notice}</p>}
      {error && <div className="flex items-start gap-2 rounded-lg border border-[#d9b8ae] bg-[#fbf1ed] px-4 py-3 text-sm text-[#7d352d]" role="alert" data-testid="status-moderation-error"><AlertTriangle size={16} className="mt-0.5 shrink-0"/><span className="flex-1">{error}</span><button type="button" onClick={() => setError('')} aria-label="Dismiss error" data-testid="button-dismiss-moderation-error"><X size={15}/></button></div>}
      <div>
        <h3 className="text-sm font-bold">Account decision</h3>
        {account.protectedAdministrator ? <p className="mt-2 rounded-lg border border-[#e2d6ba] bg-[#f5efdf] p-3 text-sm text-[#695b3c]" data-testid="text-protected-note">Protected administrator accounts cannot be moderated here.</p> :
          <div className="mt-2 flex flex-wrap gap-2">{actions.map(a => <button key={a} type="button" disabled={moderate.isPending} onClick={() => { setError(''); reviewedAccount.current = account; setConfirm(a); }} className={`${btn} ${danger(a) ? 'border border-[#d9a99f] bg-[#fffefa] text-[#8a2f25] hover:bg-[#f8e3de]' : 'bg-[#315e45] text-white hover:bg-[#274d39]'}`} data-testid={`button-moderate-${a}`}>{actionLabel[a]}</button>)}</div>}
        <p className="mt-2 text-xs text-[#7b827b]">Decisions affect application access, not Clerk sign-in. Shared Yard roles are unchanged. You cannot disable yourself. Previously issued upload URLs may remain usable for up to 15 minutes.</p>
      </div>
      <button type="button" onClick={() => onSelect({ userId: account.userId, email: account.email, name: account.name })} className={`${btn} w-full border border-[#d4d2c8] text-[#315e45] hover:bg-[#eef2ea]`} data-testid="button-inspect-account">Inspect catalog and counts<ChevronRight size={16}/></button>
      <div>
        <h3 className="flex items-center gap-2 text-sm font-bold"><History size={15}/>Decision history</h3>
        {detail.data!.history.length === 0 ? <p className="mt-2 text-sm text-[#7b827b]" data-testid="empty-history">No recorded decisions yet.</p> :
          <ol className="mt-3 space-y-0 border-l-2 border-[#e2e0d7] pl-4">{detail.data!.history.map(h => <li key={h.id} className="relative pb-4" data-testid={`row-history-${h.id}`}><span className="absolute -left-[22px] top-1.5 h-2.5 w-2.5 rounded-full bg-[#5d8064]"/><p className="text-sm font-semibold">{label(h.action)} <span className="font-normal text-[#69736d]">· {h.fromStatus} to {h.toStatus}</span></p><p className="mono mt-0.5 text-[10px] text-[#7b827b]">{when(h.createdAt)} · v{h.version} · by {h.actorId}</p></li>)}</ol>}
        {detail.data!.historyLimited && <p className="mt-1 text-xs text-[#7b827b]" data-testid="text-history-limited">Showing the latest 50 decisions. Older entries are not displayed.</p>}
      </div>
    </div>
    {confirm && <AlertDialog open onOpenChange={open => { if (!open && !moderate.isPending) setConfirm(null); }}>
      <AlertDialogContent onEscapeKeyDown={event => { if (moderate.isPending) event.preventDefault(); }} className="max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border border-[#dedbd1] bg-[#fbfaf6] p-6 shadow-xl" data-testid="dialog-confirm-moderation">
        <AlertDialogTitle className="brand text-xl font-bold">{actionLabel[confirm]} {name}?</AlertDialogTitle>
        <AlertDialogDescription className="break-words text-sm">{account.email} · {account.userId}</AlertDialogDescription>
        <div className="mt-2 space-y-2 text-sm leading-6 text-[#5f6a63]"><p>Reviewed status: <strong>{reviewedAccount.current?.status ?? account.status}</strong>.</p><p>{effect(confirm, reviewedAccount.current?.status ?? account.status)}</p></div>
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <button type="button" autoFocus onClick={() => setConfirm(null)} disabled={moderate.isPending} className={`${btn} border border-[#d4d2c8]`} data-testid="button-cancel-moderation">Cancel</button>
          <button type="button" onClick={() => run(confirm, reviewedAccount.current ?? account)} disabled={moderate.isPending} className={`${btn} ${danger(confirm) ? 'bg-[#9a3a2e] text-white' : 'bg-[#315e45] text-white'}`} data-testid="button-confirm-moderation">{moderate.isPending ? 'Saving...' : `${actionLabel[confirm]} account`}</button>
        </div>
      </AlertDialogContent>
    </AlertDialog>}
  </section>;
}
