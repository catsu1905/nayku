-- Keep automatic problem logs small enough for ~2k users on the free plan (500 MB database), 4/12/2026.
-- Measured: ~1,000 devices upload 80-100 MB of raw log a day (~20 MB on disk after compression).
-- 1) Automatic logs (sent only on days with a crash or freeze) keep their last 256 K characters instead of 1 M.
--    The tail holds the newest lines. Logs that Tyson requests by hand (upload_device_log) keep the 1 M limit.
-- 2) Automatic logs are deleted after 3 days instead of 7 (refresh_player_wanted reads the last 3 days).
create or replace function public.upload_problem_log(p_device text, p_day date, p_content text)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if p_day < current_date - 7 then
    return false;
  end if;
  if not exists (
    select 1 from device_health
    where device_id = p_device and day = p_day and (coalesce(crashes, 0) > 0 or coalesce(freezes, 0) > 0)
  ) then
    return false;
  end if;
  if length(p_content) > 262144 then
    p_content := right(p_content, 262144);
  end if;
  insert into device_logs (device_id, day, content, bytes, auto) values (p_device, p_day, p_content, octet_length(p_content), true)
  on conflict (device_id, day) do update set content = excluded.content, bytes = excluded.bytes, uploaded_at = now();
  return true;
end;
$function$;

select cron.alter_job(
  (select jobid from cron.job where jobname = 'device-logs-auto-cleanup'),
  command := $$delete from public.device_logs where auto and uploaded_at < now() - interval '3 days'$$
);
