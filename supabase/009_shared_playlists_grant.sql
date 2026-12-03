-- 009: let signed-in users write to shared_playlists.
-- The RLS policies from 006 already allow insert/update when user_id = auth.uid(),
-- but the table grant was missing, so every upsert failed with "permission denied for table shared_playlists".
grant insert, update on public.shared_playlists to authenticated;
