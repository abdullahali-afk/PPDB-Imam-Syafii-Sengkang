-- =====================================================================
--  Bidang Kurikulum per program (Tahfizh / Takhassus) + jadwal otomatis
--  • Peran baru "Bidang Kurikulum": mengatur kelas, pembagian mengajar,
--    jam pelajaran, hari bisa mengajar tiap guru, jadwal (otomatis/manual),
--    dan bobot nilai tiap mata pelajaran untuk program yang ditugaskan.
--    Akun kurikulum dengan Program "Program Tahfizh" hanya mengatur kelas
--    Program Tahfizh, begitu juga Takhassus. "Semua program" = keduanya.
--  • Jadwal TIDAK BISA bentrok: guru yang sama atau kelas yang sama pada
--    hari & jam yang beririsan ditolak oleh database (juga lintas program).
--  • Guru tidak bisa mengisi daftar hadir sebelum RPS-nya lengkap
--    (materi semua pertemuan terisi).
--  • Guru hanya bisa mengubah RPS. Jadwal, bobot nilai, KKM, dan target
--    pertemuan diatur Bidang Kurikulum.
--  Cara pakai: Supabase → SQL Editor → New query → tempel semua → Run.
--  Jalankan SETELAH aplikasi-guru.sql. Aman dijalankan ulang.
-- =====================================================================

-- ---------- 1. Peran & kolom baru ----------
insert into public.peran (kode, nama, akses, urutan) values
  ('kurikulum', 'Bidang Kurikulum', array['kurikulum', 'aplikasi_guru'], 5)
on conflict (kode) do nothing;

alter table public.ag_kelas add column if not exists program text not null default '';   -- tahfizh / takhassus
alter table public.ag_ajar  add column if not exists jp   int not null default 2;          -- jam pelajaran (JP) per pekan
alter table public.ag_ajar  add column if not exists blok int not null default 2;          -- maks. JP berurutan dalam sehari
create index if not exists ag_ajar_periode on public.ag_ajar(tahun_ajaran, semester);

-- Jam pelajaran per program:
-- {"hari":[1,2,3,4,5,6], "jam":[{"mulai":"07:30","selesai":"08:10"}, …], "jml":{"5":5}, "bobot":{"matematika":{"mapel":"Matematika","kkm":75,"komponen":[…]}}}
create table if not exists public.ag_pengaturan (
  program text primary key,
  data    jsonb not null default '{}',
  diubah  timestamptz not null default now()
);
-- Hari guru bisa mengajar (1 = Senin … 7 = Ahad). Berlaku untuk semua program.
create table if not exists public.ag_ketersediaan (
  guru_id uuid primary key references auth.users on delete cascade,
  hari    int[] not null default '{1,2,3,4,5,6}',
  catatan text,
  diubah  timestamptz not null default now()
);
do $$
declare t text;
begin
  foreach t in array array['ag_pengaturan','ag_ketersediaan'] loop
    execute format('drop trigger if exists cap_waktu on public.%I', t);
    execute format('create trigger cap_waktu before insert or update on public.%I for each row execute function public.ag_cap_waktu()', t);
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;
grant select, insert, update, delete on public.ag_pengaturan, public.ag_ketersediaan to authenticated;

