import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation, useRoute } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { filterAdminCatalogItems } from './lib/admin-catalog';
import { CatalogBundleDetails, CatalogBundleFields } from './components/catalog-bundle-details';
import { bundleSizeError, parseBundleSize } from './lib/catalog-bundles';
import {
  AlertTriangle, ArrowLeft, BarChart3, Check, ChevronDown, ChevronRight, ClipboardList, Image as ImageIcon,
  LoaderCircle, Package, Plus, Search, ShieldCheck, Trash2, UserRound, X
} from 'lucide-react';
import {
  beginProcess,
  getGetCountSessionForAccountQueryKey, getGetYardSummaryQueryKey, getListCountSessionsQueryKey,
  getListYardItemsQueryKey, getGetPipeyardUserQueryKey, getSearchPipeyardUsersQueryKey,
  getGetPipeyardAdminAnalyticsQueryKey, useGetPipeyardAdminAnalytics, useCreateCountSession,
  useCreateYardItem, useDeleteCountLineForAccount, useDeleteCountSessionForAccount,
  useDeleteYardItemForAccount, useGetCountSessionForAccount, useGetPipeyardAccess,
  useGetPipeyardUser, useGetYardSummary, useListCountSessions, useListYardItems,
  useRequestImageUploadUrl, useSaveCountLineForAccount, useSaveLocationCountLineForAccount, useDeleteLocationCountLineForAccount, useSearchPipeyardUsers,
  useUpdateCountSessionForAccount, useUpdateYardItemForAccount
} from '@workspace/api-client-react';
import type { CatalogItem, CatalogItemInput, CountLine, CountLineInput, CountSessionInput, PipeyardAccount, ProcessTrace } from '@workspace/api-client-react';
import { invalidateForProcess, observeRefresh, processAccepted, processFailure, useProcessControl } from '@/lib/process-debug';

