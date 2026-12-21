import { supabase, getAuthUser } from '../../lib/supabaseClient';

/**
 * Batch 12: blocking people and reporting comments / profiles.
 *
 * Blocks (user_blocks): the blocker no longer sees the blocked person's pins
 * or comments (restrictive RLS), follows between the two are removed, and
 * the blocked person can't follow the blocker or comment on their pins.
 * The blocked person is never told.
 *
 * Reports (content_reports): one per reporter and target, read by admins on
 * /admin. Pins keep their own pin_reports table.
 */

export const REPORT_REASON_MAX = 500;

/** Trim and clip a report reason; null when nothing is left. */
export function cleanReportReason(raw: string): string | null {
  const v = raw.trim().slice(0, REPORT_REASON_MAX);
  return v.length > 0 ? v : null;
}

async function myId(): Promise<string | null> {
  const { data } = await getAuthUser();
  return data.user?.id ?? null;
}

export async function isBlocked(userId: string): Promise<boolean> {
  const me = await myId();
  if (!me || me === userId) return false;
  const { data, error } = await supabase
    .from('user_blocks')
    .select('blocked_id')
    .eq('blocker_id', me)
    .eq('blocked_id', userId)
    .maybeSingle();
  if (error) return false;
  return data !== null;
}

export async function blockUser(userId: string): Promise<void> {
  const me = await myId();
  if (!me) throw new Error('Sign in to block someone.');
  if (me === userId) throw new Error("You can't block yourself.");
  const { error } = await supabase.from('user_blocks').insert({ blocker_id: me, blocked_id: userId });
  // 23505: already blocked, which is the state we wanted.
  if (error && error.code !== '23505') throw error;
}

export async function unblockUser(userId: string): Promise<void> {
  const me = await myId();
  if (!me) throw new Error('Sign in first.');
  const { error } = await supabase
    .from('user_blocks')
    .delete()
    .eq('blocker_id', me)
    .eq('blocked_id', userId);
  if (error) throw error;
}

/** Friendly text for a report insert error. */
export function reportErrorMessage(err: unknown): string {
  if ((err as { code?: string })?.code === '23505') return "You've already reported this.";
  return err instanceof Error ? err.message : 'Failed to submit report.';
}

async function insertReport(row: { target_type: 'comment' | 'profile'; comment_id?: string; profile_id?: string }, reason: string) {
  const me = await myId();
  if (!me) throw new Error('Sign in to report.');
  const clean = cleanReportReason(reason);
  if (!clean) throw new Error('Tell us what is wrong.');
  const { error } = await supabase.from('content_reports').insert({ ...row, reporter_id: me, reason: clean });
  if (error) throw error;
}

export function reportComment(commentId: string, reason: string): Promise<void> {
  return insertReport({ target_type: 'comment', comment_id: commentId }, reason);
}

export function reportProfile(profileId: string, reason: string): Promise<void> {
  return insertReport({ target_type: 'profile', profile_id: profileId }, reason);
}
