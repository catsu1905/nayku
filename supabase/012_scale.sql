-- Scale pass for ~2k users (Supabase performance advisor, 4/12/2026).
-- 1) RLS policies call auth.uid() once per query instead of once per row: (select auth.uid()).
--    ALTER POLICY keeps each policy's name, command and roles; only the expression changes.
-- 2) The one foreign key without an index (post_comments.user_id) gets one.
-- All other hot filters already have indexes (follows, post_likes, posts, reposts, shared_playlists, profiles).

alter policy "follows: tự bỏ theo dõi" on public.follows using (follower = (select auth.uid()));
alter policy "follows: tự theo dõi" on public.follows with check (follower = (select auth.uid()));
alter policy "backup: chỉ chính chủ sửa" on public.library_backups using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
alter policy "backup: chỉ chính chủ tạo" on public.library_backups with check (user_id = (select auth.uid()));
alter policy "backup: chỉ chính chủ xem" on public.library_backups using (user_id = (select auth.uid()));
alter policy "comments: tự viết" on public.post_comments with check (user_id = (select auth.uid()));
alter policy "comments: xoá" on public.post_comments using ((user_id = (select auth.uid())) OR (EXISTS (SELECT 1 FROM posts p WHERE ((p.id = post_comments.post_id) AND (p.user_id = (select auth.uid()))))));
alter policy "likes: tự bỏ thích" on public.post_likes using (user_id = (select auth.uid()));
alter policy "likes: tự thích" on public.post_likes with check (user_id = (select auth.uid()));
alter policy "posts: chỉ xoá bài của mình" on public.posts using ((select auth.uid()) = user_id);
alter policy "posts: chỉ đăng bài của mình" on public.posts with check ((select auth.uid()) = user_id);
alter policy "profiles: chỉ sửa hồ sơ của mình" on public.profiles using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
alter policy "reposts: tự bỏ đăng lại" on public.reposts using (user_id = (select auth.uid()));
alter policy "reposts: tự đăng lại" on public.reposts with check ((user_id = (select auth.uid())) AND (NOT (EXISTS (SELECT 1 FROM posts p WHERE ((p.id = reposts.post_id) AND (p.user_id = (select auth.uid())))))));
alter policy "shared: tự sửa" on public.shared_playlists using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
alter policy "shared: tự xoá" on public.shared_playlists using (user_id = (select auth.uid()));
alter policy "shared: tự đăng" on public.shared_playlists with check (user_id = (select auth.uid()));

create index if not exists post_comments_user on public.post_comments (user_id);
