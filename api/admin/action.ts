import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAdmin } from '../lib/requireAdmin.js';
import { captureApiError } from '../lib/sentryServer.js';
import { validateBodySize } from '../lib/validateBodySize.js';
import { initSupabase } from '../lib/supabaseServer.js';
import { applyCors } from '../lib/cors.js';
import { createLogger } from '../lib/log.js';
import { cleanReviewNote, isHostelDecision, type HostelDecision } from '../lib/hostelApplications.js';
import { isReportAction, isUuid, type ReportAction } from '../lib/contentReports.js';

/**
 * POST /api/admin/action
 *
 * Body: { pinId: string, action: 'hide' | 'restore' | 'delete' }
 *
 * - hide:     set pins.is_hidden = true. Removes the pin from the public
 *             listPins query (own-author override still applies).
 * - restore:  set pins.is_hidden = false. Use when admin reviewed reports
 *             and decided the pin is fine. Does NOT clear pin_reports —
 *             the report history stays for audit and so the pin can be
 *             re-flagged by the auto-hide trigger if more reports come in.
 * - delete:   permanent. Cascades to pin_reports + pin_reactions +
 *             pin_bookmarks via existing FK ON DELETE CASCADE.
 *
 * Or, for reports on comments and profiles (content_reports):
 * Body: { reportId: string, action: 'dismiss' | 'delete_comment' | 'hide_user_pins' }
 *
 * - dismiss:         mark the report resolved, nothing else changes.
 * - delete_comment:  delete the reported comment (its reports cascade away).
 * - hide_user_pins:  hide every pin by the reported person, resolve the report.
 *
 * Or, for hostel applications (batch 13):
 * Body: { applicationId: string, action: 'approve' | 'reject', note?: string }
 *
 * - approve: the account becomes a verified hostel (role, hostel_name from
 *            the application, hostel_verified_at) and the application closes.
 * - reject:  the application closes with the note, shown to the applicant.
 *
 * Service-role client bypasses RLS — admin gate already authorized.
 */

type AdminAction = 'hide' | 'restore' | 'delete';
const ACTIONS = new Set<AdminAction>(['hide', 'restore', 'delete']);

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
): Promise<void> {
  applyCors(req, res, { methods: 'POST, OPTIONS', headers: 'Authorization, Content-Type' });

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ success: false, error: 'Method not allowed' });
    return;
  }

  const admin = await requireAdmin(req, res);
  if (!admin) return;

  if (!validateBodySize(req, res)) return;

  const body = (req.body ?? {}) as {
    pinId?: unknown;
    reportId?: unknown;
    applicationId?: unknown;
    action?: unknown;
    note?: unknown;
  };

  if (body.applicationId !== undefined) {
    if (!isUuid(body.applicationId) || !isHostelDecision(body.action)) {
      res.status(400).json({ success: false, error: 'applicationId and approve or reject are required' });
      return;
    }
    await handleHostelDecision(req, res, admin.id, body.applicationId, body.action, cleanReviewNote(body.note));
    return;
  }

  if (body.reportId !== undefined) {
    if (!isUuid(body.reportId) || !isReportAction(body.action)) {
      res.status(400).json({ success: false, error: 'reportId and a valid action are required' });
      return;
    }
    await handleReportAction(req, res, admin.id, body.reportId, body.action);
    return;
  }

  const pinId = typeof body.pinId === 'string' ? body.pinId : '';
  const action = typeof body.action === 'string' ? (body.action as AdminAction) : '';

  if (!pinId) {
    res.status(400).json({ success: false, error: 'pinId is required' });
    return;
  }
  if (!ACTIONS.has(action as AdminAction)) {
    res.status(400).json({
      success: false,
      error: `action must be one of: ${Array.from(ACTIONS).join(', ')}`,
    });
    return;
  }

  const log = createLogger(req);
  try {
    const supabase = initSupabase();

    if (action === 'delete') {
      const { error } = await supabase.from('pins').delete().eq('id', pinId);
      if (error) throw error;
      log.info({ adminId: admin.id, pinId }, 'ADMIN: Pin deleted');
      res.status(200).json({ success: true });
      return;
    }

    // hide | restore — both UPDATE the same column.
    const isHidden = action === 'hide';
    const { error } = await supabase
      .from('pins')
      .update({ is_hidden: isHidden })
      .eq('id', pinId);
    if (error) throw error;
    log.info({ adminId: admin.id, pinId, action }, 'ADMIN: Pin updated');
    res.status(200).json({ success: true });
  } catch (err) {
    captureApiError(err);
    log.error({ err }, 'ADMIN: /api/admin/action failed');
    res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : 'Action failed',
    });
  }
}

