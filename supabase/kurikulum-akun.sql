-- =====================================================================
--  Bidang Kurikulum membuat & mengelola akun guru programnya sendiri
--  Jalankan SETELAH kurikulum.sql. Aman dijalankan ulang.
--  Supabase → SQL Editor → New query → tempel seluruh isi file → Run.
--
--  Aturan:
--  - Akun yang dibuat Bidang Kurikulum SELALU berperan "Guru" (hanya Portal
--    Guru) dan tercatat di program pembuatnya (kolom profil.program_ppdb).
--  - Bidang Kurikulum hanya bisa mengganti password, nama, dan status aktif
--    akun berperan Guru di programnya. Tidak bisa membuat admin, mengubah
--    peran, atau menyentuh akun program lain / akun non-guru.
--  - Bidang Kurikulum "Semua program" (program kosong) dan admin: semua guru.
--  - Daftar guru (ag_daftar_guru) hanya berisi akun berperan Guru; admin dan
--    Bidang Kurikulum tidak ikut terdaftar sebagai guru.
-- =====================================================================

-- Akun guru yang boleh dikelola pemanggil
create or replace function public.ag_kurikulum_boleh_akun(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.boleh('kurikulum') and p_id is not null and p_id <> auth.uid() and exists (
    select 1 from public.profil p
    where p.id = p_id and p.peran = 'guru'
      and (public.program_saya() = '' or p.program_ppdb = public.program_saya()))
$$;

-- Langkah 2 pembuatan akun: setelah auth.signUp di peramban, jadikan akun
-- baru itu Guru di program pemanggil, pasang password, dan aktifkan emailnya.
-- Hanya untuk akun yang BARU dibuat (≤ 15 menit) dan masih "menunggu".
-- p_program hanya dipakai bila pemanggil admin / Kurikulum semua program.
drop function if exists public.ag_kurikulum_siapkan_guru(uuid, text, text);
create or replace function public.ag_kurikulum_siapkan_guru(p_id uuid, p_nama text, p_password text, p_program text default null) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_peran text; v_dibuat timestamptz;
  v_prog text := case when public.program_saya() = '' then coalesce(nullif(p_program, ''), '') else public.program_saya() end;
begin
  if v_prog not in ('', 'tahfizh', 'takhassus') then raise exception 'Program tidak dikenal'; end if;
  if not public.boleh('kurikulum') then raise exception 'Hanya Bidang Kurikulum yang boleh membuat akun guru' using errcode = '42501'; end if;
  if length(coalesce(p_password, '')) < 6 then raise exception 'Password minimal 6 karakter'; end if;
  if length(trim(coalesce(p_nama, ''))) = 0 then raise exception 'Nama guru wajib diisi'; end if;
  select p.peran, u.created_at into v_peran, v_dibuat
    from public.profil p join auth.users u on u.id = p.id where p.id = p_id;
  if not found then raise exception 'Akun tidak ditemukan'; end if;
  if v_peran <> 'menunggu' or v_dibuat < now() - interval '15 minutes' then
    raise exception 'Akun ini sudah ada sebelumnya; hubungi admin untuk mengaturnya' using errcode = '42501';
  end if;
  update auth.users
     set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')),
         email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now()
   where id = p_id;
  update public.profil
     set nama = left(trim(p_nama), 120), peran = 'guru', aktif = true, program_ppdb = v_prog
   where id = p_id;
end $$;

-- Daftar akun guru yang dikelola pemanggil
create or replace function public.ag_kurikulum_daftar_akun()
returns table (id uuid, nama text, email text, aktif boolean, program text, dibuat timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.nama, p.email, p.aktif, p.program_ppdb, p.dibuat
    from public.profil p
   where public.boleh('kurikulum') and p.peran = 'guru'
     and (public.program_saya() = '' or p.program_ppdb = public.program_saya())
   order by p.nama
$$;

-- Ubah akun guru: password baru, nama, dan/atau status aktif (null = tidak diubah)
create or replace function public.ag_kurikulum_atur_akun(p_id uuid, p_password text default null, p_nama text default null, p_aktif boolean default null) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.ag_kurikulum_boleh_akun(p_id) then
    raise exception 'Akun ini bukan akun guru program Anda' using errcode = '42501';
  end if;
  if p_password is not null then
    if length(p_password) < 6 then raise exception 'Password minimal 6 karakter'; end if;
    update auth.users
       set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')),
           email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now()
     where id = p_id;
  end if;
  if p_nama is not null and length(trim(p_nama)) > 0 then
    update public.profil set nama = left(trim(p_nama), 120) where id = p_id;
  end if;
  if p_aktif is not null then
    update public.profil set aktif = p_aktif where id = p_id;
  end if;
end $$;

revoke execute on function public.ag_kurikulum_boleh_akun(uuid) from public, anon;
revoke execute on function public.ag_kurikulum_siapkan_guru(uuid, text, text, text) from public, anon;
revoke execute on function public.ag_kurikulum_daftar_akun() from public, anon;
revoke execute on function public.ag_kurikulum_atur_akun(uuid, text, text, boolean) from public, anon;
grant execute on function public.ag_kurikulum_boleh_akun(uuid) to authenticated;
grant execute on function public.ag_kurikulum_siapkan_guru(uuid, text, text, text) to authenticated;
grant execute on function public.ag_kurikulum_daftar_akun() to authenticated;
grant execute on function public.ag_kurikulum_atur_akun(uuid, text, text, boolean) to authenticated;

-- Hapus akun guru program sendiri (permanen). Daftar hadir, nilai, dan data
-- mengajar guru itu ikut terhapus. Guru yang masih punya pembagian mengajar di
-- program LAIN dilewati agar data program lain tidak ikut hilang.
create or replace function public.ag_kurikulum_hapus_akun(p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_prog text; n int := 0; lewat int := 0;
begin
  if not public.boleh('kurikulum') then raise exception 'Hanya Bidang Kurikulum yang boleh menghapus akun guru' using errcode = '42501'; end if;
  foreach v_id in array coalesce(p_ids, '{}'::uuid[]) loop
    if not public.ag_kurikulum_boleh_akun(v_id) then lewat := lewat + 1; continue; end if;
    select program_ppdb into v_prog from public.profil where id = v_id;
    if exists (select 1 from public.ag_ajar a join public.ag_kelas k on k.id = a.kelas_id
               where a.guru_id = v_id and not a.dihapus and not k.dihapus and coalesce(k.program, '') <> coalesce(v_prog, '')) then
      lewat := lewat + 1; continue;
    end if;
    delete from auth.users where id = v_id;
    n := n + 1;
  end loop;
  return jsonb_build_object('dihapus', n, 'dilewati', lewat);
end $$;
revoke execute on function public.ag_kurikulum_hapus_akun(uuid[]) from public, anon;
grant execute on function public.ag_kurikulum_hapus_akun(uuid[]) to authenticated;

-- ---------- Daftar guru: hanya akun berperan Guru ----------
-- Admin dan Bidang Kurikulum bukan guru, jadi tidak tampil di daftar guru,
-- hari mengajar, pembagian mengajar, maupun pilihan wali kelas.
create or replace function public.ag_daftar_guru() returns table (id uuid, nama text)
language sql stable security definer set search_path = public as $$
  select p.id, coalesce(nullif(p.nama, ''), split_part(p.email, '@', 1))
    from public.profil p
   where public.ag_pembaca() and p.aktif and p.peran = 'guru'
   order by 2
$$;
revoke execute on function public.ag_daftar_guru() from public, anon;
grant execute on function public.ag_daftar_guru() to authenticated;
