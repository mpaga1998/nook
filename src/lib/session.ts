import { createContext, useContext } from "react";
import type { Session } from "@supabase/supabase-js";

export type SessionState = {
  session: Session | null;
  /** True until the first getSession() call resolves. */
  loading: boolean;
};

export const SessionContext = createContext<SessionState>({ session: null, loading: true });

/** The current Supabase session. Provided by <SessionProvider> in App.tsx. */
export function useSession(): SessionState {
  return useContext(SessionContext);
}
