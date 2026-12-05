import { supabase } from "../../lib/supabaseClient";
import { toUserRole, type Tables, type UserRole } from "../../lib/dbRows";

export type Profile = {
  id: string;
  username: string;
  first_name: string | null;
  last_name: string | null;
  role: UserRole;
  hostel_name: string | null;
  country_code: string | null;
  avatar_url: string | null;
  dob: string | null; // ISO date string
  age: number | null; // Computed from dob
  // Phase 5.1: public profile fields. Both nullable for back-compat with
  // existing rows. `handle` is the unique URL slug for /u/:handle; `bio` is
  // a 280-char blurb shown on the public profile page.
  handle: string | null;
  bio: string | null;
};

/**
 * Calculates age from a date of birth string (ISO format)
 */
export function calculateAge(dob: string | null): number | null {
  if (!dob) return null;
  
  const birthDate = new Date(dob);
  const today = new Date();
  
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDiff = today.getMonth() - birthDate.getMonth();
  
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }
  
  return age >= 0 ? age : null;
}

/** Own-profile row from get_my_profile(), narrowed to what the app uses. */
function toProfile(row: Tables<"profiles">): Profile {
  return {
    id: row.id,
    username: row.username,
    first_name: row.first_name,
    last_name: row.last_name,
    role: toUserRole(row.role),
    hostel_name: row.hostel_name,
    country_code: row.country_code,
    avatar_url: row.avatar_url,
    dob: row.dob,
    age: row.age,
    handle: row.handle,
    bio: row.bio,
  };
}

export async function getMyProfile(): Promise<Profile> {
  const { data: userData, error: userErr } = await supabase.auth.getUser();
  if (userErr) throw userErr;

  const user = userData.user;
  if (!user) throw new Error("Not authenticated");

  // ✅ Use maybeSingle to avoid the “Cannot coerce…” error
  // Private columns (dob, names, is_admin) are not readable on the profiles
  // table; get_my_profile() returns the caller's own full row.
  const { data, error } = await supabase.rpc("get_my_profile").maybeSingle();

  if (error) throw error;

  // ✅ Self-heal: create profile row if missing
  if (!data) {
    const fallbackUsername =
      (user.user_metadata?.username as string | undefined) ??
      user.email?.split("@")[0] ??
      `user_${user.id.slice(0, 8)}`;

    const { error: insErr } = await supabase.from("profiles").insert({
      id: user.id,
      username: fallbackUsername,
      first_name: (user.user_metadata?.first_name as string | undefined) ?? null,
      last_name: (user.user_metadata?.last_name as string | undefined) ?? null,
      role: "traveler",
    });

    if (insErr) throw insErr;

    // re-fetch
    const { data: data2, error: err2 } = await supabase.rpc("get_my_profile").single();

    if (err2) throw err2;
    return toProfile(data2);
  }

  return toProfile(data);
}

export async function updateMyProfile(patch: Partial<Profile>): Promise<void> {
  const { data: userData, error: userErr } = await supabase.auth.getUser();
  if (userErr) throw userErr;
  const user = userData.user;
  if (!user) throw new Error("Not authenticated");

  const { error } = await supabase.from("profiles").update(patch).eq("id", user.id);
  if (error) throw error;
}

export async function uploadMyAvatar(file: File): Promise<string> {
  const { data: userData, error: userErr } = await supabase.auth.getUser();
  if (userErr) throw userErr;
  const user = userData.user;
  if (!user) throw new Error("Not authenticated");

  const ext = file.name.split(".").pop()?.toLowerCase() || "png";
  const path = `${user.id}.${ext}`;

  const { error: uploadErr } = await supabase.storage
    .from("avatars")
    .upload(path, file, { upsert: true, contentType: file.type });

  if (uploadErr) throw uploadErr;

  // Public URL (bucket is public for demo)
  const { data } = supabase.storage.from("avatars").getPublicUrl(path);
  const publicUrl = data.publicUrl;

  // Save in profile
  await updateMyProfile({ avatar_url: publicUrl });

  return publicUrl;
}

export async function sendPasswordReset(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin,
  });
  if (error) throw error;
}

/** A row of `itineraries` as the owner reads it (generated DB type). */
export type SavedItinerary = Tables<"itineraries">;

export async function getMyItineraries(): Promise<SavedItinerary[]> {
  const { data: userData, error: userErr } = await supabase.auth.getUser();
  if (userErr) throw userErr;

  const user = userData.user;
  if (!user) throw new Error("Not authenticated");

  const { data, error } = await supabase
    .from("itineraries")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (error) throw error;

  return data ?? [];
}

export async function deleteItinerary(itineraryId: string): Promise<void> {
  const { data: userData, error: userErr } = await supabase.auth.getUser();
  if (userErr) throw userErr;

  const user = userData.user;
  if (!user) throw new Error("Not authenticated");

  // Verify ownership before deleting
  const { data: itinerary, error: fetchError } = await supabase
    .from("itineraries")
    .select("user_id")
    .eq("id", itineraryId)
    .single();

  if (fetchError) throw fetchError;

  if (itinerary?.user_id !== user.id) {
    throw new Error("Unauthorized - you don't own this itinerary");
  }

  const { error: deleteError } = await supabase
    .from("itineraries")
    .delete()
    .eq("id", itineraryId);

  if (deleteError) throw deleteError;
}
/**
 * True when the signed-in account still has to confirm it is 18+ and accept
 * the terms (Google sign-ins, which skip the signup form). A database that
 * doesn't have the columns yet (migration not run) never blocks anyone.
 */
export async function needsAdultConfirmation(): Promise<boolean> {
  const { data, error } = await supabase.rpc("get_my_profile").maybeSingle();
  if (error || !data) return false;
  const row = data as Partial<Tables<"profiles">>;
  if (!("adult_confirmed_at" in row)) return false;
  return row.adult_confirmed_at == null || row.terms_accepted_at == null;
}

/** Record the 18+ confirmation and terms acceptance (the DB stamps the time). */
export async function confirmAdultAndTerms(): Promise<void> {
  const { data: userData, error: userErr } = await supabase.auth.getUser();
  if (userErr) throw userErr;
  const user = userData.user;
  if (!user) throw new Error("Not authenticated");
  const now = new Date().toISOString();
  const { error } = await supabase
    .from("profiles")
    .update({ adult_confirmed_at: now, terms_accepted_at: now })
    .eq("id", user.id);
  if (error) throw error;
}
