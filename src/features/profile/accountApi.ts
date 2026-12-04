import { supabase } from '../../lib/supabaseClient';

/**
 * F11: client side of /api/account/export and /api/account/delete.
 */

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';

async function authHeader(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('You need to be signed in.');
  return { Authorization: `Bearer ${token}` };
}

async function errorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string };
    return body.error || fallback;
  } catch {
    return fallback;
  }
}

/** Download everything nook stores about the current user as a JSON file. */
export async function downloadMyData(): Promise<void> {
  const res = await fetch(`${API_BASE}/account/export`, { headers: await authHeader() });
  if (!res.ok) throw new Error(await errorMessage(res, 'Could not export your data.'));

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `nook-data-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Permanently delete the current user's account, content and files. */
export async function deleteMyAccount(): Promise<void> {
  const res = await fetch(`${API_BASE}/account/delete`, {
    method: 'POST',
    headers: { ...(await authHeader()), 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirm: 'DELETE' }),
  });
  if (!res.ok) throw new Error(await errorMessage(res, 'Could not delete your account.'));
  // The auth user is gone, so the refresh token is dead too. Clear the
  // local session without calling the server. supabase-js can reject here
  // with an AbortError when its storage lock is taken over by a concurrent
  // auth call; the session is cleared either way, so don't surface it.
  try {
    await supabase.auth.signOut({ scope: 'local' });
  } catch (err) {
    console.warn('[account] local sign-out after delete:', err);
  }
}
