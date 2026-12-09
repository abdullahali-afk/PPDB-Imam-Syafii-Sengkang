-- =====================================================================
--  IZIN AKSES API (wajib untuk project Supabase baru, aman diulang)
--  Project Supabase lama otomatis memberi izin tabel ke peran API (anon,
--  authenticated). Project baru tidak lagi, sehingga muncul galat
--  "permission denied for table ...". Keamanan tetap dijaga oleh RLS.
-- =====================================================================
grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to anon, authenticated, service_role;
grant usage, select on all sequences in schema public to anon, authenticated, service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to anon, authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to anon, authenticated, service_role;
