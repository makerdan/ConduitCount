import { type FormEvent, type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { ClerkProvider, SignIn, SignUp, UserProfile, useClerk, useUser } from '@clerk/react';
import { publishableKeyFromHost } from '@clerk/react/internal';
import { shadcn } from '@clerk/themes';
import { Link, Redirect, Route, Router as WouterRouter, Switch, useLocation, useRoute } from 'wouter';
import { SessionExitGuard, useConfirmedYardExit, useGuardedBrowserLocation, useSessionExitProtection } from '@/components/SessionExitGuard';
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, BadgeCheck, Calculator, Camera, Check, ChevronDown, ChevronRight,
  CircleHelp, ClipboardList, Clock3, Download, FileSpreadsheet, HardHat, ImagePlus,
  LogOut, Menu, Minus, Package, Plus, Printer, RotateCcw, Save, Search, Settings as SettingsIcon, ShieldCheck,
  Trash2, X,
} from 'lucide-react';
import {
  ApiError,
  getSelectedYard, yardSelectionKey, blockYardWrites, keepSelectedYard, commitYardSelection, resetYardSelection,
  listYardWorkspaces, getPersonalYardName,
  getGetCountSessionForAccountQueryKey, getGetYardSummaryQueryKey, getGetYardWorkspacePrivateCopyQueryKey,
  getListCountSessionsQueryKey, getListSuppliedCatalogQueryKey, getListYardItemsQueryKey,
  useCreateCountSession, useCreateYardItem, useDeleteYardItemForAccount,
  useImportSuppliedCatalog, useListSuppliedCatalog,
  getCountSessionForAccount, listYardItems, useGetCountSessionForAccount, useGetPipeyardAccess, useGetYardSummary, useListCountSessions, useListYardItems,
  useRequestImageUploadUrl, useSaveCountLineForAccount, useUpdateCountSessionForAccount, useUpdateYardItemForAccount,
  useSaveLocationCountLineForAccount,
  useDeleteCountLineForAccount, useDeleteLocationCountLineForAccount,
  getListMyYardWorkspaceInvitationsQueryKey, getListYardWorkspaceInvitationsQueryKey,
  getListYardWorkspaceMembersQueryKey, getListYardWorkspacesQueryKey,
  useGetYardWorkspacePrivateCopy, useCopyYardWorkspacePrivateData,
  useAcceptYardWorkspaceInvitation, useCreateYardWorkspace, useCreateYardWorkspaceInvitation,
  useListMyYardWorkspaceInvitations, useListYardWorkspaceInvitations,
  useListYardWorkspaceMembers, useListYardWorkspaces, useRemoveYardWorkspaceMember,
  useRevokeYardWorkspaceInvitation,
  useGetPersonalYardName, getGetPersonalYardNameQueryKey,
  useSavePersonalYardName, useRenameYardWorkspace,
  useGetPersonalSettings, getGetPersonalSettingsQueryKey, useSavePersonalSettings,
  getGetCatalogLayoutQueryKey, getCatalogLayout, saveCatalogLayout, useGetCatalogLayout, useSaveCatalogLayout,
  getGetCatalogGroupPreferencesQueryKey, getCatalogGroupPreferences,
  useGetCatalogGroupPreferences, useSaveCatalogGroupPreference,
  beginProcess, createYardItem, updateYardItemForAccount, type ProcessTrace, type CatalogLayout, type CatalogLayoutSortMode,
} from '@workspace/api-client-react';
import type { CatalogGroupPreferences, CatalogItem, CatalogItemInput, CountLine, CountLineInput, CountPhotoSet, CountSessionDetail, CountSessionSummary } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuLabel,
} from '@/components/ui/dropdown-menu';
import { CatalogItemCard } from '@/components/catalog-item-card';
import { CatalogItemGroups } from '@/components/catalog-item-groups';
import { CatalogImportDialog } from '@/components/catalog-import-dialog';
import { catalogEditError } from '@/lib/catalog-edit-error';
import NotFound from '@/pages/not-found';
import { BarcodeTools } from '@/components/barcode-tools';
import { BarcodeScanner, SCANNER_YARD_LEAVING, type ScanSelection } from '@/components/barcode-scanner';
import { AdminAnalyticsPage, AdminRouter } from './Admin';
import {
  addSuppliedCatalogBatch, clearVisibleSuppliedCatalogItems, filterAvailableSuppliedItems, filterCatalogItems,
  groupSuppliedCatalogByVendor, selectVisibleSuppliedCatalogItems, suppliedCatalogKey, suppliedEntryToCatalogInput,
  toggleSuppliedCatalogSelection,
} from '@/lib/supplied-catalog';
import { calculateCountEntryPieces, countAfterBundleToggle, filterUncountedSessionProgress, getCountSessionProgress, hasUnsavedCountEntryDraft, searchCountCatalogItems, searchCountSessionProgress, validateCountEntryForm } from '@/lib/count-entry';
import { canMoveToCountLocation, countDraftKey, countLocationItemKey, nextNumberedAreaName, orderCountLocations, type CountLocationKind, type CountMode } from '@/lib/count-areas';
import { PhotoPileCounter } from '@/components/PhotoPileCounter';
import { PhotoReviewPage } from '@/pages/photo-review';
import { AccountStatusBoundary } from '@/components/account-status-boundary';
import { CountPhotoCapture } from '@/components/CountPhotoCapture';
import { SessionYardMap } from '@/components/session-yard-map';
import type { PhotoPinDraft } from '@/lib/photo-pin-location';
import { YardMapSettings } from '@/components/yard-map-settings';
import { buildCountReport } from '@/lib/count-report-data';
import { dateLabel } from '@/lib/date-label';

import { countConflict, countRefreshSignal, deniedCountAccess, matchCountRevision, revisionOf, sessionCountKey, sessionYardHeaders, sharedRefresh } from '@/lib/shared-count';

import { CatalogBundleFields } from '@/components/catalog-bundle-details';
import { bundleSizeError, parseBundleSize } from '@/lib/catalog-bundles';

import { invalidateForProcess, observeRefresh, processAccepted, processFailure, useProcessControl } from '@/lib/process-debug';

import {
  AUTOMATIC_GROUP, CREATE_GROUP, emptyCatalogLayout,
  buildCatalogGroups, reorderIds,
} from '@/lib/catalog-layout';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
const clerkPubKey = publishableKeyFromHost(window.location.hostname, import.meta.env.VITE_CLERK_PUBLISHABLE_KEY);
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;
function stripBase(path: string) { return basePath && path.startsWith(basePath) ? path.slice(basePath.length) || '/' : path; }
if (!clerkPubKey) throw new Error('Missing VITE_CLERK_PUBLISHABLE_KEY in .env file');

const clerkAppearance = {
  theme: shadcn,
  cssLayerName: 'clerk',
  options: { logoPlacement: 'inside' as const, logoLinkUrl: basePath || '/', logoImageUrl: `${window.location.origin}${basePath}/logo.svg` },
  variables: {
    colorPrimary: '#286446', colorForeground: '#27333b', colorMutedForeground: '#66736f',
    colorDanger: '#a84438', colorBackground: '#fbfaf6', colorInput: '#fffefa',
    colorInputForeground: '#27333b', colorNeutral: '#27333b', fontFamily: 'DM Sans, sans-serif', borderRadius: '0.65rem'
  },
  elements: {
    rootBox: 'w-full flex justify-center',
    cardBox: 'bg-[#fbfaf6] rounded-2xl w-[440px] max-w-full overflow-hidden shadow-xl',
    card: '!shadow-none !border-0 !bg-transparent !rounded-none',
    footer: '!shadow-none !border-0 !bg-transparent !rounded-none',
    headerTitle: 'text-[#27333b] font-semibold', headerSubtitle: 'text-[#66736f]',
    socialButtonsBlockButtonText: 'text-[#27333b]', formFieldLabel: 'text-[#34433e]',
    footerActionLink: 'text-[#286446]', footerActionText: 'text-[#66736f]', dividerText: 'text-[#66736f]',
    identityPreviewEditButton: 'text-[#286446]', formFieldSuccessText: 'text-[#286446]',
    formFieldHintText: 'text-[#66736f]', formFieldInfoText: 'text-[#34433e]', formFieldErrorText: 'text-[#a84438]',
    formFieldInput: 'bg-[#fffefa] text-[#27333b]', formButtonPrimary: 'bg-[#286446] text-white',
    socialButtonsBlockButton: 'border-[#d8d5cb] bg-[#fffefa]', dividerLine: 'bg-[#d8d5cb]',
    alertText: 'text-[#27333b]', main: 'text-[#27333b]'
  }
};

function cx(...names: Array<string | false | null | undefined>) { return names.filter(Boolean).join(' '); }
// Leave the rest of each word (including acronyms and mixed case) as entered.
function capitalizeSessionHeading(title: string) {
  return title.replace(/(?<![\p{L}\p{M}\p{N}])(?<![\p{L}\p{M}]['’])\p{Ll}/gu, letter => letter.toUpperCase());
}
function fmt(n: number) { return new Intl.NumberFormat('en-US').format(n || 0); }
function statusLabel(status: string) { return status === 'completed' ? 'Complete' : 'In progress'; }

function imageUrl(path: string) {
  const workspaceId = getSelectedYard();
  return `/api/storage${path}${workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : ''}`;
}
function CacheInvalidator() {
  const { addListener } = useClerk();
  const client = useQueryClient();
  const lastUser = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const id = user?.id ?? null;
      if (lastUser.current !== undefined && lastUser.current !== id) {
        client.clear();
        resetYardSelection();
      }
      lastUser.current = id;
    });
    return unsubscribe;
  }, [addListener, client]);
  return null;
}

function Brand({ inSidebar = false }: { inSidebar?: boolean }) {
  return <Link href="/" className="inline-flex items-center gap-3 no-underline" data-testid="link-brand-home">
    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#d9a247] text-[#21302d]"><HardHat size={22} strokeWidth={2.4}/></span>
    <span className="leading-tight"><span className="brand block text-[19px] font-bold text-[#f7f2e7]">ConduitCount</span><span className="mono block text-[9px] uppercase tracking-[.17em] text-[#a6b2aa]">{inSidebar ? 'Counting Made Certain' : 'counting made certain'}</span></span>
  </Link>;
}

function SignInPage() {
  return <div className="yard-grid viewport-fill flex items-center justify-center bg-[#eae9e1] px-4 py-10">
    <div className="w-full max-w-[470px]"><div className="mb-6 flex justify-center"><div className="rounded-xl bg-[#21302d] px-5 py-3"><Brand/></div></div>
      <SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`}/>
    </div>
  </div>;
}
function SignUpPage() {
  return <div className="yard-grid viewport-fill flex items-center justify-center bg-[#eae9e1] px-4 py-10">
    <div className="w-full max-w-[470px]"><div className="mb-6 flex justify-center"><div className="rounded-xl bg-[#21302d] px-5 py-3"><Brand/></div></div>
      <SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`}/>
    </div>
  </div>;
}

