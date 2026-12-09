-- =====================================================================
--  Database panel admin Imam As-Syafi’i Sengkang (Supabase)
--  Cara pakai: Supabase → SQL Editor → New query → tempel semua isi file
--  ini → klik RUN. Aman dijalankan ulang.
-- =====================================================================

-- ---------- 1. Peran (tingkatan akun) & hak akses ----------
create table if not exists public.peran (
  kode   text primary key,
  nama   text not null,
  akses  text[] not null default '{}',
  urutan int  not null default 50
);

insert into public.peran (kode, nama, akses, urutan) values
  ('admin',    'Admin',                 array['*'], 0),
  ('guru',     'Guru',                  array['berita','galeri','video'], 10),
  ('pegawai',  'Pegawai / Staf TU',     array['berita','galeri','ppdb','download'], 20),
  ('menunggu', 'Menunggu persetujuan',  '{}', 99)
on conflict (kode) do nothing;

-- ---------- 2. Profil pengguna ----------
create table if not exists public.profil (
  id     uuid primary key references auth.users on delete cascade,
  email  text,
  nama   text,
  peran  text not null default 'menunggu' references public.peran(kode) on update cascade,
  aktif  boolean not null default true,
  dibuat timestamptz not null default now()
);

-- Akun pertama yang mendaftar otomatis menjadi Admin; berikutnya "menunggu".
-- Akun calon santri (PPDB online, lihat ppdb-online.sql) masuk ke tabel pendaftar.
create or replace function public.buat_profil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.raw_user_meta_data->>'jenis', '') = 'pendaftar' then
    insert into public.pendaftar (id, email, nama, no_wa)
    values (new.id, new.email, left(coalesce(new.raw_user_meta_data->>'nama', ''), 120),
            left(coalesce(new.raw_user_meta_data->>'no_wa', ''), 30))
    on conflict (id) do nothing;
    return new;
  end if;
  insert into public.profil (id, email, nama, peran)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'nama', ''),
          case when (select count(*) from public.profil) = 0 then 'admin' else 'menunggu' end)
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists saat_daftar on auth.users;
create trigger saat_daftar after insert on auth.users
  for each row execute function public.buat_profil();

-- ---------- 3. Fungsi bantu hak akses ----------
create or replace function public.boleh(bagian text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profil p join public.peran r on r.kode = p.peran
    where p.id = auth.uid() and p.aktif
      and ('*' = any(r.akses) or bagian = any(r.akses)))
$$;

create or replace function public.adalah_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select public.boleh('*')
$$;

create or replace function public.ubah_nama_saya(nama_baru text) returns void
language sql security definer set search_path = public as $$
  update public.profil set nama = nama_baru where id = auth.uid()
$$;

-- Khusus admin: membuat/mengganti password akun lain (sekaligus mengaktifkan
-- email akun tsb.) dan menghapus akun sepenuhnya.
create extension if not exists pgcrypto with schema extensions;

create or replace function public.admin_atur_password(pengguna uuid, password_baru text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.adalah_admin() then raise exception 'Hanya admin yang boleh mengganti password akun lain'; end if;
  if length(coalesce(password_baru, '')) < 6 then raise exception 'Password minimal 6 karakter'; end if;
  update auth.users
     set encrypted_password = extensions.crypt(password_baru, extensions.gen_salt('bf')),
         email_confirmed_at = coalesce(email_confirmed_at, now()),
         updated_at = now()
   where id = pengguna;
  if not found then raise exception 'Akun tidak ditemukan'; end if;
end $$;

create or replace function public.admin_hapus_akun(pengguna uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.adalah_admin() then raise exception 'Hanya admin yang boleh menghapus akun'; end if;
  if pengguna = auth.uid() then raise exception 'Tidak bisa menghapus akun sendiri'; end if;
  delete from auth.users where id = pengguna;
end $$;

revoke execute on function public.admin_atur_password(uuid, text) from public, anon;
revoke execute on function public.admin_hapus_akun(uuid) from public, anon;
grant execute on function public.admin_atur_password(uuid, text) to authenticated;
grant execute on function public.admin_hapus_akun(uuid) to authenticated;

-- ---------- 4. Isi website ----------
create table if not exists public.konten (
  kunci       text primary key,
  data        jsonb not null,
  diubah      timestamptz not null default now(),
  diubah_oleh uuid default auth.uid()
);

create table if not exists public.berita (
  id        uuid primary key default gen_random_uuid(),
  judul     text not null,
  slug      text,
  tanggal   date not null default current_date,
  kategori  text default 'Kegiatan',
  gambar    text default '',
  ringkasan text default '',
  isi       text default '',
  terbit    boolean not null default true,
  penulis   uuid default auth.uid(),
  dibuat    timestamptz not null default now(),
  diubah    timestamptz not null default now()
);

-- ---------- 5. Keamanan (Row Level Security) ----------
alter table public.peran  enable row level security;
alter table public.profil enable row level security;
alter table public.konten enable row level security;
alter table public.berita enable row level security;

drop policy if exists "peran dibaca pengguna" on public.peran;
create policy "peran dibaca pengguna" on public.peran for select to authenticated using (true);
drop policy if exists "peran diatur admin" on public.peran;
create policy "peran diatur admin" on public.peran for all to authenticated
  using (public.adalah_admin()) with check (public.adalah_admin());

drop policy if exists "profil sendiri atau admin" on public.profil;
create policy "profil sendiri atau admin" on public.profil for select to authenticated
  using (id = auth.uid() or public.adalah_admin());
drop policy if exists "profil diatur admin" on public.profil;
create policy "profil diatur admin" on public.profil for update to authenticated
  using (public.adalah_admin()) with check (public.adalah_admin());
drop policy if exists "profil dihapus admin" on public.profil;
create policy "profil dihapus admin" on public.profil for delete to authenticated
  using (public.adalah_admin() and id <> auth.uid());

drop policy if exists "konten publik" on public.konten;
create policy "konten publik" on public.konten for select using (true);
drop policy if exists "konten diubah sesuai akses" on public.konten;
create policy "konten diubah sesuai akses" on public.konten for update to authenticated
  using (public.boleh(kunci)) with check (public.boleh(kunci));
drop policy if exists "konten ditambah admin" on public.konten;
create policy "konten ditambah admin" on public.konten for insert to authenticated
  with check (public.boleh(kunci));

drop policy if exists "berita publik" on public.berita;
create policy "berita publik" on public.berita for select using (terbit or public.boleh('berita'));
drop policy if exists "berita dikelola" on public.berita;
create policy "berita dikelola" on public.berita for all to authenticated
  using (public.boleh('berita')) with check (public.boleh('berita'));

-- ---------- 6. Penyimpanan foto & file ----------
insert into storage.buckets (id, name, public) values ('media', 'media', true)
on conflict (id) do update set public = true;

drop policy if exists "media dibaca publik" on storage.objects;
create policy "media dibaca publik" on storage.objects for select using (bucket_id = 'media');
drop policy if exists "media diunggah staf" on storage.objects;
create policy "media diunggah staf" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and exists (
    select 1 from public.profil p join public.peran r on r.kode = p.peran
    where p.id = auth.uid() and p.aktif and cardinality(r.akses) > 0));
drop policy if exists "media dihapus admin" on storage.objects;
create policy "media dihapus admin" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.adalah_admin());