const q = (userId: string) => ({ userId });
const detailKey = (id: string, userId: string) => [...getGetCountSessionForAccountQueryKey(id), 'admin-account', userId];
const fmt = (value: number) => new Intl.NumberFormat('en-US').format(value || 0);
const dateText = (date: string) => new Date(`${date.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const field = 'mt-1 w-full rounded-lg border border-[#d5d2c8] bg-[#fffefa] px-3 py-2.5 text-sm text-[#26332f] outline-none focus:border-[#537a5e] focus:ring-2 focus:ring-[#537a5e]/15';
const button = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-3.5 text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50';

function AdminGate({ children }: { children: ReactNode }) {
  const access = useGetPipeyardAccess();
  if (access.isLoading) return <div className="min-h-[100dvh] bg-[#f0efe8] p-6"><div className="mx-auto mt-20 max-w-xl animate-pulse rounded-xl border border-[#dedbd1] bg-[#fbfaf6] p-7"><div className="h-5 w-40 rounded bg-[#e2e0d7]"/><div className="mt-4 h-3 w-full rounded bg-[#e2e0d7]"/></div></div>;
  if (access.isError) return <AdminMessage title="Access Could Not Be Checked" text="The server did not confirm your Pipeyard access. Try again before continuing." action={<button className={`${button} bg-[#315e45] text-white`} onClick={() => access.refetch()} data-testid="button-retry-admin-access">Check access again</button>}/>;
  if (access.data?.role !== 'admin') return <AdminMessage title="Administrator Access Required" text="This administrator area is restricted to Pipeyard administrators. Your regular Yard remains available." action={<Link href="/sessions" className={`${button} bg-[#315e45] text-white`} data-testid="link-return-yard">Return to your Yard</Link>}/>;
  return <>{children}</>;
}

function AdminMessage({ title, text, action }: { title: string; text: string; action: ReactNode }) {
  return <main className="yard-grid flex min-h-[100dvh] items-center justify-center bg-[#f0efe8] p-5"><section className="w-full max-w-lg rounded-2xl border border-[#dedbd1] bg-[#fbfaf6] p-7 shadow-sm"><div className="mb-5 flex h-11 w-11 items-center justify-center rounded-xl bg-[#e6eee5] text-[#315e45]"><ShieldCheck size={22}/></div><h1 className="brand text-2xl font-bold">{title}</h1><p className="mt-2 text-sm leading-6 text-[#6b756e]">{text}</p><div className="mt-6">{action}</div></section></main>;
}

export function AdminRouter() {
  const [isAnalytics] = useRoute('/admin/analytics');
  const [isCatalog, catalogParams] = useRoute('/admin/:userId/catalog');
  const [isSession, sessionParams] = useRoute('/admin/:userId/sessions/:sessionId');
  const [isSessions, sessionsParams] = useRoute('/admin/:userId/sessions');
  const [, go] = useLocation();
  if (isAnalytics) return <AdminGate><AnalyticsContent/></AdminGate>;
  if (isCatalog && catalogParams?.userId) return <AdminGate><AdminCatalog userId={catalogParams.userId}/></AdminGate>;
  if (isSession && sessionParams?.userId && sessionParams.sessionId) return <AdminGate><AdminSession userId={sessionParams.userId} sessionId={sessionParams.sessionId}/></AdminGate>;
  if (isSessions && sessionsParams?.userId) return <AdminGate><AdminSessions userId={sessionsParams.userId}/></AdminGate>;
  return <AdminGate><AdminAccounts onSelect={account => go(`/admin/${encodeURIComponent(account.userId)}/catalog`)}/></AdminGate>;
}

const analyticsMetrics = [
  ['workspacesCreated', 'Yards created'],
  ['invitationsCreated', 'Invitations created'],
  ['catalogItemsCreated', 'Catalog items created'],
  ['countSessionsCreated', 'Count sessions created'],
] as const;
const numberFormat = new Intl.NumberFormat('en-US');
const analyticsDate = (date: string) => new Date(`${date.slice(0, 10)}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

function AnalyticsContent() {
  const [days, setDays] = useState(30);
  const params = { days };
  const analytics = useGetPipeyardAdminAnalytics(params, { query: { queryKey: getGetPipeyardAdminAnalyticsQueryKey(params) } });
  const result = analytics.data;
  const hasActivity = !!result && analyticsMetrics.some(([key]) => result.totals[key] > 0);
  const maxDaily = Math.max(1, ...(result?.daily ?? []).map(day => analyticsMetrics.reduce((sum, [key]) => sum + day[key], 0)));
  return <div className="min-h-[100dvh] bg-[#f0efe8] text-[#26332f]">
    <header className="flex min-h-[74px] flex-wrap items-center justify-between gap-3 border-b border-[#dcd9ce] bg-[#f8f7f1] px-4 sm:px-7">
      <div><p className="mono text-[10px] font-semibold uppercase tracking-[.16em] text-[#7b827b]">Pipeyard administrator</p><h1 className="brand text-xl font-bold sm:text-2xl">Global Activity</h1></div>
      <nav className="flex flex-wrap gap-2" aria-label="Admin navigation"><Link href="/admin" className="inline-flex min-h-11 items-center rounded-lg border border-[#d8d5ca] px-3 text-sm font-bold text-[#526459]" data-testid="link-analytics-admin-home">Admin workbench</Link><Link href="/sessions" className="inline-flex min-h-11 items-center rounded-lg bg-[#315e45] px-3 text-sm font-bold text-white" data-testid="link-analytics-yard">Personal yard</Link></nav>
    </header>
    <main className="yard-grid mx-auto min-h-[calc(100dvh-74px)] max-w-[1240px] px-4 py-7 sm:px-7 sm:py-9">
      <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div><p className="mono text-xs uppercase tracking-[.15em] text-[#718078]">Aggregate counts only</p><h2 className="brand mt-1 text-3xl font-bold">Activity at a glance</h2><p className="mt-2 max-w-xl text-sm leading-6 text-[#6c766e]">Creation totals across Pipeyard for the selected UTC calendar window. No account or inventory records are shown.</p></div>
        <fieldset className="flex flex-wrap gap-2" aria-label="Analytics date range" data-testid="analytics-date-presets">
          {[7, 30, 90].map(option => <button type="button" key={option} aria-pressed={days === option} onClick={() => setDays(option)} className={`min-h-11 rounded-lg border px-4 text-sm font-bold transition-colors ${days === option ? 'border-[#315e45] bg-[#315e45] text-white' : 'border-[#d4d2c8] bg-[#fbfaf6] text-[#53645a] hover:bg-[#e9eee6]'}`} data-testid={`button-analytics-range-${option}`}>{option} days</button>)}
        </fieldset>
      </div>
      {analytics.isLoading ? <section aria-label="Loading aggregate activity" role="status" data-testid="status-analytics-loading">
        <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{analyticsMetrics.map(([, label]) => <div key={label} className="rounded-xl border border-[#dedbd1] bg-[#fbfaf6] p-5"><div className="h-3 w-28 animate-pulse rounded bg-[#e2e0d7]"/><div className="mt-5 h-8 w-20 animate-pulse rounded bg-[#e2e0d7]"/></div>)}</div><div className="h-64 animate-pulse rounded-xl border border-[#dedbd1] bg-[#e8e6dd]"/></section> :
        analytics.isError ? <section className="rounded-2xl border border-[#d9b8ae] bg-[#fbf1ed] p-6" role="alert" data-testid="status-analytics-error"><h3 className="brand text-xl font-bold text-[#7d352d]">Activity totals are unavailable</h3><p className="mt-2 text-sm leading-6 text-[#7d625c]">The aggregate report could not be loaded. Try again; access remains server-controlled.</p><button type="button" onClick={() => analytics.refetch()} className={`${button} mt-4 bg-[#315e45] text-white`} data-testid="button-retry-analytics">Retry report</button></section> :
        !hasActivity ? <section className="rounded-2xl border border-dashed border-[#c9c6bb] bg-[#f8f7f1] px-6 py-14 text-center" data-testid="empty-analytics"><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#e8ede5] text-[#315e45]"><BarChart3 size={22}/></div><h3 className="brand mt-4 text-xl font-bold">No activity in this window</h3><p className="mt-2 text-sm text-[#69746d]">There are no creation events to total for the selected {days}-day period.</p></section> :
        <>
          <div className="mb-6 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#d9d6cc] bg-[#fbfaf6] px-4 py-3 text-sm" role="status" data-testid="text-analytics-date-window"><span className="font-semibold text-[#53645a]">Reporting window</span><span className="mono text-xs text-[#69736d]">{analyticsDate(result!.fromDate)} — {analyticsDate(result!.throughDate)} · {days} days</span></div>
          <section className="mb-7 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Aggregate totals" data-testid="analytics-total-cards">
            {analyticsMetrics.map(([key, label], index) => <article key={key} className={`rounded-xl border border-[#dedbd1] bg-[#fbfaf6] p-5 ${index === 0 ? 'border-t-4 border-t-[#315e45]' : ''}`} data-testid={`metric-analytics-${key}`}><p className="mono text-[10px] uppercase tracking-[.12em] text-[#748077]">{label}</p><p className="brand mt-3 text-3xl font-bold tabular-nums" data-testid={`value-analytics-${key}`}>{numberFormat.format(result!.totals[key])}</p><p className="mt-2 text-xs text-[#7b827b]">In the last {days} days</p></article>)}
          </section>
          <section className="rounded-2xl border border-[#d9d6cc] bg-[#fbfaf6] p-5 sm:p-7" aria-labelledby="daily-activity-title" data-testid="analytics-daily-chart">
            <div className="mb-6 flex flex-wrap items-end justify-between gap-2"><div><p className="mono text-[10px] uppercase tracking-[.14em] text-[#718078]">Daily rollup</p><h3 id="daily-activity-title" className="brand mt-1 text-xl font-bold">Creation activity by day</h3></div><p className="text-xs text-[#7b827b]">Combined events · UTC</p></div>
            <ol className="space-y-2" aria-label="Daily combined creation totals">
              {(result!.daily ?? []).map(day => {
                const total = analyticsMetrics.reduce((sum, [key]) => sum + day[key], 0);
                return <li key={day.date} className="grid grid-cols-[74px_minmax(0,1fr)_42px] items-center gap-3" data-testid={`row-analytics-day-${day.date}`}>
                  <time className="mono text-[10px] text-[#737d75]" dateTime={day.date}>{new Date(`${day.date.slice(0, 10)}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })}</time>
                  <div className="h-2.5 overflow-hidden rounded-full bg-[#eceae2]" aria-hidden="true"><div className="h-full rounded-full bg-[#5d8064] transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${Math.min(100, total / maxDaily * 100)}%` }}/></div>
                  <span className="mono text-right text-xs font-semibold text-[#405c46]">{numberFormat.format(total)}</span>
                </li>;
              })}
            </ol>
            <p className="mt-6 border-t border-[#e7e4dc] pt-4 text-xs leading-5 text-[#69736d]">Daily combined totals include Yards, invitations, catalog items, and count sessions created.</p>
          </section>
        </>}
    </main>
  </div>;
}

export function AdminAnalyticsPage() {
  return <AdminGate><AnalyticsContent/></AdminGate>;
}

function AdminFrame({ userId, selected, children, title }: { userId: string; selected?: 'catalog' | 'sessions'; children: ReactNode; title: string }) {
  const profile = useGetPipeyardUser(userId, { query: { enabled: !!userId, queryKey: getGetPipeyardUserQueryKey(userId) } });
  return <div className="min-h-[100dvh] bg-[#f0efe8] text-[#26332f]">
    <aside className="fixed inset-y-0 left-0 z-20 hidden w-[242px] flex-col bg-[#202f2d] p-5 md:flex">
      <Link href="/admin" className="mb-9 flex items-center gap-3 no-underline" data-testid="link-admin-home"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#d9a247] text-[#21302d]"><ShieldCheck size={21}/></span><span><span className="brand block text-[19px] font-bold text-[#f7f2e7]">pipeyard<span className="text-[#e4ae58]">.</span></span><span className="mono block text-[9px] uppercase tracking-[.16em] text-[#a6b2aa]">Admin Workbench</span></span></Link>
      <div className="mb-3 px-3 text-[10px] font-bold uppercase tracking-[.16em] text-[#8f9e94]">Selected Account</div>
      <div className="mb-7 rounded-xl border border-white/10 bg-white/[.04] p-3" data-testid="account-context-sidebar">{profile.isLoading ? <div className="h-10 animate-pulse rounded bg-white/10"/> : profile.isError ? <p className="text-xs text-[#efc7a3]">Account Context Unavailable</p> : <><p className="truncate text-sm font-bold text-[#f3f1e7]">{profile.data?.name || 'Unnamed Account'}</p><p className="mt-1 truncate text-xs text-[#afbbb3]">{profile.data?.email}</p><p className="mono mt-2 truncate text-[10px] text-[#8f9e94]">{userId}</p></>}</div>
      <nav className="space-y-1">
        <Link href={`/admin/${encodeURIComponent(userId)}/catalog`} className={`flex items-center gap-3 rounded-lg px-3 py-3 text-sm font-semibold ${selected === 'catalog' ? 'bg-[#354744] text-[#f3c36d]' : 'text-[#d0d8d1] hover:bg-white/5'}`} data-testid="nav-admin-catalog"><Package size={17}/>Catalog</Link>
        <Link href={`/admin/${encodeURIComponent(userId)}/sessions`} className={`flex items-center gap-3 rounded-lg px-3 py-3 text-sm font-semibold ${selected === 'sessions' ? 'bg-[#354744] text-[#f3c36d]' : 'text-[#d0d8d1] hover:bg-white/5'}`} data-testid="nav-admin-sessions"><ClipboardList size={17}/>Count Sessions</Link>
      </nav>
      <div className="mt-auto border-t border-white/10 pt-4"><Link href="/admin" className="inline-flex items-center gap-2 px-3 py-2 text-sm text-[#c4cec6] hover:text-white" data-testid="link-change-account"><ArrowLeft size={15}/>Choose Another Account</Link><Link href="/sessions" className="mt-2 block px-3 py-2 text-xs text-[#9eaaa1] hover:text-white" data-testid="link-self-service">Open Personal Yard</Link></div>
    </aside>
    <div className="md:pl-[242px]"><header className="sticky top-0 z-10 border-b border-[#dcd9ce] bg-[#f8f7f1]/95 backdrop-blur"><div className="flex min-h-[74px] items-center justify-between gap-3 px-4 sm:px-7"><div><p className="mono text-[10px] font-semibold uppercase tracking-[.16em] text-[#7b827b]">Administrator workbench · {profile.data?.email ?? 'Account context loading'}</p><h1 className="brand text-xl font-bold sm:text-2xl">{title}</h1></div>{profile.data && <span className="hidden rounded-full border border-[#d8d5ca] bg-[#fbfaf6] px-3 py-1.5 text-xs font-semibold text-[#53645a] sm:inline-flex"><UserRound size={14} className="mr-1.5"/>{profile.data.name || profile.data.userId}</span>}</div><nav className="flex gap-2 overflow-x-auto px-4 pb-3 md:hidden" aria-label="Admin Navigation"><Link href={`/admin/${encodeURIComponent(userId)}/catalog`} className="rounded-lg border border-[#d8d5ca] bg-[#fbfaf6] px-3 py-2 text-xs font-bold" data-testid="mobile-nav-admin-catalog">Catalog</Link><Link href={`/admin/${encodeURIComponent(userId)}/sessions`} className="rounded-lg border border-[#d8d5ca] bg-[#fbfaf6] px-3 py-2 text-xs font-bold" data-testid="mobile-nav-admin-sessions">Count Sessions</Link><Link href="/admin" className="rounded-lg border border-[#d8d5ca] px-3 py-2 text-xs font-bold text-[#526459]" data-testid="mobile-nav-admin-accounts">Choose Account</Link></nav></header>
      <main className="mx-auto max-w-[1320px] px-4 py-6 sm:px-7 sm:py-8">{profile.isError ? <p className="mb-4 rounded-lg border border-[#d9b8ae] bg-[#fbf1ed] px-4 py-3 text-sm text-[#7d352d]" role="alert" data-testid="status-account-context-error">Account details could not be loaded. The server still enforces access to every operation.</p> : null}{children}</main>
    </div>
  </div>;
}

function AdminAccounts({ onSelect }: { onSelect: (account: PipeyardAccount) => void }) {
  const [query, setQuery] = useState('');
  const enabled = query.trim().length >= 2;
  const searchParams = { query: query.trim() || '  ' };
  const results = useSearchPipeyardUsers(searchParams, { query: { enabled, queryKey: getSearchPipeyardUsersQueryKey(searchParams) } });
  return <div className="min-h-[100dvh] bg-[#f0efe8] text-[#26332f]">
      <header className="flex min-h-[76px] flex-wrap items-center justify-between gap-3 bg-[#202f2d] px-5 sm:px-9"><Link href="/" className="brand text-xl font-bold text-[#f7f2e7]" data-testid="link-admin-brand">pipeyard<span className="text-[#e4ae58]">.</span><span className="mono ml-3 text-[10px] font-normal uppercase tracking-[.15em] text-[#a6b2aa]">admin</span></Link><nav className="flex flex-wrap gap-2"><Link href="/admin/analytics" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-white/20 px-3 text-sm font-semibold text-[#d0d8d1] hover:bg-white/10" data-testid="link-admin-analytics"><BarChart3 size={16}/>Global activity</Link><Link href="/sessions" className="inline-flex min-h-11 items-center text-sm font-semibold text-[#d0d8d1] hover:text-white" data-testid="link-exit-admin">Personal Yard</Link></nav></header>
    <main className="yard-grid min-h-[calc(100dvh-76px)] px-4 py-10 sm:px-8 sm:py-16"><div className="mx-auto max-w-[960px]">
      <div className="mb-9 max-w-2xl"><p className="mono text-xs uppercase tracking-[.17em] text-[#55705e]">Verified role · administrator</p><h1 className="brand mt-3 text-4xl font-bold leading-tight sm:text-5xl">Choose A Yard.</h1><p className="mt-4 max-w-xl text-base leading-7 text-[#68736c]">Search server-managed Pipeyard accounts, then inspect one customer’s catalog or count history. Every change is scoped to the selected account.</p></div>
      <section className="overflow-hidden rounded-2xl border border-[#d9d6cc] bg-[#fbfaf6] shadow-sm">
        <div className="border-b border-[#e4e1d8] p-5 sm:p-7"><label className="block text-sm font-bold">Find an account<input value={query} onChange={e => setQuery(e.target.value)} placeholder="Name, email or Clerk user ID" className={`${field} mt-2 min-h-12 pl-11`} data-testid="input-admin-account-search"/><Search size={17} className="pointer-events-none relative -mt-[34px] ml-3 text-[#788079]"/></label><p className="mt-3 text-xs text-[#7b827b]">Enter at least two characters. Results and account details come from the Pipeyard server.</p></div>
        <div className="divide-y divide-[#e7e4dc]">
          {!enabled ? <div className="px-6 py-9 text-center"><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#e8ede5] text-[#315e45]"><UserRound size={21}/></div><p className="mt-3 font-bold">Search for a customer account</p><p className="mt-1 text-sm text-[#7b827b]">The result list will appear here.</p></div> :
            results.isLoading ? <div className="space-y-3 p-6"><div className="h-16 animate-pulse rounded-lg bg-[#eae8df]"/><div className="h-16 animate-pulse rounded-lg bg-[#eae8df]"/></div> :
            results.isError ? <div className="p-6 text-sm text-[#7d352d]" role="alert" data-testid="status-admin-search-error">Account search is unavailable. Refine the search or try again.</div> :
            results.data?.length ? results.data.map(account => <button key={account.userId} onClick={() => onSelect(account)} className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[#f4f3ec] sm:px-7" data-testid={`button-select-account-${account.userId}`}><span className="flex min-w-0 items-center gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#e6eee5] text-sm font-bold text-[#315e45]">{(account.name || account.email || '?').slice(0, 1).toUpperCase()}</span><span className="min-w-0"><span className="block truncate font-bold">{account.name || 'Unnamed account'}</span><span className="mt-1 block truncate text-sm text-[#737d75]">{account.email}</span><span className="mono mt-1 block truncate text-[10px] text-[#92978f]">{account.userId}</span></span></span><ChevronRight size={18} className="shrink-0 text-[#738078]"/></button>) :
            <p className="px-6 py-9 text-center text-sm text-[#778078]" data-testid="empty-admin-search">No Pipeyard account matched that search.</p>}
        </div>
      </section>
      <div className="mt-5 flex items-start gap-3 rounded-xl border border-[#e2d6ba] bg-[#f5efdf] p-4 text-sm text-[#695b3c]"><AlertTriangle size={17} className="mt-0.5 shrink-0"/><p>Changes here affect the selected customer’s inventory. Confirm carefully before deleting items, sessions or count lines.</p></div>
    </div></main>
  </div>;
}

type Draft = { vendor: string; sku: string; description: string; expandedDescription: string; unitLength: 10 | 16 | 20 | ''; liftSizes: string; bundleSize: string; idNotes: string; images: string[] };
const emptyDraft = (): Draft => ({ vendor: '', sku: '', description: '', expandedDescription: '', unitLength: '', liftSizes: '', bundleSize: '', idNotes: '', images: [] });
function itemDraft(item?: CatalogItem): Draft {
  return item ? { vendor: item.vendor, sku: item.sku, description: item.description, expandedDescription: item.expandedDescription || '', unitLength: item.unitLength, liftSizes: item.liftSizes.join(', '), bundleSize: String(item.bundleSize ?? ''), idNotes: item.idNotes || '', images: [...item.images] } : emptyDraft();
}
function AdminCatalog({ userId }: { userId: string }) {
  const client = useQueryClient();
  const items = useListYardItems(q(userId), { query: { queryKey: getListYardItemsQueryKey(q(userId)) } });
  const create = useCreateYardItem(), update = useUpdateYardItemForAccount(), remove = useDeleteYardItemForAccount(), upload = useRequestImageUploadUrl();
  const [search, setSearch] = useState(''), [target, setTarget] = useState<CatalogItem | null | 'new'>(null), [draft, setDraft] = useState<Draft>(emptyDraft()), [confirm, setConfirm] = useState<CatalogItem | null>(null), [imageToRemove, setImageToRemove] = useState<number | null>(null), [feedback, setFeedback] = useState(''), [error, setError] = useState(''), [uploading, setUploading] = useState(false);
  const filtered = useMemo(() => filterAdminCatalogItems(items.data ?? [], search), [items.data, search]);
  const invalidate = async () => Promise.all([client.invalidateQueries({ queryKey: getListYardItemsQueryKey(q(userId)) }), client.invalidateQueries({ queryKey: getGetYardSummaryQueryKey(q(userId)) })]);
  const open = (item?: CatalogItem) => { setTarget(item ?? 'new'); setDraft(itemDraft(item)); setError(''); };
  const save = () => {
    const trace = beginProcess('admin-catalog-save'); trace('start');
    if (!draft.vendor.trim() || !draft.sku.trim() || !draft.description.trim() || !draft.unitLength) { trace('blocked', 'validation'); setError('Vendor, SKU, description and stock length are required.'); return; }
    const sizes = draft.liftSizes.split(/[,\s]+/).map(Number).filter(n => Number.isInteger(n) && n > 0 && n <= 10000);
    const bundleSize = parseBundleSize(draft.bundleSize);
    if (bundleSize === undefined) { trace('blocked', 'validation'); setError(bundleSizeError); return; }
    const originalBundleSize = target && target !== 'new' ? target.bundleSize ?? null : null;
    const data: CatalogItemInput = { vendor: draft.vendor.trim(), sku: draft.sku.trim(), description: draft.description.trim(), expandedDescription: draft.expandedDescription.trim() || null, unitLength: draft.unitLength, liftSizes: [...new Set(sizes)], ...(bundleSize !== originalBundleSize && { bundleSize }), idNotes: draft.idNotes.trim() || null, images: draft.images };
    trace('validated');
    const done = async (result: CatalogItem) => {
      processAccepted(trace, result);
      await observeRefresh(trace, client, [getListYardItemsQueryKey(q(userId)), getGetYardSummaryQueryKey(q(userId))], invalidate);
      setTarget(null); setFeedback(target === 'new' ? 'Catalog item created.' : 'Catalog item updated.');
      trace('ui-updated');
    };
    const failed = (error: unknown) => { processFailure(trace, error); setError('Could not save this item. Try again.'); };
    if (target === 'new') create.mutate({ data, params: q(userId) }, { onSuccess: done, onError: failed });
    else if (target) update.mutate({ itemId: target.id, data }, { onSuccess: done, onError: failed });
  };
  useProcessControl('admin-catalog-save', !!target, uploading ? 'storage' : create.isPending || update.isPending ? 'pending' : undefined);
  const removeItem = () => { if (!confirm) return; const item = confirm; remove.mutate({ itemId: item.id }, { onSuccess: async () => { await invalidate(); setConfirm(null); setFeedback('Catalog item deleted.'); }, onError: () => setError('This item could not be deleted. It may be referenced by saved count history.') }); };
  const uploadPhoto = (file?: File) => {
    if (!file) return;
    const trace = beginProcess('photo-transfer'); trace('start');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) { trace('blocked', 'validation'); setError('Choose a JPG, PNG or WEBP image up to 10 MB.'); return; }
    setUploading(true); setError('');
    upload.mutate({ data: { name: file.name, size: file.size, contentType: file.type as 'image/jpeg' | 'image/png' | 'image/webp' }, params: q(userId) }, { onSuccess: async signed => {
      processAccepted(trace, signed); trace('transfer-start');
      try { const response = await fetch(signed.uploadURL, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file }); if (!response.ok) throw new Error(); setDraft(current => ({ ...current, images: [...current.images, signed.objectPath] })); trace('draft-updated', 'draft'); }
      catch { trace('failed', 'storage'); setError('The protected photo did not upload. Please retry.'); } finally { setUploading(false); }
    }, onError: error => { processFailure(trace, error); setUploading(false); setError('Could not prepare the protected photo upload.'); } });
  };
  const protectedPhotoUrl = (path: string) => `/api/storage${path}`;
  return <AdminFrame userId={userId} selected="catalog" title="Account Catalog">
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div><p className="mono text-xs uppercase tracking-[.15em] text-[#718078]">Customer inventory</p><h2 className="brand mt-1 text-2xl font-bold">Catalog items <span className="mono text-base text-[#899188]">{items.data?.length ?? '—'}</span></h2><p className="mt-2 max-w-xl text-sm leading-6 text-[#6c766e]">Manage the lengths, lift sizes and protected reference photos used by this account’s counts.</p></div><button onClick={() => open()} className={`${button} bg-[#315e45] text-white hover:bg-[#274d39]`} data-testid="button-admin-add-item"><Plus size={16}/>Add item</button></div>
    {feedback && <div className="mb-4 flex items-center gap-2 rounded-lg border border-[#c6d5c5] bg-[#edf4eb] px-4 py-3 text-sm font-semibold text-[#315e45]" role="status" data-testid="status-admin-catalog">{feedback}<button className="ml-auto" onClick={() => setFeedback('')} aria-label="Dismiss message" data-testid="button-dismiss-catalog-feedback"><X size={15}/></button></div>}
    <label className="mb-4 block max-w-md text-sm font-semibold">Filter catalog<input className={field} value={search} onChange={e => setSearch(e.target.value)} placeholder="Vendor, SKU or description" data-testid="input-admin-catalog-search"/></label>
    {items.isLoading ? <div className="space-y-3"><div className="h-24 animate-pulse rounded-xl bg-[#e2e0d7]"/><div className="h-24 animate-pulse rounded-xl bg-[#e2e0d7]"/></div> : items.isError ? <AdminMessage title="Catalog unavailable" text="The selected account’s catalog could not be loaded." action={<button onClick={() => items.refetch()} className={`${button} bg-[#315e45] text-white`} data-testid="button-retry-admin-catalog">Retry catalog</button>}/> :
      !items.data?.length ? <div className="rounded-2xl border border-dashed border-[#c9c6bb] bg-[#f7f6f0] px-6 py-12 text-center"><Package size={26} className="mx-auto text-[#55705e]"/><h3 className="brand mt-3 text-xl font-bold">This catalog is empty.</h3><p className="mt-2 text-sm text-[#69746d]">Add this account’s first stock item.</p><button onClick={() => open()} className={`${button} mt-5 bg-[#315e45] text-white`} data-testid="button-admin-empty-add"><Plus size={15}/>Add catalog item</button></div> :
       filtered.length ? <div className="space-y-3">{filtered.map(item => <AdminCatalogItemCard key={item.id} item={item} onEdit={() => open(item)} onDelete={() => { setConfirm(item); setError(''); }} imageUrl={protectedPhotoUrl}/>)}</div> : <div className="rounded-xl border border-dashed border-[#d1cec3] p-8 text-center"><p className="font-semibold">No items match this filter.</p><button className="mt-2 text-sm font-bold text-[#315e45]" onClick={() => setSearch('')} data-testid="button-admin-clear-filter">Clear filter</button></div>}
    {target && <Dialog title={target === 'new' ? 'Add catalog item' : 'Edit catalog item'} close={() => setTarget(null)}><div className="grid gap-3 sm:grid-cols-2">
       <CatalogBundleFields prefix="admin-item" value={draft.bundleSize} onChange={bundleSize => setDraft({ ...draft, bundleSize })} length={draft.unitLength} inputClassName={field}/>
       <label className="text-sm font-semibold">Vendor<input className={field} value={draft.vendor} onChange={e => setDraft({ ...draft, vendor: e.target.value })} data-testid="input-admin-vendor"/></label><label className="text-sm font-semibold">SKU<input className={field} value={draft.sku} onChange={e => setDraft({ ...draft, sku: e.target.value })} data-testid="input-admin-sku"/></label><label className="text-sm font-semibold sm:col-span-2">Description<input className={field} value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} data-testid="input-admin-description"/></label><label className="text-sm font-semibold sm:col-span-2">Expanded description<textarea className={field} rows={2} value={draft.expandedDescription} onChange={e => setDraft({ ...draft, expandedDescription: e.target.value })} data-testid="input-admin-expanded-description"/></label><label className="text-sm font-semibold">Unit length<select className={field} value={draft.unitLength} onChange={e => setDraft({ ...draft, unitLength: e.target.value ? Number(e.target.value) as 10 | 16 | 20 : '' })} data-testid="select-admin-unit-length"><option value="">Choose stock length</option><option value={10}>10 ft</option><option value={16}>16 ft</option><option value={20}>20 ft</option></select></label><label className="text-sm font-semibold">Lift sizes<input className={field} value={draft.liftSizes} onChange={e => setDraft({ ...draft, liftSizes: e.target.value })} placeholder="e.g. 25, 50" data-testid="input-admin-lift-sizes"/></label><label className="text-sm font-semibold sm:col-span-2">Identification notes<textarea className={field} rows={2} value={draft.idNotes} onChange={e => setDraft({ ...draft, idNotes: e.target.value })} data-testid="input-admin-id-notes"/></label>
       <div className="sm:col-span-2"><label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#d8d5ca] bg-[#f8f7f1] px-3 py-2 text-sm font-bold"><ImageIcon size={15}/>{uploading ? 'Uploading…' : 'Add protected photo'}<input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading} onChange={e => uploadPhoto(e.target.files?.[0])} data-testid="input-admin-photo"/></label><p className="mt-1 text-xs text-[#788079]">JPG, PNG or WEBP · up to 10 MB</p><div className="mt-3 flex flex-wrap gap-2">{draft.images.map((image, index) => <span key={`${image}-${index}`} className="flex items-center gap-2 rounded-lg bg-[#e9eee6] px-2 py-1 text-xs"><img src={protectedPhotoUrl(image)} alt="" className="h-8 w-10 rounded object-cover"/><span className="max-w-[150px] truncate">{image.split('/').at(-1)}</span><button onClick={() => setImageToRemove(index)} aria-label="Remove photo" data-testid={`button-remove-admin-photo-${index}`}><X size={14}/></button></span>)}</div></div>
    </div>{error && <p className="mt-4 text-sm text-[#9b3d33]" role="alert" data-testid="status-admin-item-error">{error}</p>}<div className="mt-6 flex justify-end gap-2"><button className={`${button} border border-[#d8d5ca]`} onClick={() => setTarget(null)} data-testid="button-cancel-admin-item">Cancel</button><button className={`${button} bg-[#315e45] text-white`} onClick={save} disabled={create.isPending || update.isPending || uploading} data-testid="button-save-admin-item">{create.isPending || update.isPending ? 'Saving…' : 'Save item'}</button></div></Dialog>}
    {confirm && <Confirm title="Delete this catalog item?" description={`This will remove ${confirm.vendor} ${confirm.sku} from ${confirm.description}. This action affects another user's data.`} busy={remove.isPending} error={error} confirm={() => { setError(''); removeItem(); }} close={() => setConfirm(null)} testId="button-confirm-delete-admin-item"/>}
     {imageToRemove !== null && <Confirm title="Remove this protected photo?" description="This removes the photo reference from the selected account’s catalog item. It does not delete the stored image file." busy={false} error="" confirm={() => { setDraft(current => ({ ...current, images: current.images.filter((_, index) => index !== imageToRemove) })); setImageToRemove(null); }} close={() => setImageToRemove(null)} testId="button-confirm-remove-admin-photo" confirmLabel="Remove photo"/>}
  </AdminFrame>;
}

function AdminCatalogItemCard({ item, onEdit, onDelete, imageUrl }: {
  item: CatalogItem;
  onEdit: () => void;
  onDelete: () => void;
  imageUrl: (path: string) => string;
}) {
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const detailsId = `admin-catalog-details-${item.id}`;
  const descriptionBullets = (item.expandedDescription ?? '')
    .split(/\r?\n+/)
    .flatMap(line => line.trim().replace(/^(?:[-*•]\s*)+/, '').split(/(?<=[.!?])\s+(?=[A-Z“"'(])/u))
    .map(detail => detail.trim())
    .filter(Boolean);

  return <article className="rounded-xl border border-[#dedbd1] bg-[#fbfaf6] p-4 sm:p-5" data-testid={`card-admin-item-${item.id}`}>
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2"><span className="mono text-xs font-semibold text-[#9b6d29]">{item.vendor}</span><span className="rounded bg-[#e9eee6] px-2 py-0.5 mono text-[11px]">{item.sku}</span></div>
        <h3 className="mt-2 font-bold">{item.description}</h3>
        {descriptionBullets.length > 0 && <div className="mt-1">
          <button type="button" aria-expanded={detailsExpanded} aria-controls={detailsId}
            aria-label={`${detailsExpanded ? 'Hide' : 'Show'} expanded details for ${item.description}`}
            onClick={() => setDetailsExpanded(expanded => !expanded)}
            className="inline-flex min-h-11 items-center gap-1 text-left text-sm font-semibold text-[#58635d] underline decoration-[#b8c3b6] underline-offset-2 hover:text-[#315e45] focus-visible:rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#315e45]"
            data-testid={`button-admin-item-description-${item.id}`}>
            Expanded details <ChevronDown size={15} aria-hidden="true" className={`transition-transform ${detailsExpanded ? 'rotate-180' : ''}`}/>
          </button>
          <ul id={detailsId} aria-label={`Expanded details for ${item.vendor} ${item.sku}`} hidden={!detailsExpanded}
            className="mt-1 list-disc space-y-1 pl-5 text-xs leading-5 text-[#717b73]"
            data-testid={`admin-expanded-description-${item.id}`}>
            {descriptionBullets.map((detail, index) => <li key={`${index}-${detail}`}>{detail}</li>)}
          </ul>
        </div>}
        <p className="mt-3 text-xs text-[#6f7971]"><span className="mono">{item.unitLength} ft</span> per piece · lifts {item.liftSizes.length ? item.liftSizes.join(', ') : 'not specified'}</p>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-xs"><CatalogBundleDetails item={item}/></div>
        {item.idNotes && <p className="mt-2 text-xs text-[#777c73]">ID notes: {item.idNotes}</p>}
      </div>
      <div className="flex shrink-0 gap-2">
        <button className={`${button} border border-[#d8d5ca] bg-[#f8f7f1] text-[#35443b]`} onClick={onEdit} data-testid={`button-admin-edit-item-${item.id}`}>Edit</button>
        <button className={`${button} border border-[#e4c7bc] bg-[#fbf1ed] text-[#8b3d32]`} onClick={onDelete} data-testid={`button-admin-delete-item-${item.id}`}><Trash2 size={15}/>Delete</button>
      </div>
    </div>
    {item.images.length > 0 && <div className="mt-4 border-t border-[#e9e6de] pt-4"><p className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#737d75]"><ImageIcon size={14}/>Protected reference photos</p><div className="flex flex-wrap gap-3">{item.images.map((image, index) => <a key={`${image}-${index}`} href={imageUrl(image)} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-[#d8d5ca] bg-[#efeee8]" data-testid={`link-admin-photo-${item.id}-${index}`}><img src={imageUrl(image)} alt={`${item.description} reference ${index + 1}`} className="h-24 w-32 object-cover" data-testid={`img-admin-photo-${item.id}-${index}`}/></a>)}</div></div>}
  </article>;
}

function AdminSessions({ userId }: { userId: string }) {
  const client = useQueryClient(), [, setLocation] = useLocation(), list = useListCountSessions(q(userId), { query: { queryKey: getListCountSessionsQueryKey(q(userId)) } }), summary = useGetYardSummary(q(userId), { query: { queryKey: getGetYardSummaryQueryKey(q(userId)) } });
  const create = useCreateCountSession(); const [newOpen, setNewOpen] = useState(false), [title, setTitle] = useState(''), [date, setDate] = useState(new Date().toISOString().slice(0, 10)), [countMethod, setCountMethod] = useState<CountSessionInput['countMethod']>('primary_only'), [areaNames, setAreaNames] = useState(['']), [error, setError] = useState(''), [notice, setNotice] = useState('');
  useProcessControl('session-save', newOpen, create.isPending ? 'pending' : undefined);
  const makeSession = () => {
    const trace = beginProcess('session-save');
    trace('start');
    const normalizedAreas = areaNames.map(name => name.trim()).filter(Boolean);
    if (!title.trim()) { trace('blocked', 'validation'); setError('Enter a session title.'); return; }
    if (countMethod === 'areas_first' && !normalizedAreas.length) { trace('blocked', 'validation'); setError('Add at least one area.'); return; }
    if (normalizedAreas.length > 20 || new Set(normalizedAreas.map(name => name.toLocaleLowerCase())).size !== normalizedAreas.length) { trace('blocked', 'validation'); setError('Area names must be distinct, with no more than 20 areas.'); return; }
    trace('validated');
    const data: CountSessionInput = { title: title.trim(), countDate: date, countMethod, ...(countMethod === 'areas_first' ? { areaNames: normalizedAreas } : {}) };
    create.mutate({ data, params: q(userId) }, { onSuccess: async session => {
      processAccepted(trace, session);
      await invalidateForProcess(trace, client, getListCountSessionsQueryKey(q(userId)), getGetYardSummaryQueryKey(q(userId)));
      setNewOpen(false); setTitle(''); setCountMethod('primary_only'); setAreaNames(['']); setError(''); setNotice('Count session created.'); setLocation(`/admin/${encodeURIComponent(userId)}/sessions/${session.id}`);
      trace('ui-updated');
    }, onError: cause => { processFailure(trace, cause); setError('The count session could not be created.'); } });
  };
  return <AdminFrame userId={userId} selected="sessions" title="Account Count Sessions">
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4"><div><p className="mono text-xs uppercase tracking-[.15em] text-[#718078]">Customer inventory history</p><h2 className="brand mt-1 text-2xl font-bold">Count sessions <span className="mono text-base text-[#899188]">{list.data?.length ?? '—'}</span></h2><p className="mt-2 text-sm text-[#6c766e]">Review session totals, resume counts, or create a session for this account.</p></div><button className={`${button} bg-[#315e45] text-white`} onClick={() => { setNewOpen(true); setError(''); setCountMethod('primary_only'); setAreaNames(['']); }} data-testid="button-admin-new-session"><Plus size={16}/>New session</button></div>
    {summary.isLoading ? <div className="mb-6 grid gap-3 sm:grid-cols-3"><div className="h-24 animate-pulse rounded-xl bg-[#e2e0d7]"/><div className="h-24 animate-pulse rounded-xl bg-[#e2e0d7]"/><div className="h-24 animate-pulse rounded-xl bg-[#e2e0d7]"/></div> : summary.isError ? <p className="mb-6 rounded-lg border border-[#d9b8ae] bg-[#fbf1ed] p-4 text-sm text-[#7d352d]" role="alert" data-testid="status-admin-summary-error">Yard totals are unavailable. <button onClick={() => summary.refetch()} className="font-bold underline" data-testid="button-retry-admin-summary">Retry</button></p> : <div className="mb-7 grid gap-3 sm:grid-cols-3"><SummaryMetric label="Catalog items" value={fmt(summary.data?.catalogItemCount ?? 0)}/><SummaryMetric label="Active sessions" value={fmt(summary.data?.activeSessionCount ?? 0)}/><SummaryMetric label="Pieces on record" value={fmt(summary.data?.totalPieces ?? 0)} accent/></div>}
    {notice && <p className="mb-4 rounded-lg bg-[#edf4eb] px-4 py-3 text-sm font-semibold text-[#315e45]" role="status" data-testid="status-admin-session-list">{notice}</p>}
    {list.isLoading ? <div className="space-y-3"><div className="h-24 animate-pulse rounded-xl bg-[#e2e0d7]"/><div className="h-24 animate-pulse rounded-xl bg-[#e2e0d7]"/></div> : list.isError ? <AdminMessage title="Sessions unavailable" text="The selected account’s saved counts could not be loaded." action={<button className={`${button} bg-[#315e45] text-white`} onClick={() => list.refetch()} data-testid="button-retry-admin-sessions">Retry sessions</button>}/> : !list.data?.length ? <div className="rounded-2xl border border-dashed border-[#c9c6bb] bg-[#f7f6f0] px-6 py-12 text-center"><ClipboardList size={25} className="mx-auto text-[#55705e]"/><h3 className="brand mt-3 text-xl font-bold">No saved count sessions.</h3><p className="mt-2 text-sm text-[#69746d]">Create the first session for this account.</p></div> : <div className="space-y-3">{list.data.map(session => <Link key={session.id} href={`/admin/${encodeURIComponent(userId)}/sessions/${session.id}`} className="group flex flex-col gap-3 rounded-xl border border-[#dedbd1] bg-[#fbfaf6] px-4 py-4 no-underline transition-colors hover:border-[#b8c3b6] sm:flex-row sm:items-center sm:justify-between sm:px-5" data-testid={`link-admin-session-${session.id}`}><div><p className="font-bold">{session.title}</p><p className="mt-1 text-xs text-[#788079]">{dateText(session.countDate)} · {session.status === 'completed' ? 'Complete' : 'In progress'}</p></div><div className="flex items-center justify-between gap-5 sm:justify-end"><div className="text-right"><p className="mono text-sm font-semibold">{fmt(session.totalPieces)} pieces</p><p className="mono mt-1 text-xs text-[#788079]">{fmt(session.totalLinearFeet)} ft · {session.countedItemCount}/{session.catalogItemCount} items counted</p></div><ChevronRight size={17} className="text-[#436a4e] group-hover:translate-x-0.5"/></div></Link>)}</div>}
    {newOpen && <Dialog title="Create count session" close={() => setNewOpen(false)}><label className="block text-sm font-semibold">Session title<input className={field} value={title} onChange={e => setTitle(e.target.value)} placeholder="North yard — morning count" data-testid="input-admin-session-title"/></label><label className="mt-4 block text-sm font-semibold">Count date<input className={field} type="date" value={date} onChange={e => setDate(e.target.value)} data-testid="input-admin-session-date"/></label><fieldset className="mt-4"><legend className="mb-2 text-sm font-semibold">Count method</legend><label className="flex cursor-pointer items-start gap-2 rounded-lg border border-[#d8d5ca] p-3 text-sm"><input type="radio" name="admin-count-method" checked={countMethod === 'primary_only'} onChange={() => setCountMethod('primary_only')} data-testid="radio-admin-primary-only"/><span><strong>Primary location</strong><span className="block text-xs text-[#788079]">Count stock in one location.</span></span></label><label className="mt-2 flex cursor-pointer items-start gap-2 rounded-lg border border-[#d8d5ca] p-3 text-sm"><input type="radio" name="admin-count-method" checked={countMethod === 'areas_first'} onChange={() => setCountMethod('areas_first')} data-testid="radio-admin-areas-first"/><span><strong>Areas first, then primary</strong><span className="block text-xs text-[#788079]">Name the secondary areas to count before the primary location.</span></span></label></fieldset>{countMethod === 'areas_first' && <div className="mt-4 space-y-2"><p className="text-sm font-semibold">Areas</p>{areaNames.map((name, index) => <div key={index} className="flex gap-2"><input className={field} value={name} maxLength={80} onChange={event => setAreaNames(current => current.map((area, currentIndex) => currentIndex === index ? event.target.value : area))} placeholder={`Area ${index + 1}`} aria-label={`Area ${index + 1} name`} data-testid={`input-admin-area-${index}`}/>{areaNames.length > 1 && <button type="button" className={`${button} border border-[#d8d5ca]`} onClick={() => setAreaNames(current => current.filter((_, currentIndex) => currentIndex !== index))} aria-label={`Remove area ${index + 1}`} data-testid={`button-admin-remove-area-${index}`}><X size={14}/></button>}</div>)}{areaNames.length < 20 && <button type="button" className="text-sm font-bold text-[#315e45]" onClick={() => setAreaNames(current => [...current, ''])} data-testid="button-admin-add-area"><Plus size={14} className="mr-1 inline"/>Add area</button>}</div>}{error && <p className="mt-3 text-sm text-[#9b3d33]" role="alert" data-testid="status-admin-session-create-error">{error}</p>}<div className="mt-5 flex justify-end gap-2"><button className={`${button} border border-[#d8d5ca]`} onClick={() => setNewOpen(false)} data-testid="button-cancel-admin-session">Cancel</button><button className={`${button} bg-[#315e45] text-white`} onClick={makeSession} disabled={create.isPending} data-testid="button-create-admin-session">{create.isPending ? 'Creating…' : 'Create session'}</button></div></Dialog>}
  </AdminFrame>;
}

function SummaryMetric({ label, value, accent }: { label: string; value: string; accent?: boolean }) { return <div className={`rounded-xl border p-4 ${accent ? 'border-[#345c47] bg-[#2d493c] text-[#f6f2e8]' : 'border-[#dedbd1] bg-[#fbfaf6]'}`}><p className={`text-xs font-semibold uppercase tracking-[.12em] ${accent ? 'text-[#c5d6c7]' : 'text-[#788079]'}`}>{label}</p><p className={`mono mt-2 text-2xl font-semibold ${accent ? 'text-[#f5c76c]' : ''}`}>{value}</p></div>; }

function AdminSession({ userId, sessionId }: { userId: string; sessionId: string }) {
  const client = useQueryClient(), accountKey = detailKey(sessionId, userId);
  const detail = useGetCountSessionForAccount(sessionId, { query: { enabled: !!sessionId, queryKey: accountKey } });
  const items = useListYardItems(q(userId), { query: { queryKey: getListYardItemsQueryKey(q(userId)) } });
  const update = useUpdateCountSessionForAccount(), remove = useDeleteCountSessionForAccount(), saveLine = useSaveCountLineForAccount(), saveLocationLine = useSaveLocationCountLineForAccount(), deleteLine = useDeleteCountLineForAccount(), deleteLocationLine = useDeleteLocationCountLineForAccount();
  const [, setLocation] = useLocation();
  const [editing, setEditing] = useState(false), [title, setTitle] = useState(''), [confirmDelete, setConfirmDelete] = useState(false), [lineToDelete, setLineToDelete] = useState<{ locationId: string | null; itemId: string } | null>(null), [feedback, setFeedback] = useState(''), [error, setError] = useState('');
  const invalidate = async () => Promise.all([client.invalidateQueries({ queryKey: accountKey }), client.invalidateQueries({ queryKey: getListCountSessionsQueryKey(q(userId)) }), client.invalidateQueries({ queryKey: getGetYardSummaryQueryKey(q(userId)) })]);
  const tracedInvalidate = (trace: ProcessTrace) => observeRefresh(trace, client, [accountKey,
    getListCountSessionsQueryKey(q(userId)), getGetYardSummaryQueryKey(q(userId))], invalidate);
  const updateSession = (status: 'in_progress' | 'completed') => {
    const trace = beginProcess('session-save'); trace('start');
    if (!detail.data) { trace('blocked', 'not-ready'); return; }
    update.mutate({ sessionId, data: { title: title.trim() || detail.data.title, status } }, {
      onSuccess: async result => { processAccepted(trace, result); await tracedInvalidate(trace); setEditing(false); setFeedback(status === 'completed' ? 'Session marked complete.' : 'Session updated.'); trace('ui-updated'); },
      onError: error => { processFailure(trace, error); setError('The session could not be updated.'); },
    });
  };
  useProcessControl('session-save', !!detail.data && editing, update.isPending ? 'pending' : undefined);
  const removeSession = () => remove.mutate({ sessionId }, { onSuccess: async () => { await Promise.all([client.invalidateQueries({ queryKey: getListCountSessionsQueryKey(q(userId)) }), client.invalidateQueries({ queryKey: getGetYardSummaryQueryKey(q(userId)) })]); setConfirmDelete(false); setLocation(`/admin/${encodeURIComponent(userId)}/sessions`); }, onError: () => setError('The session could not be deleted.') });
  if (detail.isLoading || items.isLoading) return <AdminFrame userId={userId} selected="sessions" title="Count Session"><div className="space-y-3"><div className="h-28 animate-pulse rounded-xl bg-[#e2e0d7]"/><div className="h-48 animate-pulse rounded-xl bg-[#e2e0d7]"/></div></AdminFrame>;
  if (detail.isError || items.isError || !detail.data) return <AdminFrame userId={userId} selected="sessions" title="Count Session"><AdminMessage title="Count details unavailable" text="This session could not be loaded for the selected account." action={<button onClick={() => detail.refetch()} className={`${button} bg-[#315e45] text-white`} data-testid="button-retry-admin-session">Retry session</button>}/></AdminFrame>;
  const lineFor = (locationId: string | null, itemId: string) => detail.data.lines.find(line => line.locationId === locationId && line.itemId === itemId);
  const totalPieces = detail.data.lines.reduce((sum, line) => sum + line.totalPieces, 0), totalFeet = detail.data.lines.reduce((sum, line) => sum + line.totalLinearFeet, 0);
  const countedItems = new Set(detail.data.lines.filter(line => line.totalPieces > 0).map(line => line.itemId)).size;
  const locations = detail.data.locations;
  const saveCount = (locationId: string | null, itemId: string, data: CountLineInput, trace: ProcessTrace) => {
    setError('');
    const callbacks = { onSuccess: async (result: CountLine) => { processAccepted(trace, result); await tracedInvalidate(trace); setFeedback('Count line saved; session totals refreshed.'); trace('ui-updated'); }, onError: (error: unknown) => { processFailure(trace, error); setError('Could not save this count line.'); } };
    if (locationId) saveLocationLine.mutate({ sessionId, locationId, itemId, data }, callbacks);
    else saveLine.mutate({ sessionId, itemId, data }, callbacks);
  };
  const removeLine = (locationId: string | null, itemId: string) => { setLineToDelete({ locationId, itemId }); setError(''); };
  const confirmRemoveLine = () => {
    if (!lineToDelete) return;
    const { locationId, itemId } = lineToDelete;
    const callbacks = { onSuccess: async () => { await invalidate(); setLineToDelete(null); setFeedback('Count line deleted and totals refreshed.'); }, onError: () => setError('Could not delete this count line.') };
    if (locationId) deleteLocationLine.mutate({ sessionId, locationId, itemId }, callbacks);
    else deleteLine.mutate({ sessionId, itemId }, callbacks);
  };
  return <AdminFrame userId={userId} selected="sessions" title="Count Session">
    <Link href={`/admin/${encodeURIComponent(userId)}/sessions`} className="mb-5 inline-flex items-center gap-2 text-sm font-bold text-[#45644d]" data-testid="link-back-admin-sessions"><ArrowLeft size={15}/>All sessions</Link>
    {feedback && <div className="mb-4 rounded-lg border border-[#c6d5c5] bg-[#edf4eb] px-4 py-3 text-sm font-semibold text-[#315e45]" role="status" data-testid="status-admin-session-feedback">{feedback}</div>}
    {error && <div className="mb-4 rounded-lg border border-[#d9b8ae] bg-[#fbf1ed] px-4 py-3 text-sm text-[#7d352d]" role="alert" data-testid="status-admin-session-error">{error}</div>}
    <section className="rounded-2xl border border-[#dedbd1] bg-[#fbfaf6] p-5 sm:p-7"><div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0 flex-1">{editing ? <label className="block text-sm font-semibold">Session title<input className={field} value={title} onChange={e => setTitle(e.target.value)} data-testid="input-admin-edit-session-title"/></label> : <><p className="mono text-xs uppercase tracking-[.15em] text-[#718078]">{detail.data.status === 'completed' ? 'Completed count' : 'In progress'} · {dateText(detail.data.countDate)}</p><h2 className="brand mt-2 text-2xl font-bold sm:text-3xl" data-testid="text-admin-session-title">{detail.data.title}</h2></>}<p className="mt-2 text-sm text-[#737d75]">Account session · server-verified owner context</p></div><div className="flex flex-wrap gap-2"><button className={`${button} border border-[#d8d5ca] bg-[#f8f7f1]`} onClick={() => { setTitle(detail.data!.title); setEditing(v => !v); }} data-testid="button-admin-edit-session">{editing ? 'Cancel edit' : 'Edit title'}</button>{editing && <button className={`${button} bg-[#315e45] text-white`} onClick={() => updateSession(detail.data!.status)} disabled={update.isPending} data-testid="button-save-admin-session">{update.isPending ? 'Saving…' : 'Save title'}</button>}<button className={`${button} border border-[#e4c7bc] bg-[#fbf1ed] text-[#8b3d32]`} onClick={() => setConfirmDelete(true)} data-testid="button-admin-delete-session"><Trash2 size={15}/>Delete session</button></div></div>
      <div className="mt-6 grid gap-3 sm:grid-cols-4"><SummaryMetric label="Combined pieces" value={fmt(totalPieces)} accent/><SummaryMetric label="Combined linear feet" value={fmt(totalFeet)}/><SummaryMetric label="Items counted" value={`${countedItems} / ${items.data?.length ?? 0}`}/><SummaryMetric label="Count locations" value={fmt(locations.length)}/></div>
      <div className="mt-5 flex flex-wrap gap-2"><button className={`${button} ${detail.data.status === 'completed' ? 'border border-[#d8d5ca] bg-[#f8f7f1]' : 'bg-[#315e45] text-white'}`} onClick={() => updateSession(detail.data!.status === 'completed' ? 'in_progress' : 'completed')} disabled={update.isPending} data-testid="button-admin-toggle-session-status">{detail.data.status === 'completed' ? 'Reopen session' : 'Mark complete'}</button></div>
    </section>
    <div className="mb-3 mt-8"><h3 className="brand text-xl font-bold">Counts by location</h3><p className="mt-1 text-sm text-[#6c766e]">Each location keeps its own item counts and subtotals. Completed sessions are read-only.</p></div>
    {!items.data?.length ? <div className="rounded-xl border border-dashed border-[#d1cec3] p-7 text-center text-sm text-[#788079]">This account has no catalog items to count.</div> : <div className="space-y-6">{locations.map(location => {
      const locationLines = detail.data!.lines.filter(line => line.locationId === location.id);
      const locationPieces = locationLines.reduce((sum, line) => sum + line.totalPieces, 0);
      const locationFeet = locationLines.reduce((sum, line) => sum + line.totalLinearFeet, 0);
      return <section key={location.id ?? 'legacy-primary'} className="rounded-xl border border-[#dedbd1] bg-[#f7f6f0] p-4" data-testid={`admin-location-${location.id ?? 'primary'}`}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><div><h4 className="font-bold">{location.name}</h4><p className="mono mt-1 text-xs text-[#788079]">{fmt(locationPieces)} pieces · {fmt(locationFeet)} linear feet</p></div><span className="rounded-full bg-[#e8eee5] px-2.5 py-1 text-xs font-bold text-[#315e45]">{location.kind === 'primary' ? 'Primary location' : 'Area'}</span></div>
        <div className="space-y-3">{items.data!.map(item => <AdminCountLine key={`${location.id ?? 'legacy'}-${item.id}`} item={item} line={lineFor(location.id, item.id)} locationId={location.id} locationName={location.name} readOnly={detail.data!.status === 'completed'} onSave={(data, trace) => saveCount(location.id, item.id, data, trace)} onDelete={() => removeLine(location.id, item.id)}/>)}</div>
        {locationLines.some(line => !items.data?.some(item => item.id === line.itemId)) && <div className="mt-4 border-t border-[#ddd9cc] pt-3"><p className="text-sm font-bold">Lines for removed catalog items</p><div className="mt-2 space-y-2">{locationLines.filter(line => !items.data?.some(item => item.id === line.itemId)).map(line => <OrphanLine key={`${location.id}-${line.itemId}`} line={line} onDelete={() => removeLine(location.id, line.itemId)}/>)}</div></div>}
      </section>;
    })}</div>}
    {confirmDelete && <Confirm title="Delete this count session?" description={`“${detail.data.title}” and all its count lines will be permanently removed from another user's account.`} busy={remove.isPending} error={error} confirm={removeSession} close={() => setConfirmDelete(false)} testId="button-confirm-delete-admin-session"/>}
    {lineToDelete && <Confirm title="Delete this count line?" description="This count line and its contribution to the session totals will be removed from another user's account." busy={deleteLine.isPending || deleteLocationLine.isPending} error={error} confirm={confirmRemoveLine} close={() => setLineToDelete(null)} testId="button-confirm-delete-admin-line"/>}
  </AdminFrame>;
}

function AdminCountLine({ item, line, locationId, locationName, readOnly, onSave, onDelete }: { item: CatalogItem; line?: CountLine; locationId: string | null; locationName: string; readOnly: boolean; onSave: (data: CountLineInput, trace: ProcessTrace) => void; onDelete: () => void }) {
  const [primarySingles, setPrimarySingles] = useState(line ? String(line.primarySingles) : '');
  const [bundleEnabled, setBundleEnabled] = useState(!!line?.primaryBundleCount);
  const [bundleCount, setBundleCount] = useState(line?.primaryBundleCount ? String(line.primaryBundleCount) : '');
  const [bundleSize, setBundleSize] = useState<5 | 10 | ''>(line?.primaryBundleCount ? line.primaryBundleSize : '');
  const [overstockSingles, setOverstockSingles] = useState(line ? String(line.overstockSingles) : '');
  const [damagedSingles, setDamagedSingles] = useState(line ? String(line.damagedSingles ?? 0) : '');
  const [lifts, setLifts] = useState((line?.overstockLifts ?? []).map(lift => `${lift.piecesPerLift}:${lift.liftCount}`).join(', '));
  const [validationError, setValidationError] = useState('');
  useEffect(() => {
    setPrimarySingles(line ? String(line.primarySingles) : '');
    setBundleEnabled(!!line?.primaryBundleCount);
    setBundleCount(line?.primaryBundleCount ? String(line.primaryBundleCount) : '');
    setBundleSize(line?.primaryBundleCount ? line.primaryBundleSize : '');
    setOverstockSingles(line ? String(line.overstockSingles) : '');
    setDamagedSingles(line ? String(line.damagedSingles ?? 0) : '');
    setLifts((line?.overstockLifts ?? []).map(lift => `${lift.piecesPerLift}:${lift.liftCount}`).join(', '));
  }, [line]);
  const liftParts = lifts.split(',').map(pair => pair.trim()).filter(Boolean);
  const parsed = liftParts.map(pair => {
    const [piecesPerLiftText, liftCountText, ...extra] = pair.split(':').map(value => value.trim());
    return { piecesPerLift: Number(piecesPerLiftText), liftCount: Number(liftCountText), invalid: extra.length > 0 || !piecesPerLiftText || !liftCountText };
  });
  const validLifts = parsed.every(lift => !lift.invalid && Number.isInteger(lift.piecesPerLift) && lift.piecesPerLift > 0 && Number.isInteger(lift.liftCount) && lift.liftCount >= 0 && lift.liftCount <= 1000000);
  const data: CountLineInput = {
    primarySingles: Number(primarySingles) || 0,
    primaryBundleCount: bundleEnabled ? Number(bundleCount) || 0 : 0,
    primaryBundleSize: bundleSize === 5 || bundleSize === 10 ? bundleSize : line?.primaryBundleSize ?? 5,
    overstockSingles: Number(overstockSingles) || 0,
    overstockLifts: parsed.map(({ piecesPerLift, liftCount }) => ({ piecesPerLift, liftCount })),
    damagedSingles: Number(damagedSingles) || 0,
    entryNote: line?.entryNote ?? '',
    entryPhotos: [...(line?.entryPhotos ?? [])],
  };
  const preview = data.primarySingles + (bundleEnabled && bundleSize ? data.primaryBundleCount * data.primaryBundleSize : 0) + data.overstockSingles + parsed.reduce((sum, lift) => sum + lift.piecesPerLift * lift.liftCount, 0) + data.damagedSingles;
  const rowId = `${locationId ?? 'legacy-primary'}-${item.id}`;
  const save = () => {
    const trace = beginProcess('admin-count-save'); trace('start');
    if (!primarySingles) { trace('blocked', 'validation'); setValidationError('Enter the primary-location piece count. Use 0 if there are none.'); return; }
    if (bundleEnabled && (!bundleSize || !bundleCount)) { trace('blocked', 'validation'); setValidationError(!bundleSize ? 'Choose a bundle size.' : 'Enter the bundle count. Use 0 if there are none.'); return; }
    if (!validLifts) { trace('blocked', 'validation'); setValidationError('Enter lift quantities as pieces per lift: quantity, for example 50:2.'); return; }
    setValidationError('');
    trace('validated');
    onSave(data, trace);
  };
  return <article className="rounded-xl border border-[#dedbd1] bg-[#fbfaf6] p-4 sm:p-5" data-testid={`card-admin-count-line-${rowId}`}><div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div><p className="mono text-[11px] font-semibold uppercase tracking-wide text-[#9b6d29]">{item.vendor} · {item.sku}</p><h4 className="mt-1 font-bold">{item.description}</h4><p className="mt-1 text-xs text-[#788079]">{locationName} · {item.unitLength} ft / piece{line ? ` · saved ${fmt(line.totalPieces)} pieces · ${fmt(line.totalLinearFeet)} ft` : ' · not counted yet'}</p></div><div className="flex items-center gap-2"><span className="mono rounded-md bg-[#e9eee6] px-2.5 py-1.5 text-xs font-bold text-[#315e45]">{fmt(preview)} pcs preview</span>{line && !readOnly && <button onClick={onDelete} className="rounded-lg border border-[#e4c7bc] bg-[#fbf1ed] p-2 text-[#8b3d32]" aria-label={`Delete count line for ${item.sku} at ${locationName}`} data-testid={`button-delete-admin-line-${rowId}`}><Trash2 size={15}/></button>}</div></div>
    <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5"><NumericField label="Primary singles" value={primarySingles} setValue={setPrimarySingles} id={`admin-primary-singles-${rowId}`} disabled={readOnly}/><div><label className="inline-flex items-center gap-2 text-xs font-semibold text-[#66736b]"><input type="checkbox" checked={bundleEnabled} disabled={readOnly} onChange={e => { const enabled=e.target.checked; if (!enabled && Number(bundleCount)>0 && !window.confirm('Disable this bundle count? Its quantity will be cleared.')) return; setBundleEnabled(enabled); if (!enabled) { setBundleCount(''); setBundleSize(''); } }} data-testid={`checkbox-admin-bundles-${rowId}`}/>Count bundles</label>{bundleEnabled && <><label className="mt-2 block text-xs font-semibold text-[#66736b]">Bundle size<select className={field} disabled={readOnly} value={bundleSize} onChange={e => setBundleSize(e.target.value ? Number(e.target.value) as 5 | 10 : '')} data-testid={`select-admin-bundle-size-${rowId}`}><option value="">Choose size</option><option value={5}>5 pieces</option><option value={10}>10 pieces</option></select></label><NumericField label="Bundle count" value={bundleCount} setValue={setBundleCount} id={`admin-bundles-${rowId}`} disabled={readOnly}/></>}</div><NumericField label="Other loose pieces" value={overstockSingles} setValue={setOverstockSingles} id={`admin-overstock-singles-${rowId}`} disabled={readOnly}/><label className="text-xs font-semibold text-[#66736b] lg:col-span-2">Overstock lifts <input className={field} disabled={readOnly} value={lifts} onChange={e => setLifts(e.target.value)} placeholder="pieces per lift: lift count" data-testid={`input-admin-overstock-lifts-${rowId}`}/><span className="mt-1 block font-normal">Example: 50:2, 100:1</span></label><NumericField label="Damaged singles" value={damagedSingles} setValue={setDamagedSingles} id={`admin-damaged-singles-${rowId}`} disabled={readOnly}/></div>
    {!readOnly && validationError && <p className="mt-3 text-sm text-[#9b3d33]" role="alert">{validationError}</p>}
    {!readOnly && <div className="mt-4 flex justify-end"><button onClick={save} className={`${button} bg-[#315e45] text-white`} data-testid={`button-save-admin-line-${rowId}`}><Check size={15}/>{line ? 'Save count line' : 'Save count'}</button></div>}
  </article>;
}
function NumericField({ label, value, setValue, id, disabled = false }: { label: string; value: string; setValue: (value: string) => void; id: string; disabled?: boolean }) { return <label className="text-xs font-semibold text-[#66736b]">{label}<input className={field} type="number" inputMode="numeric" min="0" max="1000000" step="1" disabled={disabled} value={value} onChange={e => setValue(e.target.value)} data-testid={id}/></label>; }
function OrphanLine({ line, onDelete }: { line: CountLine; onDelete: () => void }) { return <div className="flex items-center justify-between gap-3 rounded-lg bg-[#fbfaf6] px-3 py-2"><span className="mono text-xs">{line.itemId} · {fmt(line.totalPieces)} pieces · {fmt(line.totalLinearFeet)} ft</span><button onClick={onDelete} className="text-xs font-bold text-[#8b3d32]" data-testid={`button-delete-orphan-line-${line.itemId}`}>Delete line</button></div>; }

function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) { return <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#15201f]/55 p-4" onMouseDown={e => { if (e.target === e.currentTarget) close(); }}><section role="dialog" aria-modal="true" aria-label={title} className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#d8d5ca] bg-[#fbfaf6] p-5 shadow-2xl sm:p-7"><div className="mb-5 flex items-center justify-between"><h2 className="brand text-xl font-bold">{title}</h2><button onClick={close} className="rounded-lg p-2 text-[#6d7770] hover:bg-[#eeede6]" aria-label="Close dialog" data-testid="button-close-dialog"><X size={18}/></button></div>{children}</section></div>; }
function Confirm({ title, description, busy, error, confirm, close, testId, confirmLabel = 'Delete permanently' }: { title: string; description: string; busy: boolean; error: string; confirm: () => void; close: () => void; testId: string; confirmLabel?: string }) { return <Dialog title={title} close={close}><div className="flex gap-3 rounded-lg bg-[#f6eee4] p-4 text-sm text-[#67573e]"><AlertTriangle className="mt-0.5 shrink-0" size={18}/><p>{description}</p></div>{error && <p className="mt-3 text-sm text-[#9b3d33]" role="alert">{error}</p>}<div className="mt-5 flex justify-end gap-2"><button onClick={close} className={`${button} border border-[#d8d5ca]`} data-testid="button-cancel-destructive">Cancel</button><button onClick={confirm} disabled={busy} className={`${button} bg-[#a84438] text-white hover:bg-[#913a31]`} data-testid={testId}>{busy ? <><LoaderCircle size={15} className="animate-spin"/>Deleting…</> : confirmLabel}</button></div></Dialog>; }
