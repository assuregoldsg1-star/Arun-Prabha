-- Run once in Supabase > SQL Editor  (customer screening: PDF lists + check log)

create table if not exists public.screening_lists (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  source_filename text,
  storage_path text,
  pages int default 0,
  blank_pages int default 0,
  text_pages jsonb not null default '[]'::jsonb,
  uploaded_at timestamptz default now()
);
create table if not exists public.screening_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz default now(),
  query_name text,
  query_id_masked text,
  result text not null,            -- clear | possible | match
  hits jsonb default '[]'::jsonb,
  lists jsonb default '[]'::jsonb, -- which lists (and upload dates) were checked
  screened_by text
);

alter table public.screening_lists enable row level security;
alter table public.screening_log   enable row level security;

drop policy if exists "owner full access" on public.screening_lists;
create policy "owner full access" on public.screening_lists for all to authenticated
  using ((auth.jwt() ->> 'email') = 'assuregoldsg1@gmail.com')
  with check ((auth.jwt() ->> 'email') = 'assuregoldsg1@gmail.com');

drop policy if exists "owner full access" on public.screening_log;
create policy "owner full access" on public.screening_log for all to authenticated
  using ((auth.jwt() ->> 'email') = 'assuregoldsg1@gmail.com')
  with check ((auth.jwt() ->> 'email') = 'assuregoldsg1@gmail.com');

-- private storage for the original PDF files
insert into storage.buckets (id, name, public)
values ('screening-lists', 'screening-lists', false)
on conflict (id) do nothing;

drop policy if exists "owner screening files" on storage.objects;
create policy "owner screening files" on storage.objects for all to authenticated
  using (bucket_id = 'screening-lists' and (auth.jwt() ->> 'email') = 'assuregoldsg1@gmail.com')
  with check (bucket_id = 'screening-lists' and (auth.jwt() ->> 'email') = 'assuregoldsg1@gmail.com');
