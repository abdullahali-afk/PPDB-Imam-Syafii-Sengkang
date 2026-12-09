-- =====================================================================
--  AKUN AWAL — Admin, Ketua Panitia PPDB, dan Tim Penilai PPDB
--  Jalankan SETELAH setup.sql: Supabase → SQL Editor → New query → tempel
--  seluruh isi file ini → RUN. Aman dijalankan ulang (akun yang sudah ada
--  tidak digandakan; perannya disetel ulang, password TIDAK diubah).
--
--  PENTING: ganti setiap 'GANTI-PASSWORD-...' di bawah dengan password Anda
--  sendiri SEBELUM menjalankan (minimal 8 karakter). Jangan simpan password
--  asli di repo yang publik.
--
--  Peran:
--   admin       = Admin (semua menu, termasuk Pengguna & Peran)
--   ketua_ppdb  = Ketua Panitia PPDB (Pendaftar PPDB + Input Nilai)
--   penguji     = Tim Penilai PPDB (hanya Input Nilai: nomor, nama, pilihan
--                 sekolah peserta; tidak melihat biodata/berkas/kelulusan)
--  Akun lain dibuat dari Panel Admin → Pengguna.
-- =====================================================================
do $$
declare
  a   record;
  uid uuid;
begin
  for a in select * from (values
    ('admin@imamsyafii-sengkang.sch.id',    'GANTI-PASSWORD-ADMIN',   'Admin PPDB',          'admin'),
    ('panitia@imamsyafii-sengkang.sch.id',  'GANTI-PASSWORD-PANITIA', 'Ketua Panitia PPDB',  'ketua_ppdb'),
    ('penilai1@imamsyafii-sengkang.sch.id', 'GANTI-PASSWORD-PENILAI', 'Tim Penilai 1',       'penguji'),
    ('penilai2@imamsyafii-sengkang.sch.id', 'GANTI-PASSWORD-PENILAI', 'Tim Penilai 2',       'penguji'),
    ('penilai3@imamsyafii-sengkang.sch.id', 'GANTI-PASSWORD-PENILAI', 'Tim Penilai 3',       'penguji')
  ) as v(email, pw, nama, peran)
  loop
    if a.pw like 'GANTI-PASSWORD-%' or length(a.pw) < 8 then
      raise exception 'Ganti dulu password untuk % (minimal 8 karakter), lalu jalankan lagi.', a.email;
    end if;
    select id into uid from auth.users where lower(email) = lower(a.email);
    if uid is null then
      uid := gen_random_uuid();
      insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
        confirmation_token, email_change, email_change_token_new, recovery_token)
      values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', lower(a.email),
        extensions.crypt(a.pw, extensions.gen_salt('bf')), now(),
        '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('nama', a.nama), now(), now(),
        '', '', '', '');
      insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (gen_random_uuid(), uid, uid::text,
        jsonb_build_object('sub', uid::text, 'email', lower(a.email), 'email_verified', true),
        'email', now(), now(), now());
    end if;
    insert into public.profil (id, email, nama, peran)
    values (uid, lower(a.email), a.nama, a.peran)
    on conflict (id) do update set peran = excluded.peran, nama = excluded.nama, aktif = true;
  end loop;
end $$;

-- Cek hasil:
select p.email, p.nama, r.nama as peran from public.profil p join public.peran r on r.kode = p.peran order by r.urutan, p.email;
