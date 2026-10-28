import React from 'react';

// Test-only auth boundary. Never imported by the production entry point.
// The suite exercises the real application/routes with deterministic identities,
// not Clerk authentication or authorization.
export function publishableKeyFromHost() { return 'pk_test_bGF5b3V0LmV4YW1wbGUuY29tJA'; }
export const useUser = () => ({ isLoaded: true, isSignedIn: localStorage.getItem('layout.signedIn') === 'yes', user: { id: localStorage.getItem('layout.userId') || 'layout-user' } });
export const useClerk = () => ({ addListener: () => () => {}, signOut: () => {} });
export const ClerkProvider = ({ children }: { children: React.ReactNode }) => children;

// Deliberately tall, intrinsic-width leaf probes check the app-owned auth
// container's shrinking/vertical scrolling, not the hosted Clerk widget itself.
function AuthProbe() {
  return <div className="cl-rootBox w-full flex justify-center">
    <div className="cl-cardBox w-[440px] max-w-full rounded-2xl bg-white p-5">
      <h1 className="brand text-xl">Authentication layout probe</h1>
      {Array.from({ length: 8 }, (_, i) => <label key={i} className="block mt-5">Account field {i + 1}<input className="form-field"/></label>)}
      <button className="mt-5 rounded-lg bg-primary px-4 text-white" data-testid="auth-probe-submit">Continue</button>
    </div>
  </div>;
}
export const SignIn = AuthProbe;
export const SignUp = AuthProbe;

export function UserProfile() {
  const [activeTab, setActiveTab] = React.useState<'profile' | 'security'>('profile');
  return <div className="cl-rootBox flex w-full flex-col gap-4 sm:flex-row" data-testid="mock-user-profile">
    <nav aria-label="Account controls" role="tablist" className="flex shrink-0 gap-2 sm:flex-col">
      <button type="button" role="tab" aria-selected={activeTab === 'profile'}
        onClick={() => setActiveTab('profile')} className="rounded-lg border px-3 py-2 text-sm">
        Profile
      </button>
      <button type="button" role="tab" aria-selected={activeTab === 'security'}
        onClick={() => setActiveTab('security')} className="rounded-lg border px-3 py-2 text-sm">
        Security
      </button>
    </nav>
    <section role="tabpanel" className="min-w-0 flex-1 space-y-4">
      {activeTab === 'profile' ? <>
        <h2 className="text-lg font-semibold">Profile</h2>
        <label className="block text-sm">Name<input className="form-field mt-1 w-full" defaultValue="Test user"/></label>
        <label className="block text-sm">Email address<input className="form-field mt-1 w-full" defaultValue="test@example.invalid"/></label>
      </> : <>
        <h2 className="text-lg font-semibold">Security</h2>
        <button type="button" className="rounded-lg border px-3 py-2 text-sm">Manage password</button>
        <button type="button" className="rounded-lg border px-3 py-2 text-sm">Manage two-step verification</button>
      </>}
    </section>
  </div>;
}
