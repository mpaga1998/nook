import type { VercelRequest, VercelResponse } from '@vercel/node';
import dotenv from 'dotenv';
import { requireAuth } from '../lib/requireAuth.js';
import { applyCors } from '../lib/cors.js';
import { createLogger } from '../lib/log.js';
import { initSupabase } from '../lib/supabaseServer.js';
import { enforceRateLimit, ACCOUNT_EXPORT_RATE_LIMIT } from '../lib/rateLimit.js';
import { captureApiError } from '../lib/sentryServer.js';
import { collectUserData } from '../lib/accountData.js';

dotenv.config();

/**
 * GET /api/account/export  (F11, GDPR access + portability)
 *
 * Returns everything nook stores about the signed-in user as one JSON file.
 * Runs with the service role because some of the user's own fields (dob,
 * names) are no longer readable through the client's column grants.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applyCors(req, res, { methods: 'GET, OPTIONS', headers: 'Authorization, Content-Type' });
  if (req.method === 'OPTIONS') { res.status(200).end(); return; }
  if (req.method !== 'GET') { res.status(405).json({ success: false, error: 'Method not allowed' }); return; }

  const user = await requireAuth(req, res);
  if (!user) return;

  if (!(await enforceRateLimit(user.id, res, ACCOUNT_EXPORT_RATE_LIMIT))) return;

  try {
    const supabase = initSupabase();
    const { data: authData } = await supabase.auth.admin.getUserById(user.id);
    const payload = await collectUserData(supabase, {
      id: user.id,
      email: authData?.user?.email ?? user.email,
      created_at: authData?.user?.created_at,
    });

    const day = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="nook-data-${day}.json"`);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).send(JSON.stringify(payload, null, 2));
  } catch (err) {
    captureApiError(err);
    createLogger(req).error({ err }, 'ACCOUNT: export failed');
    res.status(500).json({ success: false, error: 'Could not export your data. Please try again.' });
  }
}