async function handleReportAction(
  req: VercelRequest,
  res: VercelResponse,
  adminId: string,
  reportId: string,
  action: ReportAction,
): Promise<void> {
  const log = createLogger(req);
  try {
    const supabase = initSupabase();
    const { data: report, error: readErr } = await supabase
      .from('content_reports')
      .select('id, target_type, comment_id, profile_id, comment:pin_comments!comment_id(user_id)')
      .eq('id', reportId)
      .maybeSingle();
    if (readErr) throw readErr;
    if (!report) {
      res.status(404).json({ success: false, error: 'Report not found' });
      return;
    }

    if (action === 'delete_comment') {
      if (!report.comment_id) {
        res.status(400).json({ success: false, error: 'This report is not about a comment' });
        return;
      }
      const { error } = await supabase.from('pin_comments').delete().eq('id', report.comment_id);
      if (error) throw error;
    } else if (action === 'hide_user_pins') {
      const comment = report.comment as { user_id: string } | null;
      const userId = report.profile_id ?? comment?.user_id ?? null;
      if (!userId) {
        res.status(400).json({ success: false, error: 'No person to act on' });
        return;
      }
      const { error } = await supabase.from('pins').update({ is_hidden: true }).eq('created_by', userId);
      if (error) throw error;
    }

    // delete_comment removes the report with the comment (cascade); the
    // update is then a no-op.
    const { error: resolveErr } = await supabase
      .from('content_reports')
      .update({ resolved_at: new Date().toISOString() })
      .eq('id', reportId);
    if (resolveErr) throw resolveErr;

    log.info({ adminId, reportId, action }, 'ADMIN: Report handled');
    res.status(200).json({ success: true });
  } catch (err) {
    captureApiError(err);
    log.error({ err }, 'ADMIN: report action failed');
    res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : 'Action failed',
    });
  }
}

async function handleHostelDecision(
  req: VercelRequest,
  res: VercelResponse,
  adminId: string,
  applicationId: string,
  decision: HostelDecision,
  note: string | null,
): Promise<void> {
  const log = createLogger(req);
  try {
    const supabase = initSupabase();
    const { data: app, error: readErr } = await supabase
      .from('hostel_applications')
      .select('id, user_id, hostel_name, status')
      .eq('id', applicationId)
      .maybeSingle();
    if (readErr) throw readErr;
    if (!app) {
      res.status(404).json({ success: false, error: 'Application not found' });
      return;
    }
    if (app.status !== 'pending') {
      res.status(409).json({ success: false, error: 'This application was already decided' });
      return;
    }

    const now = new Date().toISOString();
    if (decision === 'approve') {
      const { error: profileErr } = await supabase
        .from('profiles')
        .update({ role: 'hostel', hostel_name: app.hostel_name.trim(), hostel_verified_at: now })
        .eq('id', app.user_id);
      if (profileErr) throw profileErr;
    }

    const { error: closeErr } = await supabase
      .from('hostel_applications')
      .update({ status: decision === 'approve' ? 'approved' : 'rejected', review_note: note, reviewed_at: now })
      .eq('id', applicationId)
      .eq('status', 'pending');
    if (closeErr) throw closeErr;

    log.info({ adminId, applicationId, decision }, 'ADMIN: Hostel application decided');
    res.status(200).json({ success: true });
  } catch (err) {
    captureApiError(err);
    log.error({ err }, 'ADMIN: hostel decision failed');
    res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : 'Action failed',
    });
  }
}
