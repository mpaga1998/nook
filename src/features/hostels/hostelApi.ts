import { supabase } from '../../lib/supabaseClient';

/**
 * Batch 13: hostel accounts. A traveler applies; an admin checks the hostel
 * by hand on /admin and approves (the account becomes a verified hostel) or
 * rejects with a note. Only the applicant and admins see applications.
 */

export type HostelApplicationStatus = 'pending' | 'approved' | 'rejected';

export interface HostelApplication {
  id: string;
  hostelName: string;
  city: string;
  websiteUrl: string;
  bookingUrl: string | null;
  message: string | null;
  status: HostelApplicationStatus;
  reviewNote: string | null;
  createdAt: string;
}

export interface HostelApplicationInput {
  hostelName: string;
  city: string;
  websiteUrl: string;
  bookingUrl?: string;
  message?: string;
}

const URL_RE = /^https?:\/\/[^\s/]+\.[^\s]+$/i;

/** Add https:// when missing; null when it still isn't a web address. */
export function normalizeUrl(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  const withScheme = /^https?:\/\//i.test(v) ? v : `https://${v}`;
  return URL_RE.test(withScheme) && withScheme.length <= 300 ? withScheme : null;
}

/** Field errors for the form, keyed by field; empty when it can be sent. */
export function validateHostelApplication(input: HostelApplicationInput): Partial<Record<keyof HostelApplicationInput, string>> {
  const errors: Partial<Record<keyof HostelApplicationInput, string>> = {};
  const name = input.hostelName.trim();
  if (name.length < 2 || name.length > 80) errors.hostelName = 'Use 2 to 80 characters.';
  const city = input.city.trim();
  if (city.length < 1 || city.length > 80) errors.city = 'Which city is the hostel in?';
  if (!normalizeUrl(input.websiteUrl)) errors.websiteUrl = "Add the hostel's website, like hostelname.com.";
  if (input.bookingUrl?.trim() && !normalizeUrl(input.bookingUrl)) errors.bookingUrl = 'That link does not look right.';
  if ((input.message ?? '').length > 1000) errors.message = 'Keep it under 1,000 characters.';
  return errors;
}

type Row = {
  id: string;
  hostel_name: string;
  city: string;
  website_url: string;
  booking_url: string | null;
  message: string | null;
  status: string;
  review_note: string | null;
  created_at: string;
};

function mapRow(r: Row): HostelApplication {
  return {
    id: r.id,
    hostelName: r.hostel_name,
    city: r.city,
    websiteUrl: r.website_url,
    bookingUrl: r.booking_url,
    message: r.message,
    status: (r.status === 'approved' || r.status === 'rejected' ? r.status : 'pending'),
    reviewNote: r.review_note,
    createdAt: r.created_at,
  };
}

/** The caller's latest application, or null. */
export async function fetchMyHostelApplication(): Promise<HostelApplication | null> {
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return null;
  const { data, error } = await supabase
    .from('hostel_applications')
    .select('id, hostel_name, city, website_url, booking_url, message, status, review_note, created_at')
    .eq('user_id', u.user.id)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data ? mapRow(data as Row) : null;
}

export async function applyAsHostel(input: HostelApplicationInput): Promise<HostelApplication> {
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) throw new Error('Sign in to apply.');
  const website = normalizeUrl(input.websiteUrl);
  if (!website) throw new Error("Add the hostel's website.");
  const booking = input.bookingUrl?.trim() ? normalizeUrl(input.bookingUrl) : null;
  const { data, error } = await supabase
    .from('hostel_applications')
    .insert({
      user_id: u.user.id,
      hostel_name: input.hostelName.trim(),
      city: input.city.trim(),
      website_url: website,
      booking_url: booking,
      message: input.message?.trim() || null,
    })
    .select('id, hostel_name, city, website_url, booking_url, message, status, review_note, created_at')
    .single();
  if (error) {
    if (error.code === '23505') throw new Error('You already have an application waiting for review.');
    throw error;
  }
  return mapRow(data as Row);
}
