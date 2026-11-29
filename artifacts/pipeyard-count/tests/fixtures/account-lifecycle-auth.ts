export const useClerk = () => ({ signOut: () => { window.dispatchEvent(new Event("fixture-sign-out")); } });
export const useUser = () => ({ user: { id: "fixture-actor" }, isSignedIn: true, isLoaded: true });
