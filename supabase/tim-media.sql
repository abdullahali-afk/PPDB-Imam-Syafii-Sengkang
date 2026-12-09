-- =====================================================================
--  Akun Tim Media (Imam As-Syafi’i Sengkang)
--  Tim Media bisa mengedit isi website dan mengunggah foto/video/file,
--  tetapi tidak bisa membuka data PPDB (pendaftar, nilai, berkas, tagihan).
--  Jalankan SETELAH ppdb-online.sql: Supabase → SQL Editor → New query →
--  tempel semua isi file ini → Run. Aman dijalankan ulang.
-- =====================================================================

-- ---------- 1. Peran "Tim Media" ----------
-- Hak aksesnya bisa diubah admin di Panel Admin → Peran & Hak Akses.
-- Tidak diberi akses "pendaftar" dan "nilai_ppdb" (data PPDB), "ppdb" (pengaturan Info PPDB),
-- "sekolah" (identitas & kontak resmi), dan "menu".
insert into public.peran (kode, nama, akses, urutan) values
  ('tim_media', 'Tim Media',
   array['berita', 'beranda', 'program_pendidikan', 'program', 'fasilitas', 'galeri', 'video', 'testimoni', 'guru', 'struktur', 'download'], 15)
on conflict (kode) do nothing;

-- ---------- 2. Akun per program ----------
-- Program akun diatur di Panel Admin → Pengguna → kolom "Program" (profil.program_ppdb).
-- Akun yang diberi satu program (mis. Tim Media Program Tahfizh) hanya bisa mengubah, menambah, atau
-- menghapus item programnya sendiri. Item program lain dan item "Kedua program" (dipakai kedua program)
-- hanya bisa diubah admin/akun "Semua program". Bagian tanpa isian Program (berita, beranda, guru, struktur)
-- tetap bisa diubah. Admin dan akun "Semua program" tidak dibatasi.

-- Item yang dijaga dari akun program p_program: objek berisian "program" milik program lain atau
-- "Kedua program"/kosong, dan (di Program & Kampus) item yang namanya program lain.
create or replace function public.item_terjaga(p_kunci text, p_data jsonb, p_program text) returns jsonb
language sql immutable set search_path = public as $$
  select coalesce(jsonb_agg(x order by x::text), '[]'::jsonb)
  from jsonb_path_query(coalesce(p_data, '{}'::jsonb), 'strict $.**') as t(x)
  where jsonb_typeof(x) = 'object'
    and case when jsonb_typeof(x->'program') = 'string' then public.kode_program(x->>'program') <> p_program
             when p_kunci = 'program_pendidikan' and jsonb_typeof(x->'nama') = 'string'
               then public.kode_program(x->>'nama') not in ('', p_program)
             else false end
$$;

create or replace function public.jaga_konten_program() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  p text := public.program_saya();
  lama jsonb;
begin
  if auth.uid() is null or p = '' then return new; end if;
  if tg_op = 'UPDATE' then
    lama := old.data;
  else
    select k.data into lama from public.konten k where k.kunci = new.kunci;
  end if;
  if public.item_terjaga(new.kunci, lama, p) is distinct from public.item_terjaga(new.kunci, new.data, p) then
    raise exception 'Akun ini khusus Program %. Item program lain dan item "Kedua program" hanya bisa diubah admin utama.',
      initcap(p) using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists jaga_konten_program on public.konten;
create trigger jaga_konten_program before insert or update on public.konten
  for each row execute function public.jaga_konten_program();
drop function if exists public.item_milik_program(text, jsonb, text);
