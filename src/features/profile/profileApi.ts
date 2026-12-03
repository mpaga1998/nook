import { supabase } from "../../lib/supabaseClient";

export type Profile = {
  id: string;
  username: string;
  first_name: string | null;
  last_name: string | null;
  role: "traveler" | "hostel";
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
    return data2 as Profile;
  }

  return data as Profile;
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

export type SavedItinerary = {
  id: string;
  title: string;
  markdown_content: string;
  arrival_location: string;
  departure_location: string;
  start_date: string;
  end_date: string;
  travel_pace: string | null;
  budget: string | null;
  interests: string[];
  trip_type: string | null;
  // 5.1: opt-in flag for public profile visibility. False by default; only
  // is_public = true itineraries surface on /u/:handle for non-owners.
  is_public: boolean;
  created_at: string;
  updated_at: string;
};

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

  return (data as SavedItinerary[]) || [];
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