-- ---------- 7. Isi awal website (tidak menimpa isi yang sudah ada) ----------
insert into public.konten (kunci, data) values ('menu', $isi${"daftar": [{"sub": [], "link": "/", "judul": "Beranda", "tombol": false}, {"sub": [{"link": "/profil.html#selayang", "judul": "Selayang Pandang"}, {"link": "/profil.html#visi-misi", "judul": "Visi & Misi"}, {"link": "/sekolah.html#program", "judul": "Program Unggulan"}, {"link": "/sekolah.html#fasilitas", "judul": "Fasilitas"}, {"link": "/struktur.html", "judul": "Struktur Organisasi"}, {"link": "/guru.html", "judul": "Guru & Staf"}, {"link": "/testimoni.html", "judul": "Testimoni"}], "link": "/profil.html", "judul": "Profil", "tombol": false}, {"sub": [{"link": "/program-tahfizh.html", "judul": "Program Tahfizh"}, {"link": "/program-takhassus.html", "judul": "Program Takhassus"}, {"link": "/sekolah.html#ekskul", "judul": "Ekstrakurikuler"}], "link": "/sekolah.html", "judul": "Sekolah", "tombol": false}, {"sub": [{"link": "/galeri.html", "judul": "Foto"}, {"link": "/galeri.html#video", "judul": "Video"}, {"link": "/download.html", "judul": "Download"}], "link": "/galeri.html", "judul": "Galeri", "tombol": false}, {"sub": [{"link": "/kontak.html", "judul": "Kontak & Lokasi"}, {"link": "/layanan.html", "judul": "Layanan & Call Center"}, {"link": "/layanan.html#rekening", "judul": "Rekening"}, {"link": "/layanan.html#saran", "judul": "Kritik & Saran"}], "link": "/kontak.html", "judul": "Kontak", "tombol": false}, {"sub": [], "link": "/artikel.html", "judul": "Artikel", "tombol": false}, {"sub": [{"link": "/pendaftaran/", "judul": "Login / Daftar Online"}, {"link": "/ppdb.html#daftar", "judul": "Daftar Sekarang"}, {"link": "/ppdb.html#panduan", "judul": "Panduan Pendaftaran"}, {"link": "/ppdb.html#biaya", "judul": "Rincian Biaya"}], "link": "/ppdb.html", "judul": "Info PPDB", "tombol": true}]}$isi$::jsonb) on conflict (kunci) do nothing;
insert into public.konten (kunci, data) values ('sekolah', $isi${"sma": {"nama": "SMA Imam As-Syafi'i Sengkang", "npsn": "[NPSN]", "peta": "", "alamat": "[Alamat sekolah], Sengkang, Kab. Wajo", "peta_link": "https://www.google.com/maps/search/?api=1&query=%5BAlamat%20sekolah%5D%2C%20Sengkang%2C%20Kab.%20Wajo", "akreditasi": "[-]", "keterangan": "Untuk lulusan SMP/MTs sederajat.", "peta_embed": "https://www.google.com/maps?output=embed&z=17&q=%5BAlamat%20sekolah%5D%2C%20Sengkang%2C%20Kab.%20Wajo", "kepala_sekolah": "[Nama Kepala SMA]", "target_hafalan": "[target hafalan]"}, "smp": {"nama": "SMP Imam As-Syafi'i Sengkang", "npsn": "[NPSN]", "peta": "", "alamat": "[Alamat sekolah], Sengkang, Kab. Wajo", "peta_link": "https://www.google.com/maps/search/?api=1&query=%5BAlamat%20sekolah%5D%2C%20Sengkang%2C%20Kab.%20Wajo", "akreditasi": "[-]", "keterangan": "Untuk lulusan SD/MI sederajat.", "peta_embed": "https://www.google.com/maps?output=embed&z=17&q=%5BAlamat%20sekolah%5D%2C%20Sengkang%2C%20Kab.%20Wajo", "kepala_sekolah": "[Nama Kepala SMP]", "target_hafalan": "[target hafalan]"}, "misi": ["[Misi 1 — ubah di Panel Admin → Data Sekolah & Kontak]", "[Misi 2]", "[Misi 3]"], "visi": "[Visi sekolah — ubah di Panel Admin → Data Sekolah & Kontak]", "email": "[email sekolah]", "slogan": "[Slogan sekolah]", "sosmed": {"tiktok": "", "youtube": "", "facebook": "", "instagram": ""}, "sejarah": "[Sejarah singkat sekolah — ubah di Panel Admin → Data Sekolah & Kontak]", "telepon": "[nomor telepon]", "yayasan": "[Nama Yayasan]", "whatsapp": "62[nomor WA panitia]", "deskripsi": "Pesantren Al-Qur'an dan Bahasa Arab Imam As-Syafi'i Sengkang: sekolah Islam jenjang SMP dan SMA di Sengkang, Kabupaten Wajo, Sulawesi Selatan.", "kontak_wa": [{"nama": "Panitia PPDB", "nomor": "[nomor WA panitia]"}], "statistik": [{"angka": "-", "label": "Santri"}, {"angka": "-", "label": "Guru & Staf"}, {"angka": "2", "label": "Jenjang (SMP & SMA)"}], "jam_kantor": "Senin – Sabtu, 08.00 – 16.00 WITA", "foto_sekolah": "", "nama_lengkap": "Pesantren Al-Qur'an dan Bahasa Arab Imam As-Syafi'i Sengkang", "nama_singkat": "Imam As-Syafi'i Sengkang", "tahun_berdiri": "[tahun]"}$isi$::jsonb) on conflict (kunci) do nothing;
insert into public.konten (kunci, data) values ('program_pendidikan', $isi${"judul": "Visi & Misi Program Pendidikan", "daftar": [{"foto": "", "ikon": "📖", "misi": ["[Misi program — ubah di Panel Admin → Program & Kampus]"], "nama": "Program Tahfizh", "peta": "", "visi": "[Visi program]", "alamat": "[Alamat kampus], Sengkang, Kab. Wajo", "kampus": "Kampus Sengkang", "jenjang": ["SMP", "SMA"], "peta_link": "https://www.google.com/maps/search/?api=1&query=%5BAlamat%20kampus%5D%2C%20Sengkang%2C%20Kab.%20Wajo", "ringkasan": "Program pembinaan hafalan Al-Qur'an terjadwal dengan target hafalan terukur, disertai kurikulum nasional.", "peta_embed": "https://www.google.com/maps?output=embed&z=17&q=%5BAlamat%20kampus%5D%2C%20Sengkang%2C%20Kab.%20Wajo", "nama_lengkap": "Pesantren Al-Qur'an dan Bahasa Arab Imam As-Syafi'i Sengkang Program Tahfizh"}, {"foto": "", "ikon": "📚", "misi": ["[Misi program — ubah di Panel Admin → Program & Kampus]"], "nama": "Program Takhassus", "peta": "", "visi": "[Visi program]", "alamat": "[Alamat kampus], Sengkang, Kab. Wajo", "kampus": "Kampus Sengkang", "jenjang": ["SMP", "SMA"], "peta_link": "https://www.google.com/maps/search/?api=1&query=%5BAlamat%20kampus%5D%2C%20Sengkang%2C%20Kab.%20Wajo", "ringkasan": "Program pendalaman ilmu syar'i dan bahasa Arab, tetap disertai pembinaan hafalan Al-Qur'an.", "peta_embed": "https://www.google.com/maps?output=embed&z=17&q=%5BAlamat%20kampus%5D%2C%20Sengkang%2C%20Kab.%20Wajo", "nama_lengkap": "Pesantren Al-Qur'an dan Bahasa Arab Imam As-Syafi'i Sengkang Program Takhassus"}], "pengantar": "Pesantren Al-Qur'an dan Bahasa Arab Imam As-Syafi'i Sengkang menyelenggarakan dua program pendidikan untuk jenjang SMP dan SMA. [Ubah di Panel Admin → Program & Kampus]"}$isi$::jsonb) on conflict (kunci) do nothing;
insert into public.konten (kunci, data) values ('beranda', $isi${"hero": [{"sub": "Penerimaan Peserta Didik Baru jenjang SMP dan SMA. Daftar online, pantau seleksi, dan lihat pengumuman dari dashboard.", "foto": "", "link": "/ppdb.html", "judul": "Selamat Datang di Pesantren Al-Qur'an dan Bahasa Arab Imam As-Syafi'i Sengkang", "tombol": "DAFTAR SEKARANG", "judul_arab": "أَهْلًا وَسَهْلًا وَمَرْحَبًا بِكُمْ"}], "mitra": [], "alasan": {"foto": "", "daftar": [{"isi": "Pembinaan bacaan dan hafalan Al-Qur'an yang terjadwal.", "judul": "Fokus Al-Qur'an"}, {"isi": "Adab islami dibiasakan setiap hari bersama para ustadz.", "judul": "Pembinaan Karakter"}, {"isi": "Kurikulum nasional tetap utuh sehingga lulusan siap ke jenjang berikutnya.", "judul": "Kurikulum Lengkap"}]}, "alumni": {"link": "/testimoni.html", "teks": "[Ubah di Panel Admin → Beranda]", "judul": "Kontribusi dan Kiprah Alumni"}, "tautan": [{"isi": "", "ikon": "", "link": "/profil.html", "judul": "Tentang Imam As-Syafi'i"}, {"isi": "", "ikon": "", "link": "/ppdb.html", "judul": "Info PPDB"}, {"isi": "", "ikon": "", "link": "/pendaftaran/", "judul": "Daftar Online"}, {"isi": "", "ikon": "", "link": "/kontak.html", "judul": "Kontak Panitia"}], "capaian": {"teks": "Pesantren Al-Qur'an dan Bahasa Arab Imam As-Syafi'i Sengkang terus berkembang dalam membina generasi Qur'ani di Sengkang.", "judul": "Capaian Kami"}, "layanan": [{"link": "/kontak.html", "nama": "Layanan Akademik"}, {"link": "/kontak.html", "nama": "Layanan Asrama"}, {"link": "/kontak.html", "nama": "Administrasi / Tata Usaha"}, {"link": "/layanan.html#rekening", "nama": "Keuangan & Rekening"}, {"link": "/kontak.html", "nama": "Media dan Humas"}], "foto_visi": "", "call_center": [{"nomor": "[nomor WA panitia]", "bagian": "Panitia PPDB Imam As-Syafi'i Sengkang"}]}$isi$::jsonb) on conflict (kunci) do nothing;
insert into public.konten (kunci, data) values ('ppdb', $isi${"alur": [{"isi": "Isi formulir di halaman ini atau datang langsung ke sekolah.", "judul": "Isi Formulir"}, {"isi": "Transfer biaya pendaftaran ke rekening sekolah (lihat di bawah).", "judul": "Bayar Pendaftaran"}, {"isi": "Tes akademik, baca Al-Qur'an, hafalan, dan wawancara calon santri & orang tua.", "judul": "Tes Seleksi"}, {"isi": "Hasil seleksi diumumkan melalui WhatsApp.", "judul": "Pengumuman"}, {"isi": "Melengkapi administrasi dan berkas untuk menjadi santri resmi.", "judul": "Daftar Ulang"}], "biaya": [{"sma": "Rp [000.000]", "smp": "Rp [000.000]", "komponen": "Pendaftaran"}, {"sma": "Rp [0.000.000]", "smp": "Rp [0.000.000]", "komponen": "Uang pangkal (bisa dicicil)"}, {"sma": "Rp [000.000]", "smp": "Rp [000.000]", "komponen": "Asrama & makan per bulan"}, {"sma": "Rp [0.000.000]", "smp": "Rp [0.000.000]", "komponen": "Seragam & perlengkapan"}, {"sma": "Rp [000.000]", "smp": "Rp [000.000]", "komponen": "SPP per bulan"}], "brosur": "", "online": {"dibuka": true, "info_bayar": "Transfer biaya registrasi ke rekening di bawah ini, lalu unggah foto atau scan bukti transfer. Panitia akan memeriksa bukti pembayaran Anda.", "info_lulus": "Selamat! Ananda dinyatakan LULUS seleksi PPDB. Silakan melakukan daftar ulang sesuai jadwal dan ketentuan yang diumumkan panitia.", "info_tes_awal": "Jadwal dan tempat Tes Tahap Awal (tes tertulis & kesehatan) diumumkan oleh panitia melalui grup WhatsApp calon santri.", "info_tes_akhir": "Tes Tahap Akhir hanya untuk calon santri yang lulus Tes Tahap Awal: pemeriksaan hasil kesehatan serta wawancara calon santri dan orang tua calon santri. Unggah surat hasil pemeriksaan kesehatan di bawah ini.", "biaya_registrasi": "", "pertanyaan_wawancara": [{"bagian": "Calon santri", "pertanyaan": "Apa alasan ananda ingin bersekolah di Imam As-Syafi'i Sengkang?"}, {"bagian": "Calon santri", "pertanyaan": "Siapa yang paling mendorong ananda untuk mondok?"}, {"bagian": "Calon santri", "pertanyaan": "Bagaimana kebiasaan shalat lima waktu ananda di rumah?"}, {"bagian": "Calon santri", "pertanyaan": "Bagaimana kemampuan membaca Al-Qur'an ananda, dan berapa juz hafalan ananda saat ini?"}, {"bagian": "Calon santri", "pertanyaan": "Apa cita-cita ananda?"}, {"bagian": "Calon santri", "pertanyaan": "Apakah ananda siap tinggal di asrama dan mengikuti seluruh peraturan pondok?"}, {"bagian": "Orang tua / wali", "pertanyaan": "Apa harapan Bapak/Ibu setelah ananda bersekolah di Imam As-Syafi'i Sengkang?"}, {"bagian": "Orang tua / wali", "pertanyaan": "Dari mana Bapak/Ibu mengetahui informasi tentang Imam As-Syafi'i Sengkang?"}, {"bagian": "Orang tua / wali", "pertanyaan": "Apakah ananda memiliki riwayat penyakit atau kebutuhan khusus yang perlu diketahui pondok?"}, {"bagian": "Orang tua / wali", "pertanyaan": "Apakah Bapak/Ibu bersedia mendukung program dan peraturan pondok (termasuk aturan penggunaan HP dan jadwal kunjungan)?"}, {"bagian": "Orang tua / wali", "pertanyaan": "Apakah Bapak/Ibu sanggup memenuhi kewajiban biaya pendidikan sesuai ketentuan pondok?"}]}, "status": "Pendaftaran dibuka", "syarat": ["SMP: lulusan SD/MI sederajat", "SMA: lulusan SMP/MTs sederajat", "Fotokopi ijazah/SKL dan rapor terakhir", "Fotokopi Akta Kelahiran & Kartu Keluarga", "Pas foto 3×4 (4 lembar)", "Mampu membaca Al-Qur'an"], "langkah": [{"isi": "Calon santri diharapkan untuk membuat akun terlebih dahulu agar dapat login ke dalam sistem PPDB. Pada tahapan ini pastikan untuk menggunakan email aktif, karena kode verifikasi untuk pengaktifan akun akan dikirimkan melalui email.", "judul": "Buat Akun", "tautan": "/pendaftaran/#daftar", "tombol": "Buat akun sekarang", "catatan": ""}, {"isi": "Setelah calon santri membuat dan melakukan verifikasi akun, maka calon santri diharapkan untuk login ke dalam sistem PPDB.", "judul": "Login", "tautan": "/pendaftaran/", "tombol": "Login ke dashboard PPDB", "catatan": ""}, {"isi": "Setelah login, calon santri terlebih dahulu harus melakukan pembayaran untuk biaya registrasi PPDB dan kemudian mengunggah (upload) bukti pembayaran tersebut.", "judul": "Pembayaran Registrasi", "tautan": "#biaya", "tombol": "Lihat biaya & rekening", "catatan": "Informasi terkait biaya pendaftaran serta rekening pembayaran dapat dilihat pada halaman ini secara detail."}, {"isi": "Pada tahapan ini calon santri akan diberikan pilihan serta informasi terkait program (Program Tahfizh atau Program Takhassus) dan jenjang (SMP atau SMA) yang ingin didaftar, lalu menentukan pilihan.", "judul": "Pemilihan Sekolah", "tautan": "/profil.html#visi-misi-program", "tombol": "Baca info program sekolah", "catatan": "Sebelum memilih sekolah, mohon untuk membaca informasi terkait sekolah terlebih dahulu."}, {"isi": "Pada tahapan ini calon santri diwajibkan untuk mengisi biodata sesuai dengan form yang telah disediakan. Harap untuk mengisi data tersebut dengan baik dan benar.", "judul": "Pengisian Biodata", "tautan": "", "tombol": "", "catatan": ""}, {"isi": "Pada tahapan ini calon santri akan diberikan form wawancara terkait informasi calon santri, orang tua ataupun wali santri.", "judul": "Pengisian Berkas Wawancara", "tautan": "", "tombol": "", "catatan": ""}, {"isi": "Setelah mengisi data wawancara, silakan lanjut join group untuk mengetahui informasi-informasi seputar pondok dan tes.", "judul": "Join Group WA", "tautan": "", "tombol": "", "catatan": ""}, {"isi": "Pada tahapan ini calon santri akan mengikuti tes tertulis & kesehatan. Tes tertulis yang dimaksudkan di sini terkait tentang kemampuan dalam membaca dan menghafal Al-Qur'an, akademik, atau pemahaman calon santri tentang Islam.", "judul": "Tes/Seleksi Offline Tahap Awal", "tautan": "", "tombol": "", "catatan": ""}, {"isi": "Pada tahap ini dilakukan pemeriksaan hasil kesehatan dan wawancara, tetapi hanya untuk calon santri yang lulus Tes Tahap Awal. Akan ada lampiran surat hasil kesehatan yang diminta sesuai dengan yang telah disepakati oleh pondok; hal ini ditujukan untuk menghindari adanya penyakit yang dapat mengganggu di dalam pondok/sekolah. Selain itu, akan ada wawancara calon santri dan orang tua calon santri.", "judul": "Tes Tahap Akhir", "tautan": "", "tombol": "", "catatan": ""}, {"isi": "Pada tahap ini calon santri akan menerima informasi kelulusan pada dashboard masing-masing di dalam sistem aplikasi PPDB. Sehingga untuk mengetahui kelulusan, calon santri wajib untuk login ke dalam sistem PPDB agar dapat mengetahui pengumuman kelulusan tersebut.", "judul": "Pengumuman Kelulusan", "tautan": "/pendaftaran/", "tombol": "Cek pengumuman di dashboard", "catatan": ""}], "rekening": "[Nama Bank – No. Rekening a.n. ...]", "gelombang": [{"nama": "Gelombang 1", "waktu": "[1 November – 31 Desember 2026]"}, {"nama": "Gelombang 2", "waktu": "[1 Januari – 28 Februari 2027]"}, {"nama": "Gelombang 3", "waktu": "[1 Maret – 30 April 2027]"}], "link_daftar": "", "tahun_ajaran": "2027/2028", "catatan_biaya": "*Tersedia beasiswa untuk santri berprestasi dan penghafal Al-Qur'an. [Sesuaikan]"}$isi$::jsonb) on conflict (kunci) do nothing;
insert into public.konten (kunci, data) values ('program', $isi${"unggulan": [{"isi": "Halaqah hafalan harian dengan target [minimal 5 juz SMP / 10 juz SMA] dan setoran rutin kepada musyrif.", "ikon": "📖", "judul": "Tahfidzul Qur'an"}, {"isi": "Penguasaan bahasa Arab aktif untuk memahami Al-Qur'an, hadits, dan kitab para ulama.", "ikon": "🗣️", "judul": "Bahasa Arab"}, {"isi": "Bimbingan langsung wudhu, shalat, dzikir, dan ibadah harian sesuai tuntunan sunnah.", "ikon": "🕌", "judul": "Praktik Ibadah"}, {"isi": "Menghafal hadits-hadits pilihan beserta penjelasan singkat dan pengamalannya.", "ikon": "📜", "judul": "Hafalan Hadits"}], "kurikulum": [{"isi": "Santri dibimbing memperbaiki bacaan (tahsin) lalu menambah hafalan secara bertahap dengan metode talaqqi dan murajaah terjadwal. Ujian tasmi' diadakan setiap semester.", "ikon": "📖", "judul": "Tahfidzul Qur'an & Tahsin"}, {"isi": "Pembelajaran nahwu, sharaf, dan percakapan sehari-hari, dilengkapi hari berbahasa Arab dan muhadharah.", "ikon": "🗣️", "judul": "Bahasa Arab Aktif"}, {"isi": "Mengkaji makna ayat-ayat yang dihafal agar hafalan disertai pemahaman dan pengamalan.", "ikon": "📘", "judul": "Tafsir Ringkas"}, {"isi": "Hafalan hadits arbain dan hadits adab, dipraktikkan dalam keseharian di sekolah dan asrama.", "ikon": "📜", "judul": "Hafalan Hadits & Adab"}, {"isi": "Mata pelajaran umum (Kurikulum Merdeka) tetap diajarkan lengkap sehingga lulusan siap melanjutkan ke jenjang berikutnya, negeri maupun swasta.", "ikon": "🧪", "judul": "Kurikulum Nasional"}], "keunggulan": [{"isi": "Kurikulum nasional dan kurikulum diniyah berjalan bersama dalam satu jadwal.", "judul": "Kurikulum Terintegrasi."}, {"isi": "Pembiasaan adab harian: salam, berbakti kepada orang tua, dan menghormati guru.", "judul": "Adab Sebelum Ilmu."}, {"isi": "Shalat berjamaah, dzikir pagi-petang, dan tilawah menjadi rutinitas setiap hari di asrama.", "judul": "Lingkungan Islami."}], "biaya_ringan": "Uang pangkal dapat dicicil [3 kali] dalam setahun. Tersedia beasiswa untuk santri berprestasi dan penghafal Al-Qur'an. [Sesuaikan]"}$isi$::jsonb) on conflict (kunci) do nothing;
insert into public.konten (kunci, data) values ('fasilitas', $isi${"fasilitas": [], "ekstrakurikuler": []}$isi$::jsonb) on conflict (kunci) do nothing;
insert into public.konten (kunci, data) values ('guru', $isi${"daftar": [{"foto": "", "nama": "[Nama Kepala SMP]", "jabatan": "Kepala SMP", "kategori": "Guru"}, {"foto": "", "nama": "[Nama Kepala SMA]", "jabatan": "Kepala SMA", "kategori": "Guru"}, {"foto": "", "nama": "[Nama Guru]", "jabatan": "Wakasek Kurikulum", "kategori": "Guru"}, {"foto": "", "nama": "[Nama Guru]", "jabatan": "Wakasek Kesiswaan", "kategori": "Guru"}, {"foto": "", "nama": "[Nama Ustadzah]", "jabatan": "Koordinator Tahfidz", "kategori": "Guru"}, {"foto": "", "nama": "[Nama Guru]", "jabatan": "Guru Bahasa Arab", "kategori": "Guru"}, {"foto": "", "nama": "[Nama Guru]", "jabatan": "Guru Matematika", "kategori": "Guru"}, {"foto": "", "nama": "[Nama Guru]", "jabatan": "Guru Bahasa Inggris", "kategori": "Guru"}, {"foto": "", "nama": "[Nama Guru]", "jabatan": "Guru IPA", "kategori": "Guru"}, {"foto": "", "nama": "[Nama Guru]", "jabatan": "Guru Fiqih & Aqidah", "kategori": "Guru"}, {"foto": "", "nama": "[Nama Guru]", "jabatan": "Guru Bahasa Indonesia", "kategori": "Guru"}, {"foto": "", "nama": "[Nama Ustadzah]", "jabatan": "Musyrif Asrama", "kategori": "Tenaga Kependidikan"}]}$isi$::jsonb) on conflict (kunci) do nothing;
insert into public.konten (kunci, data) values ('struktur', $isi${"daftar": []}$isi$::jsonb) on conflict (kunci) do nothing;
insert into public.konten (kunci, data) values ('galeri', $isi${"daftar": []}$isi$::jsonb) on conflict (kunci) do nothing;
insert into public.konten (kunci, data) values ('testimoni', $isi${"daftar": []}$isi$::jsonb) on conflict (kunci) do nothing;
insert into public.konten (kunci, data) values ('video', $isi${"daftar": []}$isi$::jsonb) on conflict (kunci) do nothing;
insert into public.konten (kunci, data) values ('download', $isi${"daftar": [{"file": "", "judul": "Kalender Akademik 2026/2027", "kategori": "Akademik"}, {"file": "", "judul": "Brosur PPDB 2027/2028", "kategori": "PPDB"}, {"file": "/assets/logo-512.png", "judul": "Logo Imam As-Syafi'i Sengkang", "kategori": "Identitas"}]}$isi$::jsonb) on conflict (kunci) do nothing;

