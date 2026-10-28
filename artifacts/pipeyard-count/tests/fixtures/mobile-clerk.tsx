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
export const UserProfile = AuthProbe;
