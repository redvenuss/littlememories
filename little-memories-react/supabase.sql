-- Run in Supabase: SQL Editor. Safe to run again.
create table if not exists records (
  coll text not null,
  id text not null,
  data jsonb not null,
  primary key (coll, id)
);
alter table records enable row level security;
insert into storage.buckets (id, name, public) values ('photos', 'photos', true) on conflict (id) do nothing;

drop policy if exists "diary rows" on records;
drop policy if exists "diary photos" on storage.objects;

-- Choose ONE of the two blocks below.

-- A) LOGIN REQUIRED (recommended). Set VITE_REQUIRE_LOGIN=true.
--    Create the two accounts under Authentication > Users, then turn OFF new sign-ups.
create policy "diary rows" on records for all to authenticated using (true) with check (true);
create policy "diary photos" on storage.objects for all to authenticated
  using (bucket_id = 'photos') with check (bucket_id = 'photos');

-- B) NO LOGIN, as in the spec. Anyone who finds the site can read, change and delete everything.
-- create policy "diary rows" on records for all to anon using (true) with check (true);
-- create policy "diary photos" on storage.objects for all to anon
--   using (bucket_id = 'photos') with check (bucket_id = 'photos');

insert into records (coll, id, data) values ('letters', 'seed-eleven-letters',
  '{"id":"seed-eleven-letters","title":"Eleven Letters, One Riad","letterDate":"2026-07-27","collection":"Keepsakes","coverId":"","content":"","isPinned":true,"locked":false,"starter":true,"created_at":"2026-07-27T00:00:00.000Z"}')
  on conflict (coll, id) do nothing;