-- =====================================================================
--  PPDB ONLINE — akun calon santri, berkas, status seleksi, nilai tes,
--  tautan menu ke halaman Program Tahfizh & Program Takhassus, berkas syarat
--  lulus tes tahap akhir, tagihan pembayaran, dan grup WhatsApp Santri Baru
--  Cara pakai: Supabase → SQL Editor → New query → tempel SELURUH isi file
--  ini → klik RUN. Aman dijalankan ulang. Tidak perlu mengubah apa pun.
-- =====================================================================

-- ---------- 1. Data pendaftar (satu baris per akun calon santri) ----------
create sequence if not exists public.pendaftar_urut;

create table if not exists public.pendaftar (
  id                uuid primary key references auth.users on delete cascade,
  nomor             text unique,
  email             text,
  nama              text not null default '',
  no_wa             text not null default '',
  bukti_bayar       text not null default '',
  status_bayar      text not null default 'belum'
                    check (status_bayar in ('belum', 'menunggu', 'diterima', 'ditolak')),
  jenjang           text not null default '',
  program           text not null default '',
  biodata           jsonb not null default '{}'::jsonb,
  biodata_lengkap   boolean not null default false,
  wawancara         jsonb not null default '{}'::jsonb,
  wawancara_lengkap boolean not null default false,
  gabung_grup       boolean not null default false,
  surat_sehat       text not null default '',
  tes_awal          text not null default 'belum' check (tes_awal in ('belum', 'lulus', 'tidak_lulus')),
  tes_akhir         text not null default 'belum' check (tes_akhir in ('belum', 'lulus', 'tidak_lulus')),
  kelulusan         text not null default 'belum' check (kelulusan in ('belum', 'lulus', 'tidak_lulus', 'cadangan')),
  pesan_panitia     text not null default '',
  dibuat            timestamptz not null default now(),
  diubah            timestamptz not null default now()
);
-- Ditandai otomatis saat calon santri yang lulus membuka link Grup WA Santri Baru
alter table public.pendaftar add column if not exists gabung_santri_baru boolean not null default false;

