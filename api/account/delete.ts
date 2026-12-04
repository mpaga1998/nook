import type { VercelRequest, VercelResponse } from '@vercel/node';
import dotenv from 'dotenv';
import { requireAuth } from '../lib/requireAuth.js';
import { applyCors } from '../lib/cors.js';
import { createLogger } from '../lib/log.js';
import { initSupabase } from '../lib/supabaseServer.js';
import { captureApiError } from '../lib/sentryServer.js';
import { listUserFiles } from '../lib/accountData.js';

dotenv.config();

/** The client must send this exact string, so a stray request can't wipe an account. */
export const DELETE_CONFIRMATION = 'DELETE';

/**
 * POST /api/account/delete  (F11, GDPR erasure)
 * Body: { "confirm": "DELETE" }
 *
 * 1. Removes the user's files from Storage (pin images and avatar). Done
 *    first: if it fails, nothing else has been touched and the user can retry.
 * 2. Deletes legacy pin_likes rows, the one user table with no foreign key.
 * 3. Deletes the auth user. Every other user table cascades from auth.users
 *    or profiles (see api/lib/accountData.ts for the list), which also fires
 *    the follower, bookmark and comment counter triggers on other rows.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applyCors(req, res, { methods: 'POST, OPTIONS', headers: 'Authorization, Content-Type' });
  if (req.method === 'OPTIONS') { res.status(200).end(); return; }
  if (req.method !== 'POST') { res.status(405).json({ success: false, error: 'Method not allowed' }); return; }

  const user = await requireAuth(req, res);
  if (!user) return;

  const body = (req.body ?? {}) as { confirm?: unknown };
  if (body.confirm !== DELETE_CONFIRMATION) {
    res.status(400).json({ success: false, error: `Send { "confirm": "${DELETE_CONFIRMATION}" } to delete your account` });
    return;
  }

  const log = createLogger(req);
  const supabase = initSupabase();

  try {
    const files = await listUserFiles(supabase, user.id);
    const byBucket = new Map<string, string[]>();
    for (const f of files) byBucket.set(f.bucket, [...(byBucket.get(f.bucket) ?? []), f.path]);
    for (const [bucket, paths] of byBucket) {
      for (let i = 0; i < paths.length; i += 100) {
        const { error } = await supabase.storage.from(bucket).remove(paths.slice(i, i + 100));
        if (error) throw new Error(`storage ${bucket}: ${error.message}`);
      }
    }

    const { error: likesErr } = await supabase.from('pin_likes').delete().eq('user_id', user.id);
    if (likesErr) throw new Error(`pin_likes: ${likesErr.message}`);

    const { error: authErr } = await supabase.auth.admin.deleteUser(user.id);
    if (authErr) throw new Error(`auth: ${authErr.message}`);

    log.info({ userId: user.id, files: files.length }, 'ACCOUNT: deleted');
    res.status(200).json({ success: true });
  } catch (err) {
    captureApiError(err);
    log.error({ err, userId: user.id }, 'ACCOUNT: delete failed');
    res.status(500).json({ success: false, error: 'Could not delete your account. Please try again.' });
  }
}
