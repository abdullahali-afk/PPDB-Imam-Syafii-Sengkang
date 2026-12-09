-- =====================================================================
--  Menu Artikel (Imam As-Syafi’i Sengkang)
--  Menambahkan tabel artikel (tulisan, renungan, karya guru & santri, dengan foto),
--  hak akses "Artikel" untuk peran yang sudah boleh menulis berita, dan menu
--  "Artikel" di website (tepat setelah menu "Berita").
--  Jalankan SEKALI: Supabase → SQL Editor → New query → tempel semua isi file ini → Run.
--  Aman dijalankan ulang (tidak menghapus artikel yang sudah ada).
-- =====================================================================

-- ---------- 1. Tabel artikel ----------
create table if not exists public.artikel (
  id           uuid primary key default gen_random_uuid(),
  judul        text not null,
  slug         text,
  tanggal      date not null default current_date,
  kategori     text default 'Pendidikan',
  penulis_nama text default '',
  gambar       text default '',
  ringkasan    text default '',
  isi          text default '',
  terbit       boolean not null default true,
  penulis      uuid default auth.uid(),
  dibuat       timestamptz not null default now(),
  diubah       timestamptz not null default now()
);

alter table public.artikel enable row level security;

-- Pengunjung website hanya melihat artikel yang diterbitkan; draf hanya terlihat oleh yang berhak mengelola.
drop policy if exists "artikel publik" on public.artikel;
create policy "artikel publik" on public.artikel for select using (terbit or public.boleh('artikel'));
drop policy if exists "artikel dikelola" on public.artikel;
create policy "artikel dikelola" on public.artikel for all to authenticated
  using (public.boleh('artikel')) with check (public.boleh('artikel'));

grant select on public.artikel to anon, authenticated;
grant insert, update, delete on public.artikel to authenticated;

-- ---------- 2. Hak akses ----------
-- Semua peran yang sudah boleh menulis Berita (mis. Guru, Pegawai, Tim Media) juga boleh menulis Artikel.
-- Admin utama selalu boleh. Ubah sesuai kebutuhan di Panel Admin → Peran & Hak Akses.
update public.peran
set akses = array_append(akses, 'artikel')
where 'berita' = any(akses) and not ('artikel' = any(akses));

-- ---------- 3. Menu website ----------
-- "Artikel" disisipkan tepat setelah "Berita" (atau sebelum tombol PPDB bila menu Berita tidak ada).
-- Hanya sekali: jika menu sudah punya tautan /artikel.html, tidak ada yang diubah.
update public.konten k
set data = jsonb_set(k.data, '{daftar}', (
      select jsonb_agg(s.e order by s.urut)
      from (
        select t.e, t.i::numeric as urut
        from jsonb_array_elements(k.data->'daftar') with ordinality as t(e, i)
        union all
        select $m${"judul": "Artikel", "link": "/artikel.html", "tombol": false, "sub": []}$m$::jsonb,
          coalesce(
            (select max(t.i) + 0.5 from jsonb_array_elements(k.data->'daftar') with ordinality as t(e, i)
              where t.e->>'link' = '/berita.html'),
            (select min(t.i) - 0.5 from jsonb_array_elements(k.data->'daftar') with ordinality as t(e, i)
              where t.e->'tombol' = 'true'::jsonb),
            jsonb_array_length(k.data->'daftar') + 1)
      ) s)),
    diubah = now()
where k.kunci = 'menu'
  and jsonb_typeof(k.data->'daftar') = 'array'
  and position('/artikel.html' in k.data::text) = 0;