-- ---------- 2. Fungsi hak akses ----------
-- Admin, atau Bidang Kurikulum untuk program tsb. (akun kurikulum "Semua program" = semua)
create or replace function public.ag_kurikulum(p_program text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.adalah_admin() or (public.boleh('kurikulum')
    and (public.program_saya() = '' or public.program_saya() = coalesce(p_program, '')))
$$;
create or replace function public.ag_kurikulum_kelas(p_kelas uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.ag_kurikulum((select k.program from public.ag_kelas k where k.id = p_kelas))
$$;
create or replace function public.ag_pembaca() returns boolean
language sql stable security definer set search_path = public as $$
  select public.boleh('aplikasi_guru') or public.boleh('kurikulum')
$$;
-- RPS lengkap = materi pertemuan 1..target semuanya terisi
create or replace function public.ag_rps_lengkap(p_rencana jsonb, p_target int) returns boolean
language sql immutable as $$
  select coalesce(p_target, 0) > 0 and (
    select count(*) from jsonb_array_elements_text(
      case when jsonb_typeof(p_rencana->'materi') = 'array' then p_rencana->'materi' else '[]'::jsonb end
    ) with ordinality e(v, i) where i <= p_target and btrim(v) <> '') = p_target
$$;

-- ---------- 3. Keamanan (RLS) ----------
do $$
declare t text;
begin
  foreach t in array array['ag_kelas','ag_siswa','ag_ajar','ag_pertemuan','ag_nilai','ag_tugas','ag_soal','ag_dokumen','ag_pengaturan','ag_ketersediaan'] loop
    execute format('drop policy if exists baca on public.%I', t);
    execute format('create policy baca on public.%I for select to authenticated using (public.ag_pembaca())', t);
    execute format('drop policy if exists hapus_admin on public.%I', t);
    execute format('create policy hapus_admin on public.%I for delete to authenticated using (public.adalah_admin())', t);
  end loop;
end $$;

-- Kelas: admin atau kurikulum program kelas itu
drop policy if exists tambah on public.ag_kelas;
create policy tambah on public.ag_kelas for insert to authenticated with check (public.ag_kurikulum(program));
drop policy if exists ubah on public.ag_kelas;
create policy ubah on public.ag_kelas for update to authenticated using (public.ag_kurikulum(program)) with check (public.ag_kurikulum(program));

-- Santri: admin, kurikulum program kelasnya, atau wali kelasnya
drop policy if exists tambah on public.ag_siswa;
create policy tambah on public.ag_siswa for insert to authenticated
  with check (public.ag_kurikulum_kelas(kelas_id) or (public.boleh('aplikasi_guru') and public.ag_wali(kelas_id)));
drop policy if exists ubah on public.ag_siswa;
create policy ubah on public.ag_siswa for update to authenticated
  using (public.ag_kurikulum_kelas(kelas_id) or public.ag_wali(kelas_id))
  with check (public.ag_kurikulum_kelas(kelas_id) or (public.boleh('aplikasi_guru') and public.ag_wali(kelas_id)));

-- Kelas ajar (pembagian mengajar): dibuat kurikulum; guru hanya mengubah RPS-nya (dijaga trigger jaga1_ajar).
drop policy if exists tambah on public.ag_ajar;
create policy tambah on public.ag_ajar for insert to authenticated with check (public.ag_kurikulum_kelas(kelas_id));
drop policy if exists ubah on public.ag_ajar;
create policy ubah on public.ag_ajar for update to authenticated
  using (guru_id = auth.uid() or public.ag_kurikulum_kelas(kelas_id))
  with check (guru_id = auth.uid() or public.ag_kurikulum_kelas(kelas_id));

drop policy if exists tambah on public.ag_pengaturan;
create policy tambah on public.ag_pengaturan for insert to authenticated with check (public.ag_kurikulum(program));
drop policy if exists ubah on public.ag_pengaturan;
create policy ubah on public.ag_pengaturan for update to authenticated using (public.ag_kurikulum(program)) with check (public.ag_kurikulum(program));
drop policy if exists tambah on public.ag_ketersediaan;
create policy tambah on public.ag_ketersediaan for insert to authenticated with check (public.adalah_admin() or public.boleh('kurikulum'));
drop policy if exists ubah on public.ag_ketersediaan;
create policy ubah on public.ag_ketersediaan for update to authenticated using (public.adalah_admin() or public.boleh('kurikulum')) with check (public.adalah_admin() or public.boleh('kurikulum'));

-- ---------- 4. Penjaga kelas ajar ----------
-- a) Guru (bukan kurikulum) hanya boleh mengubah RPS. Perubahan kolom lain diabaikan
--    (dikembalikan ke nilai lama), jadi data lama di HP guru tidak menimpa jadwal/bobot terbaru.
create or replace function public.ag_jaga_ajar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.ag_kurikulum_kelas(old.kelas_id) then
    new.guru_id := old.guru_id; new.kelas_id := old.kelas_id; new.mapel := old.mapel; new.kode := old.kode;
    new.tahun_ajaran := old.tahun_ajaran; new.semester := old.semester; new.target := old.target; new.kkm := old.kkm;
    new.jadwal := old.jadwal; new.komponen := old.komponen; new.jp := old.jp; new.blok := old.blok; new.dihapus := old.dihapus;
  end if;
  return new;
end $$;
drop trigger if exists jaga_ajar on public.ag_ajar;
drop trigger if exists jaga1_ajar on public.ag_ajar;
create trigger jaga1_ajar before update on public.ag_ajar for each row execute function public.ag_jaga_ajar();

-- b) Tidak boleh bentrok: guru yang sama atau kelas yang sama pada hari & jam yang beririsan
--    (tahun ajaran & semester sama, lintas program).
create or replace function public.ag_cek_bentrok() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.dihapus or jsonb_typeof(new.jadwal) <> 'array' or jsonb_array_length(new.jadwal) = 0 then return new; end if;
  -- upsert dari aplikasi: cabang INSERT untuk baris yang sudah ada diperiksa di cabang UPDATE
  if tg_op = 'INSERT' and exists (select 1 from public.ag_ajar x where x.id = new.id) then return new; end if;
  if tg_op = 'UPDATE' and new.jadwal is not distinct from old.jadwal and new.guru_id = old.guru_id and new.kelas_id = old.kelas_id
     and new.tahun_ajaran = old.tahun_ajaran and new.semester = old.semester and not (old.dihapus and not new.dihapus) then
    return new;
  end if;
  select a.mapel, k.nama as kelas, (t->>'hari')::int as hari, t->>'mulai' as mulai, t->>'selesai' as selesai,
         case when a.guru_id = new.guru_id then 'guru sudah mengajar' else 'kelas sudah terisi' end as jenis
    into r
    from public.ag_ajar a
    join public.ag_kelas k on k.id = a.kelas_id and not k.dihapus
    cross join lateral jsonb_array_elements(case when jsonb_typeof(a.jadwal) = 'array' then a.jadwal else '[]'::jsonb end) t
    cross join lateral jsonb_array_elements(new.jadwal) s
   where a.id <> new.id and not a.dihapus
     and a.tahun_ajaran = new.tahun_ajaran and a.semester = new.semester
     and (a.guru_id = new.guru_id or a.kelas_id = new.kelas_id)
     and (t->>'hari') = (s->>'hari')
     and (t->>'mulai') < (s->>'selesai') and (s->>'mulai') < (t->>'selesai')
   limit 1;
  if found then
    raise exception 'Jadwal bentrok: % (% kelas %) pada % %–%', r.jenis, r.mapel, r.kelas,
      (array['Senin','Selasa','Rabu','Kamis','Jumat','Sabtu','Ahad'])[r.hari], r.mulai, r.selesai
      using errcode = '23P01';
  end if;
  return new;
