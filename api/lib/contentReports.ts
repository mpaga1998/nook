/**
 * Batch 12: moderation queue for reports on comments and profiles
 * (table content_reports). Pins keep their own pin_reports flow.
 *
 * Pure helpers here so the admin routes stay thin and testable.
 */

export interface AdminContentReport {
  id: string;
  targetType: 'comment' | 'profile';
  reason: string;
  createdAt: string;
  reporterLabel: string;
  /** Comment reports: the comment's text and pin; null for profile reports. */
  commentId: string | null;
  commentBody: string | null;
  pinId: string | null;
  pinTitle: string | null;
  /** The person the report is about (comment author or reported profile). */
  targetUserId: string | null;
  targetUserLabel: string;
}

interface ProfileBits {
  username: string | null;
  handle: string | null;
}

export interface DbContentReportRow {
  id: string;
  target_type: string;
  reason: string;
  created_at: string;
  comment_id: string | null;
  profile_id: string | null;
  reporter: ProfileBits | null;
  profile: ProfileBits | null;
  comment: {
    body: string;
    user_id: string;
    pin_id: string;
    author: ProfileBits | null;
    pin: { title: string } | null;
  } | null;
}

export const CONTENT_REPORT_SELECT = `
  id, target_type, reason, created_at, comment_id, profile_id,
  reporter:profiles!reporter_id(username, handle),
  profile:profiles!profile_id(username, handle),
  comment:pin_comments!comment_id(body, user_id, pin_id, author:profiles!user_id(username, handle), pin:pins!pin_id(title))
`;

function label(p: ProfileBits | null | undefined): string {
  if (!p) return 'Unknown';
  if (p.handle) return `@${p.handle}`;
  return p.username ?? 'Traveler';
}

export function mapContentReport(row: DbContentReportRow): AdminContentReport {
  const isComment = row.target_type === 'comment';
  return {
    id: row.id,
    targetType: isComment ? 'comment' : 'profile',
    reason: row.reason,
    createdAt: row.created_at,
    reporterLabel: label(row.reporter),
    commentId: isComment ? row.comment_id : null,
    commentBody: isComment ? (row.comment?.body ?? null) : null,
    pinId: isComment ? (row.comment?.pin_id ?? null) : null,
    pinTitle: isComment ? (row.comment?.pin?.title ?? null) : null,
    targetUserId: isComment ? (row.comment?.user_id ?? null) : row.profile_id,
    targetUserLabel: label(isComment ? row.comment?.author : row.profile),
  };
}

export type ReportAction = 'dismiss' | 'delete_comment' | 'hide_user_pins';
export const REPORT_ACTIONS: readonly ReportAction[] = ['dismiss', 'delete_comment', 'hide_user_pins'];

export function isReportAction(v: unknown): v is ReportAction {
  return typeof v === 'string' && (REPORT_ACTIONS as readonly string[]).includes(v);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID.test(v);
}