function ClerkRoutes() {
  const [, setLocation] = useLocation();
  return <ClerkProvider publishableKey={clerkPubKey} proxyUrl={clerkProxyUrl} appearance={clerkAppearance}
    signInUrl={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`}
    localization={{ signIn: { start: { title: 'Welcome Back', subtitle: 'Sign in to pick up your count' } }, signUp: { start: { title: 'Set Up Your Yard', subtitle: 'Start a dependable inventory record' } } }}
    routerPush={(to) => setLocation(stripBase(to))}
    routerReplace={(to) => setLocation(stripBase(to), { replace: true })}>
    <QueryClientProvider client={queryClient}>
      <CacheInvalidator/>
      <AccountStatusBoundary>
      <YardSelectionBoundary/>
      <Switch>
        <Route path="/" component={HomeRedirect}/>
        <Route path="/sign-in/*?" component={SignInPage}/>
        <Route path="/sign-up/*?" component={SignUpPage}/>
        <Route path="/catalog" component={ProtectedCatalog}/>
        <Route path="/sessions" component={ProtectedSessions}/>
        <Route path="/sessions/:sessionId" component={ProtectedSession}/>
        <Route path="/photo-review/:yard/:sessionId/:setId" component={ProtectedPhotoReview}/>
        <Route path="/help" component={ProtectedHelp}/>
        <Route path="/maps-terms" component={MapsTerms}/>
        <Route path="/maps-privacy" component={MapsPrivacy}/>
        <Route path="/settings" component={ProtectedSettings}/>
        <Route path="/admin" component={ProtectedAdmin}/>
        <Route path="/admin/analytics" component={ProtectedAdminAnalytics}/>
        <Route path="/admin/:userId/catalog" component={ProtectedAdmin}/>
        <Route path="/admin/:userId/sessions" component={ProtectedAdmin}/>
        <Route path="/admin/:userId/sessions/:sessionId" component={ProtectedAdmin}/>
        <Route component={NotFound}/>
      </Switch>
      </AccountStatusBoundary>
    </QueryClientProvider>
  </ClerkProvider>;
}

function HomeRedirect() {
  const { isLoaded, isSignedIn } = useUser();
  if (!isLoaded) return <LoadingScreen label="Checking your Yard"/>
  const invitationId = new URLSearchParams(window.location.search).get('workspaceInvitation');
  return isSignedIn
    ? <Redirect to={invitationId ? `/sessions?workspaceInvitation=${encodeURIComponent(invitationId)}` : '/sessions'}/>
    : <Welcome/>;
}
function Protect({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn } = useUser();
  if (!isLoaded) return <LoadingScreen label="Opening your yard"/>
  return isSignedIn ? <>{children}</> : <Redirect to="/"/>;
}
function ProtectedCatalog() {
  const { user } = useUser();
  return <Protect><CatalogPage key={`${user?.id ?? ''}:${getSelectedYard() ?? 'private'}`}/></Protect>;
}
function ProtectedSessions() { return <Protect><SessionsPage/></Protect>; }
function ProtectedSession() {
  const { user } = useUser();
  const [, params] = useRoute('/sessions/:sessionId');
  return <Protect><SessionPage key={`${user?.id ?? ''}:${getSelectedYard() ?? 'private'}:${params?.sessionId}`}/></Protect>;
}
function ProtectedPhotoReview({ params }: { params: { yard: string; sessionId: string; setId: string } }) {
  const { isLoaded, isSignedIn, user } = useUser();
  if (!isLoaded) return <LoadingScreen label="Opening photo review"/>;
  if (!isSignedIn) {
    const search = new URLSearchParams({ redirect_url: window.location.pathname });
    return <main className="mx-auto max-w-lg p-6">
      <h1 className="brand text-2xl font-bold">Private photo review</h1>
      <p className="my-3">Sign in with an account that already has access to the Yard.</p>
      <Link href={`/sign-in?${search}`} className="underline" data-testid="link-sign-in-photo-review">Sign in</Link>
    </main>;
  }
  return <Shell eyebrow="Count photos" title="Private Photo Review">
    <PhotoReviewPage key={JSON.stringify([user?.id, getSelectedYard(), params.yard, params.sessionId, params.setId])}
      {...params} selectedYard={getSelectedYard()} imageUrl={imageUrl}/>
  </Shell>;
}
function ProtectedAdmin() { return <Protect><AdminRouter/></Protect>; }
function ProtectedAdminAnalytics() { return <Protect><AdminAnalyticsPage/></Protect>; }
function ProtectedHelp() { return <Protect><HelpPage/></Protect>; }
function ProtectedSettings() { return <Protect><PersonalSettingsPage/></Protect>; }

function Welcome() {
  return <div className="viewport-fill bg-[#f1f0e9] text-[#26332f]">
    <header className="public-header flex flex-wrap items-center justify-between gap-4 bg-[#202f2d] px-5 py-4 sm:px-10">
      <Brand/><div className="flex items-center gap-2"><Link href="/sign-in" className="rounded-lg px-4 py-2 text-sm font-semibold text-[#dce2dc] hover:bg-white/10" data-testid="link-sign-in">Sign in</Link><Link href="/sign-up" className="rounded-lg bg-[#e1ad56] px-4 py-2 text-sm font-bold text-[#20302d] hover:bg-[#efbd67]" data-testid="link-sign-up">Request beta access</Link></div>
    </header>
    <main>
      <section className="yard-grid relative overflow-hidden bg-[#263734] px-6 py-20 text-[#f7f4e9] sm:px-12 sm:py-28 lg:px-[9vw]">
        <div className="absolute -right-10 top-10 hidden h-[430px] w-[48%] opacity-70 lg:block" aria-hidden="true">
          <div className="absolute right-[10%] top-[10%] h-[280px] w-[72%] rotate-[-8deg] border-y-[18px] border-[#51605a] bg-[#354743] shadow-[0_22px_40px_#17211f66]"/>
          <div className="absolute right-[3%] top-[38%] h-[110px] w-[82%] rotate-[5deg] border-y-[9px] border-[#b5a487] bg-[#d1c5ae] shadow-2xl"/>
          <div className="absolute right-[18%] top-[58%] h-[105px] w-[78%] rotate-[-5deg] border-y-[9px] border-[#a0a394] bg-[#bbc0b4] shadow-2xl"/>
          <div className="absolute right-[16%] top-[22%] h-[250px] w-3 rotate-[-8deg] bg-[#d8a44e]"/>
          <div className="absolute right-[78%] top-[17%] h-[250px] w-3 rotate-[-8deg] bg-[#d8a44e]"/>
        </div>
        <div className="relative max-w-[780px] entrance">
          <div className="mb-7 max-w-[510px] rounded-xl border border-[#e1ad56]/40 bg-[#202f2d] p-4 sm:p-5">
            <div className="mono inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[.15em] text-[#e1b45f]"><span className="h-2 w-2 shrink-0 rounded-full bg-[#e1b45f]"/>Closed beta testing</div>
            <p className="mt-3 text-base leading-7 text-[#f7f4e9]">New users must be approved before access is granted. Creating an account does not provide immediate access.</p>
          </div>
          <h1 className="brand max-w-[760px] text-5xl font-bold leading-[1.03] tracking-[-.055em] sm:text-7xl">Every Length.<br/><span className="text-[#e1ad56]">Every Count.</span><br/>Accounted For.</h1>
          <p className="mt-7 max-w-[510px] text-base leading-7 text-[#d1dad3] sm:text-lg">A straightforward inventory tool for pipe and strut Yards. Count singles, bundles and vendor lifts; leave with exact pieces and linear feet.</p>
          <div className="mt-9 flex flex-wrap gap-3"><Link href="/sign-up" className="inline-flex min-h-12 items-center gap-3 rounded-lg bg-[#e1ad56] px-5 font-bold text-[#20302d] hover:bg-[#efbd67]" data-testid="link-start-counting">Request beta access <ArrowRight size={17}/></Link><Link href="/sign-in" className="inline-flex min-h-12 items-center rounded-lg border border-white/25 px-5 font-semibold text-white hover:bg-white/10" data-testid="link-existing-account">I have an account</Link></div>
          <div className="mt-14 flex flex-wrap gap-x-8 gap-y-3 text-xs text-[#b8c4bd]"><span className="flex items-center gap-2"><ShieldCheck size={15} className="text-[#e1ad56]"/>Saved as you work</span><span className="flex items-center gap-2"><Package size={15} className="text-[#e1ad56]"/>Singles, bundles & lifts</span><span className="flex items-center gap-2"><ClipboardList size={15} className="text-[#e1ad56]"/>Print or export totals</span></div>
        </div>
      </section>
      <section className="mx-auto grid max-w-[1120px] gap-8 px-6 py-16 md:grid-cols-[.7fr_1.3fr] md:py-20">
        <div><p className="mono text-xs uppercase tracking-[.17em] text-[#55705e]">Made for the yard floor</p><h2 className="brand mt-3 text-3xl font-bold leading-tight">A clean count is a good day's work.</h2></div>
        <div className="grid gap-5 sm:grid-cols-3">
          {[['01','Count the way it’s stacked','Singles, 5- and 10-piece bundles, or full vendor lifts.'],['02','Know the exact total','Pieces and linear feet calculate from the item length.'],['03','Pick up where you left off','Sessions are saved to your account and ready to resume.']].map(([n,t,d])=><article key={n} className="border-t-2 border-[#b9b5a9] pt-4"><span className="mono text-xs text-[#9b6d29]">{n}</span><h3 className="mt-4 font-bold">{t}</h3><p className="mt-2 text-sm leading-6 text-[#69736d]">{d}</p></article>)}
        </div>
      </section>
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[#d9d6cc] px-6 py-6 text-xs text-[#6b746e] sm:px-10"><span>ConduitCount · Keep the count clean.</span><span><Link href="/maps-terms" className="underline">Maps terms</Link> · <Link href="/maps-privacy" className="underline">Maps privacy</Link></span><span>Built for working inventory, not paperwork.</span></footer>
    </main>
  </div>;
}

function MapsTerms() {
  return <main className="mx-auto max-w-prose space-y-4 p-6"><h1 className="brand text-2xl font-bold">Google Maps Terms</h1><p>ConduitCount includes Google Maps features and content. Use of those features and content is subject to the current <a className="underline" href="https://maps.google.com/help/terms_maps/">Google Maps End User Additional Terms of Service</a> and <a className="underline" href="https://policies.google.com/privacy">Google Privacy Policy</a>.</p><Link href="/maps-privacy" className="underline">Maps privacy</Link></main>;
}
function MapsPrivacy() {
  return <main className="mx-auto max-w-prose space-y-4 p-6"><h1 className="brand text-2xl font-bold">Yard Map Privacy</h1><p>When you open the Google satellite source, Google receives information such as your IP address and map viewport to display the map, as described in the <a className="underline" href="https://policies.google.com/privacy">Google Privacy Policy</a>.</p><p>If you choose “Center on my location” and allow browser access, ConduitCount uses one location reading to center the Google view. ConduitCount does not save the reading or create a pin from it. Saved material pins and uploaded site maps are separate Yard records visible to authorized Yard users.</p><Link href="/maps-terms" className="underline">Maps terms</Link></main>;
}

function LoadingScreen({ label }: { label: string }) {
  return <div className="viewport-fill flex items-center justify-center bg-[#f1f0e9] p-6"><div className="w-full max-w-sm rounded-2xl border border-[#dfddd3] bg-[#fbfaf6] p-6"><div className="mb-4 h-3 w-24 animate-pulse rounded bg-[#deddd3]"/><div className="h-8 w-2/3 animate-pulse rounded bg-[#e8e6dd]"/><div className="mt-3 h-4 w-full animate-pulse rounded bg-[#e8e6dd]"/><p className="mt-6 text-sm text-[#68726c]" role="status">{label}</p></div></div>;
}

function Shell({ children, title, eyebrow, actions, headerControls, headerMeta }: { children: ReactNode; title: string; eyebrow: string; actions?: ReactNode; headerControls?: ReactNode; headerMeta?: ReactNode }) {
  const [path] = useLocation();
  const { signOut } = useClerk();
  const [mobileNav, setMobileNav] = useState(false);
  const access = useGetPipeyardAccess();
  const active = path.startsWith('/catalog') ? 'catalog' : path.startsWith('/sessions') ? 'sessions' : path.startsWith('/settings') ? 'settings' : 'home';
  const nav = <nav className="space-y-1">
    <Link href="/sessions" onClick={() => setMobileNav(false)} className={cx('flex items-center gap-3 rounded-lg px-3 py-3 text-sm font-semibold transition-colors', active === 'sessions' ? 'bg-[#354744] text-[#f3c36d]' : 'text-[#d0d8d1] hover:bg-white/5')} data-testid="nav-sessions"><ClipboardList size={17}/>Count Sessions</Link>
    <Link href="/catalog" onClick={() => setMobileNav(false)} className={cx('flex items-center gap-3 rounded-lg px-3 py-3 text-sm font-semibold transition-colors', active === 'catalog' ? 'bg-[#354744] text-[#f3c36d]' : 'text-[#d0d8d1] hover:bg-white/5')} data-testid="nav-catalog"><Package size={17}/>Item Catalog</Link>
    <Link href="/help" onClick={() => setMobileNav(false)} className="flex items-center gap-3 rounded-lg px-3 py-3 text-sm font-semibold text-[#d0d8d1] transition-colors hover:bg-white/5" data-testid="nav-help"><CircleHelp size={17}/>Help & Workflow</Link>
    <Link href="/settings" onClick={() => setMobileNav(false)} className={cx('flex items-center gap-3 rounded-lg px-3 py-3 text-sm font-semibold transition-colors', active === 'settings' ? 'bg-[#354744] text-[#f3c36d]' : 'text-[#d0d8d1] hover:bg-white/5')} data-testid="nav-settings"><SettingsIcon size={17}/>Personal Settings</Link>
    {access.data?.role === 'admin' && <Link href="/admin" onClick={() => setMobileNav(false)} className="flex items-center gap-3 rounded-lg px-3 py-3 text-sm font-semibold text-[#d0d8d1] transition-colors hover:bg-white/5" data-testid="nav-admin-workbench"><ShieldCheck size={17}/>Admin Workbench</Link>}
  </nav>;
  return <div className="viewport-fill bg-[#f0efe8] text-[#26332f]">
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col bg-[#202f2d] p-5 md:flex">
      <div className="mb-10"><Brand inSidebar/></div>{nav}
      <div className="mt-auto border-t border-white/10 pt-5">
        <div className="mb-4 flex items-center gap-2 text-xs text-[#aebbb2]"><span className="h-2 w-2 rounded-full bg-[#e0ad56]"/>Yard Inventory</div>
        <button onClick={() => signOut({ redirectUrl: basePath || '/' })} className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-sm text-[#c4cec6] hover:bg-white/5" data-testid="button-sign-out"><LogOut size={16}/>Sign Out</button>
      </div>
    </aside>
    {mobileNav && <div className="fixed inset-0 z-40 bg-[#15201f]/60 md:hidden" onClick={() => setMobileNav(false)}><aside aria-label="Mobile Navigation" className="h-full w-[300px] max-w-full overflow-y-auto bg-[#202f2d] p-5" onClick={e => e.stopPropagation()}><div className="mb-8 flex items-center justify-between gap-2"><Brand inSidebar/><button className="shrink-0 text-white" onClick={() => setMobileNav(false)} aria-label="Close Navigation"><X/></button></div>{nav}<button onClick={() => signOut({ redirectUrl: basePath || '/' })} className="mt-8 flex items-center gap-3 px-3 py-3 text-sm text-[#d0d8d1]" data-testid="button-mobile-sign-out"><LogOut size={16}/>Sign Out</button></aside></div>}
    <div className="md:pl-[248px]">
      <header className="shell-header-glass sticky top-0 z-20 border-b border-[#dcd9ce]">
        <div className="shell-toolbar flex min-h-[76px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-7">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
            <button onClick={() => setMobileNav(true)} className="rounded-md p-2 md:hidden" aria-label="Open Navigation" data-testid="button-open-navigation"><Menu size={20}/></button>
            {headerControls}
            <div className="min-w-0"><p className="mono text-[10px] font-semibold uppercase tracking-[.16em] text-[#7b827b]">{eyebrow}</p><h1 className="brand break-words text-xl font-bold sm:text-2xl">{title}</h1>{headerMeta}</div>
          </div><div className="flex flex-wrap items-center justify-end gap-2"><WorkspaceSwitcher/>{actions}</div>
        </div>
      </header>
      <main className="mx-auto max-w-[1320px] px-4 py-6 sm:px-7 sm:py-8"><HelpOrientationCard/>{children}</main>
    </div>
  </div>;
}

const helpRevision = '2026-10-24.1';
const helpTopics = [
  { key: 'catalog-search', title: 'Find a catalog item', tags: 'catalog search vendor sku description filter', body: 'Open Item catalog and search by vendor, SKU, or description. Clear the search to return to the full catalog. Use the supplied catalog to add a standard item, or add a custom item when the yard stock is not listed.' , href: '/catalog', link: 'Open item catalog' },
  { key: 'catalog-custom', title: 'Add a custom item', tags: 'catalog custom item stock length vendor sku', body: 'In Item catalog, choose Add item and enter the vendor, SKU, description, and stock length. Lift sizes are optional. Save the item before starting its count.', href: '/catalog', link: 'Manage catalog' },
  { key: 'sessions-start-resume', title: 'Start or resume a count', tags: 'count session start resume saved work', body: 'Count sessions keeps yard work together. Start a session for a new count, or open an in-progress session to continue where the crew left off. Your entries save as you work.', href: '/sessions', link: 'Open count sessions' },
  { key: 'areas-numbered', title: 'Count numbered areas', tags: 'areas numbered locations area first', body: 'For an areas-first count, name the yard areas in the order the crew will walk them. New areas can follow the numbered pattern Area 1, Area 2, and so on. Record the stock in the matching area to keep the walk-through clear.', href: '/sessions', link: 'View sessions' },
  { key: 'totals-saved', title: 'Check saved totals', tags: 'saved totals pieces linear feet complete', body: 'Session totals reflect saved count lines. Pieces and linear feet are calculated from each item’s stock length. Finish the session when the count is checked and ready to keep as complete.', href: '/sessions', link: 'Review saved sessions' },
  { key: 'workspaces', title: 'Switch Yards', tags: 'yard company shared private invite rename', body: 'The selected Yard is your inventory context: its catalog, counts, and history. Open the Yard dropdown in the header to switch, create, rename, or open Yard settings for invitations, members, and private-copy tools. Company Yard is your personal, private Yard by default; its name never grants shared access. Shared Yard membership controls which inventory the crew sees.', href: '/sessions', link: 'Open your Yard' },
  { key: 'export-guidance', title: 'Print or export a count', tags: 'export print spreadsheet pdf xlsx ods', body: 'Open a saved count session and use its export menu to print or download the available count sheets. Review the session totals before sharing a file outside the yard.', href: '/sessions', link: 'Open count sessions' },
  { key: 'accessibility', title: 'Use Pipeyard on your device', tags: 'keyboard assistive technology screen reader touch mobile reduced motion accessibility', body: 'Controls are available by keyboard and are labeled for assistive technology. On touch screens, use the full-size controls and scroll the page rather than relying on hover. The layout adapts to mobile screens. Reduced-motion settings are respected; status changes are announced where needed.', href: '/sessions', link: 'Return to your yard' },
  { key: 'feedback-contact', title: 'Feedback and contact', tags: 'feedback contact support email help', body: 'Feedback and contact are not configured in this app. No message can be sent from this page.' },
];

function HelpPage() {
  const [search, setSearch] = useState('');
  const topics = helpTopics.filter(topic => `${topic.title} ${topic.tags} ${topic.body}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  return <Shell title="Help & Workflow" eyebrow="Field guide">
    <div className="mx-auto max-w-[1040px]">
      <div className="mb-7 flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div><p className="mono text-xs uppercase tracking-[.16em] text-[#6c806f]">Pipeyard field guide · revision {helpRevision}</p><h2 className="brand mt-2 text-3xl font-bold sm:text-4xl">A clear count, step by step.</h2><p className="mt-3 max-w-2xl text-sm leading-6 text-[#69736d]">Short answers for catalog setup, yard walks, saved sessions, and totals.</p></div>
        <label className="block w-full max-w-sm text-sm font-semibold">Search help
          <span className="relative mt-2 block"><Search size={17} className="absolute left-3 top-3.5 text-[#788079]" aria-hidden="true"/><input id="help-search" type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Try “resume count” or “custom item”" className="form-field min-h-12 pl-10" data-testid="input-help-search" aria-label="Search help topics" aria-controls="help-topic-results"/></span>
        </label>
      </div>
      <div className="grid gap-7 lg:grid-cols-[minmax(0,1fr)_250px]">
        <section id="help-topic-results" className="space-y-3" aria-label="Help topics" aria-live="polite" data-testid="list-help-topics">
          <p className="sr-only" role="status" data-testid="status-help-results">{topics.length} {topics.length === 1 ? 'help topic' : 'help topics'} found.</p>
          {topics.length ? topics.map((topic, index) => <article key={topic.key} className="rounded-xl border border-[#dedbd1] bg-[#fbfaf6] p-5 transition-transform motion-safe:animate-[rise_.24s_ease-out_both]" data-testid={`help-topic-${topic.key}`}>
            <div className="flex items-start gap-4"><span className="mono mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#e9eee6] text-xs font-semibold text-[#54705a]">{String(index + 1).padStart(2, '0')}</span><div className="min-w-0"><h3 className="brand text-lg font-bold">{topic.title}</h3><p className="mt-2 text-sm leading-6 text-[#69736d]">{topic.body}</p>{topic.href && <Link href={topic.href} className="mt-3 inline-flex min-h-10 items-center text-sm font-bold text-[#315e45] underline decoration-[#9eb39d] underline-offset-4" data-testid={`link-help-${topic.key}`}>{topic.link}<ArrowRight size={15} className="ml-2"/></Link>}</div></div>
          </article>) : <div className="rounded-xl border border-dashed border-[#cbc8bd] bg-[#f8f7f1] p-8 text-center" data-testid="empty-help-search"><h3 className="font-bold">No matching guidance</h3><p className="mt-1 text-sm text-[#737d75]">Try a shorter term, such as catalog, areas, or totals.</p><button type="button" onClick={() => setSearch('')} className="mt-3 min-h-10 font-bold text-[#315e45] underline" data-testid="button-clear-help-search">Clear search</button></div>}
        </section>
        <aside className="h-fit rounded-xl border border-[#d9d6cc] bg-[#e9ece4] p-5">
          <p className="mono text-[10px] uppercase tracking-[.16em] text-[#657566]">Keep it dependable</p><h3 className="brand mt-2 text-lg font-bold">Save the count, not a guess.</h3><p className="mt-2 text-sm leading-6 text-[#69736d]">Check the selected Yard before recording inventory. Resume the saved session if the crew needs to pause.</p><Link href="/sessions" className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-[#315e45] px-4 text-sm font-bold text-white" data-testid="link-help-sessions">Go to count sessions<ArrowRight size={15} className="ml-2"/></Link>
        </aside>
      </div>
      <p className="mt-7 border-t border-[#d9d6cc] pt-4 text-xs leading-5 text-[#7b827b]" data-testid="text-help-revision">Help content revision {helpRevision}. Feedback and contact are not configured.</p>
    </div>
  </Shell>;
}

function PersonalSettingsPage() {
  const { user } = useUser();
  const client = useQueryClient();
  const settings = useGetPersonalSettings({ query: { queryKey: getGetPersonalSettingsQueryKey() } });
  const save = useSavePersonalSettings();
  const [countMethod, setCountMethod] = useState<'primary_only' | 'areas_first'>('primary_only');
  const [savedMethod, setSavedMethod] = useState<'primary_only' | 'areas_first'>('primary_only');
  const [dirty, setDirty] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (settings.data && !dirty) {
      const method = settings.data.defaultCountMethod ?? 'primary_only';
      setCountMethod(method);
      setSavedMethod(method);
    }
  }, [settings.data, dirty]);

  const chooseMethod = (method: 'primary_only' | 'areas_first') => {
    setCountMethod(method);
    setDirty(method !== savedMethod);
    setNotice('');
    setSaveError('');
  };
  const saveSettings = () => {
    const trace = beginProcess('preferences');
    trace('start');
    setSaveError('');
    setNotice('');
    save.mutate({ data: { defaultCountMethod: countMethod } }, {
      onSuccess: result => {
        processAccepted(trace, result);
        setCountMethod(result.defaultCountMethod ?? 'primary_only');
        setSavedMethod(result.defaultCountMethod ?? 'primary_only');
        setDirty(false);
        setNotice('Your personal counting preference is saved.');
        client.setQueryData(getGetPersonalSettingsQueryKey(), result);
        trace('ui-updated');
      },
      onError: error => { processFailure(trace, error); setSaveError('Your preference could not be saved. Check your connection and try again.'); },
    });
  };

  useProcessControl('preferences', settings.isSuccess, save.isPending ? 'pending' : !dirty ? 'unchanged' : undefined);
  return <Shell eyebrow="Your account" title="Personal Settings">
    <div className="mx-auto max-w-[1000px] space-y-7">
      <header>
        <p className="mono text-xs uppercase tracking-[.16em] text-[#6c806f]">Private to your account</p>
        <h2 className="brand mt-2 text-3xl font-bold sm:text-4xl">Settings that follow you.</h2>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-[#69736d]">Manage your account and choose the default counting method for new sessions. These settings do not change Yard names, membership, or shared inventory.</p>
      </header>
      <section className="rounded-2xl border border-[#dedbd1] bg-[#fbfaf6] p-5 sm:p-7" aria-labelledby="account-settings-title" data-testid="section-account-settings">
        <div className="mb-5">
          <p className="mono text-[10px] uppercase tracking-[.15em] text-[#71816f]">Account and security</p>
          <h3 id="account-settings-title" className="brand mt-1 text-xl font-bold">Your account</h3>
          <p className="mt-1 text-sm text-[#69736d]" data-testid="text-account-email">{user?.primaryEmailAddress?.emailAddress ?? 'Your sign-in email'}</p>
          <p className="mt-2 text-sm leading-6 text-[#69736d]">Update your profile, email addresses, password, and security using Clerk’s secure account controls.</p>
        </div>
        <div className="rounded-xl border border-[#e2dfd5] bg-white p-3 sm:p-5" data-testid="clerk-user-profile">
          <UserProfile routing="hash"/>
        </div>
      </section>
      <section className="rounded-2xl border border-[#dedbd1] bg-[#fbfaf6] p-5 sm:p-7" aria-labelledby="count-settings-title">
        <div className="mb-5">
          <p className="mono text-[10px] uppercase tracking-[.15em] text-[#71816f]">Personal preference</p>
          <h3 id="count-settings-title" className="brand mt-1 text-xl font-bold">New count default</h3>
          <p className="mt-1 text-sm leading-6 text-[#69736d]">Choose the method preselected when you start a new count, in any Yard. Existing sessions keep their saved method.</p>
        </div>
        {settings.isLoading && <p className="mb-4 text-sm text-[#69736d]" role="status" data-testid="status-settings-loading">Loading your saved preference…</p>}
        {settings.isError && <div className="mb-4 rounded-lg border border-[#d9b8ae] bg-[#fbf1ed] p-3 text-sm text-[#7d352d]" role="alert" data-testid="alert-settings-load-error">
          <p>Your saved preference could not be loaded. You can retry or choose a method below.</p>
          <button type="button" onClick={() => settings.refetch()} className="mt-2 font-bold underline" data-testid="button-retry-settings">Retry loading</button>
        </div>}
        <fieldset className="space-y-2" aria-describedby="count-method-help">
          <legend className="mb-2 text-sm font-semibold">Default counting method</legend>
          <label className="flex cursor-pointer gap-3 rounded-lg border border-[#dedbd1] bg-white p-3">
            <input type="radio" name="personal-count-method" checked={countMethod === 'primary_only'} onChange={() => chooseMethod('primary_only')} data-testid="settings-radio-primary-only"/>
            <span><span className="block text-sm font-bold">Primary location</span><span className="mt-0.5 block text-xs text-[#69736d]">Count the main location, as usual.</span></span>
          </label>
          <label className="flex cursor-pointer gap-3 rounded-lg border border-[#dedbd1] bg-white p-3">
            <input type="radio" name="personal-count-method" checked={countMethod === 'areas_first'} onChange={() => chooseMethod('areas_first')} data-testid="settings-radio-areas-first"/>
            <span><span className="block text-sm font-bold">Areas first, then primary</span><span className="mt-0.5 block text-xs text-[#69736d]">Record named areas before the primary location.</span></span>
          </label>
          <p id="count-method-help" className="pt-1 text-xs text-[#69736d]">This is your account default. It does not affect other Yard members.</p>
        </fieldset>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button type="button" onClick={saveSettings} disabled={!dirty || save.isPending} className="bg-[#315e45] text-white" data-testid="button-save-personal-settings">
            <Save size={16}/>{save.isPending ? 'Saving…' : 'Save preference'}
          </Button>
          {settings.isSuccess && !dirty && !notice && <span className="text-sm text-[#69736d]" data-testid="status-settings-saved">Saved preference loaded.</span>}
          {notice && <span role="status" className="text-sm text-[#315e45]" data-testid="status-settings-save-success">{notice}</span>}
          {saveError && <span role="alert" className="text-sm text-[#9b3d33]" data-testid="alert-settings-save-error">{saveError}</span>}
        </div>
      </section>
      <aside className="rounded-xl border border-[#d7d5ca] bg-[#e9ece4] p-4 sm:p-5">
        <p className="text-sm font-bold">Personal settings are separate from Yard settings</p>
        <p className="mt-1 text-sm leading-6 text-[#69736d]">Use the Yard menu in the header for shared Yard names, invitations, members, and private-copy tools. Your count default here belongs only to your account.</p>
      </aside>
    </div>
  </Shell>;
}

function orientationStorageKey(userId: string) {
  return `pipeyard.help.orientation.v${helpRevision}:${userId}`;
}

function hasCompletedOrientation(userId: string) {
  try {
    return window.localStorage.getItem(orientationStorageKey(userId)) === 'complete';
  } catch {
    return false;
  }
}

function saveOrientationCompletion(userId: string) {
  const trace = beginProcess('orientation'); trace('start');
  try {
    window.localStorage.setItem(orientationStorageKey(userId), 'complete');
    trace('done');
    return true;
  } catch {
    trace('failed', 'storage');
    return false;
  }
}

function HelpOrientationCard() {
  const { user } = useUser();
  const userId = user?.id ?? '';
  const [completedFor, setCompletedFor] = useState<string | null>(null);
  const isComplete = !!userId && (completedFor === userId || hasCompletedOrientation(userId));
  if (!userId || isComplete) return null;

  const complete = () => {
    if (saveOrientationCompletion(userId)) setCompletedFor(userId);
  };
  return <section className="mb-6 flex flex-col gap-4 rounded-2xl border border-[#d8c8a6] bg-[#f6f0df] p-5 sm:flex-row sm:items-center sm:justify-between" aria-labelledby="orientation-title" data-testid="card-help-orientation">
    <div><p className="mono text-[10px] uppercase tracking-[.16em] text-[#8e6d35]">First visit</p><h2 id="orientation-title" className="brand mt-1 text-xl font-bold">A quick route through the yard</h2><p className="mt-1 max-w-2xl text-sm leading-6 text-[#665b45]">Set up or search the catalog, start a count session, walk numbered areas, then check the saved totals. Reopen this guide whenever the crew needs a refresher.</p></div>
    <div className="flex shrink-0 flex-wrap gap-2"><Link href="/help" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[#d5c69f] px-3 text-sm font-bold text-[#405c46]" data-testid="link-orientation-help">Open the help guide</Link><button type="button" onClick={complete} className="min-h-11 rounded-lg border border-[#b9ac8f] px-3 text-sm font-bold text-[#5f593f]" data-testid="button-dismiss-orientation">Dismiss</button><button type="button" onClick={complete} className="min-h-11 rounded-lg bg-[#315e45] px-4 text-sm font-bold text-white" data-testid="button-complete-orientation">Got it</button></div>
  </section>;
}

// Capture transitions above the pages, including forms rendered in portals.
let requestYardSelection: (next: string | null, publish?: boolean) => void = () => {};
const yardDraftChecks = new Set<() => boolean>();
function useYardDraftProtection(dirty: boolean) {
  const current = useRef(dirty);
  current.current = dirty;
  useEffect(() => {
    const check = () => current.current;
    yardDraftChecks.add(check);
    return () => { yardDraftChecks.delete(check); };
  }, []);
}
function YardSelectionBoundary() {
  const client = useQueryClient();
  const leaveAfterYardSelection = useConfirmedYardExit();
  const [location] = useLocation();
  const deferred = useRef<{ id: string | null; publish: boolean } | null>(null);
  const isSaving = () => client.isMutating({ predicate: mutation =>
    !['createYardWorkspace', 'acceptYardWorkspaceInvitation'].includes(String(mutation.options.mutationKey?.[0])) }) > 0;
  const [pending, setPending] = useState<{ id: string | null; publish: boolean } | null>(null);
  const [review, setReview] = useState(false);
  useEffect(() => () => blockYardWrites(false), []);
  const accept = (next: string | null, publish: boolean) => {
    // A running save must settle in its original document; never abort it to switch.
    if (isSaving()) return;
    window.dispatchEvent(new Event(SCANNER_YARD_LEAVING));
    blockYardWrites(true);
    void client.cancelQueries();
    client.clear();
    const commit = () => commitYardSelection(next, publish);
    if (leaveAfterYardSelection) leaveAfterYardSelection(commit);
    else commit();
  };
  useEffect(() => {
    const hasDrafts = () => [...countDrafts.values()].some(draft =>
      hasUnsavedCountEntryDraft(Boolean(draft.fields.dirty), draft.extraLiftSize, draft.photoFiles.length))
      || [...yardDraftChecks].some(check => check());
    const request = (next: string | null, publish = true) => {
      // Admin requests deliberately ignore Yard headers and target explicit accounts.
      // Never reload an account editor because another tab changed its regular Yard.
      if (/(?:^|\/)admin(?:\/|$)/.test(window.location.pathname)) {
        deferred.current = { id: next, publish };
        return;
      }
      if (next === getSelectedYard()) {
        blockYardWrites(false);
        setPending(null);
        return;
      }
      if (hasDrafts() || isSaving()) {
        blockYardWrites(true);
        setReview(false);
        setPending({ id: next, publish });
      } else accept(next, publish);
    };
    requestYardSelection = request;
    const changed = (event: StorageEvent) => {
      if (event.storageArea === window.localStorage && (event.key === yardSelectionKey || event.key === null)) {
        request(window.localStorage.getItem(yardSelectionKey), false);
      }
    };
    window.addEventListener('storage', changed);
    if (deferred.current) {
      const next = deferred.current;
      deferred.current = null;
      request(next.id, next.publish);
    }
    return () => {
      requestYardSelection = () => {};
      window.removeEventListener('storage', changed);
    };
  }, [client, leaveAfterYardSelection, location]);
  const keep = () => { keepSelectedYard(); setPending(null); setReview(false); };
  if (!pending) return null;
  if (review) return <div role="status" className="fixed top-3 left-3 right-3 z-[70] rounded-xl border border-[#d8c8a6] bg-[#fbfaf6] p-4 shadow-xl">
    <p>You are reviewing unsaved work in this Yard. Saving is paused until you choose.</p>
    <div className="mt-2 flex flex-wrap gap-2"><Button onClick={keep} data-testid="button-keep-yard">Keep this Yard and enable saving</Button><Button onClick={() => setReview(false)}>Review Yard change</Button></div>
  </div>;
  return <Modal title="Yard selection changed" close={keep} focusOnOpen>
    <p>Another Yard was selected. Your unsaved work is still in this Yard, and saving is paused. Keep this Yard to finish saving here, review your work, or discard unsaved changes and switch. Saved work is not deleted.</p>
    <div className="mt-4 flex flex-wrap gap-2">
      <Button onClick={keep} data-testid="button-keep-yard">Keep this Yard</Button>
      <Button onClick={() => setReview(true)} data-testid="button-review-yard">Review unsaved work</Button>
      <Button onClick={() => {
        if (isSaving()) return;
        if (window.confirm('Discard unsaved changes and switch Yards? Saved work will remain in its original Yard.')) accept(pending.id, pending.publish);
      }} data-testid="button-discard-yard">Discard unsaved work and switch</Button>
    </div>
    {isSaving() && <p>Wait for the current save to finish before switching.</p>}
  </Modal>;
}

function WorkspaceSwitcher() {
  const client = useQueryClient();
  const activeId = getSelectedYard();
  const [manage, setManage] = useState(false);
  const [createOnly, setCreateOnly] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameName, setRenameName] = useState('');
  const [renameError, setRenameError] = useState('');
  const saveLock = useRef(false);
  const createLock = useRef(false);
  const pendingYardDialog = useRef<(() => void) | null>(null);
  const [openingYardDialog, setOpeningYardDialog] = useState(false);
  const yardTrigger = useRef<HTMLButtonElement>(null);
  const hadYardDialog = useRef(false);
  const personalName = useGetPersonalYardName({ query: { queryKey: getGetPersonalYardNameQueryKey(), refetchInterval: 60000 } });
  const savePersonalName = useSavePersonalYardName();
  const renameWorkspace = useRenameYardWorkspace();
  const savingName = savePersonalName.isPending || renameWorkspace.isPending;
  const [workspaceName, setWorkspaceName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [memberRole, setMemberRole] = useState<'member' | 'admin'>('member');
  const [notice, setNotice] = useState('');
  const [noticeIsError, setNoticeIsError] = useState(false);
  const workspaces = useListYardWorkspaces({ query: { queryKey: getListYardWorkspacesQueryKey(), refetchInterval: 60000 } });
  const active = (workspaces.data ?? []).find(workspace => workspace.id === activeId);
  const selectedName = activeId
    ? active?.name ?? (workspaces.isError ? 'Shared Yard · name unavailable' : 'Shared Yard · loading name…')
    : personalName.data?.name ?? 'Company Yard';
  const canRename = activeId ? active?.role === 'owner' || active?.role === 'admin' : personalName.isSuccess;
  const members = useListYardWorkspaceMembers(activeId ?? '', {
    query: {
      queryKey: getListYardWorkspaceMembersQueryKey(activeId ?? ''),
      enabled: !!activeId && !!active
    }
  });
  const workspaceInvitations = useListYardWorkspaceInvitations(activeId ?? '', {
    query: {
      queryKey: getListYardWorkspaceInvitationsQueryKey(activeId ?? ''),
      enabled: !!activeId && !!active && (active.role === 'owner' || active.role === 'admin'),
      refetchInterval: 60000
    }
  });
  const incomingInvitations = useListMyYardWorkspaceInvitations({
    query: {
      queryKey: getListMyYardWorkspaceInvitationsQueryKey(),
      enabled: manage,
      refetchInterval: 60000
    }
  });
  const privateCopy = useGetYardWorkspacePrivateCopy(activeId ?? '', {
    query: {
      queryKey: getGetYardWorkspacePrivateCopyQueryKey(activeId ?? ''),
      enabled: !!activeId && active?.role === 'owner'
    }
  });
  const create = useCreateYardWorkspace();
  const copyPrivateYard = useCopyYardWorkspacePrivateData();
  const createInvitation = useCreateYardWorkspaceInvitation();
  const acceptInvitation = useAcceptYardWorkspaceInvitation();
  const revokeInvitation = useRevokeYardWorkspaceInvitation();
  const removeMember = useRemoveYardWorkspaceMember();

  useEffect(() => {
    const showingDialog = manage || renaming;
    if (hadYardDialog.current && !showingDialog) yardTrigger.current?.focus({ preventScroll: true });
    hadYardDialog.current = showingDialog;
  }, [manage, renaming]);

  const openYardDialog = (open: () => void) => {
    if (pendingYardDialog.current) return;
    pendingYardDialog.current = open;
    setOpeningYardDialog(true);
  };

  useEffect(() => {
    const invitationId = new URLSearchParams(window.location.search).get('workspaceInvitation');
    if (invitationId) {
      setManage(true);
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  useEffect(() => {
    if (activeId && workspaces.isSuccess && !active) {
      requestYardSelection(null);
    }
  }, [active, activeId, client, workspaces.isSuccess]);

  // Called only with listed choices or IDs returned by successful create/join.
  const activateWorkspace = (nextId: string | null) => {
    if (nextId === activeId) return;
    requestYardSelection(nextId);
  };
  const switchWorkspace = (workspaceId: string) => {
    const nextId = workspaceId || null;
    // Only actual choices (never menu action values) may become inventory context.
    if (nextId && !(workspaces.data ?? []).some(workspace => workspace.id === nextId)) return;
    activateWorkspace(nextId);
  };

  const createWorkspace = (event: FormEvent) => {
    event.preventDefault();
    const name = workspaceName.trim();
    if (!name || name.length > 120 || createLock.current) return;
    createLock.current = true;
    create.mutate({ data: { name } }, {
      onSuccess: workspace => {
        setWorkspaceName('');
        setManage(false);
        activateWorkspace(workspace.id);
      },
      onError: () => {
        setNoticeIsError(true);
        setNotice('Could not create the shared Yard. Try again.');
      },
      onSettled: () => { createLock.current = false; }
    });
  };

  const inviteMember = (event: FormEvent) => {
    event.preventDefault();
    const email = inviteEmail.trim();
    if (!activeId || !email) return;
    createInvitation.mutate({ workspaceId: activeId, data: { email, role: memberRole } }, {
      onSuccess: async () => {
        setInviteEmail('');
        setNoticeIsError(false);
        setNotice(`Invitation sent to ${email}.`);
        await Promise.all([
          client.invalidateQueries({ queryKey: getListYardWorkspaceInvitationsQueryKey(activeId) }),
          client.invalidateQueries({ queryKey: getListYardWorkspacesQueryKey() })
        ]);
      },
      onError: () => {
        setNoticeIsError(true);
        setNotice('Could not send the invitation. Check the email address and try again.');
      }
    });
  };

  const acceptWorkspaceInvitation = (invitationId: string) => {
    acceptInvitation.mutate({ data: { invitationId } }, {
      onSuccess: async workspace => {
        await Promise.all([
          client.invalidateQueries({ queryKey: getListMyYardWorkspaceInvitationsQueryKey() }),
          client.invalidateQueries({ queryKey: getListYardWorkspacesQueryKey() }),
          client.invalidateQueries({ queryKey: getListYardWorkspaceMembersQueryKey(workspace.id) }),
          client.invalidateQueries({ queryKey: getListYardWorkspaceInvitationsQueryKey(workspace.id) })
        ]);
        if (workspace.id !== activeId) activateWorkspace(workspace.id);
        else {
          setNoticeIsError(false);
          setNotice(`You joined ${workspace.name}.`);
        }
      },
      onError: () => {
        setNoticeIsError(true);
        setNotice('Could not accept this invitation. It may have been revoked or sent to another email.');
      }
    });
  };

  const revokeWorkspaceInvitation = (invitationId: string, email: string) => {
    if (!activeId || !window.confirm(`Revoke the invitation sent to ${email}?`)) return;
    revokeInvitation.mutate({ workspaceId: activeId, invitationId }, {
      onSuccess: async () => {
        setNoticeIsError(false);
        setNotice(`Invitation to ${email} revoked.`);
        await client.invalidateQueries({ queryKey: getListYardWorkspaceInvitationsQueryKey(activeId) });
      },
      onError: () => {
        setNoticeIsError(true);
        setNotice('Could not revoke this invitation.');
      }
    });
  };

  const revokeMember = (userId: string) => {
    if (!activeId || !window.confirm(`Remove ${userId} from this shared Yard? They will lose access to its catalog, counts, and images.`)) return;
    removeMember.mutate({ workspaceId: activeId, userId }, {
      onSuccess: async () => {
        setNoticeIsError(false);
        setNotice('Yard access removed.');
        await Promise.all([
          client.invalidateQueries({ queryKey: getListYardWorkspaceMembersQueryKey(activeId) }),
          client.invalidateQueries({ queryKey: getListYardWorkspacesQueryKey() })
        ]);
      },
      onError: () => {
        setNoticeIsError(true);
        setNotice('Could not remove this Yard member.');
      }
    });
  };

  const copyPrivateData = () => {
    if (!activeId || !privateCopy.data || privateCopy.data.imported || copyPrivateYard.isPending) return;
    const preview = privateCopy.data;
    const confirmed = window.confirm(
      `Copy ${preview.items} catalog items, ${preview.sessions} count sessions, ${preview.countLines} count lines, and ${preview.photos} photos into ${active?.name ?? 'this Yard'}? This copies the data and leaves your private Yard unchanged. This private Yard can only be copied here once.`,
    );
    if (!confirmed) return;
    setNoticeIsError(false);
    setNotice('');
    copyPrivateYard.mutate({ workspaceId: activeId }, {
      onSuccess: async result => {
        setNotice(`Copied ${result.items} items, ${result.sessions} sessions, ${result.countLines} count lines, and ${result.photos} photos. Your private yard is unchanged.`);
        await Promise.all([
          client.invalidateQueries({ queryKey: getGetYardWorkspacePrivateCopyQueryKey(activeId) }),
          client.invalidateQueries({ queryKey: getListYardItemsQueryKey() }),
          client.invalidateQueries({ queryKey: getListCountSessionsQueryKey() }),
          client.invalidateQueries({ queryKey: getGetYardSummaryQueryKey() })
        ]);
      },
      onError: error => {
        const status = (error as { status?: number }).status;
        setNoticeIsError(true);
        setNotice(status === 409
          ? 'The copy could not run because it was already completed, a matching vendor/SKU is already in this Yard, or a private photo is unavailable.'
          : 'The private yard could not be copied. Your private data was not changed. Please try again.');
      }
    });
  };

  const saveName = (event: FormEvent) => {
    event.preventDefault();
    const trace = beginProcess('yard-name');
    trace('start');
    const name = renameName.trim();
    if (!name || name.length > 120) { trace('blocked', 'validation'); setRenameError('Yard name must be between 1 and 120 characters.'); return; }
    if (saveLock.current || !canRename) { trace('blocked', !canRename ? 'permission' : 'pending'); return; }
    trace('validated');
    saveLock.current = true;
    setRenameError('');
    const callbacks = {
      onSuccess: (result: { name: string }) => {
        processAccepted(trace, result);
        if (activeId) {
          client.setQueryData(getListYardWorkspacesQueryKey(), (current: typeof workspaces.data) =>
            current?.map(workspace => workspace.id === activeId ? { ...workspace, name: result.name } : workspace));
        } else client.setQueryData(getGetPersonalYardNameQueryKey(), result);
        // Do not clear inventory queries or reload: open count drafts are unrelated.
        setRenaming(false);
        trace('ui-updated');
      },
      onError: (error: unknown) => { processFailure(trace, error); setRenameError('Could not rename this Yard. Your saved name is unchanged. Try again.'); },
      onSettled: () => { saveLock.current = false; },
    };
    if (activeId) renameWorkspace.mutate({ workspaceId: activeId, data: { name } }, callbacks);
    else savePersonalName.mutate({ data: { name } }, callbacks);
  };
  useProcessControl('yard-name', renaming, !canRename ? 'permission' : savingName ? 'pending' : !renameName.trim() || renameName.trim().length > 120 ? 'validation' : undefined);

  return <>
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button ref={yardTrigger} type="button" disabled={openingYardDialog} aria-busy={openingYardDialog} className="inline-flex min-h-11 max-w-[min(190px,calc(100vw-32px))] items-center gap-2 rounded-lg border border-[#d4d2c8] bg-[#fffefa] px-3 text-xs font-semibold text-[#35443b]" aria-label={`Yard: ${selectedName}`} data-testid="button-yard-menu">
          <span className="truncate">{selectedName}</span><ChevronDown size={15} className="shrink-0"/>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" collisionPadding={8} className="w-72 max-w-[calc(100vw-16px)]" data-testid="menu-yards"
        onCloseAutoFocus={event => {
          // Open only after the menu's focus scope has unmounted. Opening on
          // item selection lets the exiting menu reclaim the dialog's focus.
          const open = pendingYardDialog.current;
          if (open) {
            event.preventDefault();
            pendingYardDialog.current = null;
            open();
            setOpeningYardDialog(false);
          }
        }}>
        <DropdownMenuLabel>Yards · inventory context</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={activeId ?? ''} onValueChange={switchWorkspace}>
          <DropdownMenuRadioItem value="" disabled={openingYardDialog} className="min-h-11" data-testid="yard-choice-personal"><span className="min-w-0 break-words [overflow-wrap:anywhere]">{personalName.data?.name ?? 'Company Yard'}<span className="block text-xs font-normal">Personal · private to you</span></span></DropdownMenuRadioItem>
          {activeId && !active && <DropdownMenuRadioItem value={activeId} disabled className="min-h-11" data-testid={`yard-choice-${activeId}`}><span>{selectedName}<span className="block text-xs font-normal">Selected · shared inventory</span></span></DropdownMenuRadioItem>}
          {(workspaces.data ?? []).map(workspace => <DropdownMenuRadioItem key={workspace.id} value={workspace.id} disabled={openingYardDialog} className="min-h-11" data-testid={`yard-choice-${workspace.id}`}><span className="min-w-0 break-words [overflow-wrap:anywhere]">{workspace.name}<span className="block text-xs font-normal">Shared · {workspace.role}</span></span></DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
        {(workspaces.isError || personalName.isError) && <DropdownMenuItem className="min-h-11" data-testid="button-retry-yards" onSelect={() => { void workspaces.refetch(); void personalName.refetch(); }}>Yards unavailable · Retry</DropdownMenuItem>}
        <DropdownMenuSeparator/>
        <DropdownMenuItem disabled={openingYardDialog} className="min-h-11" onSelect={() => openYardDialog(() => { setNotice(''); setCreateOnly(true); setManage(true); })} data-testid="button-new-yard">Create new Yard</DropdownMenuItem>
        {canRename && <DropdownMenuItem disabled={openingYardDialog} className="min-h-11" onSelect={() => openYardDialog(() => { setRenameName(selectedName); setRenameError(''); setRenaming(true); })} data-testid="button-rename-yard">Rename Yard</DropdownMenuItem>}
        <DropdownMenuItem disabled={openingYardDialog} className="min-h-11" onSelect={() => openYardDialog(() => { setNotice(''); setCreateOnly(false); setManage(true); })} data-testid="button-yard-settings">Yard settings</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    {renaming && <Modal title="Rename Yard" close={() => { if (!saveLock.current) setRenaming(false); }} focusOnOpen>
      <form onSubmit={saveName} className="space-y-4">
        <p className="text-sm text-[#69736d]">{activeId ? 'This name is shared with all Yard members.' : 'This Yard is private to you, even when named Company Yard.'} Renaming does not move inventory or change access.</p>
        <label className="block text-sm font-bold">Yard name<input autoFocus value={renameName} disabled={savingName} onChange={event => setRenameName(event.target.value)} maxLength={120} className="form-field mt-2" data-testid="input-rename-yard"/></label>
        {renameError && <p role="alert" className="text-sm text-[#9b3d33]">{renameError}</p>}
        <div className="flex flex-wrap gap-2"><Button type="submit" disabled={savingName || !renameName.trim() || renameName.trim().length > 120} data-testid="button-save-yard-name">{savingName ? 'Saving…' : 'Save'}</Button><Button type="button" variant="outline" disabled={savingName} onClick={() => setRenaming(false)}>Cancel</Button></div>
      </form>
    </Modal>}
    {manage && <Modal title={createOnly ? 'Create new Yard' : 'Yard settings'} close={() => { if (!copyPrivateYard.isPending && !createLock.current) setManage(false); }} focusOnOpen>
      <div className="space-y-5">
        <form className="space-y-2 border-b border-[#e4e1d8] pb-5" onSubmit={createWorkspace}>
          <p className="text-sm font-bold">Create new Yard</p>
          <p className="text-xs text-[#69736d]">Creates a separate shared Yard. Your personal Yard stays private and unchanged.</p>
          <label className="sr-only" htmlFor="input-workspace-name">Yard name</label>
          <input id="input-workspace-name" autoFocus={createOnly} disabled={create.isPending} value={workspaceName} onChange={event => setWorkspaceName(event.target.value)} maxLength={120} placeholder="Company or Yard name" className="form-field" data-testid="input-workspace-name"/>
          <Button type="submit" disabled={create.isPending || !workspaceName.trim()} className="bg-[#315e45] text-white" data-testid="button-create-workspace">{create.isPending ? 'Creating…' : 'Create new Yard'}</Button>
          <Button type="button" variant="outline" disabled={create.isPending} onClick={() => setManage(false)}>Cancel</Button>
        </form>
        {!createOnly && (!activeId || active?.role === 'owner' || active?.role === 'admin') && <YardMapSettings key={activeId ?? 'private'} yard={activeId}/>}
        {!createOnly && active && <>
          <section>
            <div className="flex items-center justify-between gap-3">
              <div><p className="font-bold">{active.name}</p><p className="text-xs text-[#68736c]">{active.role} · {active.memberCount} members</p></div>
            </div>
            <p className="mt-2 text-xs leading-5 text-[#69736d]">Use the selector in the header to switch between this shared yard and your private catalog.</p>
          </section>
          {active.role === 'owner' && <section className="space-y-3 border-t border-[#e4e1d8] pt-4">
            <div>
              <p className="text-sm font-bold">Copy your private yard</p>
              <p className="mt-1 text-xs leading-5 text-[#69736d]">Copying brings your catalog, saved count sessions, count lines, and protected photos into this shared Yard. It does not move or change your private Yard. This source can be copied here once; matching vendor/SKU items stop the copy rather than being overwritten.</p>
            </div>
            {privateCopy.isLoading ? <p className="text-sm text-[#69736d]">Checking your private yard…</p> : privateCopy.isError ? <p className="text-sm text-[#9b3d33]" role="alert">Your private yard copy status could not be loaded.</p> : privateCopy.data?.imported ? <p className="rounded-lg bg-[#e8eee5] px-3 py-2 text-sm text-[#315e45]" role="status">This private yard was already copied here: {privateCopy.data.items} items, {privateCopy.data.sessions} sessions, {privateCopy.data.countLines} count lines, and {privateCopy.data.photos} photos. Your private source remains intact.</p> : privateCopy.data ? <>
              <p className="text-xs text-[#69736d]">Ready to copy: {privateCopy.data.items} items · {privateCopy.data.sessions} sessions · {privateCopy.data.countLines} count lines · {privateCopy.data.photos} photos</p>
              {privateCopy.data.items + privateCopy.data.sessions + privateCopy.data.countLines + privateCopy.data.photos === 0
                ? <p className="text-xs text-[#69736d]">There is no private yard data to copy yet.</p>
                : <Button onClick={copyPrivateData} disabled={copyPrivateYard.isPending} className="bg-[#315e45] text-white" data-testid="button-copy-private-yard">{copyPrivateYard.isPending ? 'Copying private yard…' : 'Copy private yard data'}</Button>}
            </> : null}
          </section>}
          {(active.role === 'owner' || active.role === 'admin') && <>
            <form className="space-y-2 border-t border-[#e4e1d8] pt-4" onSubmit={inviteMember}>
              <p className="text-sm font-bold">Invite a coworker by email</p>
              <input type="email" required value={inviteEmail} onChange={event => setInviteEmail(event.target.value)} placeholder="coworker@company.com" className="form-field" data-testid="input-workspace-member-email"/>
              {active.role === 'owner' && <select value={memberRole} onChange={event => setMemberRole(event.target.value as 'member' | 'admin')} className="form-field" aria-label="New member role"><option value="member">Member</option><option value="admin">Admin</option></select>}
              <Button type="submit" disabled={createInvitation.isPending || !inviteEmail.trim()} className="bg-[#315e45] text-white" data-testid="button-invite-workspace-member">{createInvitation.isPending ? 'Sending…' : 'Send invitation'}</Button>
            </form>
            <section className="border-t border-[#e4e1d8] pt-4">
              <p className="mb-2 text-sm font-bold">Yard invitations</p>
              {workspaceInvitations.isLoading ? <p className="text-sm text-[#69736d]">Loading invitations…</p> : workspaceInvitations.isError ? <p className="text-sm text-[#9b3d33]">Invitations could not be loaded.</p> :
                (workspaceInvitations.data?.length ?? 0) === 0 ? <p className="text-sm text-[#69736d]">No invitations have been sent.</p> :
                  <ul className="max-h-44 space-y-2 overflow-y-auto">{workspaceInvitations.data?.map(invitation => <li key={invitation.id} className="flex items-center justify-between gap-2 rounded-lg bg-[#f0efe8] px-3 py-2 text-xs">
                    <span className="min-w-0 break-all">
                      {invitation.email}<span className="ml-2 text-[#69736d]">({invitation.role} · {invitation.status})</span>
                    </span>
                    {invitation.status === 'pending' && (active.role === 'owner' || invitation.role === 'member') &&
                      <button type="button" className="shrink-0 font-bold text-[#963e33]" onClick={() => revokeWorkspaceInvitation(invitation.id, invitation.email)} data-testid={`button-revoke-invitation-${invitation.id}`}>Revoke</button>}
                  </li>)}</ul>}
            </section>
          </>}
          <section className="border-t border-[#e4e1d8] pt-4">
            <p className="mb-2 text-sm font-bold">Yard members</p>
            {members.isLoading ? <p className="text-sm text-[#69736d]">Loading members…</p> : members.isError ? <p className="text-sm text-[#9b3d33]">Members could not be loaded.</p> :
              <ul className="max-h-44 space-y-2 overflow-y-auto">{(members.data ?? []).map(member => <li key={member.userId} className="flex items-center justify-between gap-2 rounded-lg bg-[#f0efe8] px-3 py-2 text-xs">
                <span className="min-w-0 break-all">{member.userId}<span className="ml-2 text-[#69736d]">({member.role})</span></span>
                {(active.role === 'owner' || (active.role === 'admin' && member.role === 'member')) && member.role !== 'owner' &&
                  <button type="button" className="shrink-0 font-bold text-[#963e33]" onClick={() => revokeMember(member.userId)} data-testid={`button-remove-member-${member.userId}`}>Remove</button>}
              </li>)}</ul>}
          </section>
        </>}
        <section className="border-t border-[#e4e1d8] pt-4">
          <p className="mb-2 text-sm font-bold">Invitations for you</p>
          {incomingInvitations.isLoading ? <p className="text-sm text-[#69736d]">Checking your invitations…</p> : incomingInvitations.isError ? <p className="text-sm text-[#9b3d33]">Your invitations could not be loaded.</p> :
            (incomingInvitations.data?.length ?? 0) === 0 ? <p className="text-sm text-[#69736d]">No pending invitations for your verified email addresses.</p> :
              <ul className="space-y-2">{incomingInvitations.data?.map(invitation => <li key={invitation.id} className="flex items-center justify-between gap-3 rounded-lg bg-[#f0efe8] px-3 py-3 text-xs">
                <span className="min-w-0"><strong className="block text-sm">{invitation.workspaceName}</strong><span className="text-[#69736d]">Invited as {invitation.role}</span></span>
                <Button type="button" disabled={acceptInvitation.isPending} className="shrink-0 bg-[#315e45] text-white" onClick={() => acceptWorkspaceInvitation(invitation.id)} data-testid={`button-accept-invitation-${invitation.id}`}>{acceptInvitation.isPending ? 'Joining…' : 'Accept'}</Button>
              </li>)}</ul>}
        </section>
        {notice && <p role={noticeIsError ? 'alert' : 'status'} className={cx('text-sm', noticeIsError ? 'text-[#9b3d33]' : 'text-[#315e45]')}>{notice}</p>}
        {!active && (workspaces.data?.length ?? 0) > 0 && <p className="text-sm text-[#69736d]">Select a shared Yard in the header to manage its members.</p>}
      </div>
    </Modal>}
  </>;
}
function ErrorState({ message, retry }: { message: string; retry: () => void }) {
  return <div className="rounded-xl border border-[#d9b8ae] bg-[#fbf1ed] p-6" role="alert"><p className="font-semibold text-[#7d352d]">We couldn’t load this view.</p><p className="mt-1 text-sm text-[#735c55]">{message}</p><button onClick={retry} className="mt-4 inline-flex items-center gap-2 text-sm font-bold text-[#77392f]" data-testid="button-retry"><RotateCcw size={15}/>Try again</button></div>;
}
function PageHeading({ children, detail }: { children: ReactNode; detail?: string }) {
  return <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><h2 className="brand text-lg font-bold">{children}</h2>{detail && <p className="mt-1 text-sm text-[#6d7770]">{detail}</p>}</div></div>;
}
function Metric({ label, value, icon: Icon, accent = false }: { label: string; value: string; icon: typeof Package; accent?: boolean }) {
  return <div className={cx('rounded-xl border p-4 sm:p-5', accent ? 'border-[#345c47] bg-[#2d493c] text-[#f6f2e8]' : 'border-[#dedbd1] bg-[#fbfaf6]')}>
    <div className="flex items-center justify-between"><span className={cx('text-xs font-semibold uppercase tracking-[.12em]', accent ? 'text-[#c5d6c7]' : 'text-[#788079]')}>{label}</span><Icon size={17} className={accent ? 'text-[#e5b65e]' : 'text-[#71867a'}/></div>
    <p className={cx('mono mt-3 text-3xl font-semibold', accent ? 'text-[#f5c76c]' : 'text-[#26332f')}>{value}</p>
  </div>;
}

function SessionsPage() {
  const list = useListCountSessions();
  const summary = useGetYardSummary();
  const personalSettings = useGetPersonalSettings({ query: { queryKey: getGetPersonalSettingsQueryKey() } });
  const create = useCreateCountSession();
  const client = useQueryClient();
  const [, setLocation] = useLocation();
  const [dialog, setDialog] = useState(false);
  useYardDraftProtection(dialog);
  const [title, setTitle] = useState('');
  const [countDate, setCountDate] = useState(new Date().toISOString().slice(0, 10));
  const [countMethod, setCountMethod] = useState<'primary_only' | 'areas_first'>('primary_only');
  const countMethodTouched = useRef(false);
  const [areaNames, setAreaNames] = useState<string[]>(['']);
  const [error, setError] = useState('');
  useEffect(() => {
    if (dialog && personalSettings.data && !countMethodTouched.current) {
      setCountMethod(personalSettings.data.defaultCountMethod ?? 'primary_only');
    }
  }, [dialog, personalSettings.data]);
  const openDialog = () => {
    setTitle('');
    countMethodTouched.current = false;
    setCountMethod(personalSettings.data?.defaultCountMethod ?? 'primary_only');
    setAreaNames(['']);
    setError('');
    setDialog(true);
  };
  const start = () => {
    const trace = beginProcess('session-save'); trace('start');
    const names = areaNames.map(name => name.trim()).filter(Boolean);
    if (countMethod === 'areas_first' && names.length === 0) { trace('blocked', 'validation'); setError('Add at least one named area.'); return; }
    if (countMethod === 'primary_only' && names.length > 0) { trace('blocked', 'validation'); setError('Remove area names or choose the areas-first method.'); return; }
    if (new Set(names.map(name => name.toLocaleLowerCase())).size !== names.length) { trace('blocked', 'validation'); setError('Area names must be distinct.'); return; }
    trace('validated');
    setError('');
    create.mutate({ data: { title: title.trim() || undefined, countDate, countMethod, ...(countMethod === 'areas_first' ? { areaNames: names } : {}) } }, { onSuccess: async session => {
      processAccepted(trace, session);
      await invalidateForProcess(trace, client, getListCountSessionsQueryKey(), getGetYardSummaryQueryKey());
      setTitle('');
      setLocation(`/sessions/${session.id}`);
      trace('ui-updated');
    }, onError: error => { processFailure(trace, error); setError('The session could not be created. Check your connection and try again.'); } });
  };
  useProcessControl('session-save', dialog, create.isPending ? 'pending' : undefined);
  const active = (list.data ?? []).filter(s => s.status === 'in_progress');
  const complete = (list.data ?? []).filter(s => s.status === 'completed');
  return <Shell eyebrow="Yard counts" title="Count Sessions" actions={<Button className="bg-[#315e45] text-white hover:bg-[#274d39]" onClick={openDialog} data-testid="button-new-session"><Plus size={17}/>New count</Button>}>
    {summary.isLoading ? <div className="grid gap-3 sm:grid-cols-2" data-testid="sessions-summary-loading"><div className="h-28 animate-pulse rounded-xl bg-[#e2e0d7]"/><div className="h-28 animate-pulse rounded-xl bg-[#e2e0d7]"/></div> :
      summary.isError ? <ErrorState message="Yard summary is temporarily unavailable." retry={() => summary.refetch()}/> : <div className="grid gap-3 sm:grid-cols-2" data-testid="sessions-summary"><Metric label="Catalog items" value={fmt(summary.data?.catalogItemCount ?? 0)} icon={Package}/><Metric label="Sessions in progress" value={fmt(summary.data?.activeSessionCount ?? 0)} icon={Clock3}/></div>}
    <section className="mt-8">
      <PageHeading detail="Counts are saved to the selected Yard. Open a session to continue where you left off.">In progress <span className="mono ml-2 text-sm text-[#8a918a]">{active.length}</span></PageHeading>
      {list.isLoading ? <SessionSkeleton/> : list.isError ? <ErrorState message="Your saved sessions could not be reached." retry={() => list.refetch()}/> : active.length === 0 ? <EmptySessions onCreate={openDialog}/> :
        <div className="space-y-3">{active.map(s => <SessionRow key={s.id} session={s}/>)}</div>}
    </section>
    <section className="mt-9">
      <PageHeading detail="Finished counts stay available for review and export.">Completed <span className="mono ml-2 text-sm text-[#8a918a]">{complete.length}</span></PageHeading>
      {!list.isLoading && !list.isError && complete.length > 0 && <div className="overflow-hidden rounded-xl border border-[#dedbd1] bg-[#fbfaf6]">{complete.map(s => <SessionRow key={s.id} session={s} completed/>)}</div>}
      {!list.isLoading && !list.isError && complete.length === 0 && <p className="rounded-xl border border-dashed border-[#d7d3c8] px-5 py-6 text-sm text-[#7b827b]">Completed counts will appear here.</p>}
    </section>
    {dialog && <Modal title="Start a count" close={() => setDialog(false)} wide><div className="space-y-4">
      <label className="block text-sm font-semibold">Session name <span className="font-normal text-[#7b837c]">(optional)</span><input autoFocus value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. North yard — morning count" className="mt-2 w-full rounded-lg border border-[#d4d2c8] bg-[#fffefa] px-3 py-3 outline-none focus:border-[#537a5e] focus:ring-2 focus:ring-[#537a5e]/15" data-testid="input-session-title"/></label>
      <label className="block text-sm font-semibold">Count date<input type="date" value={countDate} onChange={e => setCountDate(e.target.value)} className="mt-2 w-full rounded-lg border border-[#d4d2c8] bg-[#fffefa] px-3 py-3" data-testid="input-session-date"/></label>
      {personalSettings.isLoading && <p className="text-sm text-[#69736d]" role="status" data-testid="status-count-default-loading">Loading your count default…</p>}
      {personalSettings.isError && <p className="text-sm text-[#9b3d33]" role="alert" data-testid="alert-count-default-error">Your saved default could not be loaded. Choose a method for this count.</p>}
      <fieldset className="space-y-2" disabled={personalSettings.isLoading}><legend className="text-sm font-semibold">Counting method</legend>
        <label className="flex cursor-pointer gap-3 rounded-lg border border-[#dedbd1] bg-white p-3"><input type="radio" name="count-method" checked={countMethod === 'primary_only'} onChange={() => { countMethodTouched.current = true; setCountMethod('primary_only'); setAreaNames(['']); }} data-testid="radio-primary-only"/><span><span className="block text-sm font-bold">Primary location</span><span className="mt-0.5 block text-xs text-[#69736d]">Count the main location, as usual.</span></span></label>
        <label className="flex cursor-pointer gap-3 rounded-lg border border-[#dedbd1] bg-white p-3"><input type="radio" name="count-method" checked={countMethod === 'areas_first'} onChange={() => { countMethodTouched.current = true; setCountMethod('areas_first'); }} data-testid="radio-areas-first"/><span><span className="block text-sm font-bold">Areas first, then primary</span><span className="mt-0.5 block text-xs text-[#69736d]">Record named staged areas before the primary location.</span></span></label>
      </fieldset>
      {countMethod === 'areas_first' && <section className="space-y-2 rounded-lg border border-[#dedbd1] bg-[#f7f6f0] p-3" aria-label="Count areas">
        <div className="flex items-center justify-between gap-2"><p className="text-sm font-bold">Secondary areas</p><span className="text-xs text-[#69736d]">{areaNames.filter(name => name.trim()).length}/20</span></div>
        {areaNames.map((name, index) => <div key={index} className="flex gap-2"><input value={name} maxLength={80} onChange={event => setAreaNames(current => current.map((value, i) => i === index ? event.target.value : value))} placeholder={`Area ${index + 1} name`} className="form-field min-w-0 flex-1" data-testid={`input-area-name-${index}`}/><button type="button" aria-label={`Remove area ${index + 1}`} disabled={areaNames.length === 1} onClick={() => setAreaNames(current => current.filter((_, i) => i !== index))} className="rounded-md border border-[#d7d3c8] px-3 text-[#86594d] disabled:opacity-40"><X size={16}/></button></div>)}
        <button type="button" disabled={areaNames.length >= 20} onClick={() => setAreaNames(current => [...current, ''])} className="inline-flex items-center gap-1 text-xs font-bold text-[#315e45] disabled:opacity-40"><Plus size={14}/>Add area</button>
      </section>}
      {error && <p className="text-sm text-[#9b3d33]" role="alert">{error}</p>}<div className="flex justify-end gap-2 pt-2"><Button variant="outline" onClick={() => setDialog(false)}>Cancel</Button><Button onClick={start} disabled={create.isPending || personalSettings.isLoading} className="bg-[#315e45] text-white" data-testid="button-create-session">{create.isPending ? 'Starting…' : personalSettings.isLoading ? 'Loading preference…' : 'Start counting'}</Button></div>
    </div></Modal>}
  </Shell>;
}
function SessionSkeleton() { return <div className="space-y-3"><div className="h-[88px] animate-pulse rounded-xl bg-[#e2e0d7]"/><div className="h-[88px] animate-pulse rounded-xl bg-[#e2e0d7]"/></div>; }
function EmptySessions({ onCreate }: { onCreate: () => void }) {
  return <div className="yard-grid rounded-2xl border border-dashed border-[#c9c6bb] bg-[#f7f6f0] px-6 py-10 text-center sm:py-14">
    <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#e5e8df] text-[#315e45]"><ClipboardList size={25}/></div>
    <h3 className="brand mt-4 text-xl font-bold">No count on the board.</h3><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#69746d]">Start a session to record today's pipe and strut. Your work saves as you go and stays ready to resume.</p>
    <Button onClick={onCreate} className="mt-5 bg-[#315e45] text-white" data-testid="button-empty-start"><Plus size={16}/>Start your first count</Button>
  </div>;
}
function SessionRow({ session, completed = false }: { session: CountSessionSummary; completed?: boolean }) {
  return <Link href={`/sessions/${session.id}`} className={cx('group flex flex-col gap-3 px-4 py-4 no-underline transition-colors sm:flex-row sm:items-center sm:justify-between sm:px-5', completed ? 'border-b border-[#e6e3da] last:border-0 hover:bg-[#f5f4ee]' : 'rounded-xl border border-[#dedbd1] bg-[#fbfaf6] hover:border-[#b8c3b6] hover:bg-[#fdfcf8]')} data-testid={`link-session-${session.id}`}>
    <div className="flex items-center gap-3"><span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg', completed ? 'bg-[#e7e9e1] text-[#5b6c60]' : 'bg-[#e7eee5] text-[#315e45]')}>{completed ? <BadgeCheck size={19}/> : <Clock3 size={19}/>}</span><div><p className="font-bold text-[#2a3531]">{session.title}</p><p className="mt-1 text-xs text-[#7a827b]">{dateLabel(session.countDate)} · Updated {dateLabel(session.updatedAt)}</p></div></div>
    <div className="flex items-center justify-between gap-6 sm:justify-end"><div className="text-left sm:text-right"><p className="mono text-sm font-semibold">{fmt(session.totalPieces)} <span className="font-sans text-xs font-normal text-[#7a827b]">pieces</span></p><p className="mono mt-1 text-xs text-[#7a827b]">{fmt(session.totalLinearFeet)} ft · {session.countedItemCount}/{session.catalogItemCount} items</p></div><span className="flex items-center gap-1 text-sm font-bold text-[#436a4e]">{completed ? 'Review' : 'Resume'}<ChevronRight size={17} className="transition-transform group-hover:translate-x-0.5"/></span></div>
  </Link>;
}

type ItemDraft = {
  vendor: string; sku: string; description: string; expandedDescription: string;
  unitLength: 10 | 16 | 20 | ''; liftSizesText: string; bundleSize: string; idNotes: string; images: string[];
};
const blankDraft = (): ItemDraft => ({ vendor: '', sku: '', description: '', expandedDescription: '', unitLength: '', liftSizesText: '', bundleSize: '', idNotes: '', images: [] });
function CatalogPage() {
  const [, setLocation] = useLocation();
  const requestedReturnSessionId = new URLSearchParams(window.location.search).get('returnTo');
  const returnSessionId = requestedReturnSessionId && /^[A-Za-z0-9_-]{1,128}$/.test(requestedReturnSessionId)
    ? requestedReturnSessionId
    : null;
  const client = useQueryClient();
  const { user } = useUser();
  const yard = getSelectedYard();
  const headers = { 'x-workspace-id': yard ?? '' };
  const catalogKey = [...getListYardItemsQueryKey(), 'editor', user?.id, yard] as const;
  const items = useListYardItems(undefined, { query: {
    queryKey: catalogKey,
    queryFn: async ({ signal }) => {
      const rows = await listYardItems(undefined, { headers, signal, cache: 'no-store' });
      const cached = new Map(client.getQueryData<CatalogItem[]>(catalogKey)?.map(row => [row.id, row]));
      // A delayed snapshot cannot roll back a newer confirmed row. An omitted
      // row is still removed, and subsequent newer edits remain visible.
      return rows.map(row => {
        const current = cached.get(row.id);
        return current && Date.parse(current.updatedAt) > Date.parse(row.updatedAt) ? current : row;
      });
    },
  } });
  const layoutKey = [...getGetCatalogLayoutQueryKey(), 'editor', user?.id, yard] as const;
  const layoutQuery = useGetCatalogLayout({ request: { headers }, query: {
    queryKey: layoutKey,
    queryFn: ({ signal }) => getCatalogLayout({ headers, signal, cache: 'no-store' }),
    enabled: !!user?.id,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  } });
  const layoutSave = useSaveCatalogLayout({ request: { headers } });
  const groupPreferencesKey = [
    ...getGetCatalogGroupPreferencesQueryKey(), 'editor', user?.id, yard,
  ] as const;
  const groupPreferencesQuery = useGetCatalogGroupPreferences({ request: { headers }, query: {
    queryKey: groupPreferencesKey,
    queryFn: ({ signal }) => getCatalogGroupPreferences({
      headers, signal, cache: 'no-store',
    }),
    enabled: !!user?.id,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    retry: false,
  } });
  const preferenceAbort = useMemo(() => new AbortController(), []);
  const groupPreferenceSave = useSaveCatalogGroupPreference({
    request: { headers, signal: preferenceAbort.signal },
  });
  const groupPreferenceQueues = useRef(new Map<string, Promise<void>>()).current;
  const groupPreferenceDesired = useRef(new Map<string, boolean>()).current;
  const [groupPreferenceChoices, setGroupPreferenceChoices] = useState<Record<string, boolean>>({});
  const [groupPreferenceStatus, setGroupPreferenceStatus] = useState<
    Record<string, { state: 'saving' | 'error'; expanded: boolean } | undefined>
  >({});
  const preferenceScopeActive = useRef(true);
  useEffect(() => () => {
    preferenceScopeActive.current = false;
    preferenceAbort.abort();
  }, [preferenceAbort]);
  const expandedGroupIds = useMemo(() => {
    const ids = new Set(groupPreferencesQuery.data?.expandedGroupIds ?? []);
    for (const [groupId, expanded] of Object.entries(groupPreferenceChoices)) {
      if (expanded) ids.add(groupId);
      else ids.delete(groupId);
    }
    return ids;
  }, [groupPreferencesQuery.data, groupPreferenceChoices]);
  const saveGroupPreference = (groupId: string, expanded: boolean) => {
    if (!user?.id || !preferenceScopeActive.current || getSelectedYard() !== yard) return;
    groupPreferenceDesired.set(groupId, expanded);
    setGroupPreferenceChoices((current) => ({ ...current, [groupId]: expanded }));
    setGroupPreferenceStatus((current) => ({
      ...current, [groupId]: { state: 'saving', expanded },
    }));
    const previous = groupPreferenceQueues.get(groupId) ?? Promise.resolve();
    const operation = previous.catch(() => {}).then(async () => {
      if (!preferenceScopeActive.current || getSelectedYard() !== yard) return;
      const requested = groupPreferenceDesired.get(groupId);
      if (requested === undefined) return;
      setGroupPreferenceStatus((current) => ({
        ...current, [groupId]: { state: 'saving', expanded: requested },
      }));
      try {
        await groupPreferenceSave.mutateAsync({
          data: { groupId, expanded: requested },
        });
        if (!preferenceScopeActive.current || getSelectedYard() !== yard) return;
        // A per-group acknowledgement is not a successful read of the entire
        // view. Keep a failed/pending load retryable until it actually succeeds.
        if (client.getQueryState(groupPreferencesKey)?.status === 'success') {
          client.setQueryData<CatalogGroupPreferences>(groupPreferencesKey, (current) => {
            const ids = new Set(current?.expandedGroupIds ?? []);
            if (requested) ids.add(groupId);
            else ids.delete(groupId);
            return { expandedGroupIds: [...ids] };
          });
        }
        if (groupPreferenceDesired.get(groupId) === requested) {
          groupPreferenceDesired.delete(groupId);
          // Keep this visit's latest choice above any read that started before
          // its write completed. Other groups still hydrate from the server.
          setGroupPreferenceStatus((current) => {
            const next = { ...current };
            delete next[groupId];
            return next;
          });
        }
      } catch {
        if (!preferenceScopeActive.current || getSelectedYard() !== yard) return;
        if (groupPreferenceDesired.get(groupId) === requested) {
          setGroupPreferenceStatus((current) => ({
            ...current, [groupId]: { state: 'error', expanded: requested },
          }));
        }
      }
    });
    groupPreferenceQueues.set(groupId, operation);
    void operation.then(() => {
      if (groupPreferenceQueues.get(groupId) === operation) groupPreferenceQueues.delete(groupId);
    });
  };
  const retryGroupPreference = (groupId: string) => {
    const desired = groupPreferenceDesired.get(groupId);
    if (desired !== undefined) saveGroupPreference(groupId, desired);
  };
  const access = useGetPipeyardAccess();
  const traceByPayload = useRef(new WeakMap<CatalogItemInput, ProcessTrace>()).current;
  const create = useCreateYardItem({ mutation: {
    mutationFn: ({ data, params }) => createYardItem(data, params, { processTrace: traceByPayload.get(data) }),
    onSuccess: (item, { data }) => { const trace = traceByPayload.get(data); if (trace) processAccepted(trace, item); },
  } });
  const update = useUpdateYardItemForAccount({ mutation: { mutationFn: ({ itemId, data }) =>
    updateYardItemForAccount(itemId, data, { headers, processTrace: traceByPayload.get(data) }) } });
  const remove = useDeleteYardItemForAccount();
  const importProvided = useImportSuppliedCatalog();
  const uploadUrl = useRequestImageUploadUrl();
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<CatalogItem | null>(null);
  const [adding, setAdding] = useState(() => Boolean(returnSessionId));
  const [draft, setDraft] = useState<ItemDraft>(blankDraft());
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [layoutError, setLayoutError] = useState('');
  const [moveGroupChoice, setMoveGroupChoice] = useState(AUTOMATIC_GROUP);
  const [newGroupName, setNewGroupName] = useState('');
  const [groupMoveNotice, setGroupMoveNotice] = useState('');
  const [busyUpload, setBusyUpload] = useState(false);
  useYardDraftProtection(adding || !!editing || busyUpload);
  const [deleteTarget, setDeleteTarget] = useState<CatalogItem | null>(null);
  const [deleteError, setDeleteError] = useState<{ itemId: string; message: string } | null>(null);
  const deleteAttempt = useRef(0);
  const [importOpen, setImportOpen] = useState(false);
  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  useYardDraftProtection(importOpen || bulkImportOpen);
  const [shelvesOpen, setShelvesOpen] = useState(false);
  const [shelfDraftDirty, setShelfDraftDirty] = useState(false);
  useYardDraftProtection(shelvesOpen && shelfDraftDirty);
  const activeLayout = layoutQuery.data?.layout ?? emptyCatalogLayout;
  const layoutUnavailable = !layoutQuery.data || layoutQuery.isError;
  const layoutBlocked = layoutUnavailable || layoutQuery.isFetching || layoutSave.isPending;
  const submitLayout = (nextLayout: CatalogLayout, afterSave?: () => void) => {
    const current = layoutQuery.data;
    if (!current) {
      setLayoutError('The saved catalog layout is not available yet. Refresh it before making changes.');
      return;
    }
    setLayoutError('');
    const exactLayout = { queryKey: layoutKey, exact: true };
    const cache = client.getQueryCache();
    const source = cache.find(exactLayout);
    const stillInScope = () => !!source && cache.find(exactLayout) === source && getSelectedYard() === yard;
    layoutSave.mutate({ data: { expectedRevision: current.revision, layout: nextLayout } }, {
      onSuccess: async (saved) => {
        if (!stillInScope()) return;
        await client.cancelQueries(exactLayout);
        if (!stillInScope()) return;
        client.setQueryData(layoutKey, saved);
        setLayoutError('');
        afterSave?.();
      },
      onError: (failure) => {
        if (!stillInScope()) return;
        const conflict = failure instanceof ApiError && failure.status === 409;
        setLayoutError(conflict
          ? 'A teammate changed this Yard’s catalog layout. The latest layout is being loaded; review it before saving again.'
          : 'The catalog layout could not be saved. Your item details were not changed; try again.');
        if (conflict) void layoutQuery.refetch();
      },
    });
  };
  const openNew = () => { setDraft(blankDraft()); setError(''); setAdding(true); };
  const openEdit = (item: CatalogItem) => {
    setDraft({ vendor: item.vendor, sku: item.sku, description: item.description, expandedDescription: item.expandedDescription ?? '', unitLength: item.unitLength, liftSizesText: item.liftSizes.join(', '), bundleSize: String(item.bundleSize ?? ''), idNotes: item.idNotes ?? '', images: [...item.images] });
    setMoveGroupChoice(activeLayout.assignments.find(assignment => assignment.itemId === item.id)?.groupId ?? AUTOMATIC_GROUP);
    setNewGroupName('');
    setGroupMoveNotice('');
    setError(''); setNotice(''); setEditing(item);
  };
  const closeForm = () => {
    setAdding(false);
    setEditing(null);
    setError('');
    if (returnSessionId) setLocation(`/sessions/${encodeURIComponent(returnSessionId)}`);
  };
  const save = () => {
    const trace = beginProcess('catalog-save');
    trace('start');
    const sizes = draft.liftSizesText.split(/[,\s]+/).map(v => Number(v)).filter(v => Number.isInteger(v) && v > 0 && v <= 10000);
    if (!draft.vendor.trim() || !draft.sku.trim() || !draft.description.trim() || !draft.unitLength) { trace('blocked', 'validation'); setError('Vendor, SKU, description and stock length are required.'); return; }
    const bundleSize = parseBundleSize(draft.bundleSize);
    if (bundleSize === undefined) { trace('blocked', 'validation'); setError(bundleSizeError); return; }
    const payload: CatalogItemInput = {
      vendor: draft.vendor.trim(), sku: draft.sku.trim(), description: draft.description.trim(),
      expandedDescription: draft.expandedDescription.trim() || null, unitLength: draft.unitLength,
      liftSizes: [...new Set(sizes)], images: draft.images,
    };
    if (bundleSize !== (editing?.bundleSize ?? null)) payload.bundleSize = bundleSize;
    // Omission leaves stored notes intact; null explicitly clears them.
    if (!editing || draft.idNotes !== (editing.idNotes ?? '')) {
      payload.idNotes = draft.idNotes.trim() || null;
    }
    trace('validated');
    traceByPayload.set(payload, trace);
    setError('');
    if (editing) {
      const itemId = editing.id;
      const exactCatalog = { queryKey: catalogKey, exact: true };
      const cache = client.getQueryCache();
      const source = cache.find(exactCatalog);
      const stillInScope = () => source && cache.find(exactCatalog) === source && getSelectedYard() === yard;
      update.mutate({ itemId, data: payload }, {
        onSuccess: async saved => {
          if (!stillInScope()) { trace('cancelled', 'yard-change'); return; }
          if (saved.id !== itemId) {
            processFailure(trace, saved);
            setError('The save response did not match this item. Reload the catalog before trying again.');
            return;
          }
          processAccepted(trace, saved);
          // Cancel older reads before patching; cancellation can restore the
          // pre-fetch cache state, so it must happen before the accepted write.
          await client.cancelQueries(exactCatalog);
          if (!stillInScope()) { trace('cancelled', 'yard-change'); return; }
          client.setQueryData<CatalogItem[]>(catalogKey, rows => rows?.map(row => row.id === itemId ? saved : row));
          closeForm();
          setNotice('Item details saved.');
          window.setTimeout(() => setNotice(''), 3500);
          trace('ui-updated');
          void invalidateForProcess(trace, client, getListYardItemsQueryKey(), getGetYardSummaryQueryKey());
        },
        onError: failure => { processFailure(trace, failure); setError(catalogEditError(failure)); },
      });
      return;
    }
    const success = async (createdItemId: string) => {
      await invalidateForProcess(trace, client, getListYardItemsQueryKey(), getGetYardSummaryQueryKey());
      if (returnSessionId && createdItemId) {
        const itemQuery = `?selectItem=${encodeURIComponent(createdItemId)}`;
        setLocation(`/sessions/${encodeURIComponent(returnSessionId)}${itemQuery}`);
        trace('ui-updated');
        return;
      }
      closeForm(); setNotice('Item added to the catalog.'); window.setTimeout(() => setNotice(''), 3500);
      trace('ui-updated');
    };
    create.mutate({ data: payload }, { onSuccess: created => success(created.id), onError: failure => { processFailure(trace, failure); setError('Could not add this item. Please try again.'); } });
  };
  const uploadImage = async (file?: File) => {
    if (!file) return;
    const trace = beginProcess('photo-transfer');
    trace('start');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) { trace('blocked', 'validation'); setError('Choose a JPG, PNG or WEBP image up to 10 MB.'); return; }
    setBusyUpload(true); setError('');
    uploadUrl.mutate({ data: { name: file.name, size: file.size, contentType: file.type as 'image/jpeg' | 'image/png' | 'image/webp' } }, {
      onSuccess: async result => {
        processAccepted(trace, result);
        trace('transfer-start');
        try {
          const response = await fetch(result.uploadURL, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
          if (!response.ok) throw new Error('Image upload failed');
          setDraft(current => ({ ...current, images: [...current.images, result.objectPath] }));
          trace('draft-updated', 'draft');
        } catch { trace('failed', 'storage'); setError('The image did not upload. Check your connection and try again.'); }
        finally { setBusyUpload(false); }
      },
      onError: error => { processFailure(trace, error); setBusyUpload(false); setError('Could not prepare this image for upload. Please try again.'); }
    });
  };
  const openDelete = (item: CatalogItem) => {
    deleteAttempt.current += 1;
    setDeleteError(null);
    setNotice('');
    setDeleteTarget(item);
  };
  const closeDelete = () => {
    if (remove.isPending) return;
    deleteAttempt.current += 1;
    setDeleteError(null);
    setDeleteTarget(null);
  };
  const removeItem = () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    const attempt = ++deleteAttempt.current;
    setDeleteError(null);
    remove.mutate({ itemId: target.id }, { onSuccess: async () => {
      await Promise.all([client.invalidateQueries({ queryKey: getListYardItemsQueryKey() }), client.invalidateQueries({ queryKey: getGetYardSummaryQueryKey() })]);
      if (deleteAttempt.current !== attempt) return;
      setDeleteTarget(null);
      setDeleteError(null);
      setNotice('Item removed from the catalog.');
    }, onError: failure => {
      if (deleteAttempt.current !== attempt) return;
      setDeleteError({
        itemId: target.id,
        message: failure instanceof ApiError && failure.status === 409
          ? 'This item is still referenced by saved counts, photo sets, or Yard map pins. Remove those references before deleting it.'
          : 'The item could not be removed. Check your connection and try again. If the problem continues, refresh the catalog and contact an administrator.',
      });
    } });
  };
  const importCatalog = () => {
    const trace = beginProcess('catalog-import'); trace('start');
    importProvided.mutate({ params: {} }, {
    onSuccess: async result => {
      processAccepted(trace, result);
      await invalidateForProcess(trace, client, getListYardItemsQueryKey(), getGetYardSummaryQueryKey());
      setImportOpen(false);
      setNotice(`Added ${result.created} catalog items; ${result.existing} matching items were left unchanged.`);
      window.setTimeout(() => setNotice(''), 5000);
      trace('ui-updated');
    },
    onError: error => { processFailure(trace, error); setNotice('The supplied catalog could not be added. Please try again.'); }
    });
  };
  const finishBulkImport = async (result: { created: number; existing: number }, trace: ProcessTrace) => {
    await invalidateForProcess(trace, client, getListYardItemsQueryKey(), getGetYardSummaryQueryKey());
    setBulkImportOpen(false);
    setNotice(`Imported ${result.created} catalog items; ${result.existing} matching items were left unchanged.`);
    trace('ui-updated');
    window.setTimeout(() => setNotice(''), 5000);
  };
  const saveGroupMove = () => {
    if (!editing) return;
    const createNew = moveGroupChoice === CREATE_GROUP;
    const cleanName = newGroupName.trim();
    if (createNew && !cleanName) {
      setLayoutError('Enter a name for the new group.');
      return;
    }
    const groupId = createNew ? crypto.randomUUID() : moveGroupChoice;
    const groups = createNew
      ? [...activeLayout.groups, { id: groupId, name: cleanName }]
      : activeLayout.groups;
    const destinationId = groupId === AUTOMATIC_GROUP ? null : groupId;
    const assignments = [
      ...activeLayout.assignments.filter(assignment => assignment.itemId !== editing.id),
      { itemId: editing.id, groupId: destinationId },
    ];
    const itemOrders = destinationId
      ? activeLayout.itemOrders.map(order => order.groupId === destinationId && !order.itemIds.includes(editing.id)
        ? { ...order, itemIds: [...order.itemIds, editing.id] }
        : order)
      : activeLayout.itemOrders;
    const nextLayout = { ...activeLayout, groups, assignments, itemOrders };
    submitLayout(nextLayout, () => {
      setMoveGroupChoice(destinationId ?? AUTOMATIC_GROUP);
      setNewGroupName('');
      setGroupMoveNotice(createNew
        ? `Created ${cleanName} and moved the item. Item details are still unsaved.`
        : 'Group assignment saved. Item details are still unsaved.');
    });
  };
  const changeGroupOrderMode = (mode: CatalogLayoutSortMode) => {
    const visibleIds = buildCatalogGroups(items.data ?? [], {
      ...activeLayout,
      groupOrderMode: 'default',
      groupOrder: [],
    }).map(group => group.id);
    const existing = new Set(activeLayout.groupOrder);
    const groupOrder = mode === 'custom'
      ? [...activeLayout.groupOrder, ...visibleIds.filter(id => !existing.has(id))]
      : activeLayout.groupOrder;
    submitLayout({ ...activeLayout, groupOrderMode: mode, groupOrder });
  };
  const changeItemOrderMode = (groupId: string, mode: CatalogLayoutSortMode) => {
    const existing = activeLayout.itemOrders.find(order => order.groupId === groupId);
    const currentItems = buildCatalogGroups(items.data ?? [], activeLayout)
      .find(group => group.id === groupId)?.items.map(item => item.id) ?? [];
    const itemOrders = activeLayout.itemOrders.filter(order => order.groupId !== groupId);
    itemOrders.push({
      groupId,
      mode,
      itemIds: existing?.itemIds ?? currentItems,
    });
    submitLayout({ ...activeLayout, itemOrders });
  };
  const moveCatalogGroup = (groupId: string, direction: -1 | 1) => {
    const ids = buildCatalogGroups(items.data ?? [], activeLayout).map(group => group.id);
    submitLayout({ ...activeLayout, groupOrder: reorderIds(ids, groupId, direction) });
  };
  const moveCatalogItem = (groupId: string, itemId: string, direction: -1 | 1) => {
    const group = buildCatalogGroups(items.data ?? [], activeLayout).find(entry => entry.id === groupId);
    if (!group) return;
    const existing = activeLayout.itemOrders.find(order => order.groupId === groupId);
    const ids = reorderIds(group.items.map(item => item.id), itemId, direction);
    const itemOrders = activeLayout.itemOrders.filter(order => order.groupId !== groupId);
    itemOrders.push({ groupId, mode: existing?.mode ?? 'custom', itemIds: ids });
    submitLayout({ ...activeLayout, itemOrders });
  };
  const filtered = useMemo(() => filterCatalogItems(items.data ?? [], query), [items.data, query]);
  const saving = create.isPending || update.isPending || layoutSave.isPending || busyUpload;
  const catalogUnavailable = items.isError && (!items.data || deniedCountAccess(items.error));
  useProcessControl('catalog-save', adding || !!editing, busyUpload ? 'storage' : saving ? 'pending' : undefined);
  return <Shell eyebrow="Yard setup" title="Item Catalog" actions={<div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => setBulkImportOpen(true)} data-testid="button-import-catalog"><FileSpreadsheet size={16}/>Import file</Button>{access.data?.role !== 'admin' && <Button variant="outline" onClick={() => setImportOpen(true)} disabled={importProvided.isPending} data-testid="button-import-supplied-catalog"><ClipboardList size={16}/>Load provided list</Button>}<Button variant="outline" onClick={() => setShelvesOpen(true)} disabled={items.isLoading || items.isError} data-testid="button-open-barcode-tools"><Printer size={16}/>Shelves & labels</Button><Button onClick={openNew} className="bg-[#315e45] text-white" data-testid="button-add-item"><Plus size={17}/>Add item</Button></div>}>
    <div className="mb-6 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-center">
      <p className="max-w-xl text-sm leading-6 text-[#6b756e]">Your catalog is the source of truth for each item's length, vendor lift sizes and identification notes.</p>
      <label className="relative block w-full sm:w-[280px]"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#7c857d]"/><input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Find vendor, SKU or item" className="w-full rounded-lg border border-[#d5d2c8] bg-[#fbfaf6] py-2.5 pl-9 pr-3 text-sm" data-testid="input-search-catalog"/></label>
    </div>
    {notice && <div role="status" className="mb-4 flex items-center gap-2 rounded-lg border border-[#c6d5c5] bg-[#edf4eb] px-4 py-3 text-sm font-semibold text-[#315e45]"><Check size={16}/>{notice}</div>}
    {(layoutQuery.isError || layoutError) && <div role="alert" className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-[#ddc79e] bg-[#faf4e8] px-4 py-3 text-sm text-[#694e25]" data-testid="text-catalog-layout-error">
      <p>{layoutError || 'The catalog layout could not be loaded. The catalog is shown in its default order until it can be refreshed.'}</p>
      <button type="button" className="font-semibold underline" onClick={() => void layoutQuery.refetch()} disabled={layoutQuery.isFetching} data-testid="button-retry-catalog-layout">Retry layout</button>
    </div>}
    {groupPreferencesQuery.isError && <div role="alert" className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-[#ddc79e] bg-[#faf4e8] px-4 py-3 text-sm text-[#694e25]" data-testid="text-catalog-group-preferences-error">
      <p>Saved group choices could not be loaded. The catalog remains available; retry to refresh the view.</p>
      <button
        type="button"
        className="font-semibold underline"
        onClick={() => void groupPreferencesQuery.refetch()}
        disabled={groupPreferencesQuery.isFetching}
        data-testid="button-retry-catalog-group-preferences"
      >Retry saved choices</button>
    </div>}
    {items.isRefetchError && !catalogUnavailable && <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-[#ddc79e] bg-[#faf4e8] px-4 py-3 text-sm text-[#694e25]">
      <p role="status" data-testid="text-catalog-refresh-error">The catalog could not be refreshed.</p>
      <button type="button" className="font-semibold underline" onClick={() => void items.refetch()} disabled={items.isFetching} data-testid="button-retry-catalog-refresh">Retry</button>
    </div>}
    {items.isLoading ? <div className="space-y-3"><div className="h-24 animate-pulse rounded-xl bg-[#e2e0d7]"/><div className="h-24 animate-pulse rounded-xl bg-[#e2e0d7]"/></div> :
      catalogUnavailable ? <ErrorState message="The catalog could not be loaded." retry={() => items.refetch()}/> :
      items.data?.length === 0 ? <CatalogEmpty onAdd={openNew}/> :
      filtered.length === 0 ? <div className="rounded-xl border border-dashed border-[#d1cec3] bg-[#f8f7f1] p-8 text-center"><Search className="mx-auto text-[#839087]"/><p className="mt-3 font-semibold">No catalog items match that search.</p><button onClick={() => setQuery('')} className="mt-2 text-sm font-bold text-[#315e45]" data-testid="button-clear-search">Clear search</button></div> :
      <CatalogItemGroups
        items={items.data ?? []}
        layout={activeLayout}
        query={query}
        layoutDisabled={layoutBlocked}
        imageUrl={imageUrl}
        onEdit={openEdit}
        onDelete={openDelete}
        onGroupModeChange={changeGroupOrderMode}
        onItemModeChange={changeItemOrderMode}
        onMoveGroup={moveCatalogGroup}
        onMoveItem={moveCatalogItem}
        expandedGroupIds={expandedGroupIds}
        groupPreferenceStatus={groupPreferenceStatus}
        onToggleGroup={(groupId, expanded, searchOnly) => {
          if (!searchOnly) saveGroupPreference(groupId, expanded);
        }}
        onRetryGroupPreference={retryGroupPreference}
      />}
    {importOpen && <Modal title="Add the supplied yard catalog?" close={() => { if (!importProvided.isPending) setImportOpen(false); }}><p className="text-sm leading-6 text-[#69736d]">This adds the 50 supplied vendor/SKU rows to your signed-in catalog, including expanded descriptions and matched lift sizes. Existing vendor/SKU matches are left unchanged. Preset pieces per lift are based on supplier lift-sheet footage divided by each item's stock length; rigid conduit notes also ask staff to verify the stock label.</p><div className="mt-6 flex justify-end gap-2"><Button variant="outline" onClick={() => setImportOpen(false)} disabled={importProvided.isPending}>Cancel</Button><Button onClick={importCatalog} disabled={importProvided.isPending} className="bg-[#315e45] text-white" data-testid="button-confirm-import-catalog">{importProvided.isPending ? 'Adding…' : 'Add supplied items'}</Button></div></Modal>}
    {shelvesOpen && <Modal title="Shelves & internal labels" close={() => setShelvesOpen(false)} wide><BarcodeTools items={items.data ?? []} onDirtyChange={setShelfDraftDirty}/></Modal>}
    {bulkImportOpen && <Modal title="Import catalog file" close={() => setBulkImportOpen(false)} wide><CatalogImportDialog existingItems={items.data ?? []} close={() => setBulkImportOpen(false)} onImported={finishBulkImport}/></Modal>}
    {(adding || editing) && <Modal title={editing ? 'Edit catalog item' : 'Add catalog item'} close={() => { if (!create.isPending) closeForm(); }} wide><div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
      {editing ? <>
        <label className="text-sm font-semibold">SKU<input value={draft.sku} onChange={e => setDraft({ ...draft, sku: e.target.value })} className="form-field" maxLength={100} autoFocus data-testid="input-item-sku"/></label>
        <label className="text-sm font-semibold">Vendor<input value={draft.vendor} onChange={e => setDraft({ ...draft, vendor: e.target.value })} className="form-field" maxLength={20} data-testid="input-item-vendor"/></label>
      </> : <>
        <label className="text-sm font-semibold">Vendor<input value={draft.vendor} onChange={e => setDraft({ ...draft, vendor: e.target.value })} className="form-field" maxLength={20} autoFocus data-testid="input-item-vendor"/></label>
        <label className="text-sm font-semibold">SKU<input value={draft.sku} onChange={e => setDraft({ ...draft, sku: e.target.value })} className="form-field" maxLength={100} data-testid="input-item-sku"/></label>
      </>}
      <label className="text-sm font-semibold sm:col-span-2">Description<input value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} className="form-field" maxLength={1000} data-testid="input-item-description"/></label>
      <label className="text-sm font-semibold sm:col-span-2">Expanded description <span className="font-normal text-[#7b837c]">(optional)</span><textarea value={draft.expandedDescription} onChange={e => setDraft({ ...draft, expandedDescription: e.target.value })} rows={2} className="form-field resize-y" maxLength={2000} data-testid="input-item-expanded-description"/></label>
      <label className="text-sm font-semibold">Item length<select value={draft.unitLength} onChange={e => setDraft({ ...draft, unitLength: e.target.value ? Number(e.target.value) as 10 | 16 | 20 : '' })} className="form-field" data-testid="select-item-length"><option value="">Choose stock length</option><option value={10}>10 feet</option><option value={16}>16 feet</option><option value={20}>20 feet</option></select></label>
      <label className="text-sm font-semibold">Vendor lift sizes <span className="font-normal text-[#7b837c]">(pieces, comma separated)</span><input value={draft.liftSizesText} onChange={e => setDraft({ ...draft, liftSizesText: e.target.value })} placeholder="e.g. 25, 50" className="form-field" data-testid="input-item-lift-sizes"/></label>
      <CatalogBundleFields prefix="item" value={draft.bundleSize} onChange={bundleSize => setDraft({ ...draft, bundleSize })} length={draft.unitLength} inputClassName="form-field"/>
      <label className="text-sm font-semibold sm:col-span-2">ID Notes <span className="font-normal text-[#7b837c]">(recognition details for the count)</span><textarea value={draft.idNotes} onChange={e => setDraft({ ...draft, idNotes: e.target.value })} rows={2} className="form-field resize-y" maxLength={5000} data-testid="input-item-id-notes"/></label>
      <div className="sm:col-span-2"><div className="mb-2 text-sm font-semibold">Item photos <span className="font-normal text-[#7b837c]">(up to 12 images, 10 MB each)</span></div><div className="flex flex-wrap gap-2">{draft.images.map((image, i) => <div key={image} className="relative"><img src={imageUrl(image)} alt={`Catalog item ${i + 1}`} className="h-20 w-24 rounded-md border border-[#dedbd1] object-cover"/><button onClick={() => setDraft({ ...draft, images: draft.images.filter((_, index) => index !== i) })} aria-label={`Remove photo ${i + 1}`} className="absolute -right-2 -top-2 rounded-full bg-[#283b34] p-1 text-white"><X size={12}/></button></div>)}{draft.images.length < 12 && <label className="flex h-20 w-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-dashed border-[#b8c3b6] text-xs font-semibold text-[#4c6c53] hover:bg-[#edf2e9]"><ImagePlus size={18}/>{busyUpload ? 'Uploading…' : 'Add photo'}<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busyUpload} onChange={e => { void uploadImage(e.target.files?.[0]); e.currentTarget.value = ''; }} data-testid="input-item-photo"/></label>}</div></div>
       {editing && <fieldset className="rounded-xl border border-[#d8d6cc] bg-[#f4f2e9] p-4 sm:col-span-2" disabled={layoutBlocked || update.isPending || busyUpload}>
         <legend className="px-1 text-sm font-bold text-[#35443b]">Catalog group</legend>
         <p className="mb-3 text-sm leading-5 text-[#69736d]">Save this display change separately. It will not save or discard the item details above.</p>
         <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
           <label className="text-sm font-semibold">Move to group
             <select value={moveGroupChoice} onChange={event => { setMoveGroupChoice(event.target.value); setLayoutError(''); setGroupMoveNotice(''); }} className="form-field" data-testid="select-item-group">
               <option value={AUTOMATIC_GROUP}>Automatic grouping</option>
               {buildCatalogGroups(items.data ?? [], activeLayout)
                 .filter(group => group.id.startsWith('auto:'))
                 .map(group => <option key={group.id} value={group.id}>{group.type}</option>)}
               {activeLayout.groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
               <option value={CREATE_GROUP}>Create group…</option>
             </select>
           </label>
           <Button
             type="button"
             onClick={saveGroupMove}
             disabled={layoutBlocked || update.isPending || busyUpload}
             className="min-h-11 bg-[#315e45] text-white"
             data-testid="button-save-item-group"
           >{moveGroupChoice === CREATE_GROUP ? 'Create group and move item' : 'Save group move'}</Button>
         </div>
         {moveGroupChoice === CREATE_GROUP && <label className="mt-3 block text-sm font-semibold">New group name
           <input value={newGroupName} onChange={event => { setNewGroupName(event.target.value); setLayoutError(''); }} className="form-field" maxLength={80} data-testid="input-new-catalog-group"/>
         </label>}
         {layoutError && <p role="alert" className="mt-3 text-sm text-[#a13e34]" data-testid="text-item-group-error">{layoutError}</p>}
         {groupMoveNotice && <p role="status" className="mt-3 text-sm font-semibold text-[#315e45]" data-testid="text-item-group-saved">{groupMoveNotice}</p>}
         {layoutSave.isPending && <p role="status" className="mt-3 text-sm text-[#69736d]">Saving the Yard catalog layout…</p>}
       </fieldset>}
      {error && <p className="sm:col-span-2 text-sm text-[#a13e34]" role="alert">{error}</p>}
      <div className="mt-3 flex justify-end gap-2 sm:col-span-2"><Button variant="outline" onClick={closeForm} disabled={saving}>Cancel</Button><Button onClick={save} disabled={saving || create.isPending || update.isPending} className="bg-[#315e45] text-white" data-testid="button-save-item">{saving ? 'Saving…' : editing ? 'Save changes' : 'Add to catalog'}</Button></div>
    </div></Modal>}
     {deleteTarget && <Modal title="Remove this catalog item?" close={closeDelete}><p className="text-sm leading-6 text-[#69736d]">Remove <strong>{deleteTarget.vendor} · {deleteTarget.sku}</strong> from the catalog? Items referenced by saved counts, photo sets, or Yard map pins cannot be removed.</p>{deleteError?.itemId === deleteTarget.id && <p className="mt-3 text-sm leading-6 text-[#a13e34]" role="alert" data-testid="text-delete-error">{deleteError.message}</p>}<div className="mt-6 flex justify-end gap-2"><Button variant="outline" onClick={closeDelete} disabled={remove.isPending}>Keep item</Button><Button onClick={removeItem} disabled={remove.isPending} className="bg-[#9b4035] text-white" data-testid="button-confirm-delete">{remove.isPending ? 'Removing…' : deleteError?.itemId === deleteTarget.id ? 'Try again' : 'Remove item'}</Button></div></Modal>}
  </Shell>;
}
function CatalogEmpty({ onAdd }: { onAdd: () => void }) {
  return <div className="yard-grid rounded-2xl border border-dashed border-[#c9c6bb] bg-[#f7f6f0] px-6 py-12 text-center sm:py-16">
    <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#e8ebe1] text-[#496d51]"><Package size={26}/></div><h2 className="brand mt-4 text-xl font-bold">Start with your own catalog.</h2><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#6b756e]">There are no items here yet. Add the items your yard actually stocks—vendor, SKU, length and lift sizes—then count against your list.</p><Button onClick={onAdd} className="mt-5 bg-[#315e45] text-white" data-testid="button-empty-add-item"><Plus size={16}/>Add your first item</Button>
  </div>;
}

function Modal({ title, children, close, wide = false, focusOnOpen = false }: { title: string; children: ReactNode; close: () => void; wide?: boolean; focusOnOpen?: boolean }) {
  const dialogElement = useRef<HTMLElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (focusOnOpen && !dialogElement.current?.contains(document.activeElement)) dialogElement.current?.focus({ preventScroll: true });
  }, [focusOnOpen]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && [...document.querySelectorAll('[role="dialog"]')].at(-1) === dialogElement.current) close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);
  return createPortal(<div className="fixed inset-0 z-50 flex items-end justify-center bg-[#17211f]/55 p-0 sm:items-center sm:p-5" onMouseDown={e => { if (e.target === e.currentTarget) close(); }}>
    <section ref={dialogElement} tabIndex={focusOnOpen ? -1 : undefined} role="dialog" aria-modal="true" aria-labelledby={titleId} className={cx('max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl border border-[#d8d5ca] bg-[#fbfaf6] p-5 shadow-2xl sm:rounded-2xl sm:p-6', wide ? 'max-w-[720px]' : 'max-w-[480px]')}>
      <div className="mb-5 flex items-start justify-between gap-4"><h2 id={titleId} className="brand text-xl font-bold">{title}</h2><button onClick={close} aria-label="Close dialog" className="rounded-lg p-1.5 text-[#69736d] hover:bg-[#eeede5]" data-testid="button-close-dialog"><X size={19}/></button></div>{children}
    </section>
  </div>, document.body);
}

function SessionPage() {
  const [, setLocation] = useLocation();
  const [, params] = useRoute('/sessions/:sessionId');
  const id = params?.sessionId ?? '';
  const yard = getSelectedYard();
  const yardHeaders = sessionYardHeaders();
  const detail = useGetCountSessionForAccount(id, { query: {
    ...sharedRefresh(!!yard), queryKey: sessionCountKey(id), enabled: !!id,
    queryFn: ({ signal }) => getCountSessionForAccount(id, { headers: yardHeaders, signal: countRefreshSignal(signal), cache: 'no-store' }),
  } });
  const accessLost = deniedCountAccess(detail.error);
  const itemsQuery = useListYardItems(undefined, { request: { headers: yardHeaders }, query: {
    ...sharedRefresh(!!yard && !accessLost), queryKey: [...getListYardItemsQueryKey(), yard], enabled: !accessLost,
    queryFn: ({ signal }) => listYardItems(undefined, { headers: yardHeaders, signal: countRefreshSignal(signal), cache: 'no-store' }),
  } });
  const updateSession = useUpdateCountSessionForAccount({ request: { headers: {
    ...yardHeaders, ...matchCountRevision(detail.data?.status ?? 'in_progress'),
  } }, mutation: { networkMode: 'always' } });
  const createItem = useCreateYardItem();
  const client = useQueryClient();
  const [calculator, setCalculator] = useState(false);
  const [photoApplyPending, setPhotoApplyPending] = useState(false);
  const [photoDraftDirty, setPhotoDraftDirty] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [captureDirty, setCaptureDirty] = useState(false);
  useSessionExitProtection(useCallback(
    () => hasUnsavedCountDrafts(id) || photoDraftDirty || captureDirty,
    [id, photoDraftDirty, captureDirty],
  ));
  const [photoReviewTarget, setPhotoReviewTarget] = useState<Pick<CountPhotoSet, 'id' | 'locationId'> | null>(null);
  const [photoMap, setPhotoMap] = useState<{ key: string; draft?: PhotoPinDraft; activeLocationId: string | null }>();
  useYardDraftProtection(photoDraftDirty || captureDirty || photoApplyPending);
  const [showStats, setShowStats] = useState(false);
  const [itemSearch, setItemSearch] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerActive, setPickerActive] = useState(0);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [suppliedPickerOpen, setSuppliedPickerOpen] = useState(false);
  const [pickerFeedback, setPickerFeedback] = useState<{ kind: 'status' | 'error'; message: string } | null>(null);
  const [suppliedSearch, setSuppliedSearch] = useState('');
  const [selectedSuppliedKeys, setSelectedSuppliedKeys] = useState<Set<string>>(() => new Set());
  const [isAddingSuppliedBatch, setIsAddingSuppliedBatch] = useState(false);
  const [areaEditorOpen, setAreaEditorOpen] = useState(false);
  useYardDraftProtection(areaEditorOpen);
  const [scanOpen, setScanOpen] = useState(false);
  const [areaDraft, setAreaDraft] = useState<Array<{ id: string | null; name: string; kind: Exclude<CountLocationKind, 'primary'> }>>([]);
  const [areaEditorError, setAreaEditorError] = useState('');
  const [countMode, setCountMode] = useState<CountMode>('guided');
  const [showOnlyUncounted, setShowOnlyUncounted] = useState(false);
  const [sessionProgressSearch, setSessionProgressSearch] = useState('');
  const draftLifecycle = useMemo<CountDraftLifecycle>(() => ({ status: 'pending' }), [id]);
  const suppliedQuery = useListSuppliedCatalog({
    query: {
      queryKey: getListSuppliedCatalogQueryKey(),
      enabled: suppliedPickerOpen,
    },
  });
  const [selectedLocationId, setSelectedLocationId] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    draftLifecycle.status = 'active';
    return () => {
      draftLifecycle.status = 'disposed';
      for (const [key, draft] of countDrafts) {
        if (!key.startsWith(`${id}:`)) continue;
        draft.photoFiles.forEach(photo => { if (photo.url) URL.revokeObjectURL(photo.url); });
        countDrafts.delete(key);
      }
    };
  }, [id, draftLifecycle]);
  useEffect(() => {
    if (detail.data) {
      const fallbackLocation = detail.data.locations.find(location => location.kind === 'primary')
        ?? detail.data.locations[0];
      setSelectedLocationId(detail.data.currentLocationId !== null
        ? detail.data.currentLocationId
        : fallbackLocation?.id ?? null);
    }
  }, [detail.data?.id]);
  const items = itemsQuery.data ?? [];
  const matchingItems = useMemo(() => searchCountCatalogItems(items, itemSearch), [items, itemSearch]);
  const lines = detail.data?.lines ?? [];
  const locations = detail.data?.locations ?? [];
  const countingLocations = useMemo(() => orderCountLocations(locations), [locations]);
  const primaryLocation = locations.find(location => location.kind === 'primary');
  const availableSuppliedItems = useMemo(
    () => filterAvailableSuppliedItems(suppliedQuery.data ?? [], items),
    [items, suppliedQuery.data],
  );
  const selectedSuppliedItems = useMemo(
    () => availableSuppliedItems.filter(entry => selectedSuppliedKeys.has(suppliedCatalogKey(entry))),
    [availableSuppliedItems, selectedSuppliedKeys],
  );
  const visibleSuppliedItems = useMemo(
    () => filterCatalogItems(availableSuppliedItems, suppliedSearch),
    [availableSuppliedItems, suppliedSearch],
  );
  const suppliedGroups = useMemo(
    () => groupSuppliedCatalogByVendor(visibleSuppliedItems),
    [visibleSuppliedItems],
  );
  const activeLocationId = selectedLocationId === undefined
    ? detail.data?.currentLocationId !== null && detail.data?.currentLocationId !== undefined
      ? detail.data.currentLocationId
      : primaryLocation?.id ?? locations[0]?.id ?? null
    : selectedLocationId;
  const activeLocation = countingLocations.find(location => location.id === activeLocationId) ?? countingLocations[0];
  const mapAccessLost = accessLost || deniedCountAccess(itemsQuery.error);
  const activeMapLocationId = activeLocation?.id ?? null;
  const photoMapKey = photoMap?.key;
  const discardPhotoPin = useCallback(() =>
    setPhotoMap(current => current?.draft && current.key === photoMapKey ? { ...current, draft: undefined } : current), [photoMapKey]);
  const photoPinIsCurrent = !mapAccessLost && detail.data?.status === 'in_progress' && photoMap?.activeLocationId === activeMapLocationId;
  useEffect(() => {
    if (!photoPinIsCurrent) discardPhotoPin();
  }, [photoPinIsCurrent, discardPhotoPin]);
  const openPhotoMap = (draft?: PhotoPinDraft) => {
    if (mapAccessLost || detail.data?.status !== 'in_progress' || getSelectedYard() !== yard ||
        (draft && (draft.yard !== yard || draft.sessionId !== id))) return;
    setCaptureOpen(false);
    setPhotoMap({ key: crypto.randomUUID(), draft, activeLocationId: activeMapLocationId });
  };
  const photoLocationId = photoReviewTarget ? photoReviewTarget.locationId : activeLocation?.id ?? null;
  const photoLocation = countingLocations.find(location => location.id === photoLocationId);
  const lineKey = countLocationItemKey;
  const lineByLocationAndItem = useMemo(() => new Map(lines.map(line => [lineKey(line.locationId, line.itemId), line])), [lines]);
  const sessionProgress = useMemo(
    () => getCountSessionProgress(items, lines, activeLocation?.id ?? null),
    [activeLocation?.id, items, lines],
  );
  const visibleSessionProgress = useMemo(
    () => searchCountSessionProgress(
      filterUncountedSessionProgress(sessionProgress, showOnlyUncounted),
      sessionProgressSearch,
    ),
    [sessionProgress, sessionProgressSearch, showOnlyUncounted],
  );
  const totalPieces = lines.reduce((sum, line) => sum + line.totalPieces, 0);
  const totalFeet = lines.reduce((sum, line) => sum + line.totalLinearFeet, 0);
  const countedItems = new Set(lines.filter(line => line.totalPieces > 0).map(line => line.itemId)).size;
  const countSuppliedItem = (entry: NonNullable<typeof suppliedQuery.data>[number]) => {
    const trace = beginProcess('catalog-import');
    trace('start');
    setPickerFeedback(null);
    createItem.mutate({ data: suppliedEntryToCatalogInput(entry) }, {
      onSuccess: async created => {
        processAccepted(trace, created);
        await invalidateForProcess(trace, client, getListYardItemsQueryKey(), getGetYardSummaryQueryKey());
        setSelectedItemId(created.id);
        setSuppliedPickerOpen(false);
        trace('ui-updated');
      },
      onError: error => { processFailure(trace, error); setPickerFeedback({ kind: 'error', message: 'That item could not be added to this count. Try again.' }); },
    });
  };
  const addSelectedSuppliedItems = async () => {
    const trace = beginProcess('catalog-import');
    trace('start');
    const selectedEntries = selectedSuppliedItems;
    if (!selectedEntries.length || isAddingSuppliedBatch || createItem.isPending) {
      trace('blocked', !selectedEntries.length ? 'validation' : 'pending');
      return;
    }
    setPickerFeedback(null);
    setIsAddingSuppliedBatch(true);
    try {
      const batch = await addSuppliedCatalogBatch(selectedEntries, entry =>
        createItem.mutateAsync({ data: suppliedEntryToCatalogInput(entry) }),
      );
      if (batch.added.length) {
        trace('accepted', batch.failed.length ? 'partial' : undefined);
        setSelectedItemId(batch.added[0].result.id);
        setItemSearch('');
        setPickerOpen(false);
        await invalidateForProcess(trace, client, getListYardItemsQueryKey(), getGetYardSummaryQueryKey());
      } else trace('failed', 'unknown-outcome');
      const failedKeys = batch.failed.map(({ entry }) => suppliedCatalogKey(entry));
      setSelectedSuppliedKeys(new Set(failedKeys));
      const failedNames = batch.failed.map(({ entry }) => `${entry.vendor} ${entry.sku}`).join(', ');
      if (!batch.failed.length) {
        const firstAdded = batch.added[0].entry;
        setPickerFeedback({
          kind: 'status',
          message: `Added ${batch.added.length} supplied item${batch.added.length === 1 ? '' : 's'}. ${firstAdded.vendor} ${firstAdded.sku} is selected for counting.`,
        });
      } else if (batch.added.length) {
        setPickerFeedback({
          kind: 'error',
          message: `Added ${batch.added.length} of ${selectedEntries.length} supplied items. Could not add: ${failedNames}. Failed items remain selected.`,
        });
      } else {
        setPickerFeedback({
          kind: 'error',
          message: `Could not add any of the ${selectedEntries.length} selected supplied items: ${failedNames}. Your selections remain available to retry.`,
        });
        setSelectedSuppliedKeys(new Set(selectedEntries.map(suppliedCatalogKey)));
      }
      trace('ui-updated');
    } catch {
      trace('failed', 'unknown-outcome');
      setPickerFeedback({
        kind: 'error',
        message: 'The supplied items were added, but the catalog could not be refreshed. Close and reopen this chooser to check the results.',
      });
    } finally {
      setIsAddingSuppliedBatch(false);
    }
  };
  const openSuppliedPicker = () => {
    setPickerFeedback(null);
    setSuppliedSearch('');
    setSelectedSuppliedKeys(new Set());
    setSuppliedPickerOpen(true);
  };
  const locationIndex = Math.max(0, countingLocations.findIndex(location => location.id === activeLocation?.id));
  const selectCatalogItem = (item: CatalogItem) => {
    setSelectedItemId(item.id);
    setItemSearch('');
    setPickerOpen(false);
    window.requestAnimationFrame(() => {
      document.getElementById(`card-count-item-${item.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };
  const requestedSelectItemId = new URLSearchParams(window.location.search).get('selectItem');
  useEffect(() => {
    if (!requestedSelectItemId || !itemsQuery.data) return;
    const requestedItem = itemsQuery.data.find(item => item.id === requestedSelectItemId);
    if (!requestedItem) return;
    selectCatalogItem(requestedItem);
    setLocation(`/sessions/${encodeURIComponent(id)}`, { replace: true });
  }, [id, itemsQuery.data, requestedSelectItemId, setLocation]);
  const moveToLocation = (location: (typeof countingLocations)[number]) => {
    const trace = beginProcess('session-save');
    trace('start');
    if (photoApplyPending || (photoDraftDirty && !window.confirm('Discard unsaved photo edits and move to another area?'))) {
      trace(photoApplyPending ? 'blocked' : 'cancelled', photoApplyPending ? 'pending' : 'cancelled'); return;
    }
    if (!detail.data || detail.data.status !== 'in_progress') {
      setSelectedLocationId(location.id);
      setPhotoReviewTarget(null);
      trace('draft-updated', 'draft');
      return;
    }
    if (!canMoveToCountLocation(countingLocations, activeLocationId, location.id, countMode)) { trace('blocked', 'validation'); return; }
    setSelectedLocationId(location.id);
    setPhotoReviewTarget(null);
    updateSession.mutate({ sessionId: id, data: { title: detail.data.title, status: detail.data.status, currentLocationId: location.id } }, {
      onSuccess: async result => {
        processAccepted(trace, result);
        await invalidateForProcess(trace, client, getGetCountSessionForAccountQueryKey(id), getListCountSessionsQueryKey());
      },
      onError: error => {
        processFailure(trace, error);
        setSelectedLocationId(activeLocationId);
        setError('Could not save your place in this count. Please try again.');
      }
    });
  };
  const applyScanSelection = async ({ itemId, location }: ScanSelection, isCurrent: () => boolean) => {
    const yard = getSelectedYard();
    const refreshed = await detail.refetch({ throwOnError: true });
    if (!isCurrent() || yard !== getSelectedYard() ||
        !refreshed.data?.locations.some(entry => entry.id === location.id && entry.shelfId === location.shelfId)) {
      throw new Error('Scanned shelf could not be loaded in the active Yard');
    }
    setSelectedLocationId(location.id);
    setPhotoReviewTarget(null);
    setSelectedItemId(itemId);
    setItemSearch('');
    setPickerOpen(false);
    setError('');
    window.requestAnimationFrame(() => {
      document.getElementById(`card-count-item-${itemId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };
  const openScanner = () => {
    const trace = beginProcess('barcode-scan');
    if (photoApplyPending || photoDraftDirty) { trace('blocked', photoApplyPending ? 'pending' : 'draft'); setError('Save or remove unsaved photo changes before scanning labels.'); return; }
    if (hasUnsavedCountDrafts(id)) { trace('blocked', 'draft'); setError('Save or remove unsaved item changes before scanning labels.'); return; }
    setError('');
    setScanOpen(true);
  };
  const finish = () => {
    const trace = beginProcess('session-save');
    trace('start');
    if (!detail.data) { trace('blocked', 'not-ready'); return; }
    if (hasUnsavedCountDrafts(id) || photoDraftDirty || captureDirty || photoApplyPending) {
      trace('blocked', photoApplyPending ? 'pending' : 'draft');
      setError('Save or remove unsaved item and photo changes before completing this count.');
      return;
    }
    setError('');
    updateSession.mutate({ sessionId: id, data: { title: detail.data.title, status: 'completed' } }, { onSuccess: async result => {
      processAccepted(trace, result);
      await invalidateForProcess(trace, client, getGetCountSessionForAccountQueryKey(id), getListCountSessionsQueryKey(), getGetYardSummaryQueryKey());
    }, onError: error => { processFailure(trace, error); setError('Could not complete this count. Your saved lines are still safe; try again.'); } });
  };
  const reopen = () => {
    const trace = beginProcess('session-save');
    trace('start');
    if (!detail.data) { trace('blocked', 'not-ready'); return; }
    updateSession.mutate({ sessionId: id, data: { title: detail.data.title, status: 'in_progress' } }, { onSuccess: async result => {
      processAccepted(trace, result);
      await invalidateForProcess(trace, client, getGetCountSessionForAccountQueryKey(id), getListCountSessionsQueryKey(), getGetYardSummaryQueryKey());
    }, onError: error => { processFailure(trace, error); setError('Could not reopen this session. Please try again.'); } });
  };
  const openAreaEditor = () => {
    setAreaDraft(countingLocations.filter(location => location.kind !== 'primary' && !location.shelfId).map(location => ({
      id: location.id,
      name: location.name,
      kind: location.kind as Exclude<CountLocationKind, 'primary'>,
    })));
    setAreaEditorError('');
    setAreaEditorOpen(true);
  };
  const moveAreaDraft = (index: number, offset: -1 | 1) => {
    setAreaDraft(current => {
      const targetIndex = index + offset;
      if (targetIndex < 0 || targetIndex >= current.length) return current;
      if (current[index]?.kind !== 'area' || current[targetIndex]?.kind !== 'area') return current;
      const next = [...current];
      [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
      return next;
    });
  };
  const saveAreas = () => {
    const trace = beginProcess('session-save');
    trace('start');
    if (!detail.data) { trace('blocked', 'not-ready'); return; }
    const names = areaDraft.map(area => area.name.trim());
    if (names.some(name => !name)) {
      trace('blocked', 'validation');
      setAreaEditorError('Enter a name for each area before saving.');
      return;
    }
    if (names.length > 20) {
      trace('blocked', 'validation');
      setAreaEditorError('A count can have up to 20 areas.');
      return;
    }
    if (new Set(names.map(name => name.toLocaleLowerCase())).size !== names.length) {
      trace('blocked', 'validation');
      setAreaEditorError('Area names must be distinct.');
      return;
    }
    setAreaEditorError('');
    trace('validated');
    updateSession.mutate({
      sessionId: id,
      data: {
        title: detail.data.title,
        status: detail.data.status,
        areaNames: names,
        areaOrder: areaDraft.map(area => area.id),
        areaKinds: areaDraft.map(area => area.kind),
      },
    }, {
      onSuccess: async result => {
        processAccepted(trace, result);
        await invalidateForProcess(trace, client, getGetCountSessionForAccountQueryKey(id), getListCountSessionsQueryKey());
        setAreaEditorOpen(false);
        trace('ui-updated');
      },
      onError: error => { processFailure(trace, error); setAreaEditorError('Could not save these areas. Your saved counts are unchanged; try again.'); },
    });
  };
  const addCountArea = (kind: Exclude<CountLocationKind, 'primary'>) => {
    if (areaDraft.length >= 20) return;
    const currentLocations = areaDraft.map((area, position) => ({
      id: area.id,
      name: area.name,
      kind: area.kind,
      position,
    }));
    const newArea = {
      id: null,
      name: kind === 'area' ? '' : nextNumberedAreaName(kind, currentLocations),
      kind,
    };
    setAreaDraft(current => orderCountLocations([
      ...current.map((area, position) => ({ ...area, position })),
      { ...newArea, position: current.length },
    ]));
  };
  const exportRows = useMemo(() => {
    const rows = countingLocations.flatMap(location => items.map(item => {
      const line = lineByLocationAndItem.get(lineKey(location.id, item.id));
      return [location.name, item.vendor, item.sku, item.description, line?.unitLengthSnapshot ?? item.unitLength, line?.primarySingles ?? 0, line?.primaryBundleCount ?? 0, line?.primaryBundleSize ?? '', line?.overstockSingles ?? 0, line?.overstockLifts.map(l => `${l.liftCount} × ${l.piecesPerLift}`).join('; ') ?? '', line?.damagedSingles ?? 0, line?.entryNote ?? '', line?.totalPieces ?? 0, line?.totalLinearFeet ?? 0];
    }));
    return [...rows, ['COMBINED SESSION TOTAL', '', '', '', '', '', '', '', '', '', '', '', `${fmt(totalPieces)} pieces`, `${fmt(totalFeet)} ft`]];
  }, [items, lineByLocationAndItem, countingLocations, totalFeet, totalPieces]);
  const openSavedPhotoSet = (set: Pick<CountPhotoSet, 'id' | 'locationId'>) => {
    if (photoApplyPending || (photoDraftDirty && !window.confirm('Discard unsaved photo review edits and open this saved set?'))) return;
    if (!captureDirty) setCaptureOpen(false);
    setPhotoReviewTarget(set);
    window.requestAnimationFrame(() => {
      const review = document.getElementById('session-photo-review');
      review?.focus({ preventScroll: true });
      review?.scrollIntoView({ block: 'start' });
    });
  };
  const pageTitle = accessLost ? 'Count Unavailable' : detail.data ? capitalizeSessionHeading(detail.data.title) : 'Loading Session';
  useProcessControl('session-save', !!detail.data && (areaEditorOpen || detail.data.status === 'in_progress'),
    accessLost ? 'permission' : updateSession.isPending ? 'pending' : undefined);
  return <Shell eyebrow="Count session" title={pageTitle}
    actions={!accessLost && detail.data && <>
      <Button type="button" variant="outline" onClick={() => {
        const review = document.getElementById('session-photo-review');
        review?.focus({ preventScroll: true });
        review?.scrollIntoView({ block: 'start' });
      }} disabled={!itemsQuery.data} data-testid="button-jump-photo-review">Review photos</Button>
      {detail.data.status === 'in_progress' && <Button type="button" variant="outline" aria-expanded={captureOpen} aria-controls={captureOpen ? 'session-photo-capture' : undefined}
      onClick={() => {
        if (captureOpen) document.getElementById('session-photo-capture')?.scrollIntoView({ block: 'start' });
        else setCaptureOpen(true);
      }} data-testid="button-open-photo-capture"><Camera size={16}/>Capture photos</Button>}
    </>}
    headerControls={<div className="flex shrink-0 items-center gap-1" aria-label="Session controls">
    <Link href="/sessions" aria-label="All sessions" title="All sessions" className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#4e5d55] hover:bg-[#e8e7de] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#315e45]" data-testid="link-back-sessions"><ArrowLeft size={18}/></Link>
    <button type="button" onClick={() => setCalculator(!calculator)} className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[#d8d5ca] hover:bg-[#f0efe8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#315e45]" aria-label="Calculator" title="Calculator" aria-expanded={calculator} aria-controls="session-calculator" data-testid="button-toggle-calculator"><Calculator size={17}/></button>
  </div>} headerMeta={!accessLost && detail.data && <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="session-header-metadata">
    <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-bold', detail.data.status === 'completed' ? 'bg-[#e4eee3] text-[#3f6949]' : 'bg-[#f4ead4] text-[#866125]')} data-testid="session-header-status"><span className="h-1.5 w-1.5 rounded-full bg-current"/>{statusLabel(detail.data.status)}</span>
    <span className="text-[11px] text-[#778078]" data-testid="session-header-count-started">Count Started: {dateLabel(detail.data.countDate)}</span>
    <span className="mono text-[11px] text-[#778078]" data-testid="session-header-last-saved">Last Saved: {dateLabel(detail.data.updatedAt)}</span>
  </div>}>
    {captureOpen && detail.data && <div id="session-photo-capture" className="scroll-mt-36"><CountPhotoCapture
      sessionId={id} title={detail.data.title} locations={countingLocations} initialLocationId={activeLocation?.id ?? null}
      readOnly={detail.data.status === 'completed'} accessLost={mapAccessLost} onReloadAccess={() => { void detail.refetch(); if (deniedCountAccess(itemsQuery.error)) void itemsQuery.refetch(); }}
      onDirtyChange={setCaptureDirty} onClose={() => setCaptureOpen(false)} onReview={openSavedPhotoSet} onOpenMap={openPhotoMap}/></div>}
    {accessLost ? <div role="alert" data-testid="session-access-lost"><p>This count is no longer available in this Yard.</p>{!captureOpen && <Button type="button" variant="outline" onClick={() => void detail.refetch()} data-testid="button-reload-session-access">Check access</Button>}</div> : detail.isLoading || itemsQuery.isLoading ? <SessionSkeleton/> : !detail.data ? <ErrorState message="This count session could not be opened." retry={() => detail.refetch()}/> : <>
      {detail.isError && <p role="status">Could not refresh saved counts. Your draft is still here. Reconnect to see the latest values.</p>}
      {detail.data.status === 'completed' && <p role="status" className="mb-4 text-sm font-semibold">This count is complete and read-only. Any unsaved inputs will not be included in the totals.</p>}
      {itemsQuery.isError ? <ErrorState message="Catalog items could not be loaded for counting." retry={() => itemsQuery.refetch()}/> : itemsQuery.isLoading ? <p role="status" className="mb-5 rounded-xl border border-dashed border-[#d7d3c8] px-5 py-6 text-sm text-[#69736d]">Loading catalog items…</p> : items.length === 0 ? detail.data.status === 'completed' ? <p className="mb-5 rounded-xl border border-dashed border-[#d7d3c8] px-5 py-6 text-sm text-[#69736d]">This count has no items. Reopen it to choose an item and count.</p> : <EmptyCountSession onCountFirstItem={openSuppliedPicker}/> : <div className="relative mb-5">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2"><label htmlFor="session-item-search" className="block text-xs font-bold text-[#59655e]">Choose a catalog item</label><div className="flex flex-wrap gap-2">{detail.data.status === 'in_progress' && <Button type="button" variant="outline" onClick={openScanner} data-testid="button-open-scan"><Search size={15}/>Scan labels</Button>}{detail.data.status === 'in_progress' && <Button type="button" variant="outline" onClick={openSuppliedPicker} data-testid="button-add-supplied-item"><Plus size={15}/>Add supplied item</Button>}</div></div>
        <div className="relative"><Search size={17} className="pointer-events-none absolute left-3 top-3.5 text-[#788079]"/><input id="session-item-search" value={itemSearch} onFocus={() => setPickerOpen(true)} onChange={event => {setItemSearch(event.target.value); setPickerOpen(true); setPickerActive(0);}} onKeyDown={event => {if(event.key==='ArrowDown'){event.preventDefault();setPickerActive(v=>Math.min(v+1,Math.max(0,matchingItems.length-1)));} if(event.key==='ArrowUp'){event.preventDefault();setPickerActive(v=>Math.max(0,v-1));} if(event.key==='Enter'&&pickerOpen&&matchingItems[pickerActive]){event.preventDefault();selectCatalogItem(matchingItems[pickerActive]);} if(event.key==='Escape')setPickerOpen(false);}} placeholder={selectedItemId ? 'Search another vendor, SKU or description' : 'Search vendor, SKU or description'} role="combobox" aria-autocomplete="list" aria-expanded={pickerOpen} aria-controls="session-item-results" aria-activedescendant={pickerOpen && matchingItems[pickerActive] ? `session-item-option-${matchingItems[pickerActive].id}` : undefined} autoComplete="off" className="form-field !mt-0 !pl-10 !pr-12" data-testid="input-session-item-search"/>{itemSearch && <button type="button" aria-label="Clear item search" onClick={() => {setItemSearch('');setPickerOpen(true);setPickerActive(0);}} className="absolute right-3 top-2.5 rounded p-1 text-[#647168]" data-testid="button-clear-item-search"><X size={17}/></button>}</div>
        {pickerOpen && <div id="session-item-results" role="listbox" className="absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-[#d8d5ca] bg-[#fbfaf6] p-1 shadow-lg">{matchingItems.length === 0 ? <p className="p-3 text-sm text-[#69736d]" role="status">{itemSearch ? 'No matching items. Search only selects existing catalog items.' : 'No items available.'}</p> : matchingItems.map((item,index)=><button type="button" id={`session-item-option-${item.id}`} role="option" aria-selected={index===pickerActive} key={item.id} onMouseEnter={()=>setPickerActive(index)} onClick={()=>selectCatalogItem(item)} className={cx('block w-full rounded-lg px-3 py-2 text-left',index===pickerActive?'bg-[#e7eee5]':'hover:bg-[#f0efe8]')} data-testid={`option-session-item-${item.id}`}><span className="font-semibold">{item.vendor} <span className="mono text-xs">{item.sku}</span></span><span className="block truncate text-xs text-[#69736d]">{item.description}</span></button>)}</div>}
      </div>}
      <section className="mb-4 rounded-xl border border-[#dedbd1] bg-[#fbfaf6] p-4" aria-label="Counting method">
        <div className="mb-3"><h2 className="brand font-bold">Choose how to count</h2><p className="mt-1 text-xs text-[#69736d]">Both methods use the same saved areas and count entries.</p></div>
        <div className="grid gap-2 sm:grid-cols-2">
          <button type="button" onClick={() => setCountMode('guided')} aria-pressed={countMode === 'guided'} className={cx('rounded-lg border px-4 py-3 text-left', countMode === 'guided' ? 'border-[#315e45] bg-[#e9f0e6]' : 'border-[#dedbd1] bg-white hover:bg-[#f4f3ed]')} data-testid="button-count-mode-guided"><span className="block text-sm font-bold">Guided Counting</span><span className="mt-1 block text-xs text-[#69736d]">Move through each area in order with Previous and Next.</span></button>
          <button type="button" onClick={() => setCountMode('area')} aria-pressed={countMode === 'area'} className={cx('rounded-lg border px-4 py-3 text-left', countMode === 'area' ? 'border-[#315e45] bg-[#e9f0e6]' : 'border-[#dedbd1] bg-white hover:bg-[#f4f3ed]')} data-testid="button-count-mode-area"><span className="block text-sm font-bold">Area Counting</span><span className="mt-1 block text-xs text-[#69736d]">Choose any configured area directly.</span></button>
        </div>
      </section>
      <section className="mb-6 rounded-xl border border-[#dedbd1] bg-[#fbfaf6] p-4" aria-label="Location totals">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><h2 className="brand font-bold">Count areas</h2><p className="mt-1 text-xs text-[#69736d]">{countMode === 'guided' ? 'Follow the ordered steps; your current area is saved as you move.' : 'Choose any configured area directly. Each area keeps its own counts.'}</p></div><div className="flex items-center gap-3">{countMode === 'guided' && <span className="text-xs font-semibold text-[#69736d]">Step {locationIndex + 1} of {countingLocations.length}</span>}{detail.data.status === 'in_progress' && <button type="button" onClick={openAreaEditor} className="inline-flex items-center gap-1 rounded-lg border border-[#d8d5ca] bg-white px-3 py-2 text-xs font-bold text-[#315e45] hover:bg-[#f0efe8]" data-testid="button-edit-areas"><Plus size={14}/>Edit areas</button>}</div></div>
        {countMode === 'area' && <label className="mb-3 block max-w-lg text-xs font-bold text-[#59655e]">Choose an area<select value={activeLocation?.id ?? ''} disabled={updateSession.isPending} onChange={event => { const selected = countingLocations.find(location => location.id === event.target.value); if (selected) moveToLocation(selected); }} className="form-field mt-1.5" data-testid="select-count-area">{countingLocations.map(location => <option key={location.id ?? 'legacy-primary'} value={location.id ?? ''}>{location.name}</option>)}</select></label>}
        {countMode === 'guided' && <div className="flex flex-wrap gap-2">{countingLocations.map((location, index) => {
          const locationLines = lines.filter(line => line.locationId === location.id);
          const pieces = locationLines.reduce((sum, line) => sum + line.totalPieces, 0);
          const feet = locationLines.reduce((sum, line) => sum + line.totalLinearFeet, 0);
          const isAhead = detail.data.status === 'in_progress' && countMode === 'guided' && index > locationIndex + 1;
          return <button key={location.id ?? 'legacy-primary'} type="button" disabled={isAhead || updateSession.isPending} onClick={() => moveToLocation(location)} className={cx('min-w-[145px] rounded-lg border px-3 py-2 text-left disabled:cursor-not-allowed disabled:opacity-50', activeLocation?.id === location.id ? 'border-[#315e45] bg-[#e9f0e6]' : 'border-[#dedbd1] bg-white hover:bg-[#f4f3ed]')} data-testid={`button-location-${location.id ?? 'primary'}`}>
            <span className="block text-xs font-bold">{location.name}</span>{showStats && <span className="mono mt-1 block text-[10px] text-[#69736d]">{fmt(pieces)} pcs · {fmt(feet)} ft</span>}
          </button>;
        })}</div>}
      </section>
      {calculator && <div id="session-calculator"><CalculatorPanel onClose={() => setCalculator(false)}/></div>}
      {error && <div role="alert" className="mb-4 rounded-lg border border-[#ddb9ae] bg-[#fbf1ed] px-4 py-3 text-sm text-[#8e3b32]">{error}</div>}
      {areaEditorOpen && detail.data.status !== 'completed' && <Modal title="Edit count areas" close={() => { if (!updateSession.isPending) setAreaEditorOpen(false); }}><p className="mb-4 text-sm leading-6 text-[#69736d]">Rename and reorder named areas, or add numbered Overstock and Damaged areas, up to 20 secondary areas total. Numbered areas stay in numeric order, and saved quantities stay with each area.</p><div className="space-y-2" aria-label="Edit areas">{areaDraft.map((area, index) => {
        const isExistingArea = area.id !== null;
        return <div key={area.id ?? `new-area-${index}`} className="flex items-center gap-2">
          <span className="w-24 shrink-0 text-xs font-semibold text-[#69736d]">{area.kind === 'area' ? (isExistingArea ? 'Named area' : 'New named area') : area.kind === 'overstock' ? 'Overstock' : 'Damaged'}</span>
          {area.kind === 'area' ? <input value={area.name} maxLength={80} onChange={event => setAreaDraft(current => current.map((value, i) => i === index ? { ...value, name: event.target.value } : value))} placeholder={`Area ${index + 1} name`} className="form-field min-w-0 flex-1" data-testid={`input-edit-area-${index}`}/> : <span className="min-w-0 flex-1 rounded-md border border-[#e1ded4] bg-[#f4f3ed] px-3 py-2 text-sm font-semibold">{area.name}</span>}
          <div className="flex gap-1">
            <button type="button" aria-label={`Move area ${index + 1} up`} disabled={area.kind !== 'area' || index === 0 || areaDraft[index - 1]?.kind !== area.kind || updateSession.isPending} onClick={() => moveAreaDraft(index, -1)} className="rounded-md border border-[#d7d3c8] p-2 text-[#315e45] disabled:opacity-40" data-testid={`button-move-area-up-${index}`}><ArrowUp size={15}/></button>
            <button type="button" aria-label={`Move area ${index + 1} down`} disabled={area.kind !== 'area' || index === areaDraft.length - 1 || areaDraft[index + 1]?.kind !== area.kind || updateSession.isPending} onClick={() => moveAreaDraft(index, 1)} className="rounded-md border border-[#d7d3c8] p-2 text-[#315e45] disabled:opacity-40" data-testid={`button-move-area-down-${index}`}><ArrowDown size={15}/></button>
          </div>
          {!isExistingArea && <button type="button" aria-label={`Remove new area ${index + 1}`} disabled={updateSession.isPending} onClick={() => setAreaDraft(current => current.filter((_, i) => i !== index))} className="rounded-md border border-[#d7d3c8] px-3 py-2 text-[#86594d] disabled:opacity-40" data-testid={`button-remove-new-area-${index}`}><X size={15}/></button>}
        </div>;
      })}</div><div className="mt-3 flex flex-wrap gap-x-4 gap-y-2"><button type="button" disabled={areaDraft.length >= 20 || updateSession.isPending} onClick={() => addCountArea('area')} className="inline-flex items-center gap-1 text-xs font-bold text-[#315e45] disabled:opacity-40" data-testid="button-add-session-area"><Plus size={14}/>Add named area</button><button type="button" disabled={areaDraft.length >= 20 || updateSession.isPending} onClick={() => addCountArea('overstock')} className="inline-flex items-center gap-1 text-xs font-bold text-[#315e45] disabled:opacity-40" data-testid="button-add-overstock-area"><Plus size={14}/>Add Overstock area</button><button type="button" disabled={areaDraft.length >= 20 || updateSession.isPending} onClick={() => addCountArea('damaged')} className="inline-flex items-center gap-1 text-xs font-bold text-[#315e45] disabled:opacity-40" data-testid="button-add-damaged-area"><Plus size={14}/>Add Damaged area</button></div>{areaEditorError && <p className="mt-3 text-sm text-[#9b3d33]" role="alert">{areaEditorError}</p>}<div className="mt-6 flex justify-end gap-2"><Button variant="outline" onClick={() => setAreaEditorOpen(false)} disabled={updateSession.isPending}>Cancel</Button><Button onClick={saveAreas} disabled={updateSession.isPending} className="bg-[#315e45] text-white" data-testid="button-save-session-areas">{updateSession.isPending ? 'Saving…' : 'Save areas'}</Button></div></Modal>}
      {items.length > 0 && <>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#e9e8df] px-4 py-3"><div><p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#788079]">Counting now</p><h2 className="brand text-lg font-bold">{activeLocation?.name ?? 'Primary location'}</h2></div>{countMode === 'guided' && countingLocations.length > 1 && <div className="flex gap-2"><Button variant="outline" disabled={locationIndex === 0 || updateSession.isPending} onClick={() => moveToLocation(countingLocations[locationIndex - 1])}><ArrowLeft size={15}/>Previous</Button><Button disabled={locationIndex >= countingLocations.length - 1 || updateSession.isPending || detail.data.status === 'completed'} onClick={() => moveToLocation(countingLocations[locationIndex + 1])} className="bg-[#315e45] text-white">Next area<ArrowRight size={15}/></Button></div>}</div>
        {selectedItemId ? <div className="space-y-4">{items.filter(item => item.id === selectedItemId).map(item => {
          const existingLine = lineByLocationAndItem.get(lineKey(activeLocation?.id ?? null, item.id));
          return <CountCard key={`${activeLocation?.id ?? 'legacy'}-${item.id}`} item={item} unitLengthOverride={existingLine?.unitLengthSnapshot ?? undefined} existing={existingLine} sessionId={id} draftLifecycle={draftLifecycle} locationId={activeLocation?.id ?? null} locationName={activeLocation?.name ?? 'Primary location'} locationKind={activeLocation?.kind ?? 'primary'} readOnly={detail.data?.status === 'completed'} applyLocked={photoApplyPending}/>;
        })}</div> : <p className="rounded-xl border border-dashed border-[#c9c6bb] bg-[#fbfaf6] px-4 py-6 text-sm text-[#69736d]">Select a catalog item above to enter or review its count.</p>}
      </>}
      {scanOpen && detail.data.status === 'in_progress' && <Modal title="Scan SKU, then shelf" close={() => setScanOpen(false)}><BarcodeScanner key={id} sessionId={id} items={items} hasUnsavedDrafts={() => hasUnsavedCountDrafts(id)} onSelected={applyScanSelection} onClose={() => setScanOpen(false)}/></Modal>}
      <SessionYardMap key={`${yard ?? 'private'}:${id}:${photoMap?.key ?? ''}`} yard={yard} sessionId={id} title={detail.data.title}
        readOnly={mapAccessLost || detail.data.status === 'completed'} items={items} locations={locations} activeLocationId={activeMapLocationId} activeItemId={selectedItemId}
        openedFromCapture={!!photoMap} draft={photoPinIsCurrent ? photoMap?.draft : undefined} onDiscardDraft={discardPhotoPin}/>
    </>}
      {detail.data && itemsQuery.data && <div id="session-photo-review" tabIndex={-1} className="scroll-mt-36"><PhotoPileCounter
        key={`${id}:${photoLocationId ?? 'legacy'}:${photoReviewTarget?.id ?? ''}`}
        sessionId={id}
        locationId={photoLocationId}
        locationName={photoLocation?.name ?? (photoLocationId ? 'Unavailable location' : 'Primary location')}
        locations={countingLocations}
        initialSetId={photoReviewTarget?.id}
        onOpenSet={openSavedPhotoSet}
        items={items}
        readOnly={detail.data.status === 'completed'}
        accessLost={accessLost || deniedCountAccess(itemsQuery.error)}
        imageUrl={imageUrl}
        onBeforeApply={() => !hasUnsavedCountDrafts(id)}
        onApplyPendingChange={setPhotoApplyPending}
        savedLines={lines}
        locationKind={photoLocation?.kind ?? 'primary'}
        onDirtyChange={setPhotoDraftDirty}
      /></div>}
    {!accessLost && detail.data && !itemsQuery.isLoading && <>
      {suppliedPickerOpen && <Modal title={items.length ? 'Add supplied items' : 'Choose supplied items to count'} close={() => { if (!createItem.isPending && !isAddingSuppliedBatch) { setSuppliedPickerOpen(false); setSuppliedSearch(''); } }} wide>
        <p className="mb-4 text-sm leading-6 text-[#69736d]">Select one or more supplied items, then use the separate add action. You can also add a single item from its row.</p>
        <div className="mb-4">
          <label htmlFor="supplied-item-search" className="mb-1.5 block text-xs font-bold text-[#59655e]">Search supplied items</label>
          <div className="relative">
            <Search size={17} className="pointer-events-none absolute left-3 top-3.5 text-[#788079]"/>
            <input id="supplied-item-search" type="text" value={suppliedSearch} onChange={event => setSuppliedSearch(event.target.value)} placeholder="Vendor, SKU or description" autoComplete="off" className="form-field !mt-0 !pl-10 !pr-12" data-testid="input-supplied-item-search"/>
            {suppliedSearch && <button type="button" aria-label="Clear supplied item search" onClick={() => setSuppliedSearch('')} className="absolute right-3 top-2.5 rounded p-1 text-[#647168]" data-testid="button-clear-supplied-item-search"><X size={17}/></button>}
          </div>
        </div>
        <div className="mb-4 flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => setSelectedSuppliedKeys(current => selectVisibleSuppliedCatalogItems(current, visibleSuppliedItems))}
            disabled={!visibleSuppliedItems.length || createItem.isPending || isAddingSuppliedBatch}
            data-testid="button-select-visible-supplied-items">Select visible</Button>
          <Button type="button" variant="outline" onClick={() => setSelectedSuppliedKeys(current => clearVisibleSuppliedCatalogItems(current, visibleSuppliedItems))}
            disabled={!visibleSuppliedItems.length || createItem.isPending || isAddingSuppliedBatch}
            data-testid="button-clear-visible-supplied-items">Clear visible</Button>
        </div>
        {suppliedQuery.isLoading ? <p className="py-6 text-sm text-[#69736d]" role="status">Loading supplied items…</p> :
          suppliedQuery.isError ? <ErrorState message="The supplied catalog could not be loaded." retry={() => suppliedQuery.refetch()}/> :
          <div className="max-h-[55vh] space-y-5 overflow-y-auto pr-1">
            {suppliedGroups.length === 0 ? <div className="py-6 text-center"><p className="text-sm text-[#69736d]" role="status">{availableSuppliedItems.length ? `No supplied items match “${suppliedSearch.trim()}”.` : suppliedQuery.data?.length ? 'All supplied items are already in your catalog.' : 'No supplied items are available yet.'}</p><Button type="button" onClick={() => setLocation(`/catalog?returnTo=${encodeURIComponent(id)}`)} className="mt-3 bg-[#315e45] text-white" data-testid="button-add-custom-first-item"><Plus size={16}/>Add a custom item</Button></div> :
              suppliedGroups.map(group => <section key={group.vendor} aria-label={`${group.vendor} items`}>
              <h3 className="sticky top-0 z-10 border-b border-[#e2dfd5] bg-[#fbfaf6] py-2 text-sm font-bold">{group.vendor}</h3>
              <ul className="divide-y divide-[#ece9e1]">{group.items.map(entry => {
                const key = suppliedCatalogKey(entry);
                return <li key={key} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-start gap-3">
                    <input type="checkbox" checked={selectedSuppliedKeys.has(key)} disabled={createItem.isPending || isAddingSuppliedBatch}
                      onChange={() => setSelectedSuppliedKeys(current => toggleSuppliedCatalogSelection(current, key))}
                      aria-label={`Select ${entry.vendor} ${entry.sku} for batch addition`}
                      className="mt-1 h-4 w-4 shrink-0 accent-[#315e45]" data-testid={`checkbox-supplied-item-${entry.sku}`}/>
                    <div className="min-w-0"><p className="mono text-sm font-semibold">{entry.sku} <span className="font-sans font-normal text-[#7b837c]">· {entry.unitLength} ft</span></p><p className="mt-1 text-sm text-[#59655e]">{entry.description}</p></div>
                  </div>
                  <Button type="button" onClick={() => countSuppliedItem(entry)} disabled={createItem.isPending || isAddingSuppliedBatch} className="shrink-0 bg-[#315e45] text-white" data-testid={items.length ? `button-add-supplied-item-${entry.sku}` : `button-count-first-item-${entry.sku}`}>{createItem.isPending ? 'Adding…' : items.length ? 'Add to count' : 'Count your first item'}</Button>
                </li>;
              })}</ul>
            </section>)}
          </div>}
        {pickerFeedback && <p className={cx('mt-3 text-sm', pickerFeedback.kind === 'error' ? 'text-[#9b3d33]' : 'text-[#315e45]')} role={pickerFeedback.kind === 'error' ? 'alert' : 'status'}>{pickerFeedback.message}</p>}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#e4e1d8] pt-4">
          <p className="text-xs text-[#69736d]" role="status">{selectedSuppliedItems.length} selected</p>
          <Button type="button" onClick={addSelectedSuppliedItems} disabled={!selectedSuppliedItems.length || createItem.isPending || isAddingSuppliedBatch}
            className="bg-[#315e45] text-white" data-testid="button-add-selected-supplied-items">
            {isAddingSuppliedBatch ? 'Adding selected items…' : `Add selected items${selectedSuppliedItems.length ? ` (${selectedSuppliedItems.length})` : ''}`}
          </Button>
        </div>
      </Modal>}
      <section className="mt-8 border-t border-[#d8d5ca] pt-5" aria-label="Session actions">
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button type="button" onClick={() => setShowStats(value => !value)} aria-expanded={showStats} className="rounded-lg border border-[#d8d5ca] bg-[#fbfaf6] px-3 py-2 text-xs font-bold text-[#315e45] hover:bg-[#f0efe8]" data-testid="button-toggle-session-stats">{showStats ? 'Hide stats' : 'Show stats'}</button>
          <ExportMenu key={id} rows={exportRows} title={detail.data.title} sessionId={id}/>
          {detail.data.status === 'in_progress' ? <Button onClick={finish} disabled={updateSession.isPending} className="bg-[#315e45] text-white" data-testid="button-complete-session"><Check size={16}/>{updateSession.isPending ? 'Saving…' : 'Complete count'}</Button> : <Button onClick={reopen} disabled={updateSession.isPending} variant="outline" data-testid="button-reopen-session"><RotateCcw size={15}/>Reopen count</Button>}
        </div>
        {showStats && <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4"><Metric label="Combined pieces" value={fmt(totalPieces)} icon={Package} accent/><Metric label="Combined linear feet" value={`${fmt(totalFeet)} ft`} icon={ArrowRight}/><Metric label="Items counted" value={fmt(countedItems)} icon={Check}/><Metric label="Catalog items" value={fmt(items.length)} icon={ClipboardList}/></div>}
      </section>
      <details className="group mt-6 rounded-xl border border-[#dedbd1] bg-[#fbfaf6]" data-testid="session-items-disclosure">
        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#315e45] [&::-webkit-details-marker]:hidden">
          <span className="min-w-0"><span className="brand block font-bold">Session items</span><span className="mt-0.5 block text-xs text-[#69736d]">{sessionProgress.filter(progress => progress.counted).length} of {sessionProgress.length} counted · Saved counts for {activeLocation?.name ?? 'Primary location'}</span></span>
          <ChevronDown size={18} aria-hidden="true" className="shrink-0 transition-transform group-open:rotate-180"/>
        </summary>
        <section className="border-t border-[#e4e1d8] p-4" aria-label="Session item progress" data-testid="session-item-progress">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="brand font-bold">Item progress</h2>
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-xs font-semibold text-[#69736d]">{sessionProgress.filter(progress => progress.counted).length} of {sessionProgress.length} counted</p>
              <div className="flex rounded-lg border border-[#d8d5ca] bg-white p-0.5" role="group" aria-label="Filter session items">
                <button type="button" aria-pressed={!showOnlyUncounted} onClick={() => setShowOnlyUncounted(false)} className={cx('rounded-md px-2.5 py-1.5 text-xs font-semibold', !showOnlyUncounted ? 'bg-[#e9f0e6] text-[#315e45]' : 'text-[#69736d] hover:bg-[#f4f3ed]')} data-testid="button-show-all-session-items">All items</button>
                <button type="button" aria-pressed={showOnlyUncounted} onClick={() => setShowOnlyUncounted(true)} className={cx('rounded-md px-2.5 py-1.5 text-xs font-semibold', showOnlyUncounted ? 'bg-[#e9f0e6] text-[#315e45]' : 'text-[#69736d] hover:bg-[#f4f3ed]')} data-testid="button-show-uncounted-session-items">Still to count</button>
              </div>
            </div>
          </div>
          <label className="mb-3 block max-w-lg text-xs font-bold text-[#59655e]">Search session items
            <span className="relative mt-1.5 block"><Search size={16} className="absolute left-3 top-3.5 text-[#788079]" aria-hidden="true"/><input type="search" value={sessionProgressSearch} onChange={event => setSessionProgressSearch(event.target.value)} placeholder="Vendor, SKU, or description" className="form-field min-h-11 pl-10" data-testid="input-session-progress-search" aria-label="Search session items by vendor, SKU, or description" aria-controls="session-progress-results"/></span>
          </label>
          <div id="session-progress-results" className="grid gap-2 sm:grid-cols-2">
            {visibleSessionProgress.length === 0 ? <p role="status" className="rounded-lg border border-dashed border-[#d7d3c8] px-3 py-4 text-xs text-[#69736d]">{sessionProgressSearch.trim() ? 'No session items match your search and selected filters.' : showOnlyUncounted && sessionProgress.length > 0 ? 'All items have a saved count for this area.' : 'No catalog items are available in this session.'}</p> : visibleSessionProgress.map(({ item, counted, quantity }) => <button key={item.id} type="button" aria-pressed={selectedItemId === item.id} onClick={() => selectCatalogItem(item)} className={cx('min-w-0 rounded-lg border px-3 py-2 text-left', selectedItemId === item.id ? 'border-[#315e45] bg-[#e9f0e6]' : 'border-[#dedbd1] bg-white hover:bg-[#f4f3ed]')} data-testid={`button-session-progress-${item.id}`}>
              <span className="block min-w-0 leading-tight" data-testid={`text-session-progress-label-${item.id}`}><span className="text-[22px] font-bold [overflow-wrap:anywhere]" data-testid={`text-session-progress-sku-${item.id}`}>{item.sku}</span><span className="mono text-[11px] font-normal text-[#69736d]" data-testid={`text-session-progress-vendor-${item.id}`}> - {item.vendor}</span></span><span className="mt-1 block truncate text-xs text-[#69736d]">{item.description}</span>
              <span className="mt-2 flex items-center justify-between gap-2 text-[10px] font-semibold"><span className={counted ? 'text-[#3f6949]' : 'text-[#866125]'}>{counted ? 'Counted' : 'Not yet counted'}</span>{counted && <span className="mono text-[#69736d]">{fmt(quantity)} pcs</span>}</span>
            </button>)}
          </div>
        </section>
      </details>
    </>}
  </Shell>;
}

function EmptyCountSession({ onCountFirstItem }: { onCountFirstItem: () => void }) {
  return <div className="yard-grid rounded-2xl border border-dashed border-[#c9c6bb] bg-[#f7f6f0] px-6 py-10 text-center sm:py-14">
    <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#e8ebe1] text-[#496d51]"><Package size={26}/></div>
    <h2 className="brand mt-4 text-xl font-bold">Ready to start counting.</h2>
    <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#6b756e]">Choose an item from the supplied catalog to add it to this session and open its count controls.</p>
    <Button onClick={onCountFirstItem} className="mt-5 bg-[#315e45] text-white" data-testid="button-count-first-item"><Plus size={16}/>Count your first item</Button>
  </div>;
}
const initialLine = (): CountLineInput => ({ primarySingles: 0, primaryBundleCount: 0, primaryBundleSize: 5, overstockSingles: 0, overstockLifts: [], damagedSingles: 0, entryNote: '', entryPhotos: [] });
type CountDraft = { baseline: string; conflict?: boolean; line: CountLineInput; bundleEnabled: boolean; bundleSizeChosen: boolean; fields: Record<string, string>; photoFiles: EntryPhotoDraft[]; extraLiftSize: string };
const countDrafts = new Map<string, CountDraft>();
type CountDraftLifecycle = { status: 'pending' | 'active' | 'disposed' };
function hasUnsavedCountDrafts(sessionId: string): boolean {
  const prefix = `${sessionId}:`;
  for (const [key, draft] of countDrafts) {
    if (key.startsWith(prefix) && hasUnsavedCountEntryDraft(Boolean(draft.fields.dirty), draft.extraLiftSize, draft.photoFiles.length)) return true;
  }
  return false;
}
type EntryPhotoDraft = { id: string; file: File; url: string; status: 'ready' | 'uploading' | 'failed' | 'uploaded'; progress: number; path?: string; error?: string };
const countDraftListeners = new Map<string, Set<(draft: CountDraft) => void>>();
function publishCountDraft(key: string, draft: CountDraft) {
  countDrafts.set(key, draft);
  countDraftListeners.get(key)?.forEach(listener => listener(draft));
}
function putEntryPhoto(url: string, file: File, onProgress: (progress: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('PUT', url);
    request.setRequestHeader('Content-Type', file.type);
    request.timeout = 120000;
    request.upload.onprogress = event => {
      if (event.lengthComputable && event.total > 0) onProgress(Math.min(100, Math.floor(event.loaded * 100 / event.total)));
    };
    request.onload = () => request.status >= 200 && request.status < 300 ? resolve() : reject(new Error(`Upload failed (${request.status})`));
    request.onerror = () => reject(new Error('Network error during upload'));
    request.ontimeout = () => reject(new Error('Upload timed out'));
    request.onabort = () => reject(new Error('Upload was interrupted'));
    request.send(file);
  });
}
function CountCard({ item, unitLengthOverride, existing, sessionId, draftLifecycle, locationId, locationName, locationKind, readOnly: sessionReadOnly, applyLocked }: { item: CatalogItem; unitLengthOverride?: number; existing?: CountLine; sessionId: string; draftLifecycle: CountDraftLifecycle; locationId: string | null; locationName: string; locationKind: CountLocationKind; readOnly: boolean; applyLocked: boolean }) {
  const readOnly = sessionReadOnly || applyLocked;
  const uploadUrl = useRequestImageUploadUrl();
  const client = useQueryClient();
  const draftKey = countDraftKey(sessionId, locationId, item.id);
  const fieldsForLine = (line: CountLineInput) => ({
    primarySingles: String(line.primarySingles),
    primaryBundleCount: String(line.primaryBundleCount),
    overstockSingles: String(line.overstockSingles),
    damagedSingles: String(line.damagedSingles ?? 0),
    ...Object.fromEntries(line.overstockLifts.map(lift => [`lift-${lift.piecesPerLift}`, String(lift.liftCount)])),
  });
  const fromExisting = (existing: CountLine | undefined): CountDraft => {
    const line: CountLineInput = existing ? { primarySingles: existing.primarySingles, primaryBundleCount: existing.primaryBundleCount, primaryBundleSize: existing.primaryBundleSize, overstockSingles: existing.overstockSingles, overstockLifts: existing.overstockLifts.map(l => ({ ...l })), damagedSingles: existing.damagedSingles ?? 0, entryNote: existing.entryNote ?? '', entryPhotos: [...(existing.entryPhotos ?? [])] } : initialLine();
    return { baseline: revisionOf(existing), line, bundleEnabled: !!existing?.primaryBundleCount, bundleSizeChosen: !!existing?.primaryBundleCount, fields: existing ? fieldsForLine(line) : {}, photoFiles: [], extraLiftSize: '' };
  };
  const [draft, setDraft] = useState<CountDraft>(() => {
    const cached = countDrafts.get(draftKey) ?? fromExisting(existing);
    const next = { ...cached, photoFiles: cached.photoFiles.map(photo => ({ ...photo, url: '' })) };
    countDrafts.set(draftKey, next);
    return next;
  });
  const { line, bundleEnabled } = draft;
  const request = { headers: { ...sessionYardHeaders(), ...matchCountRevision(draft.baseline) } };
  const saveLine = useSaveCountLineForAccount({ request, mutation: { networkMode: 'always' } });
  const saveLocationLine = useSaveLocationCountLineForAccount({ request, mutation: { networkMode: 'always' } });
  const deleteLine = useDeleteCountLineForAccount({ request, mutation: { networkMode: 'always' } });
  const deleteLocationLine = useDeleteLocationCountLineForAccount({ request, mutation: { networkMode: 'always' } });
  const existingRevision = revisionOf(existing);
  const dirty = hasUnsavedCountEntryDraft(Boolean(draft.fields.dirty), draft.extraLiftSize, draft.photoFiles.length);
  useEffect(() => { if (dirty) beginProcess('count-draft')('draft-updated', 'draft'); }, [dirty]);
  const needsReview = draft.conflict || (dirty && draft.baseline !== existingRevision);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewFailed, setReviewFailed] = useState(false);
  const commitDraft = (next: CountDraft) => { if (draftLifecycle.status === 'disposed') return; publishCountDraft(draftKey, next); setDraft(next); };
  const lifecycleDisposed = () => draftLifecycle.status === 'disposed';
  useEffect(() => {
    const listeners = countDraftListeners.get(draftKey) ?? new Set<(value: CountDraft) => void>();
    const listener = (value: CountDraft) => setDraft(value);
    listeners.add(listener);
    countDraftListeners.set(draftKey, listeners);
    const current = countDrafts.get(draftKey);
    if (!current || (current.baseline !== existingRevision && !current.conflict &&
        !hasUnsavedCountEntryDraft(Boolean(current.fields.dirty), current.extraLiftSize, current.photoFiles.length))) {
      commitDraft(fromExisting(existing));
    }
    return () => { listeners.delete(listener); if (!listeners.size) countDraftListeners.delete(draftKey); };
  }, [draftKey, existing]);
  const [message, setMessage] = useState('');
  const [noteOpen, setNoteOpen] = useState(false);
  const [photosOpen, setPhotosOpen] = useState(false);
  const photoFiles = draft.photoFiles;
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => () => {
    const current = countDrafts.get(draftKey);
    if (!current) return;
    const photoFiles = current.photoFiles.map(photo => {
      if (photo.url) URL.revokeObjectURL(photo.url);
      return { ...photo, url: '' };
    });
    countDrafts.set(draftKey, { ...current, photoFiles });
  }, [draftKey]);
  useEffect(() => {
    const current = countDrafts.get(draftKey);
    if (!current || !current.photoFiles.some(photo => !photo.url)) return;
    const restored: CountDraft = { ...current, photoFiles: current.photoFiles.map(photo => photo.url ? photo : { ...photo, url: URL.createObjectURL(photo.file) }) };
    publishCountDraft(draftKey, restored);
  }, [draftKey]);
  useEffect(() => { if (line.entryNote) setNoteOpen(false); if (line.entryPhotos.length) setPhotosOpen(false); }, []);
  const pieces = calculateCountEntryPieces(line, bundleEnabled, draft.bundleSizeChosen);
  const unchangedSavedQuantities = !!existing
    && line.primarySingles === existing.primarySingles
    && line.primaryBundleCount === existing.primaryBundleCount
    && line.primaryBundleSize === existing.primaryBundleSize
    && line.overstockSingles === existing.overstockSingles
    && line.damagedSingles === (existing.damagedSingles ?? 0)
    && line.overstockLifts.length === existing.overstockLifts.length
    && line.overstockLifts.every((lift, index) => lift.piecesPerLift === existing.overstockLifts[index]?.piecesPerLift && lift.liftCount === existing.overstockLifts[index]?.liftCount);
  const stockLength = unitLengthOverride ?? item.unitLength;
  const previewFeet = unchangedSavedQuantities ? existing!.totalLinearFeet : pieces * stockLength;
  const feet = previewFeet;
  const saving = saveLine.isPending || saveLocationLine.isPending || deleteLine.isPending || deleteLocationLine.isPending;
  const updatePhotoFiles = (update: (files: EntryPhotoDraft[]) => EntryPhotoDraft[]) => {
    const current = countDrafts.get(draftKey) ?? draft;
    commitDraft({ ...current, photoFiles: update(current.photoFiles) });
  };
  const setLine = (next: CountLineInput | ((current: CountLineInput) => CountLineInput)) => {
    const currentDraft = countDrafts.get(draftKey) ?? draft;
    const nextLine = typeof next === 'function' ? next(currentDraft.line) : next;
    commitDraft({ ...currentDraft, line: nextLine, fields: { ...currentDraft.fields, dirty: '1' } });
  };
  const detailKey = sessionCountKey(sessionId);
  const refreshAfterError = async () => {
    setReviewLoading(true);
    try {
      await client.refetchQueries({ queryKey: detailKey, exact: true }, { throwOnError: true });
      setReviewFailed(false);
    } catch { setReviewFailed(true); }
    finally { setReviewLoading(false); }
  };
  const save = async () => {
    const trace = beginProcess('count-save');
    trace('start');
    if (readOnly || saving || needsReview || draft.baseline !== existingRevision) {
      trace('blocked', readOnly ? 'permission' : saving ? 'pending' : 'conflict'); return;
    }
    if (draft.extraLiftSize.trim()) { trace('blocked', 'validation'); setMessage('Add or clear the lift size before saving.'); return; }
    const validationMessage = validateCountEntryForm(draft.fields, {
      bundlesEnabled: (locationKind === 'primary' || locationKind === 'area') && bundleEnabled,
      bundleSizeChosen: draft.bundleSizeChosen,
      liftSizes: (locationKind === 'overstock' || locationKind === 'area') ? line.overstockLifts.map(lift => lift.piecesPerLift) : [],
      photosReady: photoFiles.every(file => file.status === 'uploaded'),
      countKind: locationKind,
    });
    if (validationMessage) { trace('blocked', 'validation'); setMessage(validationMessage); return; }
    trace('validated');
    let accepted = false;
    try {
      const persisted = await (locationId
        ? saveLocationLine.mutateAsync({ sessionId, locationId, itemId: item.id, data: line })
        : saveLine.mutateAsync({ sessionId, itemId: item.id, data: line }));
      accepted = true;
      processAccepted(trace, persisted);
      if (lifecycleDisposed()) { trace('cancelled', 'cancelled'); return; }
      await client.cancelQueries({ queryKey: detailKey, exact: true });
      if (lifecycleDisposed()) { trace('cancelled', 'cancelled'); return; }
      client.setQueryData<CountSessionDetail>(detailKey, current => {
        if (!current) return current;
        const matches = (row: CountLine) => row.itemId === item.id && row.locationId === locationId;
        if (revisionOf(current.lines.find(matches)) !== draft.baseline) return current;
        return { ...current, lines: [...current.lines.filter(row => !matches(row)), persisted] };
      });
      const latestDraft = countDrafts.get(draftKey);
      if (latestDraft && (latestDraft.line !== draft.line || latestDraft.fields !== draft.fields ||
          latestDraft.extraLiftSize !== draft.extraLiftSize || latestDraft.photoFiles.some(photo => !photoFiles.some(before => before.id === photo.id)))) {
        commitDraft({ ...latestDraft, baseline: revisionOf(persisted), conflict: false });
      } else {
        photoFiles.forEach(photo => { if (photo.url) URL.revokeObjectURL(photo.url); });
        commitDraft(fromExisting(persisted));
      }
      setMessage(`Saved · ${fmt(persisted.totalLinearFeet)} ft`);
      trace('ui-updated');
      const keys = [detailKey, getListCountSessionsQueryKey(), getGetYardSummaryQueryKey()];
      void observeRefresh(trace, client, keys, () => Promise.all(keys.map(queryKey => client.invalidateQueries({ queryKey }))));
    } catch (error) {
      if (accepted) trace('refresh-failed', 'unexpected'); else processFailure(trace, error);
      if (lifecycleDisposed()) return;
      if (countConflict(error)) {
        commitDraft({ ...(countDrafts.get(draftKey) ?? draft), conflict: true });
        await refreshAfterError();
      } else {
        setMessage('Could not save this count. Your edits are still here.');
        void refreshAfterError();
      }
    }
  };
  const removeSavedCount = async () => {
    if (readOnly || saving || needsReview || dirty || !existing || draft.baseline !== existingRevision ||
        !window.confirm('Delete this saved count and remove it from the session totals?')) return;
    try {
      if (locationId) await deleteLocationLine.mutateAsync({ sessionId, locationId, itemId: item.id });
      else await deleteLine.mutateAsync({ sessionId, itemId: item.id });
      if (lifecycleDisposed()) return;
      await client.cancelQueries({ queryKey: detailKey, exact: true });
      if (lifecycleDisposed()) return;
      client.setQueryData<CountSessionDetail>(detailKey, current => current && ({
        ...current, lines: current.lines.filter(row => row.locationId !== locationId || row.itemId !== item.id || revisionOf(row) !== draft.baseline),
      }));
      const latest = countDrafts.get(draftKey);
      if (latest && hasUnsavedCountEntryDraft(Boolean(latest.fields.dirty), latest.extraLiftSize, latest.photoFiles.length)) {
        commitDraft({ ...latest, baseline: 'absent' });
      } else commitDraft(fromExisting(undefined));
      setMessage('Saved count deleted.');
      void Promise.all([client.invalidateQueries({ queryKey: detailKey }), client.invalidateQueries({ queryKey: getListCountSessionsQueryKey() }), client.invalidateQueries({ queryKey: getGetYardSummaryQueryKey() })]);
    } catch (error) {
      if (lifecycleDisposed()) return;
      if (countConflict(error)) commitDraft({ ...(countDrafts.get(draftKey) ?? draft), conflict: true });
      else setMessage('Could not delete this count. Check the latest saved values.');
      await refreshAfterError();
    }
  };
  const setNumber = (key: 'primarySingles' | 'primaryBundleCount' | 'overstockSingles' | 'damagedSingles', value: string) => {
    const current = countDrafts.get(draftKey) ?? draft;
    const nextFields = { ...current.fields, [key]: value, dirty: '1' };
    const number = value === '' ? 0 : Math.min(1000000, Math.max(0, Math.floor(Number(value) || 0)));
    commitDraft({ ...current, fields: nextFields, line: { ...current.line, [key]: number } });
  };
  const uploadPhoto = async (file: File, id: string, retry = false) => {
    const trace = beginProcess('photo-transfer'); trace(retry ? 'retry' : 'start');
    let transferring = false;
    updatePhotoFiles(current => current.map(entry => entry.id === id ? { ...entry, status: 'uploading', progress: 0, error: undefined } : entry));
    try {
      const result = await new Promise<{ uploadURL: string; objectPath: string }>((resolve, reject) => uploadUrl.mutate({ data: { name: file.name, size: file.size, contentType: file.type as 'image/jpeg' | 'image/png' | 'image/webp', sessionId, locationId, itemId: item.id } }, { onSuccess: resolve, onError: reject }));
      processAccepted(trace, result);
      if (lifecycleDisposed()) { trace('cancelled', 'cancelled'); return; }
      transferring = true;
      trace('transfer-start');
      await putEntryPhoto(result.uploadURL, file, progress => updatePhotoFiles(current => current.map(entry => entry.id === id ? { ...entry, progress } : entry)));
      if (lifecycleDisposed() || !(countDrafts.get(draftKey) ?? draft).photoFiles.some(entry => entry.id === id)) { trace('cancelled', 'cancelled'); return; }
      updatePhotoFiles(current => current.map(entry => entry.id === id ? { ...entry, status: 'uploaded', progress: 100, path: result.objectPath, error: undefined } : entry));
      setLine(current => ({ ...current, entryPhotos: [...new Set([...current.entryPhotos, result.objectPath])] }));
      trace('draft-updated', 'draft');
    } catch (error) { if (transferring) trace('failed', 'storage'); else processFailure(trace, error); updatePhotoFiles(current => current.map(entry => entry.id === id ? { ...entry, status: 'failed', progress: 0, error: 'Upload failed. Retry or remove this file before saving.' } : entry)); }
  };
  const selectPhotos = (files: FileList | null) => {
    if (!files) return;
    let slots = 12 - new Set(line.entryPhotos).size - photoFiles.filter(photo => !photo.path).length;
    for (const file of Array.from(files)) {
      if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) { setMessage(`${file.name} was not accepted. Choose JPG, PNG or WEBP up to 10 MB.`); continue; }
      if (slots <= 0) { setMessage('A count entry can have up to 12 photos.'); continue; }
      slots -= 1;
      const id = `${Date.now()}-${file.name}-${Math.random()}`;
      const url = URL.createObjectURL(file);
      const entry: EntryPhotoDraft = { id, file, url, status: 'ready', progress: 0 };
      updatePhotoFiles(current => [...current, entry]);
      void uploadPhoto(file, id);
    }
  };
  const removePhoto = (id: string, path?: string) => {
    const found = photoFiles.find(file => file.id === id);
    if (found?.url) URL.revokeObjectURL(found.url);
    updatePhotoFiles(current => current.filter(file => file.id !== id));
    if (path) setLine(current => ({ ...current, entryPhotos: current.entryPhotos.filter(value => value !== path) }));
  };
  const photoSlotCount = new Set(line.entryPhotos).size + photoFiles.filter(photo => !photo.path).length;
  const allLiftSizes = [...new Set([...item.liftSizes, ...line.overstockLifts.map(l => l.piecesPerLift)])];
  const addLiftSize = (value: number, clearExtraDraft = false) => {
    if (!Number.isInteger(value) || value < 1 || value > 10000) { if (clearExtraDraft) setMessage('Enter a whole-number lift size from 1 to 10,000.'); return; }
    if (line.overstockLifts.some(l => l.piecesPerLift === value)) { if (clearExtraDraft) setMessage('That lift size is already listed.'); return; }
    const current = countDrafts.get(draftKey) ?? draft;
    commitDraft({ ...current, line: { ...current.line, overstockLifts: [...current.line.overstockLifts, { piecesPerLift: value, liftCount: 0 }] }, extraLiftSize: clearExtraDraft ? '' : current.extraLiftSize, fields: { ...current.fields, dirty: '1' } });
  };
  const removeLiftSize = (size: number) => {
    const current = countDrafts.get(draftKey) ?? draft;
    const fields = { ...current.fields };
    delete fields[`lift-${size}`];
    commitDraft({ ...current, line: { ...current.line, overstockLifts: current.line.overstockLifts.filter(lift => lift.piecesPerLift !== size) }, fields: { ...fields, dirty: '1' } });
  };
  const changeLiftCount = (size: number, value: string) => {
    const current = countDrafts.get(draftKey) ?? draft;
    const count = value === '' ? 0 : Math.min(1000000, Math.max(0, Math.floor(Number(value) || 0)));
    const overstockLifts = current.line.overstockLifts.map(lift => lift.piecesPerLift === size ? { ...lift, liftCount: count } : lift);
    commitDraft({ ...current, line: { ...current.line, overstockLifts }, fields: { ...current.fields, [`lift-${size}`]: value, dirty: '1' } });
  };
  const setExtraLiftDraft = (value: string) => {
    const current = countDrafts.get(draftKey) ?? draft;
    commitDraft({ ...current, extraLiftSize: value });
  };
  const toggleBundles = (enabled: boolean) => {
    const current = countDrafts.get(draftKey) ?? draft;
    if (!enabled && current.line.primaryBundleCount > 0 && !window.confirm('Disable this bundle count? Its value will be cleared and will not be counted.')) return;
    const fields: Record<string, string> = { ...current.fields, dirty: '1' };
    if (enabled) fields.primaryBundleCount = current.fields.primaryBundleCount ?? '';
    else delete fields.primaryBundleCount;
    commitDraft({ ...current, bundleEnabled: enabled, line: { ...current.line, primaryBundleCount: countAfterBundleToggle(enabled, current.line.primaryBundleCount) }, fields });
  };
  const chooseBundleSize = (value: string) => {
    const size = Number(value);
    if (size !== 5 && size !== 10) return;
    const current = countDrafts.get(draftKey) ?? draft;
    commitDraft({ ...current, bundleSizeChosen: true, line: { ...current.line, primaryBundleSize: size }, fields: { ...current.fields, dirty: '1' } });
  };
  useProcessControl('count-save', true, sessionReadOnly ? 'permission' : saving || applyLocked ? 'pending' : needsReview ? 'conflict' :
    photoFiles.some(file => file.status !== 'uploaded') ? 'storage' : undefined);
  return <article id={`card-count-item-${item.id}`} className="overflow-hidden rounded-xl border border-[#dcd9cf] bg-[#fbfaf6] shadow-[0_2px_9px_#23332c08]" data-testid={`card-count-item-${item.id}`}>
    <div className="flex flex-col gap-3 border-b border-[#e8e5dc] bg-[#f8f7f1] px-4 py-4 sm:flex-row sm:items-start sm:justify-between sm:px-5">
       <div className="flex gap-3">{item.images[0] ? <img src={imageUrl(item.images[0])} alt={`${item.vendor} ${item.sku}`} className="h-14 w-16 rounded-md object-cover"/> : <span className="flex h-14 w-16 items-center justify-center rounded-md bg-[#e7e8df] text-[#748477]"><Package size={21}/></span>}<div><div className="flex flex-wrap items-center gap-2"><h3 className="min-w-0"><span className="text-[22px] font-bold">{item.sku}</span><span className="mono text-[11px] font-normal text-[#69736d]"> - {item.vendor}</span></h3><span className="rounded-full bg-[#e6eee4] px-2 py-0.5 text-[10px] font-bold text-[#315e45]">{locationName}</span></div><p className="mt-1 text-sm text-[#59655e]">{item.description}</p>{item.idNotes && <details className="mt-1.5 text-xs text-[#657168]"><summary className="flex cursor-pointer list-none items-center gap-1 font-semibold"><CircleHelp size={13}/>ID notes<ChevronDown size={12}/></summary><p className="mt-1 max-w-xl pl-4 leading-5">{item.idNotes}</p></details>}</div></div>
       <div className="flex items-center gap-4 sm:text-right"><div><span className="mono text-[10px] uppercase tracking-wider text-[#7c857d]">Piece length</span><p className="mono font-semibold">{stockLength} ft</p></div><div className="min-w-[125px] rounded-lg bg-[#315e45] px-3 py-2 text-right text-white"><span className="mono text-[9px] uppercase tracking-wider text-[#cfddcf]">Footage preview</span><p className="mono text-xl font-bold text-[#f4c66c]">{fmt(feet)} <span className="text-sm text-white">ft</span></p><p className="mono text-[10px] text-[#d7e2d6]">{fmt(pieces)} pieces</p></div></div>
    </div>
    <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
      {(locationKind === 'primary' || locationKind === 'area') && <section className="rounded-lg border border-[#e3e0d6] p-3 sm:p-4"><h4 className="mb-3 flex items-center gap-2 text-sm font-bold"><span className="flex h-6 w-6 items-center justify-center rounded bg-[#e7eee5] text-[#315e45]">1</span>Primary Location</h4>
        <div className="grid grid-cols-2 gap-3">
          <NumberField label="Individual pieces" value={draft.fields.primarySingles ?? ''} onChange={value => setNumber('primarySingles', value)} disabled={readOnly} testId={`input-primary-singles-${item.id}`}/>
          <label className="col-span-2 flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={bundleEnabled} disabled={readOnly} onChange={event => toggleBundles(event.target.checked)} data-testid={`checkbox-enable-bundles-${item.id}`}/>Count bundles</label>
          {bundleEnabled && <>
            <label className="block text-xs font-semibold text-[#69736d]">Bundle size<select value={draft.bundleSizeChosen ? line.primaryBundleSize : ''} disabled={readOnly} onChange={event => chooseBundleSize(event.target.value)} className="form-field mt-1.5" data-testid={`select-bundle-size-${item.id}`}><option value="">Choose size</option><option value={5}>5 pieces</option><option value={10}>10 pieces</option></select></label>
            <NumberField label="Bundle count" value={draft.fields.primaryBundleCount ?? ''} onChange={value => setNumber('primaryBundleCount', value)} disabled={readOnly} testId={`input-primary-bundles-${item.id}`}/>
          </>}
        </div>
      </section>}
      {(locationKind === 'overstock' || locationKind === 'area') && <>
      <section className="rounded-lg border border-[#e3e0d6] p-3 sm:p-4"><h4 className="mb-3 flex items-center gap-2 text-sm font-bold"><span className="flex h-6 w-6 items-center justify-center rounded bg-[#f4ead4] text-[#8c6525]">2</span>Other Loose Pieces</h4>
        <NumberField label="Individual pieces" value={draft.fields.overstockSingles ?? ''} onChange={v => setNumber('overstockSingles', v)} disabled={readOnly} testId={`input-overstock-singles-${item.id}`}/>
      </section><section className="rounded-lg border border-[#e3e0d6] p-3 sm:p-4"><h4 className="mb-3 flex items-center gap-2 text-sm font-bold"><span className="flex h-6 w-6 items-center justify-center rounded bg-[#f4ead4] text-[#8c6525]">3</span>Overstock Lift Counts</h4>
        <div>
        <div className="mb-2 flex items-center justify-between gap-2"><span className="text-xs font-semibold text-[#69736d]">Lifts · pieces per lift</span><span className="mono text-[10px] text-[#858b83]">{allLiftSizes.length ? `${allLiftSizes.length} sizes` : 'No sizes set'}</span></div>
          <div className="space-y-2">{line.overstockLifts.map(lift => <div key={lift.piecesPerLift} className="grid grid-cols-[1fr_90px_30px] items-center gap-2"><span className="mono text-xs font-semibold">{lift.piecesPerLift} pc / lift</span><input type="number" inputMode="numeric" min="0" max="1000000" step="1" value={draft.fields[`lift-${lift.piecesPerLift}`] ?? ''} disabled={readOnly} onChange={event => changeLiftCount(lift.piecesPerLift, event.target.value)} className="count-input h-9" aria-label={`${lift.piecesPerLift} piece lifts`} data-testid={`input-lift-count-${item.id}-${lift.piecesPerLift}`}/><button type="button" disabled={readOnly} onClick={() => removeLiftSize(lift.piecesPerLift)} className="rounded p-1 text-[#8b6b61] hover:bg-[#f7e9e5]" aria-label={`Remove ${lift.piecesPerLift} piece lift size`}><Minus size={15}/></button></div>)}</div>
          <div className="mt-3 flex flex-wrap gap-1.5">{item.liftSizes.filter(size => !line.overstockLifts.some(l => l.piecesPerLift === size)).map(size => <button key={size} disabled={readOnly} onClick={() => addLiftSize(size)} className="rounded-md border border-[#d6d9ce] px-2 py-1 text-[11px] font-semibold text-[#54695a] hover:bg-[#edf2e9]" data-testid={`button-add-lift-size-${item.id}-${size}`}><Plus size={11} className="mr-1 inline"/>Add {size}</button>)}</div>
           {!readOnly && <form className="mt-2 flex gap-2" onSubmit={event => { event.preventDefault(); addLiftSize(Number(draft.extraLiftSize), true); }}><input type="number" inputMode="numeric" min="1" max="10000" value={draft.extraLiftSize} onChange={event => setExtraLiftDraft(event.target.value)} placeholder="Other pieces per lift" className="h-9 min-w-0 flex-1 rounded-md border border-[#d9d6cc] bg-[#fffefa] px-2.5 text-xs" aria-label="Other lift size" data-testid={`input-other-lift-size-${item.id}`}/><button className="rounded-md border border-[#d6d9ce] px-2.5 text-xs font-bold text-[#42634d]" data-testid={`button-add-other-lift-${item.id}`}>Add size</button></form>}
        </div>
       </section></>}
       {(locationKind === 'damaged' || locationKind === 'area') && <section className="rounded-lg border border-[#e3e0d6] p-3 sm:p-4"><h4 className="mb-3 flex items-center gap-2 text-sm font-bold"><span className="flex h-6 w-6 items-center justify-center rounded bg-[#f7e9e5] text-[#8e463b]">4</span>Damaged</h4><NumberField label="Damaged individual pieces" value={draft.fields.damagedSingles ?? ''} onChange={v => setNumber('damagedSingles', v)} disabled={readOnly} testId={`input-damaged-singles-${item.id}`}/></section>}
       <section className="sm:col-span-2"><div className="flex flex-wrap gap-2"><button type="button" onClick={() => setNoteOpen(v=>!v)} aria-expanded={noteOpen} className="rounded-lg border px-3 py-2 text-xs font-bold" data-testid={`button-toggle-note-${item.id}`}>{noteOpen ? 'Hide note' : line.entryNote ? 'Show note' : 'Add note'}</button><button type="button" onClick={() => setPhotosOpen(v=>!v)} aria-expanded={photosOpen} className="rounded-lg border px-3 py-2 text-xs font-bold" data-testid={`button-toggle-photos-${item.id}`}><ImagePlus size={14} className="mr-1 inline"/>{photosOpen ? 'Hide photos' : `Photos${line.entryPhotos.length ? ` · ${line.entryPhotos.length}` : ''}`}</button></div>{noteOpen && <label className="mt-3 block text-xs font-semibold text-[#69736d]">Entry note<textarea maxLength={5000} value={line.entryNote} disabled={readOnly} onChange={event=>setLine(current=>({...current,entryNote:event.target.value}))} className="form-field min-h-20" data-testid={`textarea-entry-note-${item.id}`}/></label>}{photosOpen && <div className="mt-3 rounded-lg border border-dashed p-3"><input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={readOnly || photoSlotCount>=12} onChange={event=>{selectPhotos(event.target.files);event.currentTarget.value='';}} className="sr-only" data-testid={`input-entry-photos-${item.id}`}/><button type="button" disabled={readOnly || photoSlotCount>=12} onClick={()=>fileRef.current?.click()} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-bold disabled:opacity-50"><ImagePlus size={15}/>Choose photos <span className="font-normal text-[#788079]">JPG, PNG, WEBP · 10 MB · max 12</span></button><div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">{line.entryPhotos.filter(path => !photoFiles.some(file => file.path === path)).map(path=><div key={path} className="relative"><img src={imageUrl(path)} alt="Saved count attachment" className="h-24 w-full rounded-md object-cover"/>{!readOnly&&<button type="button" aria-label="Remove saved photo" onClick={()=>setLine(current=>({...current,entryPhotos:current.entryPhotos.filter(value=>value!==path)}))} className="absolute right-1 top-1 rounded bg-white p-1"><X size={14}/></button>}</div>)}{photoFiles.map(file=><div key={file.id} className="relative rounded-md border p-1"><img src={file.url} alt={`Selected ${file.file.name}`} className="h-20 w-full rounded object-cover"/><p className="truncate text-[10px]" role="status">{file.status==='uploading'?`Uploading · ${file.progress}%`:file.status==='failed'?'Upload failed':file.status==='uploaded'?'Uploaded, not yet saved':'Selected'}</p>{file.status==='uploading'&&<div role="progressbar" aria-label={`Upload progress for ${file.file.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={file.progress} className="mt-1 h-1.5 overflow-hidden rounded bg-[#e5e5db]"><div className="h-full bg-[#315e45] transition-[width]" style={{width:`${file.progress}%`}}/></div>}{file.error&&<p role="alert" className="text-[10px] text-[#9d3c32]">{file.error}</p>}{file.status==='failed'&&!readOnly&&<button type="button" onClick={()=>void uploadPhoto(file.file,file.id)} className="text-xs font-bold text-[#315e45]">Retry</button>}{!readOnly&&<button type="button" aria-label={`Remove ${file.file.name}`} onClick={()=>removePhoto(file.id,file.path)} className="absolute right-1 top-1 rounded bg-white p-1"><X size={14}/></button>}</div>)}</div></div>}</section>
       {needsReview && <section className="space-y-2 rounded-lg border border-[#d8c8a6] bg-[#fbf6e9] p-3 text-sm sm:col-span-2" data-testid={`count-conflict-${item.id}`}>
         <p role="alert" className="font-bold">The saved count changed. Your inputs above are still unsaved.</p>
         <p className="font-semibold">Saved values</p>
         {existing ? <><p>Singles: {existing.primarySingles} · Bundles: {existing.primaryBundleCount} × {existing.primaryBundleSize} · Overstock: {existing.overstockSingles} · Damaged: {existing.damagedSingles ?? 0}</p><p>Lifts: {existing.overstockLifts.map(lift => `${lift.liftCount} × ${lift.piecesPerLift}`).join(', ') || 'None'} · Total: {fmt(existing.totalPieces)} pcs / {fmt(existing.totalLinearFeet)} ft</p><p className="whitespace-pre-wrap break-words">Note: {existing.entryNote || 'None'}</p><div className="flex flex-wrap gap-2">{existing.entryPhotos.map((path, index) => <a key={path} href={imageUrl(path)} target="_blank" rel="noreferrer" className="underline">Saved photo {index + 1}</a>)}</div></> : <p>No line is currently saved.</p>}
         {!readOnly && (reviewFailed ? <Button variant="outline" onClick={() => void refreshAfterError()}>Reload saved values</Button> : <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={reviewLoading || saving} onClick={() => commitDraft({ ...draft, baseline: existingRevision, conflict: false, fields: { ...draft.fields, dirty: '1' } })}>Keep my inputs for the next save</Button><Button variant="outline" disabled={reviewLoading || saving} onClick={() => { photoFiles.forEach(photo => { if (photo.url) URL.revokeObjectURL(photo.url); }); commitDraft(fromExisting(existing)); setMessage(''); }}>Use saved values</Button></div>)}
       </section>}
       {!readOnly && <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2"><span aria-live="polite" className={cx('text-xs', message && !message.startsWith('Saved') ? 'text-[#9d3c32]' : 'text-[#54705a]')}>{saving ? 'Saving to your session…' : photoFiles.some(file=>file.status==='uploading') ? 'Wait for photo uploads before saving.' : photoFiles.some(file=>file.status!=='uploaded') ? 'Retry or remove every photo that has not uploaded before saving.' : photoFiles.length ? 'Save to attach the uploaded photos.' : draft.extraLiftSize.trim() ? 'Add or clear the unfinished lift size.' : message || (draft.fields.dirty ? 'Unsaved changes. Save to update this item.' : '') || (existing ? `Last saved ${dateLabel(existing.updatedAt)}` : 'Not saved yet')}</span><Button onClick={save} disabled={saving || needsReview || photoFiles.some(file=>file.status!=='uploaded')} className="bg-[#315e45] text-white" data-testid={`button-save-line-${item.id}`}><Save size={15}/>{saving ? 'Saving…' : 'Save count'}</Button>{getSelectedYard() && existing && !dirty && !needsReview && <Button variant="outline" onClick={removeSavedCount} disabled={saving} data-testid={`button-delete-line-${item.id}`}><Trash2 size={15}/>Delete saved count</Button>}</div>}
    </div>
  </article>;
}
function NumberField({ label, value, onChange, disabled, testId }: { label: string; value: string; onChange: (v: string) => void; disabled: boolean; testId: string }) {
  return <label className="block text-xs font-semibold text-[#69736d]">{label}<input type="number" inputMode="numeric" min="0" max="1000000" step="1" value={value} disabled={disabled} onChange={e => onChange(e.target.value)} className="count-input mt-1.5 h-11 w-full" data-testid={testId}/></label>;
}

function CalculatorPanel({ onClose }: { onClose: () => void }) {
  const [display, setDisplay] = useState('0');
  const [stored, setStored] = useState<number | null>(null);
  const [operator, setOperator] = useState<string | null>(null);
  const [fresh, setFresh] = useState(true);
  const key = (label: string) => {
    if (label === 'C') { setDisplay('0'); setStored(null); setOperator(null); setFresh(true); return; }
    if (!Number.isFinite(Number(display)) && !['0','1','2','3','4','5','6','7','8','9','.'].includes(label)) return;
    if (label === '±') { setDisplay(String(-Number(display))); return; }
    if (label === '⌫') { setDisplay(display.length > 1 ? display.slice(0, -1) : '0'); return; }
    if (['+', '−', '×', '÷'].includes(label)) { setStored(Number(display)); setOperator(label); setFresh(true); return; }
    if (label === '=') {
      if (stored !== null && operator) {
        const a = stored, b = Number(display);
        const result = operator === '+' ? a + b : operator === '−' ? a - b : operator === '×' ? a * b : b === 0 ? Number.NaN : a / b;
        setDisplay(Number.isFinite(result) ? String(Number(result.toFixed(6))) : 'Cannot divide by 0'); setStored(null); setOperator(null); setFresh(true);
      } return;
    }
    if (label === '.') { if (fresh) setDisplay('0.'); else if (!display.includes('.')) setDisplay(display + '.'); setFresh(false); return; }
    setDisplay(fresh || display === '0' ? label : display + label); setFresh(false);
  };
  return <section className="mb-5 rounded-xl border border-[#d6d5ca] bg-[#e8e8df] p-4 sm:max-w-[380px]" aria-label="Calculator">
    <div className="mb-3 flex items-center justify-between"><h2 className="flex items-center gap-2 text-sm font-bold"><Calculator size={16}/>Quick calculator</h2><button onClick={onClose} aria-label="Close calculator" className="rounded p-1 hover:bg-black/5"><X size={16}/></button></div>
    <div className="mb-2 rounded-lg bg-[#263a33] px-4 py-3 text-right text-[#f3f1e8]"><span className="mono text-[10px] text-[#b8c9bb]">{stored !== null ? `${stored} ${operator}` : 'Standalone'}</span><div aria-live="polite" className="mono mt-1 truncate text-3xl font-semibold">{display}</div></div>
    <div className="grid grid-cols-4 gap-1.5">{['C','±','⌫','÷','7','8','9','×','4','5','6','−','1','2','3','+','0','.','='].map(keyLabel => <button key={keyLabel} onClick={() => key(keyLabel)} className={cx('h-14 min-w-0 rounded-md border border-[#d3d2c8] text-[1.75rem] font-bold leading-none active:translate-y-px', ['÷','×','−','+','='].includes(keyLabel) ? 'bg-[#dce6d9] text-[#315e45]' : ['C','±','⌫'].includes(keyLabel) ? 'bg-[#f6f4ec] text-[#56635a]' : 'bg-[#fbfaf6]')} data-testid={`calculator-key-${keyLabel}`}>{keyLabel}</button>)}</div>
  </section>;
}

function ExportMenu({ rows, title, sessionId }: { rows: Array<Array<string | number>>; title: string; sessionId: string }) {
  const [open, setOpen] = useState(false);
  const [pdfOptions, setPdfOptions] = useState(false);
  const [includePhotos, setIncludePhotos] = useState(false);
  const [pdfStatus, setPdfStatus] = useState('');
  const [exporting, setExporting] = useState(false);
  const activeExport = useRef<AbortController | null>(null);
  const { user } = useUser();
  useEffect(() => {
    const cancel = () => activeExport.current?.abort();
    window.addEventListener(SCANNER_YARD_LEAVING, cancel);
    return () => {
      window.removeEventListener(SCANNER_YARD_LEAVING, cancel);
      cancel();
    };
  }, [sessionId, user?.id]);
  const savePdf = async () => {
    const trace = beginProcess('pdf-export');
    trace('start');
    if (activeExport.current) { trace('blocked', 'pending'); return; }
    const controller = new AbortController();
    activeExport.current = controller;
    setExporting(true);
    setPdfStatus('');
    const { signal } = controller;
    const yardId = getSelectedYard();
    const headers: HeadersInit = yardId ? { 'x-workspace-id': yardId } : {};
    try {
      const request = { signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]), cache: 'no-store' as const, headers, processTrace: trace };
      const [session, catalog, yardName, { createCountReportPdf }] = await Promise.all([
        getCountSessionForAccount(sessionId, request),
        listYardItems(undefined, request),
        yardId
          ? listYardWorkspaces(request).then(yards => yards.find(yard => yard.id === yardId)?.name)
          : getPersonalYardName(request).then(yard => yard.name),
        import('@/lib/count-report-pdf'),
      ]);
      if (!yardName || session.id !== sessionId || getSelectedYard() !== yardId) throw new Error('Could not confirm the selected Yard and saved session.');
      trace('validated');
      const report = buildCountReport(session, catalog, yardName);
      const appendix = includePhotos
        ? await (await import('@/lib/count-report-photos')).loadReportPhotos(report, sessionId, headers, signal)
        : undefined;
      if (appendix?.notices.length || appendix?.photos.some(photo => photo.unavailable)) trace('prepared', 'partial');
      signal.throwIfAborted();
      const blob = await createCountReportPdf(report, appendix);
      signal.throwIfAborted();
      if (getSelectedYard() !== yardId) { trace('cancelled', 'yard-change'); return; }
      const safeTitle = report.title.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '') || 'yard-count';
      downloadBlob(blob, `${safeTitle}-yard-count.pdf`);
      setPdfOptions(false);
      trace('done');
    } catch (error) {
      if (signal.aborted) trace('cancelled', 'cancelled'); else processFailure(trace, error);
      if (!signal.aborted) setPdfStatus(error instanceof Error && error.message.startsWith('This count is too large')
        ? error.message : 'Could not save the PDF. Retry, or use the spreadsheet export.');
    } finally {
      if (activeExport.current === controller) {
        activeExport.current = null;
        setExporting(false);
      }
    }
  };
  const headers = ['Location', 'Vendor', 'SKU', 'Description', 'Length (ft)', 'Singles', 'Bundle count', 'Bundle size', 'Other loose pieces', 'Lifts', 'Damaged singles', 'Entry note', 'Total pieces', 'Linear feet'];
  const exportSheet = (kind: 'xlsx' | 'ods') => {
    const trace = beginProcess('spreadsheet-export');
    trace('start');
    try {
    const allRows = [headers, ...rows];
    const safeTitle = title.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '') || 'yard-count';
    const blob = kind === 'xlsx' ? createXlsx(allRows) : createOds(allRows);
    downloadBlob(blob, `${safeTitle}.${kind}`);
    setOpen(false);
    trace('done');
    } catch (error) { trace('failed', 'unexpected'); throw error; }
  };
  return <div className="relative">
    <Button variant="outline" onClick={() => setOpen(!open)} aria-expanded={open} data-testid="button-export-menu"><Download size={15}/><span>Export</span><ChevronDown size={14}/></Button>
    {open && <><button className="fixed inset-0 z-20 cursor-default" aria-label="Close export menu" onClick={() => setOpen(false)}/><div className="absolute right-0 top-full z-30 mt-2 w-[205px] rounded-xl border border-[#d9d6cc] bg-[#fbfaf6] p-1.5 shadow-xl">
      <button onClick={() => { setIncludePhotos(false); setPdfStatus(''); setPdfOptions(true); setOpen(false); }} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-semibold hover:bg-[#f0efe8]" data-testid="button-export-pdf"><Printer size={16} className="text-[#56715d]"/>Save PDF report</button>
      <button onClick={() => exportSheet('xlsx')} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-semibold hover:bg-[#f0efe8]" data-testid="button-export-xlsx"><FileSpreadsheet size={16} className="text-[#56715d]"/>Export .xlsx</button>
      <button onClick={() => exportSheet('ods')} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-semibold hover:bg-[#f0efe8]" data-testid="button-export-ods"><FileSpreadsheet size={16} className="text-[#56715d]"/>Export .ods</button>
    </div></>}
    {pdfOptions && <Modal title="Save Yard count report" focusOnOpen close={() => {
      activeExport.current?.abort();
      setPdfOptions(false);
    }}>
      <p className="text-sm leading-6 text-[#58665e]">The print-ready PDF includes saved counts only. Unsaved edits won’t be included.</p>
      <label className="mt-4 flex items-start gap-3 rounded-lg border border-[#dcded4] p-3 text-sm font-semibold">
        <input className="mt-1 accent-[#315e45]" type="checkbox" checked={includePhotos} disabled={exporting}
          onChange={event => setIncludePhotos(event.target.checked)} data-testid="checkbox-report-photos"/>
        <span>Include saved photo evidence<span className="mt-1 block text-xs font-normal leading-5 text-[#58665e]">Photos are copied into the PDF. Only share the file with people who should see them.</span></span>
      </label>
      {pdfStatus && <p className="mt-3 text-sm text-[#a84438]" role="alert" data-testid="error-report-pdf">{pdfStatus}</p>}
      <div className="mt-5 flex justify-end">
        <Button onClick={() => void savePdf()} disabled={exporting} className="bg-[#315e45] text-white" data-testid="button-download-report-pdf">
          <Download size={15}/>{exporting ? 'Preparing PDF…' : 'Download PDF'}
        </Button>
      </div>
      {exporting && <span className="sr-only" role="status">Preparing the saved count report.</span>}
    </Modal>}
  </div>;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
}
function xmlEscape(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
function createOds(rows: Array<Array<string | number>>) {
  const body = rows.map((row, i) => `<table:table-row>${row.map(value => {
    const number = typeof value === 'number';
    return `<table:table-cell office:value-type="${number ? 'float' : 'string'}"${number ? ` office:value="${value}"` : ''}><text:p>${xmlEscape(String(value))}</text:p></table:table-cell>`;
  }).join('')}</table:table-row>`).join('');
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="1.2"><office:body><office:spreadsheet><table:table table:name="Count">${body}</table:table></office:spreadsheet></office:body></office:document-content>`;
  const manifest = `<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>`;
  return new Blob([zipFiles([{ name: 'mimetype', data: 'application/vnd.oasis.opendocument.spreadsheet' }, { name: 'content.xml', data: content }, { name: 'META-INF/manifest.xml', data: manifest }])], { type: 'application/vnd.oasis.opendocument.spreadsheet' });
}
function createXlsx(rows: Array<Array<string | number>>) {
  const col = (n: number) => { let s = ''; for (n++; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
  const sheetRows = rows.map((row, i) => `<row r="${i + 1}">${row.map((value, j) => {
    const ref = `${col(j)}${i + 1}`;
    return typeof value === 'number' ? `<c r="${ref}"><v>${value}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${xmlEscape(String(value))}</t></is></c>`;
  }).join('')}</row>`).join('');
  const files = [
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Count" sheetId="1" r:id="rId1"/></sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>` },
    { name: 'xl/worksheets/sheet1.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>` }
  ];
  return new Blob([zipFiles(files)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
function zipFiles(files: Array<{ name: string; data: string }>) {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;
  const write16 = (view: DataView, at: number, value: number) => view.setUint16(at, value, true);
  const write32 = (view: DataView, at: number, value: number) => view.setUint32(at, value >>> 0, true);
  const crc32 = (bytes: Uint8Array) => {
    let crc = -1;
    for (const byte of bytes) {
      crc ^= byte;
      for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    return (crc ^ -1) >>> 0;
  };
  for (const file of files) {
    const name = encoder.encode(file.name), data = encoder.encode(file.data), crc = crc32(data);
    const local = new Uint8Array(30 + name.length + data.length), lv = new DataView(local.buffer);
    write32(lv, 0, 0x04034b50); write16(lv, 4, 20); write16(lv, 6, 0x0800); write16(lv, 8, 0);
    write32(lv, 14, crc); write32(lv, 18, data.length); write32(lv, 22, data.length); write16(lv, 26, name.length);
    local.set(name, 30); local.set(data, 30 + name.length); localParts.push(local);
    const central = new Uint8Array(46 + name.length), cv = new DataView(central.buffer);
    write32(cv, 0, 0x02014b50); write16(cv, 4, 20); write16(cv, 6, 20); write16(cv, 8, 0x0800); write16(cv, 10, 0);
    write32(cv, 16, crc); write32(cv, 20, data.length); write32(cv, 24, data.length); write16(cv, 28, name.length); write32(cv, 42, offset);
    central.set(name, 46); centralParts.push(central); offset += local.length;
  }
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22), ev = new DataView(end.buffer);
  write32(ev, 0, 0x06054b50); write16(ev, 8, files.length); write16(ev, 10, files.length); write32(ev, 12, centralSize); write32(ev, 16, offset);
  const total = offset + centralSize + end.length;
  const output = new Uint8Array(total);
  let cursor = 0;
  for (const part of [...localParts, ...centralParts, end]) { output.set(part, cursor); cursor += part.length; }
  return output;
}

function App() {
  return <QueryClientProvider client={queryClient}>
    <SessionExitGuard>
      <WouterRouter base={basePath} hook={useGuardedBrowserLocation}><ClerkRoutes/></WouterRouter>
    </SessionExitGuard>
  </QueryClientProvider>;
}
export default App;