-- Calon santri hanya boleh mengubah isiannya sendiri; status seleksi hanya diubah panitia.
create or replace function public.jaga_pendaftar() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  panitia boolean := public.boleh('pendaftar');
begin
  if tg_op = 'INSERT' then
    if new.nomor is null or new.nomor = '' then
      new.nomor := 'PPDB-' || to_char(now() at time zone 'Asia/Makassar', 'YY') || '-' || lpad(nextval('public.pendaftar_urut')::text, 4, '0');
    end if;
    if not panitia then
      new.status_bayar := case when coalesce(new.bukti_bayar, '') <> '' then 'menunggu' else 'belum' end;
      new.tes_awal := 'belum'; new.tes_akhir := 'belum'; new.kelulusan := 'belum'; new.pesan_panitia := '';
      new.gabung_santri_baru := false;
    end if;
    new.dibuat := now(); new.diubah := now();
    return new;
  end if;
  -- UPDATE
  new.id := old.id; new.nomor := old.nomor; new.dibuat := old.dibuat;
  if not panitia then
    new.email := old.email;
    new.tes_awal := old.tes_awal; new.tes_akhir := old.tes_akhir;
    new.kelulusan := old.kelulusan; new.pesan_panitia := old.pesan_panitia;
    -- Tanda grup Santri Baru hanya untuk yang lulus tahap akhir (dan tidak cadangan/tidak lulus)
    if not (old.kelulusan = 'lulus' or (old.tes_akhir = 'lulus' and old.kelulusan = 'belum')) then
      new.gabung_santri_baru := old.gabung_santri_baru;
    end if;
    -- Bukti bayar yang sudah diterima tidak bisa diganti; bukti baru menunggu pemeriksaan
    if old.status_bayar = 'diterima' then
      new.bukti_bayar := old.bukti_bayar; new.status_bayar := 'diterima';
    elsif new.bukti_bayar is distinct from old.bukti_bayar and coalesce(new.bukti_bayar, '') <> '' then
      new.status_bayar := 'menunggu';
    else
      new.status_bayar := old.status_bayar;
    end if;
    -- Setelah kelulusan diumumkan, data tidak bisa diubah lagi oleh calon santri
    if old.kelulusan <> 'belum' then
      new.jenjang := old.jenjang; new.program := old.program;
      new.biodata := old.biodata; new.biodata_lengkap := old.biodata_lengkap;
      new.wawancara := old.wawancara; new.wawancara_lengkap := old.wawancara_lengkap;
      new.surat_sehat := old.surat_sehat;
    end if;
  end if;
  new.diubah := now();
  return new;
