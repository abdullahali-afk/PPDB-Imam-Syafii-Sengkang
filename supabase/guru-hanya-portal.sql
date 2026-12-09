-- =====================================================================
--  Batasi akun guru: hanya Portal Guru (/guru/), tidak bisa membuka Panel Admin.
--  Jalankan sekali: Supabase → SQL Editor → New query → tempel semua → Run.
--  Aman dijalankan ulang. Butuh aplikasi-guru.sql yang sudah dijalankan.
-- =====================================================================

-- 1. Peran Guru hanya punya akses Portal Guru (Berita/Galeri/Video dicabut).
--    Admin tetap bisa membuka akses lain di Panel Admin → Peran & Hak Akses bila perlu.
update public.peran set akses = array['aplikasi_guru'] where kode = 'guru';

-- 2. Kelas hanya bisa ditambah/diubah admin.
drop policy if exists tambah on public.ag_kelas;
create policy tambah on public.ag_kelas for insert to authenticated with check (public.adalah_admin());
drop policy if exists ubah on public.ag_kelas;
create policy ubah on public.ag_kelas for update to authenticated using (public.adalah_admin()) with check (public.adalah_admin());

-- ---------- 5. Daftar santri: hanya admin atau wali kelasnya ----------
create or replace function public.ag_wali(p_kelas uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.ag_kelas k where k.id = p_kelas and k.wali = auth.uid() and not k.dihapus)
$$;
drop policy if exists tambah on public.ag_siswa;
create policy tambah on public.ag_siswa for insert to authenticated
  with check (public.adalah_admin() or (public.boleh('aplikasi_guru') and public.ag_wali(kelas_id)));
drop policy if exists ubah on public.ag_siswa;
create policy ubah on public.ag_siswa for update to authenticated
  using (public.adalah_admin() or public.ag_wali(kelas_id))
  with check (public.adalah_admin() or (public.boleh('aplikasi_guru') and public.ag_wali(kelas_id)));
