-- =====================================================================
--  Aplikasi Guru (alamat: /guru/)
--  Jadwal mengajar, daftar hadir & jurnal, input nilai berbobot, rencana
--  pembelajaran, tugas & ujian, bank soal, dokumen.
--  Cara pakai: Supabase → SQL Editor → New query → tempel semua isi file
--  ini → Run. Aman dijalankan ulang. (Butuh setup.sql yang sudah dijalankan.)
-- =====================================================================

-- ---------- 1. Hak akses: bagian "aplikasi_guru" ----------
-- Peran Guru otomatis mendapat akses. Peran lain bisa dicentang di
-- Panel Admin → Peran & Hak Akses → kolom "Aplikasi Guru".
-- Akun guru hanya memakai Portal Guru (tidak membuka bagian Panel Admin).
update public.peran set akses = array_append(akses, 'aplikasi_guru')
 where kode = 'guru' and not ('aplikasi_guru' = any(akses));

-- Waktu ubah selalu diisi server (dipakai untuk sinkron antar-HP).
create or replace function public.ag_cap_waktu() returns trigger
language plpgsql as $$
begin
  new.diubah := now();
  return new;
end $$;

-- ---------- 2. Data bersama: kelas & santri ----------
create table if not exists public.ag_kelas (
  id           uuid primary key default gen_random_uuid(),
  nama         text not null,
  jenjang      text not null default 'SMP',      -- SMP / SMA
  tahun_ajaran text,
  wali         uuid references auth.users on delete set null,
  dibuat_oleh  uuid default auth.uid(),
  dihapus      boolean not null default false,
  diubah       timestamptz not null default now()
);

create table if not exists public.ag_siswa (
  id       uuid primary key default gen_random_uuid(),
  kelas_id uuid not null references public.ag_kelas(id) on delete cascade,
  nama     text not null,
  nis      text,
  jk       text,                                   -- L / P
  dihapus  boolean not null default false,
  diubah   timestamptz not null default now()
);
create index if not exists ag_siswa_kelas on public.ag_siswa(kelas_id);

-- ---------- 3. Data milik guru ----------
-- Kelas ajar = satu mata pelajaran yang diajar seorang guru di satu kelas
-- (seperti "kelas kuliah" di portal dosen). Jadwal, komponen penilaian,
-- dan rencana pembelajaran disimpan di sini.
create table if not exists public.ag_ajar (
  id            uuid primary key default gen_random_uuid(),
  guru_id       uuid not null default auth.uid() references auth.users on delete cascade,
  kelas_id      uuid not null references public.ag_kelas(id) on delete cascade,
  mapel         text not null,
  kode          text,
  tahun_ajaran  text not null,                  -- contoh: 2026/2027
  semester      text not null default 'Ganjil', -- Ganjil / Genap
  target        int  not null default 16,       -- target jumlah pertemuan
  kkm           numeric not null default 75,    -- batas tuntas
  jadwal        jsonb not null default '[]',    -- [{hari:1..7, mulai:"07:30", selesai:"09:00", ruang:""}]
  komponen      jsonb not null default '[]',    -- [{id, nama, bobot, ket}]
  rencana       jsonb not null default '{}',    -- {link, materi:["…pertemuan 1", …]}
  dihapus       boolean not null default false,
  diubah        timestamptz not null default now()
);

-- Satu baris = satu pertemuan (daftar hadir + jurnal/berita acara mengajar).
-- hadir = {"<id santri>": "H"|"T"|"S"|"I"|"A"}
create table if not exists public.ag_pertemuan (
  id          uuid primary key default gen_random_uuid(),
  guru_id     uuid not null default auth.uid() references auth.users on delete cascade,
  ajar_id     uuid not null references public.ag_ajar(id) on delete cascade,
  kelas_id    uuid not null references public.ag_kelas(id) on delete cascade,
  ke          int  not null,
  tanggal     date not null,
  materi      text,
  kegiatan    text,
  catatan     text,
  hadir       jsonb not null default '{}',
  dihapus     boolean not null default false,
  diubah      timestamptz not null default now()
);

-- Satu baris per kelas ajar. data = {"<id santri>": {"<id komponen>": nilai}}
create table if not exists public.ag_nilai (
  id        uuid primary key default gen_random_uuid(),
  guru_id   uuid not null default auth.uid() references auth.users on delete cascade,
  ajar_id   uuid not null references public.ag_ajar(id) on delete cascade,
  kelas_id  uuid not null references public.ag_kelas(id) on delete cascade,
  data      jsonb not null default '{}',
  terbit    boolean not null default false,
  dihapus   boolean not null default false,
  diubah    timestamptz not null default now()
);

create table if not exists public.ag_tugas (
  id        uuid primary key default gen_random_uuid(),
  guru_id   uuid not null default auth.uid() references auth.users on delete cascade,
  ajar_id   uuid not null references public.ag_ajar(id) on delete cascade,
  kelas_id  uuid not null references public.ag_kelas(id) on delete cascade,
  judul     text not null,
  jenis     text not null default 'Tugas',     -- Tugas / Ulangan Harian / PTS / PAS / Praktik / Proyek
  tanggal   date not null,
  tenggat   date,
  isi       text,
  tautan    text,
  dihapus   boolean not null default false,
  diubah    timestamptz not null default now()
);

