import { createContext, type ReactNode, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type BrowserLocationHook, useBrowserLocation } from 'wouter/use-browser-location';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';

type SessionExitCheck = () => boolean;
type ContinueNavigation = () => void;
type ExitGuard = {
  register: (dirty: SessionExitCheck) => () => void;
  block: (destination: URL, proceed: ContinueNavigation) => boolean;
  leaveAfterYardSelection: (proceed: ContinueNavigation) => void;
};

// The workspace's DOM types predate the Navigation API. Only use the subset
// needed to cancel and retry a same-document history traversal.
interface HistoryNavigation extends EventTarget {
  traverseTo(key: string, options: { info: unknown }): { committed: Promise<unknown>; finished: Promise<unknown> };
}
interface HistoryNavigateEvent extends Event {
  navigationType: string;
  destination: { url: string; key: string; sameDocument: boolean };
  info: unknown;
}

const ExitGuardContext = createContext<ExitGuard | null>(null);

export function useSessionExitProtection(dirty: SessionExitCheck) {
  const guard = useContext(ExitGuardContext);
  useLayoutEffect(() => guard?.register(dirty), [guard, dirty]);
}

export function useConfirmedYardExit() {
  const guard = useContext(ExitGuardContext);
  return guard?.leaveAfterYardSelection;
}

export const useGuardedBrowserLocation: BrowserLocationHook = options => {
  const [path, navigate] = useBrowserLocation(options);
  const guard = useContext(ExitGuardContext);
  const guardedNavigate: typeof navigate = useCallback((to, opts) => {
    const proceed = () => navigate(to, opts);
    if (!guard?.block(new URL(to, window.location.href), proceed)) proceed();
  }, [guard, navigate]);
  return [path, guardedNavigate];
};

export function SessionExitGuard({ children }: { children: ReactNode }) {
  const check = useRef<SessionExitCheck | null>(null);
  const leavingForYard = useRef(false);
  const [pending, setPending] = useState<ContinueNavigation | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const { toast } = useToast();
  const [guard] = useState<ExitGuard>(() => ({
    register(dirty) {
      check.current = dirty;
      const onBeforeUnload = (event: BeforeUnloadEvent) => {
        if (leavingForYard.current || !dirty()) return;
        event.preventDefault();
        // Older browsers also require returnValue to show their native prompt.
        event.returnValue = true;
      };
      window.addEventListener('beforeunload', onBeforeUnload);
      return () => {
        window.removeEventListener('beforeunload', onBeforeUnload);
        if (check.current === dirty) check.current = null;
      };
    },
    leaveAfterYardSelection(proceed) {
      // Yard selection already checked for drafts and confirmed any discard.
      leavingForYard.current = true;
      try {
        proceed();
      } catch (error) {
        leavingForYard.current = false;
        throw error;
      }
    },
    block(destination, proceed) {
      // Search/hash changes (including the count item's URL cleanup) keep the
      // same session mounted and must not require discarding its draft.
      if (destination.origin === window.location.origin &&
          destination.pathname === window.location.pathname) return false;
      if (!check.current?.()) return false;
      setPending(current => current ?? proceed);
      return true;
    },
  }));

  useEffect(() => {
    const navigation = (window as Window & { navigation?: HistoryNavigation }).navigation;
    if (!navigation) return;
    const confirmedTraversal = {};
    const onNavigate = (raw: Event) => {
      const event = raw as HistoryNavigateEvent;
      if (event.navigationType !== 'traverse' || !event.cancelable ||
          !event.destination.sameDocument || event.info === confirmedTraversal) return;
      const { url, key } = event.destination;
      if (guard.block(new URL(url), () => {
        // Replay the exact existing entry, not a push/replace that would
        // rewrite Back/Forward history. Bypass the guard only for this replay.
        const { committed, finished } = navigation.traverseTo(key, { info: confirmedTraversal });
        void Promise.all([committed, finished]).catch(() => {
          toast({ title: 'Could not leave this count', description: 'Your draft is still here. Try navigating again.' });
        });
      })) event.preventDefault();
    };
    navigation.addEventListener('navigate', onNavigate);
    return () => navigation.removeEventListener('navigate', onNavigate);
  }, [guard, toast]);

  return <ExitGuardContext.Provider value={guard}>
    {children}
    <AlertDialog open={pending !== null} onOpenChange={open => { if (!open) setPending(null); }}>
      <AlertDialogContent
        onOpenAutoFocus={() => {
          previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          if (previousFocus.current?.isConnected) previousFocus.current.focus({ preventScroll: true });
          previousFocus.current = null;
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Leave this count?</AlertDialogTitle>
          <AlertDialogDescription>Unsaved count, capture, and photo-review changes will be discarded. Counts you already saved will stay in this Yard.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="button-stay-in-count">Stay in count</AlertDialogCancel>
          <AlertDialogAction data-testid="button-discard-count-and-leave" onClick={() => pending?.()}>
            Discard and leave
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </ExitGuardContext.Provider>;
}
