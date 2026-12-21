import { createClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error("Missing Supabase env vars: VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY");
}

export const supabase = createClient<Database>(supabaseUrl, supabaseAnonKey);
/**
 * The signed-in user, read from the session stored on this device.
 *
 * `supabase.auth.getUser()` asks the Auth server every time, which adds a
 * full network round trip before the request that actually needs the id.
 * The client only needs the id to build queries; the server still checks
 * the JWT on every request through RLS, so trusting the local session here
 * gives nobody extra access. Call the Auth server only where fresh account
 * data matters (e.g. the email shown in settings).
 *
 * Same result shape as getUser(), so call sites read the same.
 */
export async function getAuthUser() {
  const { data, error } = await supabase.auth.getSession();
  return { data: { user: data.session?.user ?? null }, error };
}