end $$;
drop trigger if exists cek_bentrok on public.ag_ajar;
drop trigger if exists jaga2_bentrok on public.ag_ajar;
create trigger jaga2_bentrok before insert or update on public.ag_ajar for each row execute function public.ag_cek_bentrok();

-- c) Simpan banyak jadwal sekaligus (hasil penyusun otomatis) dalam satu transaksi.
--    p_data = [{"id": "<id kelas ajar>", "jadwal": [...]}, …]. Gagal satu = batal semua.
create or replace function public.ag_simpan_jadwal(p_data jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare x jsonb; n int := 0;
begin
  if jsonb_typeof(p_data) <> 'array' then raise exception 'Format jadwal salah.'; end if;
  for x in select * from jsonb_array_elements(p_data) loop
    if not coalesce(public.ag_kurikulum_kelas((select kelas_id from public.ag_ajar where id = (x->>'id')::uuid)), false) then
      raise exception 'Tidak berwenang mengatur jadwal kelas ini.' using errcode = '42501';
    end if;
  end loop;
  -- kosongkan dulu agar pertukaran jam antar-kelas tidak dianggap bentrok
  update public.ag_ajar set jadwal = '[]'::jsonb where id in (select (e->>'id')::uuid from jsonb_array_elements(p_data) e);
  for x in select * from jsonb_array_elements(p_data) loop
    update public.ag_ajar set jadwal = coalesce(x->'jadwal', '[]'::jsonb) where id = (x->>'id')::uuid;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.ag_simpan_jadwal(jsonb) from public, anon;
grant execute on function public.ag_simpan_jadwal(jsonb) to authenticated;

-- ---------- 5. Daftar hadir terkunci sampai RPS lengkap ----------
create or replace function public.ag_cek_rps() returns trigger
language plpgsql security definer set search_path = public as $$
declare a record;
begin
  if exists (select 1 from public.ag_pertemuan x where x.id = new.id) then return new; end if; -- ubah pertemuan lama: boleh
  select rencana, target into a from public.ag_ajar where id = new.ajar_id;
  if not found or not public.ag_rps_lengkap(a.rencana, a.target) then
    raise exception 'RPS belum lengkap. Isi materi semua pertemuan di RPS / Rencana Pembelajaran sebelum mengisi daftar hadir.' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists cek_rps on public.ag_pertemuan;
create trigger cek_rps before insert on public.ag_pertemuan for each row execute function public.ag_cek_rps();

-- ---------- 6. Daftar guru (nama saja) untuk guru & kurikulum ----------
create or replace function public.ag_daftar_guru() returns table (id uuid, nama text)
language sql stable security definer set search_path = public as $$
  select p.id, coalesce(nullif(p.nama, ''), split_part(p.email, '@', 1))
    from public.profil p
   where public.ag_pembaca() and p.aktif and p.peran = 'guru'   -- admin & Bidang Kurikulum bukan guru
   order by 2
$$;
revoke execute on function public.ag_daftar_guru() from public, anon;
grant execute on function public.ag_daftar_guru() to authenticated;
