import type { Tables } from './database.types';

export type { Tables, TablesInsert, TablesUpdate } from './database.types';

/** profiles.role is free text in the DB (CHECK constraint), narrowed here. */
export type UserRole = 'traveler' | 'hostel';

export function toUserRole(role: string | null | undefined): UserRole {
  return role === 'hostel' ? 'hostel' : 'traveler';
}

/** The public profile columns most joins pull in for an author/actor chip. */
export type ProfileChip = Pick<
  Tables<'profiles'>,
  'username' | 'handle' | 'avatar_url' | 'role' | 'hostel_name'
>;
