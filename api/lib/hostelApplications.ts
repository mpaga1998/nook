/**
 * Batch 13: admin side of hostel applications (table hostel_applications).
 * An admin checks the hostel by hand and approves or rejects it on /admin.
 */

export interface AdminHostelApplication {
  id: string;
  userId: string;
  applicantLabel: string;
  hostelName: string;
  city: string;
  websiteUrl: string;
  bookingUrl: string | null;
  message: string | null;
  createdAt: string;
}

export interface DbHostelApplicationRow {
  id: string;
  user_id: string;
  hostel_name: string;
  city: string;
  website_url: string;
  booking_url: string | null;
  message: string | null;
  created_at: string;
  applicant: { username: string | null; handle: string | null } | null;
}

export const HOSTEL_APPLICATION_SELECT = `
  id, user_id, hostel_name, city, website_url, booking_url, message, created_at,
  applicant:profiles!user_id(username, handle)
`;

export function mapHostelApplication(row: DbHostelApplicationRow): AdminHostelApplication {
  const a = row.applicant;
  return {
    id: row.id,
    userId: row.user_id,
    applicantLabel: a?.handle ? `@${a.handle}` : (a?.username ?? 'Unknown'),
    hostelName: row.hostel_name,
    city: row.city,
    websiteUrl: row.website_url,
    bookingUrl: row.booking_url,
    message: row.message,
    createdAt: row.created_at,
  };
}

export type HostelDecision = 'approve' | 'reject';

export function isHostelDecision(v: unknown): v is HostelDecision {
  return v === 'approve' || v === 'reject';
}

/** Trim a reviewer note to the column's 500 characters; null when empty. */
export function cleanReviewNote(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim().slice(0, 500);
  return t.length > 0 ? t : null;
}
