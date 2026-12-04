-- Storage owner checks (follow-up to F6/F7).
-- Before: any signed-in user could overwrite any avatar ("avatars update"
-- had no owner check) and upload into any folder of either bucket.
-- Avatars are stored as "<uid>.<ext>", pin images as "<uid>/<timestamp>.<ext>"
-- (src/features/profile/profileApi.ts, src/features/pins/pinApi.ts).

alter policy "avatars update" on storage.objects
  using (bucket_id = 'avatars' and split_part(name, '.', 1) = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and split_part(name, '.', 1) = (select auth.uid())::text);

alter policy "avatars upload" on storage.objects
  with check (bucket_id = 'avatars' and split_part(name, '.', 1) = (select auth.uid())::text);

alter policy "Allow authenticated uploads" on storage.objects
  with check (bucket_id = 'pin-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
