-- Run once in Supabase > SQL Editor, AFTER the monthly-report function is deployed
-- and CRON_SECRET + RESEND_API_KEY are saved as function secrets.
-- 1) Replace PASTE_YOUR_CRON_SECRET below with the same CRON_SECRET value.
create extension if not exists pg_net;
create extension if not exists pg_cron;

select cron.unschedule(jobid) from cron.job where jobname = 'assure-gold-monthly-report';

-- Runs at 8:00am Singapore time (00:00 UTC) on the 1st of every month,
-- and reports on the month that just ended.
select cron.schedule(
  'assure-gold-monthly-report',
  '0 0 1 * *',
  $$ select net.http_post(
       url := 'https://hphrrbvznveziaawwnom.supabase.co/functions/v1/monthly-report',
       headers := jsonb_build_object(
         'Content-Type','application/json',
         'Authorization','Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhwaHJyYnZ6bnZlemlhYXd3bm9tIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEzOTc5MDMsImV4cCI6MjA5Njk3MzkwM30.CcgOf6VDirOsNwBNIsthaJl6d265pPb5RVi-vw59fAw',
         'x-cron-secret','PASTE_YOUR_CRON_SECRET'),
       body := '{}'::jsonb) $$
);