create table if not exists public.ag_soal (
  id         uuid primary key default gen_random_uuid(),
  guru_id    uuid not null default auth.uid() references auth.users on delete cascade,
  mapel      text not null,
  tingkat    text,
  bab        text,
  jenis      text not null default 'PG',       -- PG / Esai
  pertanyaan text not null,
  opsi       jsonb not null default '[]',      -- ["teks A", "teks B", …]
  kunci      text,
  pembahasan text,
  dihapus    boolean not null default false,
  diubah     timestamptz not null default now()
);

create table if not exists public.ag_dokumen (
  id        uuid primary key default gen_random_uuid(),
  guru_id   uuid not null default auth.uid() references auth.users on delete cascade,
  ajar_id   uuid references public.ag_ajar(id) on delete set null,
  judul     text not null,
  jenis     text not null default 'Lainnya',   -- Modul Ajar / RPP / Prota / Promes / ATP / SK / Lainnya
  tautan    text not null,
  dihapus   boolean not null default false,
  diubah    timestamptz not null default now()
);

-- Indeks sinkron & trigger waktu
do $$
declare t text;
begin
  foreach t in array array['ag_kelas','ag_siswa','ag_ajar','ag_pertemuan','ag_nilai','ag_tugas','ag_soal','ag_dokumen'] loop
    execute format('create index if not exists %I on public.%I(diubah)', t || '_diubah', t);
    execute format('drop trigger if exists cap_waktu on public.%I', t);
    execute format('create trigger cap_waktu before insert or update on public.%I for each row execute function public.ag_cap_waktu()', t);
    execute format('alter table public.%I enable row level security', t);
  end loop;
  foreach t in array array['ag_ajar','ag_pertemuan','ag_nilai','ag_tugas','ag_soal','ag_dokumen'] loop
    execute format('create index if not exists %I on public.%I(guru_id)', t || '_guru', t);
  end loop;
  foreach t in array array['ag_ajar','ag_pertemuan','ag_nilai','ag_tugas'] loop
    execute format('create index if not exists %I on public.%I(kelas_id)', t || '_kelas', t);
  end loop;
end $$;

-- ---------- 4. Keamanan (RLS) ----------
-- Semua pemegang akses "aplikasi_guru" boleh melihat data (untuk rekap wali kelas).
-- Kelas hanya diubah admin; santri oleh admin atau wali kelasnya.
-- Data mengajar (kelas ajar, pertemuan, nilai, tugas, soal, dokumen)
-- hanya boleh diubah pemiliknya (atau admin).
-- Tidak ada hapus permanen dari aplikasi (dihapus = true), kecuali oleh admin.
do $$
declare t text;
begin
  foreach t in array array['ag_kelas','ag_siswa','ag_ajar','ag_pertemuan','ag_nilai','ag_tugas','ag_soal','ag_dokumen'] loop
    execute format('drop policy if exists baca on public.%I', t);
    execute format('create policy baca on public.%I for select to authenticated using (public.boleh(''aplikasi_guru''))', t);
    execute format('drop policy if exists hapus_admin on public.%I', t);
    execute format('create policy hapus_admin on public.%I for delete to authenticated using (public.adalah_admin())', t);
  end loop;
  -- Kelas hanya diubah admin (lihat juga bagian 5 di bawah untuk santri).
  drop policy if exists tambah on public.ag_kelas;
  create policy tambah on public.ag_kelas for insert to authenticated with check (public.adalah_admin());
  drop policy if exists ubah on public.ag_kelas;
  create policy ubah on public.ag_kelas for update to authenticated using (public.adalah_admin()) with check (public.adalah_admin());
  foreach t in array array['ag_ajar','ag_pertemuan','ag_nilai','ag_tugas','ag_soal','ag_dokumen'] loop
    execute format('drop policy if exists tambah on public.%I', t);
    execute format('create policy tambah on public.%I for insert to authenticated with check (public.boleh(''aplikasi_guru'') and (guru_id = auth.uid() or public.adalah_admin()))', t);
    execute format('drop policy if exists ubah on public.%I', t);
    execute format('create policy ubah on public.%I for update to authenticated using (guru_id = auth.uid() or public.adalah_admin()) with check (public.boleh(''aplikasi_guru'') and (guru_id = auth.uid() or public.adalah_admin()))', t);
  end loop;
end $$;

grant select, insert, update, delete on
  public.ag_kelas, public.ag_siswa, public.ag_ajar, public.ag_pertemuan, public.ag_nilai,
  public.ag_tugas, public.ag_soal, public.ag_dokumen to authenticated;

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

-- Nama guru (untuk pilihan wali kelas & rekap): hanya nama, tanpa email.
create or replace function public.ag_daftar_guru() returns table (id uuid, nama text)
language sql stable security definer set search_path = public as $$
  select p.id, coalesce(nullif(p.nama, ''), split_part(p.email, '@', 1))
    from public.profil p join public.peran r on r.kode = p.peran
   where public.boleh('aplikasi_guru') and p.aktif
     and ('*' = any(r.akses) or 'aplikasi_guru' = any(r.akses))
   order by 2
$$;
revoke execute on function public.ag_daftar_guru() from public, anon;
grant execute on function public.ag_daftar_guru() to authenticated;
