import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAdmin } from '../lib/requireAdmin.js';
import { initSupabase } from '../lib/supabaseServer.js';
import type { Tables } from '../../src/lib/database.types.js';
import { captureApiError } from '../lib/sentryServer.js';
import { applyCors } from '../lib/cors.js';
import { createLogger } from '../lib/log.js';
import { HOSTEL_APPLICATION_SELECT, mapHostelApplication, type DbHostelApplicationRow } from '../lib/hostelApplications.js';
import { CONTENT_REPORT_SELECT, mapContentReport, type DbContentReportRow } from '../lib/contentReports.js';

/**
 * GET /api/admin/pins
 *
 * Returns two arrays for the admin dashboard:
 *   - reported: pins with report_count > 0 AND is_hidden = false
 *   - hidden:   pins with is_hidden = true (regardless of report count —
 *               admins may have manually hidden pins below the threshold)
 *
 *   - reports:  open reports on comments and profiles (content_reports)
 *   - hostelApplications: pending hostel applications, oldest first
 *
 * Each pin carries author label + the 5 most recent report reasons. We use
 * the service-role client to bypass RLS on pins/profiles/pin_reports — the
 * admin gate has already authorized the caller.
 */

interface AdminPinReport {
  reason: string;
  createdAt: string;
}

interface AdminPin {
  id: string;
  title: string;
  description: string;
  category: string;
  lat: number;
  lng: number;
  imageUrls: string[];
  authorLabel: string;
  authorId: string;
  reportCount: number;
  isHidden: boolean;
  createdAt: string;
  recentReports: AdminPinReport[];
}

type DbReportRow = Pick<Tables<'pin_reports'>, 'reason' | 'created_at'>;

type DbPinRow = Pick<
  Tables<'pins'>,
  | 'id' | 'title' | 'description' | 'category' | 'lat' | 'lng' | 'image_urls'
  | 'created_by' | 'report_count' | 'is_hidden' | 'created_at'
> & {
  profiles: Pick<Tables<'profiles'>, 'username' | 'role' | 'hostel_name'> | null;
  pin_reports: DbReportRow[] | null;
};

const SELECT = `
  id, title, description, category, lat, lng, image_urls,
  created_by, report_count, is_hidden, created_at,
  profiles:created_by(username, role, hostel_name),
  pin_reports(reason, created_at)
`;

function authorLabelFor(profile: DbPinRow['profiles']): string {
  if (!profile) return 'Unknown';
  if (profile.role === 'hostel') return profile.hostel_name ?? 'Hostel';
  return profile.username ?? 'Traveler';
}

function mapRow(row: DbPinRow): AdminPin {
  // Pin reports come back unordered; sort newest-first and clip to 5.
  const reports = (row.pin_reports ?? [])
    .slice()
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
    .slice(0, 5)
    .map((r) => ({ reason: r.reason ?? '', createdAt: r.created_at }));

  return {
    id: row.id,
    title: row.title,
    description: row.description ?? '',
    category: row.category,
    lat: row.lat,
    lng: row.lng,
    imageUrls: row.image_urls ?? [],
    authorLabel: authorLabelFor(row.profiles),
    authorId: row.created_by,
    reportCount: row.report_count,
    isHidden: row.is_hidden,
    createdAt: row.created_at,
    recentReports: reports,
  };
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
): Promise<void> {
  applyCors(req, res, { methods: 'GET, OPTIONS', headers: 'Authorization, Content-Type' });

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  if (req.method !== 'GET') {
    res.status(405).json({ success: false, error: 'Method not allowed' });
    return;
  }

  const admin = await requireAdmin(req, res);
  if (!admin) return;

  try {
    const supabase = initSupabase();

    // Reported (visible) pins: report_count > 0 AND not hidden, newest reports first.
    // We approximate "newest reports first" with descending created_at on the pin
    // — good enough for a moderation queue, and avoids a server-side aggregate.
    const reportedQ = supabase
      .from('pins')
      .select(SELECT)
      .gt('report_count', 0)
      .eq('is_hidden', false)
      .order('report_count', { ascending: false })
      .limit(200);

    const hiddenQ = supabase
      .from('pins')
      .select(SELECT)
      .eq('is_hidden', true)
      .order('created_at', { ascending: false })
      .limit(200);

    const reportsQ = supabase
      .from('content_reports')
      .select(CONTENT_REPORT_SELECT)
      .is('resolved_at', null)
      .order('created_at', { ascending: false })
      .limit(200);

    const hostelsQ = supabase
      .from('hostel_applications')
      .select(HOSTEL_APPLICATION_SELECT)
      .eq('status', 'pending')
      .order('created_at', { ascending: true })
      .limit(200);

    const [reportedRes, hiddenRes, reportsRes, hostelsRes] = await Promise.all([reportedQ, hiddenQ, reportsQ, hostelsQ]);

    if (reportedRes.error) throw reportedRes.error;
    if (hiddenRes.error) throw hiddenRes.error;
    if (reportsRes.error) throw reportsRes.error;
    if (hostelsRes.error) throw hostelsRes.error;

    const reported = (reportedRes.data ?? []).map(mapRow);
    const hidden = (hiddenRes.data ?? []).map(mapRow);
    const reports = ((reportsRes.data ?? []) as unknown as DbContentReportRow[]).map(mapContentReport);

    const hostelApplications = ((hostelsRes.data ?? []) as unknown as DbHostelApplicationRow[]).map(mapHostelApplication);

    res.status(200).json({ success: true, reported, hidden, reports, hostelApplications });
  } catch (err) {
    captureApiError(err);
    createLogger(req).error({ err }, 'ADMIN: /api/admin/pins failed');
    res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : 'Failed to load admin pins',
    });
  }
}
