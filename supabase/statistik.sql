-- =====================================================================
--  Jumlah dibaca & dibagikan untuk Artikel dan Berita (Imam As-Syafi’i Sengkang)
--  Angka tampil di bawah setiap artikel/berita (👁 dibaca, ↗ dibagikan) dan di
--  Panel Admin → Artikel / Berita. Jalankan SETELAH artikel.sql:
--  Supabase → SQL Editor → New query → tempel semua isi file ini → Run.
--  Aman dijalankan ulang (angka yang sudah ada tidak dihapus).
-- =====================================================================

-- ---------- 1. Tabel penghitung ----------
-- Tidak menyimpan data pribadi pembaca, hanya jumlah per tulisan.
create table if not exists public.statistik_tulisan (
  jenis     text   not null check (jenis in ('artikel', 'berita')),
  id        uuid   not null,
  dibaca    bigint not null default 0,
  dibagikan bigint not null default 0,
  diubah    timestamptz not null default now(),
  primary key (jenis, id)
);

alter table public.statistik_tulisan enable row level security;

-- Semua orang boleh melihat angkanya; menambah angka hanya lewat fungsi catat_tulisan() di bawah.
drop policy if exists "statistik dibaca publik" on public.statistik_tulisan;
create policy "statistik dibaca publik" on public.statistik_tulisan for select using (true);
-- Admin boleh mengoreksi atau mengosongkan angka (mis. dari Table Editor).
drop policy if exists "statistik diatur admin" on public.statistik_tulisan;
create policy "statistik diatur admin" on public.statistik_tulisan for all to authenticated
  using (public.adalah_admin()) with check (public.adalah_admin());

grant select on public.statistik_tulisan to anon, authenticated;
grant insert, update, delete on public.statistik_tulisan to authenticated;

-- ---------- 2. Fungsi pencatat ----------
-- p_aksi: 'baca' atau 'bagikan'. Hanya tulisan yang benar-benar terbit yang bisa dihitung.
-- Mengembalikan angka terbaru: {"dibaca": n, "dibagikan": n}.
create or replace function public.catat_tulisan(p_jenis text, p_id uuid, p_aksi text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  hasil jsonb;
begin
  if p_jenis not in ('artikel', 'berita') or p_aksi not in ('baca', 'bagikan') or p_id is null then
    return null;
  end if;
  if p_jenis = 'artikel' and not exists (select 1 from public.artikel a where a.id = p_id and a.terbit) then return null; end if;
  if p_jenis = 'berita' and not exists (select 1 from public.berita b where b.id = p_id and b.terbit) then return null; end if;

  insert into public.statistik_tulisan as s (jenis, id, dibaca, dibagikan)
  values (p_jenis, p_id, case when p_aksi = 'baca' then 1 else 0 end, case when p_aksi = 'bagikan' then 1 else 0 end)
  on conflict (jenis, id) do update
    set dibaca    = s.dibaca    + case when p_aksi = 'baca'    then 1 else 0 end,
        dibagikan = s.dibagikan + case when p_aksi = 'bagikan' then 1 else 0 end,
        diubah    = now()
  returning jsonb_build_object('dibaca', s.dibaca, 'dibagikan', s.dibagikan) into hasil;
  return hasil;
end $$;

revoke all on function public.catat_tulisan(text, uuid, text) from public;
grant execute on function public.catat_tulisan(text, uuid, text) to anon, authenticated;