end $$;

drop trigger if exists jaga_pendaftar on public.pendaftar;
create trigger jaga_pendaftar before insert or update on public.pendaftar
  for each row execute function public.jaga_pendaftar();

-- ---------- 2. Akun baru: calon santri → pendaftar, staf → profil ----------
-- (Menggantikan versi sebelumnya. Akun pertama staf tetap otomatis menjadi Admin.)
create or replace function public.buat_profil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.raw_user_meta_data->>'jenis', '') = 'pendaftar' then
    insert into public.pendaftar (id, email, nama, no_wa)
    values (new.id, new.email, left(coalesce(new.raw_user_meta_data->>'nama', ''), 120),
            left(coalesce(new.raw_user_meta_data->>'no_wa', ''), 30))
    on conflict (id) do nothing;
    return new;
  end if;
  insert into public.profil (id, email, nama, peran)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'nama', ''),
          case when (select count(*) from public.profil) = 0 then 'admin' else 'menunggu' end)
  on conflict (id) do nothing;
  return new;
end $$;

-- Hak akses "pendaftar" (melihat & mengelola data pendaftar) dibuka admin lewat
-- Panel Admin → Peran & Hak Akses → kolom "Pendaftar PPDB". Admin selalu boleh.

-- ---------- 3. Pengaturan rahasia PPDB (link grup WhatsApp) ----------
create table if not exists public.ppdb_rahasia (
  id      int primary key default 1 check (id = 1),
  grup_wa jsonb not null default '[]'::jsonb,
  diubah  timestamptz not null default now()
);
insert into public.ppdb_rahasia (id) values (1) on conflict (id) do nothing;

-- ---------- 3b. Akun panitia per program (mis. Ketua Panitia PPDB khusus Program Tahfizh) ----------
-- Admin mengatur "Program" setiap akun di Panel Admin → Pengguna. Kosong = semua program.
-- Akun berprogram hanya melihat pendaftar program itu (ditambah pendaftar yang belum memilih program).
alter table public.profil add column if not exists program_ppdb text not null default '';
alter table public.profil drop constraint if exists profil_program_ppdb_cek;
alter table public.profil add constraint profil_program_ppdb_cek check (program_ppdb in ('', 'tahfizh', 'takhassus'));

create or replace function public.kode_program(p text) returns text
language sql immutable as $$
  select case when coalesce(p, '') ilike '%takh%' then 'takhassus' when coalesce(p, '') ilike '%tahf%' then 'tahfizh' else '' end
$$;
-- Program akun yang sedang masuk ('' = semua program; Admin selalu semua program)
create or replace function public.program_saya() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select case when '*' = any(r.akses) then '' else p.program_ppdb end
    from public.profil p join public.peran r on r.kode = p.peran where p.id = auth.uid()), '')
$$;
create or replace function public.boleh_program(p_program text) returns boolean
language sql stable set search_path = public as $$
  select public.program_saya() = '' or public.kode_program(p_program) in ('', public.program_saya())
$$;
create or replace function public.panitia_program(p_program text) returns boolean
language sql stable set search_path = public as $$
  select public.boleh('pendaftar') and public.boleh_program(p_program)
$$;
-- Panitia semua program: boleh mengubah pengaturan bersama (komponen nilai, batas lulus, berkas syarat)
create or replace function public.panitia_pusat() returns boolean
language sql stable set search_path = public as $$
  select public.boleh('pendaftar') and public.program_saya() = ''
