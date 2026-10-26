import { create } from "zustand";
import { persist } from "zustand/middleware";

/**
 * Session state for the FastAPI backend.
 *
 * Tokens are persisted so a reload does not sign the user out. Zustand's
 * persist middleware tolerates blocked storage (private mode) by simply not
 * persisting, so nothing here has to guard `localStorage` itself.
 */

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
}

interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  workspaceId: string | null;
  user: SessionUser | null;
  permissions: string[];
  /** True once the persisted state has been read on the client. */
  hydrated: boolean;
  signIn: (session: {
    accessToken: string;
    refreshToken: string;
    workspaceId: string;
    user: SessionUser;
    permissions: string[];
  }) => void;
  signOut: () => void;
  setHydrated: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      accessToken: null,
      refreshToken: null,
      workspaceId: null,
      user: null,
      permissions: [],
      hydrated: false,
      signIn: (session) => set({ ...session }),
      signOut: () =>
        set({ accessToken: null, refreshToken: null, user: null, permissions: [] }),
      setHydrated: () => set({ hydrated: true }),
    }),
    {
      name: "orion-auth",
      partialize: ({ accessToken, refreshToken, workspaceId, user, permissions }) => ({
        accessToken,
        refreshToken,
        workspaceId,
        user,
        permissions,
      }),
      onRehydrateStorage: () => (state) => state?.setHydrated(),
    },
  ),
);

export const selectIsSignedIn = (state: AuthState) => Boolean(state.accessToken);

/** Whether the signed-in user holds a `resource:action` permission. */
export const selectCan = (code: string) => (state: AuthState) =>
  state.permissions.includes(code);