$$;
create or replace function public.panitia_untuk(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.boleh('pendaftar') and (public.program_saya() = '' or exists (
    select 1 from public.pendaftar p where p.id = p_id and public.boleh_program(p.program)))
$$;
create or replace function public.penilai_untuk(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select (public.boleh('pendaftar') or public.boleh('nilai_ppdb')) and (public.program_saya() = '' or exists (
    select 1 from public.pendaftar p where p.id = p_id and public.boleh_program(p.program)))
$$;
-- Berkas di bucket "ppdb" disimpan di folder <id pendaftar>/...
create or replace function public.panitia_berkas(p_nama text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  f text := split_part(coalesce(p_nama, ''), '/', 1);
begin
  if not public.boleh('pendaftar') then return false; end if;
  if public.program_saya() = '' then return true; end if;
  if f !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then return false; end if;
  return public.panitia_untuk(f::uuid);
end $$;

-- Peran siap pakai: atur programnya per akun di Pengguna
insert into public.peran (kode, nama, akses, urutan) values ('ketua_ppdb', 'Ketua Panitia PPDB', array['pendaftar', 'nilai_ppdb'], 25)
on conflict (kode) do nothing;

-- ---------- 4. Keamanan (Row Level Security) ----------
alter table public.pendaftar enable row level security;
alter table public.ppdb_rahasia enable row level security;
revoke all on public.pendaftar, public.ppdb_rahasia from anon;
grant select, insert, update, delete on public.pendaftar to authenticated;
grant select, insert, update on public.ppdb_rahasia to authenticated;
grant usage on sequence public.pendaftar_urut to authenticated;

drop policy if exists "pendaftar dibaca" on public.pendaftar;
create policy "pendaftar dibaca" on public.pendaftar for select to authenticated
  using (id = auth.uid() or public.panitia_program(program));
drop policy if exists "pendaftar ditambah" on public.pendaftar;
create policy "pendaftar ditambah" on public.pendaftar for insert to authenticated
  with check ((id = auth.uid() and coalesce(auth.jwt()->'user_metadata'->>'jenis', '') = 'pendaftar') or public.panitia_program(program));
drop policy if exists "pendaftar diubah" on public.pendaftar;
create policy "pendaftar diubah" on public.pendaftar for update to authenticated
  using (id = auth.uid() or public.panitia_program(program)) with check (id = auth.uid() or public.panitia_program(program));
drop policy if exists "pendaftar dihapus panitia" on public.pendaftar;
create policy "pendaftar dihapus panitia" on public.pendaftar for delete to authenticated
  using (public.panitia_program(program));

-- Link grup WA hanya terlihat oleh panitia dan calon santri yang sudah mengisi wawancara
drop policy if exists "rahasia dibaca" on public.ppdb_rahasia;
create policy "rahasia dibaca" on public.ppdb_rahasia for select to authenticated
  using (public.boleh('pendaftar') or exists (
    select 1 from public.pendaftar p where p.id = auth.uid() and p.wawancara_lengkap));
drop policy if exists "rahasia diubah panitia" on public.ppdb_rahasia;
create policy "rahasia diubah panitia" on public.ppdb_rahasia for update to authenticated
  using (public.boleh('pendaftar')) with check (public.boleh('pendaftar'));
drop policy if exists "rahasia ditambah panitia" on public.ppdb_rahasia;
create policy "rahasia ditambah panitia" on public.ppdb_rahasia for insert to authenticated
  with check (public.boleh('pendaftar'));

-- ---------- 5. Berkas pendaftar (privat: bukti bayar, surat kesehatan) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ppdb', 'ppdb', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "ppdb diunggah pemilik" on storage.objects;
create policy "ppdb diunggah pemilik" on storage.objects for insert to authenticated
  with check (bucket_id = 'ppdb' and (storage.foldername(name))[1] = auth.uid()::text
    and exists (select 1 from public.pendaftar p where p.id = auth.uid()));
drop policy if exists "ppdb dibaca pemilik atau panitia" on storage.objects;
create policy "ppdb dibaca pemilik atau panitia" on storage.objects for select to authenticated
  using (bucket_id = 'ppdb' and ((storage.foldername(name))[1] = auth.uid()::text or public.panitia_berkas(name)));
drop policy if exists "ppdb dihapus panitia" on storage.objects;
create policy "ppdb dihapus panitia" on storage.objects for delete to authenticated
  using (bucket_id = 'ppdb' and public.panitia_berkas(name));

-- ---------- 6. Nilai tes calon santri (panitia & penguji; tidak terlihat oleh calon santri) ----------
-- Komponen nilai (Sholat, Tajwid, dst.) bisa ditambah/dihapus dari panel admin → Pendaftar PPDB → Rekap Nilai.
create table if not exists public.ppdb_penilaian (
  id          int primary key default 1 check (id = 1),
  komponen    jsonb not null default '[]'::jsonb,
  batas_lulus numeric,
  diubah      timestamptz not null default now()
);
insert into public.ppdb_penilaian (id, komponen) values (1, $komponen$[
  {"kode": "sholat",   "nama": "Sholat",             "jenis": "Nilai",  "maks": 100, "satuan": "",     "keterangan": "", "catatan": false, "bobot": 1},
  {"kode": "tajwid",   "nama": "Tajwid",             "jenis": "Nilai",  "maks": 100, "satuan": "",     "keterangan": "", "catatan": true,  "bobot": 1},
  {"kode": "hafalan",  "nama": "Pencapaian Hafalan", "jenis": "Jumlah", "maks": 13,  "satuan": "ayat", "materi": "QS. Al-Jumu'ah ayat 1-8", "keterangan": "", "catatan": false, "bobot": 1},
  {"kode": "tahfizh",  "nama": "Tahfizh",            "jenis": "Nilai",  "maks": 100, "satuan": "",     "keterangan": "", "catatan": false, "bobot": 1},
  {"kode": "akademik", "nama": "Akademik",           "jenis": "Nilai",  "maks": 100, "satuan": "",     "keterangan": "", "catatan": false, "bobot": 1},
  {"kode": "wawancara", "nama": "Wawancara",          "jenis": "Nilai",  "maks": 100, "satuan": "",     "keterangan": "Wawancara calon santri dan orang tua", "catatan": true, "bobot": 1}
]$komponen$::jsonb) on conflict (id) do nothing;

create table if not exists public.pendaftar_nilai (
  id      uuid primary key references public.pendaftar(id) on delete cascade,
  nilai   jsonb not null default '{}'::jsonb,   -- { kode_komponen: angka }
  catatan jsonb not null default '{}'::jsonb,   -- { kode_komponen: teks }
  penilai text not null default '',
  diubah  timestamptz not null default now()
);

alter table public.ppdb_penilaian enable row level security;
alter table public.pendaftar_nilai enable row level security;
revoke all on public.ppdb_penilaian, public.pendaftar_nilai from anon;
grant select, insert, update on public.ppdb_penilaian to authenticated;
grant select, insert, update, delete on public.pendaftar_nilai to authenticated;
-- Hak akses "Input Nilai SPMB" (kode nilai_ppdb): penguji boleh mengisi nilai tanpa melihat biodata,
-- berkas, atau status pendaftar. Pengaturan komponen nilai tetap hanya untuk panitia (akses Pendaftar PPDB).
drop policy if exists "penilaian panitia" on public.ppdb_penilaian;
drop policy if exists "penilaian dibaca" on public.ppdb_penilaian;
create policy "penilaian dibaca" on public.ppdb_penilaian for select to authenticated
  using (public.boleh('pendaftar') or public.boleh('nilai_ppdb'));
drop policy if exists "penilaian ditambah panitia" on public.ppdb_penilaian;
create policy "penilaian ditambah panitia" on public.ppdb_penilaian for insert to authenticated
  with check (public.panitia_pusat());
drop policy if exists "penilaian diubah panitia" on public.ppdb_penilaian;
create policy "penilaian diubah panitia" on public.ppdb_penilaian for update to authenticated
  using (public.panitia_pusat()) with check (public.panitia_pusat());
drop policy if exists "nilai panitia" on public.pendaftar_nilai;
drop policy if exists "nilai dibaca" on public.pendaftar_nilai;
create policy "nilai dibaca" on public.pendaftar_nilai for select to authenticated
  using (public.penilai_untuk(id));
drop policy if exists "nilai diisi" on public.pendaftar_nilai;
create policy "nilai diisi" on public.pendaftar_nilai for insert to authenticated
  with check (public.penilai_untuk(id));
drop policy if exists "nilai diubah" on public.pendaftar_nilai;
create policy "nilai diubah" on public.pendaftar_nilai for update to authenticated
  using (public.penilai_untuk(id)) with check (public.penilai_untuk(id));
drop policy if exists "nilai dihapus panitia" on public.pendaftar_nilai;
create policy "nilai dihapus panitia" on public.pendaftar_nilai for delete to authenticated
  using (public.panitia_untuk(id));

-- Daftar peserta tes untuk penguji: hanya nomor, nama, dan pilihan sekolah (tanpa biodata/kontak/berkas)
create or replace function public.peserta_tes()
returns table (id uuid, nomor text, nama text, jenjang text, program text, status_bayar text, wawancara_lengkap boolean, dibuat timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.nomor, p.nama, p.jenjang, p.program, p.status_bayar, p.wawancara_lengkap, p.dibuat
  from public.pendaftar p
  where (public.boleh('pendaftar') or public.boleh('nilai_ppdb')) and public.boleh_program(p.program)
  order by p.dibuat;
$$;
revoke all on function public.peserta_tes() from public, anon;
grant execute on function public.peserta_tes() to authenticated;

-- Peran siap pakai untuk guru penguji (ubah atau hapus di panel admin → Peran & Hak Akses)
insert into public.peran (kode, nama, akses, urutan) values ('penguji', 'Tim Penilai PPDB', array['nilai_ppdb'], 30)
on conflict (kode) do nothing;

-- ---------- 7. Menu website: tambahkan halaman Program Tahfizh & Program Takhassus ----------
-- Dua tautan ditambahkan di bagian atas submenu "Sekolah" (hanya sekali; isi menu lainnya tidak diubah).
update public.konten k
set data = jsonb_set(k.data, '{daftar}', (
      select jsonb_agg(case when e->>'link' = '/sekolah.html'
        then jsonb_set(e, '{sub}', $menu$[
          {"link": "/program-tahfizh.html", "judul": "Program Tahfizh"},
          {"link": "/program-takhassus.html", "judul": "Program Takhassus"}
        ]$menu$::jsonb || coalesce(e->'sub', '[]'::jsonb))
        else e end order by t.i)
      from jsonb_array_elements(k.data->'daftar') with ordinality as t(e, i))),
    diubah = now()
where k.kunci = 'menu'
  and jsonb_typeof(k.data->'daftar') = 'array'
  and position('/program-tahfizh.html' in k.data::text) = 0
  and exists (select 1 from jsonb_array_elements(k.data->'daftar') x where x->>'link' = '/sekolah.html');

-- ---------- 8. Berkas syarat lulus Tes Tahap Akhir (langkah 09) dan tagihan pembayaran ----------
-- Daftar berkas bisa ditambah/dihapus di panel admin → Pendaftar PPDB → Berkas & tagihan.
-- Jenis "Pembayaran": panitia mencatat nominal yang dibayar; jika belum lunas, sisanya tetap tercatat
-- di tabel tagihan (dipakai juga oleh modul keuangan/akunting nanti).
create table if not exists public.ppdb_syarat (
  id     int primary key default 1 check (id = 1),
  berkas jsonb not null default '[]'::jsonb,
  diubah timestamptz not null default now()
);
insert into public.ppdb_syarat (id, berkas) values (1, $berkas$[
  {"kode": "kesehatan", "nama": "Surat Hasil Pemeriksaan Kesehatan", "jenis": "Berkas", "wajib": true, "format": "",
   "keterangan": "Unduh format surat, minta dokter/puskesmas mengisinya, lalu unggah foto atau scan surat yang sudah ditandatangani."},
  {"kode": "bayar_administrasi", "nama": "Bukti Bayar Administrasi", "jenis": "Pembayaran", "wajib": true, "format": "", "biaya_smp": 0, "biaya_sma": 0,
   "keterangan": "Transfer biaya administrasi ke rekening sekolah, lalu unggah bukti transfer. Jika belum bisa membayar penuh, sisanya dicatat sebagai tagihan."},
  {"kode": "pernyataan", "nama": "Surat Pernyataan Menaati Peraturan Sekolah", "jenis": "Berkas", "wajib": true, "format": "",
   "keterangan": "Unduh format surat pernyataan, cetak, isi, dan tanda tangani, lalu unggah foto atau scan-nya."}
]$berkas$::jsonb) on conflict (id) do nothing;

create table if not exists public.pendaftar_berkas (
  pendaftar uuid not null references public.pendaftar(id) on delete cascade,
  kode      text not null,                         -- kode berkas di ppdb_syarat
  berkas    text not null default '',              -- jalur file di bucket "ppdb"
  status    text not null default 'menunggu' check (status in ('menunggu', 'diterima', 'ditolak')),
  catatan   text not null default '',              -- alasan penolakan dari panitia
  pemeriksa text not null default '',
  diunggah  timestamptz not null default now(),
  diperiksa timestamptz,
  primary key (pendaftar, kode)
);

create table if not exists public.tagihan (
  id      bigint generated by default as identity primary key,
  akun    uuid not null references auth.users on delete cascade,   -- akun calon santri (nanti: santri)
  kode    text not null,                                           -- mis. bayar_administrasi
  nama    text not null default '',
  jumlah  numeric(14, 0) not null default 0 check (jumlah >= 0),   -- total yang harus dibayar
  dibayar numeric(14, 0) not null default 0 check (dibayar >= 0),  -- dihitung otomatis dari tabel pembayaran
  sisa    numeric(14, 0) generated always as (greatest(jumlah - dibayar, 0)) stored,
  status  text generated always as (case when dibayar >= jumlah then 'lunas' when dibayar > 0 then 'sebagian' else 'belum' end) stored,
  sumber  text not null default 'ppdb',
  dibuat  timestamptz not null default now(),
  diubah  timestamptz not null default now(),
  unique (akun, kode)
);

create table if not exists public.pembayaran (
  id           bigint generated by default as identity primary key,
  tagihan      bigint not null references public.tagihan(id) on delete cascade,
  jumlah       numeric(14, 0) not null check (jumlah > 0),
  bukti        text not null default '',                           -- jalur bukti transfer di bucket "ppdb"
  tanggal      date not null default ((now() at time zone 'Asia/Makassar')::date),
  dicatat_oleh text not null default '',
  dibuat       timestamptz not null default now(),
  unique (tagihan, bukti)
);

-- Surat kesehatan yang diunggah sebelum fitur ini ada → jadi berkas "kesehatan"
insert into public.pendaftar_berkas (pendaftar, kode, berkas, status)
select p.id, 'kesehatan', p.surat_sehat, 'menunggu' from public.pendaftar p where p.surat_sehat <> ''
on conflict (pendaftar, kode) do nothing;

-- Calon santri hanya boleh mengunggah/mengganti berkasnya sendiri; status & catatan hanya diubah panitia.
create or replace function public.jaga_berkas() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  p public.pendaftar;
  staf text;
begin
  if auth.uid() is null or public.boleh('pendaftar') then
    if tg_op = 'INSERT' or new.status is distinct from old.status then
      new.diperiksa := case when new.status = 'menunggu' then null else now() end;
      select coalesce(nullif(nama, ''), email, '') into staf from public.profil where id = auth.uid();
      if new.status <> 'menunggu' then new.pemeriksa := coalesce(staf, new.pemeriksa); end if;
    end if;
    -- Penerimaan bukti bayar dibatalkan → catatan pembayarannya ikut dihapus
    if tg_op = 'UPDATE' and old.status = 'diterima' and (new.status <> 'diterima' or new.berkas <> old.berkas) then
      delete from public.pembayaran b using public.tagihan t
      where b.tagihan = t.id and t.akun = old.pendaftar and t.kode = old.kode and b.bukti = old.berkas;
    end if;
    return new;
  end if;
  select * into p from public.pendaftar where id = new.pendaftar;
  if p.id is null or p.id <> auth.uid() then raise exception 'Akses ditolak.'; end if;
  if p.tes_awal <> 'lulus' then raise exception 'Berkas tahap akhir baru bisa diunggah setelah lulus Tes Tahap Awal.'; end if;
  if p.tes_akhir <> 'belum' or p.kelulusan <> 'belum' then raise exception 'Berkas sudah dikunci karena hasil Tes Tahap Akhir sudah keluar.'; end if;
  if tg_op = 'UPDATE' then
    if old.status = 'diterima' then raise exception 'Berkas ini sudah diterima panitia dan tidak bisa diganti.'; end if;
    new.pendaftar := old.pendaftar; new.kode := old.kode;
  end if;
  if coalesce(new.berkas, '') = '' or split_part(new.berkas, '/', 1) <> auth.uid()::text then raise exception 'Berkas tidak valid.'; end if;
  if not exists (select 1 from public.ppdb_syarat s, jsonb_array_elements(s.berkas) e where s.id = 1 and e->>'kode' = new.kode) then
    raise exception 'Jenis berkas ini tidak lagi diminta panitia. Muat ulang halaman.';
  end if;
  new.status := 'menunggu'; new.catatan := ''; new.pemeriksa := ''; new.diunggah := now(); new.diperiksa := null;
  return new;
end $$;
drop trigger if exists jaga_berkas on public.pendaftar_berkas;
create trigger jaga_berkas before insert or update on public.pendaftar_berkas
  for each row execute function public.jaga_berkas();

-- Total "dibayar" di tagihan selalu = jumlah semua pembayaran
create or replace function public.hitung_tagihan() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.tagihan t
  set dibayar = coalesce((select sum(b.jumlah) from public.pembayaran b where b.tagihan = t.id), 0), diubah = now()
  where t.id in (new.tagihan, old.tagihan);
  return null;
end $$;
drop trigger if exists hitung_tagihan on public.pembayaran;
create trigger hitung_tagihan after insert or update or delete on public.pembayaran
  for each row execute function public.hitung_tagihan();

-- Panitia menerima bukti bayar: catat total biaya & nominal yang dibayar, sisa otomatis jadi tagihan
create or replace function public.terima_pembayaran_ppdb(p_pendaftar uuid, p_kode text, p_total numeric, p_dibayar numeric)
returns public.tagihan
language plpgsql security definer set search_path = public as $$
declare
  b public.pendaftar_berkas;
  t public.tagihan;
  nama_item text;
  staf text;
begin
  if not public.panitia_untuk(p_pendaftar) then raise exception 'Akses ditolak.'; end if;
  if p_total is null or p_total < 0 then raise exception 'Total biaya harus diisi.'; end if;
  if p_dibayar is null or p_dibayar <= 0 then raise exception 'Nominal yang dibayar harus lebih dari 0.'; end if;
  select * into b from public.pendaftar_berkas where pendaftar = p_pendaftar and kode = p_kode;
  if b.pendaftar is null or b.berkas = '' then raise exception 'Bukti bayar belum diunggah.'; end if;
  select e->>'nama' into nama_item from public.ppdb_syarat s, jsonb_array_elements(s.berkas) e
  where s.id = 1 and e->>'kode' = p_kode and e->>'jenis' = 'Pembayaran' limit 1;
  if nama_item is null then raise exception 'Berkas ini bukan jenis Pembayaran.'; end if;
  select coalesce(nullif(nama, ''), email, '') into staf from public.profil where id = auth.uid();
  insert into public.tagihan (akun, kode, nama, jumlah) values (p_pendaftar, p_kode, coalesce(nama_item, p_kode), round(p_total))
  on conflict (akun, kode) do update set jumlah = excluded.jumlah, nama = excluded.nama, diubah = now()
  returning * into t;
  insert into public.pembayaran (tagihan, jumlah, bukti, dicatat_oleh) values (t.id, round(p_dibayar), b.berkas, coalesce(staf, ''))
  on conflict (tagihan, bukti) do update set jumlah = excluded.jumlah, dicatat_oleh = excluded.dicatat_oleh;
  update public.pendaftar_berkas set status = 'diterima', catatan = '' where pendaftar = p_pendaftar and kode = p_kode;
  select * into t from public.tagihan where id = t.id;
  return t;
end $$;
revoke all on function public.terima_pembayaran_ppdb(uuid, text, numeric, numeric) from public, anon;
grant execute on function public.terima_pembayaran_ppdb(uuid, text, numeric, numeric) to authenticated;

alter table public.ppdb_syarat enable row level security;
alter table public.pendaftar_berkas enable row level security;
alter table public.tagihan enable row level security;
alter table public.pembayaran enable row level security;
revoke all on public.ppdb_syarat, public.pendaftar_berkas, public.tagihan, public.pembayaran from anon;
grant select, insert, update on public.ppdb_syarat to authenticated;
grant select, insert, update, delete on public.pendaftar_berkas, public.tagihan, public.pembayaran to authenticated;

drop policy if exists "syarat dibaca" on public.ppdb_syarat;
create policy "syarat dibaca" on public.ppdb_syarat for select to authenticated using (true);
drop policy if exists "syarat ditambah panitia" on public.ppdb_syarat;
create policy "syarat ditambah panitia" on public.ppdb_syarat for insert to authenticated
  with check (public.panitia_pusat());
drop policy if exists "syarat diubah panitia" on public.ppdb_syarat;
create policy "syarat diubah panitia" on public.ppdb_syarat for update to authenticated
  using (public.panitia_pusat()) with check (public.panitia_pusat());

drop policy if exists "berkas dibaca" on public.pendaftar_berkas;
create policy "berkas dibaca" on public.pendaftar_berkas for select to authenticated
  using (pendaftar = auth.uid() or public.panitia_untuk(pendaftar));
drop policy if exists "berkas diunggah" on public.pendaftar_berkas;
create policy "berkas diunggah" on public.pendaftar_berkas for insert to authenticated
  with check (pendaftar = auth.uid() or public.panitia_untuk(pendaftar));
drop policy if exists "berkas diubah" on public.pendaftar_berkas;
create policy "berkas diubah" on public.pendaftar_berkas for update to authenticated
  using (pendaftar = auth.uid() or public.panitia_untuk(pendaftar)) with check (pendaftar = auth.uid() or public.panitia_untuk(pendaftar));
drop policy if exists "berkas dihapus panitia" on public.pendaftar_berkas;
create policy "berkas dihapus panitia" on public.pendaftar_berkas for delete to authenticated
  using (public.panitia_untuk(pendaftar));

drop policy if exists "tagihan dibaca" on public.tagihan;
create policy "tagihan dibaca" on public.tagihan for select to authenticated
  using (akun = auth.uid() or public.panitia_untuk(akun));
drop policy if exists "tagihan dikelola panitia" on public.tagihan;
create policy "tagihan dikelola panitia" on public.tagihan for all to authenticated
  using (public.panitia_untuk(akun)) with check (public.panitia_untuk(akun));

drop policy if exists "pembayaran dibaca" on public.pembayaran;
create policy "pembayaran dibaca" on public.pembayaran for select to authenticated
  using (exists (select 1 from public.tagihan t where t.id = pembayaran.tagihan and (t.akun = auth.uid() or public.panitia_untuk(t.akun))));
drop policy if exists "pembayaran dikelola panitia" on public.pembayaran;
create policy "pembayaran dikelola panitia" on public.pembayaran for all to authenticated
  using (exists (select 1 from public.tagihan t where t.id = pembayaran.tagihan and public.panitia_untuk(t.akun)))
  with check (exists (select 1 from public.tagihan t where t.id = pembayaran.tagihan and public.panitia_untuk(t.akun)));

-- Teks bawaan langkah 09 di dashboard calon santri (hanya diganti jika belum pernah diubah)
update public.konten k
set data = jsonb_set(k.data, '{online,info_tes_akhir}', to_jsonb('Tes Tahap Akhir hanya untuk calon santri yang lulus Tes Tahap Awal: pemeriksaan hasil kesehatan serta wawancara calon santri dan ibu calon santri. Lengkapi berkas syarat lulus di bawah ini: unduh formatnya (jika ada), isi, lalu unggah.'::text)),
    diubah = now()
where k.kunci = 'ppdb'
  and k.data->'online'->>'info_tes_akhir' = 'Tes Tahap Akhir hanya untuk calon santri yang lulus Tes Tahap Awal: pemeriksaan hasil kesehatan serta wawancara calon santri dan ibu calon santri. Unggah surat hasil pemeriksaan kesehatan di bawah ini.';

-- ---------- 9. Grup WhatsApp Santri Baru (otomatis tampil setelah lulus Tes Tahap Akhir) ----------
-- Panitia mengisi link grup di Panel Admin → Pendaftar PPDB (bisa per program dan per jenjang).
-- Link hanya bisa dibaca calon santri lewat fungsi grup_santri_baru(), dan hanya yang cocok
-- dengan program/jenjangnya, setelah ia lulus Tes Tahap Akhir atau dinyatakan LULUS.
create table if not exists public.ppdb_grup_lulus (
  id     int primary key default 1 check (id = 1),
  grup   jsonb not null default '[]'::jsonb,
  diubah timestamptz not null default now()
);
insert into public.ppdb_grup_lulus (id) values (1) on conflict (id) do nothing;
alter table public.ppdb_grup_lulus enable row level security;
revoke all on public.ppdb_grup_lulus from anon;
grant select, insert, update on public.ppdb_grup_lulus to authenticated;

drop policy if exists "grup lulus dibaca panitia" on public.ppdb_grup_lulus;
create policy "grup lulus dibaca panitia" on public.ppdb_grup_lulus for select to authenticated
  using (public.boleh('pendaftar'));
drop policy if exists "grup lulus diubah panitia" on public.ppdb_grup_lulus;
create policy "grup lulus diubah panitia" on public.ppdb_grup_lulus for update to authenticated
  using (public.boleh('pendaftar')) with check (public.boleh('pendaftar'));
drop policy if exists "grup lulus ditambah panitia" on public.ppdb_grup_lulus;
create policy "grup lulus ditambah panitia" on public.ppdb_grup_lulus for insert to authenticated
  with check (public.boleh('pendaftar'));

-- Panitia khusus satu program hanya bisa mengubah grup programnya sendiri
create or replace function public.jaga_grup_lulus() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  p text := public.program_saya();
  lama jsonb := '[]'::jsonb;
begin
  new.id := 1;
  if new.grup is null or jsonb_typeof(new.grup) <> 'array' then raise exception 'Daftar grup tidak valid.'; end if;
  if p <> '' then
    if tg_op = 'UPDATE' then lama := coalesce(old.grup, '[]'::jsonb);
    else lama := coalesce((select g.grup from public.ppdb_grup_lulus g where g.id = 1), '[]'::jsonb);
    end if;
    new.grup := coalesce((select jsonb_agg(e.v order by e.i) from jsonb_array_elements(lama) with ordinality e(v, i)
                           where coalesce(e.v->>'program', '') <> p), '[]'::jsonb)
             || coalesce((select jsonb_agg(e.v order by e.i) from jsonb_array_elements(new.grup) with ordinality e(v, i)
                           where coalesce(e.v->>'program', '') = p), '[]'::jsonb);
  end if;
  new.diubah := now();
  return new;
end $$;
drop trigger if exists jaga_grup_lulus on public.ppdb_grup_lulus;
create trigger jaga_grup_lulus before insert or update on public.ppdb_grup_lulus
  for each row execute function public.jaga_grup_lulus();

-- Link grup untuk calon santri yang sedang masuk (kosong jika belum lulus tahap akhir)
create or replace function public.grup_santri_baru() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('nama', coalesce(e.v->>'nama', ''), 'link', e.v->>'link') order by e.i), '[]'::jsonb)
  from public.pendaftar p
  cross join public.ppdb_grup_lulus g
  cross join lateral jsonb_array_elements(g.grup) with ordinality e(v, i)
  where p.id = auth.uid()
    and (p.kelulusan = 'lulus' or (p.tes_akhir = 'lulus' and p.kelulusan = 'belum'))
    and coalesce(e.v->>'program', '') in ('', public.kode_program(p.program))
    and coalesce(e.v->>'jenjang', '') in ('', p.jenjang)
    and coalesce(e.v->>'link', '') ~* '^https://(chat\.whatsapp\.com|wa\.me|whatsapp\.com)/'
$$;
revoke all on function public.grup_santri_baru() from public, anon;
grant execute on function public.grup_santri_baru() to authenticated;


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


-- =====================================================================
--  (Gabungan dari aplikasi-guru.sql)
-- =====================================================================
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


-- =====================================================================
--  (Gabungan dari kurikulum.sql)
-- =====================================================================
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


-- =====================================================================
--  (Gabungan dari kurikulum-akun.sql)
-- =====================================================================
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

