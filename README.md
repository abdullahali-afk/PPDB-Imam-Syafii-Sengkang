# Aplikasi PPDB Pesantren Al-Qur'an dan Bahasa Arab Imam As-Syafi'i Sengkang

Aplikasi Penerimaan Peserta Didik Baru (PPDB) online untuk **Pesantren Al-Qur'an dan Bahasa Arab Imam As-Syafi'i Sengkang**. Sistemnya disalin persis dari PPDB Online website SMP & SMA IT Darul Marhamah ABS (repo `SMP-SMA-IT-Darul-Marhamah-ABS`), dengan identitas sekolah, logo, dan alamat web sendiri. Kedua aplikasi terpisah: database, akun, dan data pendaftarnya tidak tercampur.

- Website & info PPDB: https://abdullahali-afk.github.io/PPDB-Imam-Syafii-Sengkang/
- **Calon santri** (buat akun, 10 langkah pendaftaran, pengumuman): `/pendaftaran/`
- **Panel Admin / Panitia / Tim Penilai**: `/admin/` (Pendaftar PPDB, Rekap nilai & kelulusan, Berkas & tagihan, Input Nilai SPMB, Pengguna, Peran & Hak Akses, Info PPDB, isi website)
- Pintu masuk semua akun (cocok dipasang di layar HP): `/aplikasi/`

Gratis: tampilan di GitHub Pages, database & login di Supabase (paket gratis).

## Memasang pertama kali (sekali saja, ±15 menit)

### 1. Database Supabase
1. Buka https://supabase.com → **New project** (nama bebas, mis. `ppdb-imam-syafii`; region **Southeast Asia (Singapore)**). Simpan password database-nya.
2. **SQL Editor → New query** → tempel seluruh isi `supabase/setup.sql` → **Run** (sudah termasuk `izin-akses.sql`, wajib untuk project Supabase baru).
3. **New query** lagi → tempel isi `supabase/akun-awal.sql`, **ganti** setiap `GANTI-PASSWORD-...` dengan password pilihan Anda → **Run**. Hasilnya tabel 5 akun (Admin, Ketua Panitia, Tim Penilai 1–3).
4. **Authentication → Sign In / Providers → Email**: pastikan **Allow new users to sign up** aktif, dan matikan **Confirm email** (email bawaan Supabase hanya terkirim ke anggota tim Supabase), lalu Save.
5. **Authentication → URL Configuration**: **Site URL** `https://abdullahali-afk.github.io/PPDB-Imam-Syafii-Sengkang/`, **Redirect URLs** tambahkan `https://abdullahali-afk.github.io/PPDB-Imam-Syafii-Sengkang/**`.
6. **Project Settings → API Keys**: salin **Project URL** dan **Publishable key** (diawali `sb_publishable_`), lalu isi ke `admin/konfigurasi.json`:
   ```json
   { "url": "https://xxxx.supabase.co", "anonKey": "sb_publishable_..." }
   ```
   (Publishable key memang aman ditaruh di website. Jangan pernah menaruh *secret key*.)

### 2. Website (GitHub Pages)
1. Repo ini → **Settings → General → Danger Zone → Change visibility → Public** (GitHub Pages gratis hanya untuk repo publik; repo tidak berisi password).
2. **Settings → Pages → Build and deployment**: Source **Deploy from a branch**, Branch **main** / **(root)** → Save. Tunggu 1–3 menit.
3. **Settings → Actions → General → Workflow permissions**: pilih **Read and write permissions** → Save (agar isi yang diubah di panel admin otomatis terbit).

### 3. Coba
- Buka `/admin/` → masuk dengan akun Admin → ganti isi **Data Sekolah & Kontak**, **Info PPDB** (biaya, rekening, gelombang, pertanyaan wawancara), **Logo & Nama Sekolah**, dan **Program & Kampus**. Isian bertanda `[...]` adalah contoh yang perlu diganti.
- Buka `/pendaftaran/` → buat akun calon santri percobaan → ikuti langkahnya.

## Program: SMP dan SMA
Sekolah ini tidak memakai program Tahfizh/Takhassus; programnya hanya **SMP** dan **SMA** (Panel Admin → Program & Kampus). Saklar per program (Tahfizh/Takhassus) dari aplikasi asal disembunyikan lewat `SATU_PROGRAM = true` di `admin/admin.js`; calon santri cukup memilih jenjang. Untuk kembali ke dua program, ubah menjadi `false` dan isi dua program di Panel Admin → Program & Kampus.

## Akun & peran
| Peran | Bisa apa |
|---|---|
| **Admin** | Semua menu: pendaftar, nilai, kelulusan, berkas & tagihan, pengguna, peran & hak akses, isi website |
| **Ketua Panitia PPDB** | Pendaftar PPDB (biodata, berkas, status bayar, kelulusan, ekspor) + Input Nilai. Bisa dibatasi per program di **Pengguna → Program PPDB** |
| **Tim Penilai PPDB** (kode `penguji`) | Hanya **Input Nilai SPMB**: melihat nomor, nama, pilihan sekolah peserta dan mengisi nilai (Sholat, Tajwid, Hafalan, Tahfizh, Akademik, Wawancara). Tidak melihat biodata/berkas dan tidak bisa mengubah kelulusan |
| Tim Media, Pegawai, Guru, Bidang Kurikulum | Peran tambahan bawaan (isi website & portal guru) |
| Calon santri | Akun dibuat sendiri di `/pendaftaran/` |

Akun tambahan: Panel Admin → **Pengguna** → buat akun (nama, email, password awal, peran). Komponen nilai, bobot, dan batas lulus: **Pendaftar PPDB → Rekap nilai & kelulusan → Pengaturan nilai**. Hak akses tiap peran: **Peran & Hak Akses**.

## Domain sendiri (opsional)
Jika nanti memakai domain sendiri (mis. `ppdb.imamsyafii-sengkang.sch.id`): buat file `CNAME` berisi domain itu, ubah `_config.yml` → `url: "https://domain-anda"` dan `baseurl: ""`, arahkan DNS (CNAME ke `abdullahali-afk.github.io`), lalu perbarui alamat di Supabase → URL Configuration.

## Rincian fitur PPDB
- Halaman calon santri: `/pendaftaran/` (`pendaftaran/index.html`, `assets/ppdb-online.js`, `assets/ppdb-online.css`). Calon santri membuat akun, lalu mengikuti 10 langkah: bayar registrasi (unggah bukti), pilih sekolah, biodata, wawancara, join grup WA, tes tahap awal, tes tahap akhir (unggah surat kesehatan), pengumuman kelulusan.
- Panitia: Panel Admin → **Pendaftar PPDB** (melihat berkas, biodata, wawancara, mengubah status, unduh CSV, link grup WA). Hak akses "Pendaftar PPDB" dibuka admin di **Peran & Hak Akses**.
- Pengaturan teks (biaya registrasi, info tes, pesan lulus, pertanyaan wawancara): Panel Admin → **Info PPDB** → bagian *PPDB Online*. Formulir biodata: `admin/ppdb-formulir.js`.
- Nilai tes: Panel Admin → Pendaftar PPDB → buka pendaftar → **Nilai tes** (Sholat, Tajwid + catatan, Pencapaian Hafalan, Tahfizh, Akademik). Tab **Rekap nilai & kelulusan**: atur komponen nilai (tambah/hapus/urutkan, bobot) dan batas lulus, urutkan tabel, unduh CSV, cetak, ubah kelulusan langsung di tabel, atau luluskan sekaligus yang mencapai batas. Nilai disimpan di tabel `pendaftar_nilai` dan hanya terlihat panitia dan penguji.
- Surah hafalan yang diujikan: Rekap nilai & kelulusan → **Pengaturan nilai** → komponen "Pencapaian Hafalan" → isian **Surah / ayat yang diujikan** dan **Nilai / jumlah maksimal**. Isian **Berlaku untuk jenjang** (Semua jenjang / SMP / SMA) dipakai jika materi tes SMP dan SMA berbeda.
- Berkas syarat lulus Tes Tahap Akhir (langkah 09): Pendaftar PPDB → tab **Berkas & tagihan** → **Pengaturan berkas syarat lulus**: tambah/hapus/urutkan berkas, unggah file format (Word/PDF) yang bisa diunduh calon santri, tandai wajib/tidak wajib. Bawaan: Surat Hasil Pemeriksaan Kesehatan, Bukti Bayar Administrasi (jenis Pembayaran, isi total biaya SMP/SMA), Surat Pernyataan Menaati Peraturan Pondok. Panitia memeriksa di halaman pendaftar (panel "09 · Berkas syarat lulus"): Terima, Tolak dengan alasan, atau untuk Pembayaran "Terima & catat pembayaran" (total + nominal dibayar). Jika belum lunas, sisanya tercatat di tabel `tagihan` (riwayat di `pembayaran`), siap dipakai modul keuangan nanti. Tab Berkas & tagihan juga menampilkan rekap per santri dan unduhan CSV tagihan. Data: `ppdb_syarat`, `pendaftar_berkas`, `tagihan`, `pembayaran`, fungsi `terima_pembayaran_ppdb()`.
- Penguji (guru yang mengisi nilai tes): Panel Admin → **Pengguna** → ubah peran akunnya menjadi **Tim Penilai PPDB** (dibuat oleh `ppdb-online.sql`), atau centang **Input Nilai SPMB** untuk peran mana pun di **Peran & Hak Akses**. Penguji membuka menu **Input Nilai SPMB** (`#/nilai-tes`), hanya melihat nomor, nama, dan pilihan sekolah peserta (fungsi database `peserta_tes()`), dan bisa mengisi/mengubah nilai, tetapi tidak bisa melihat biodata/berkas, mengubah pengaturan nilai, menghapus nilai, atau mengubah kelulusan.
- Data per program: halaman Pendaftar PPDB (Daftar pendaftar, Rekap nilai, Berkas & tagihan) dan Input Nilai SPMB punya tombol **Program Takhassus / Program Tahfizh / Belum memilih program / Semua program**. SMP dan SMA dalam satu program digabung; pakai saringan jenjang untuk memisahkannya. Pilihan terakhir diingat di browser, dan nama file CSV diberi akhiran program (`-takhassus` / `-tahfizh`). Calon santri sekarang memilih program dulu, baru jenjang.
- Ketua Panitia PPDB per program: Panel Admin → **Pengguna** → peran **Ketua Panitia PPDB** (dibuat oleh `ppdb-online.sql`, akses Pendaftar PPDB + Input Nilai SPMB) lalu kolom **Program PPDB** = Program Tahfizh atau Program Takhassus. Akun itu (juga Tim Penilai PPDB yang diberi program) hanya melihat dan mengubah pendaftar program tersebut serta pendaftar yang belum memilih program (agar bukti bayar registrasi tetap bisa dicek), dibatasi di database (`profil.program_ppdb`, fungsi `program_saya()`, `panitia_untuk()`). Pengaturan bersama (komponen nilai, batas lulus, berkas syarat lulus) hanya bisa diubah admin atau panitia "Semua program". Admin selalu melihat semua program.
- Grup WhatsApp Santri Baru: Pendaftar PPDB → **Link grup WhatsApp Santri Baru** (bisa per program dan per jenjang). Begitu calon santri dinyatakan lulus Tes Tahap Akhir (atau LULUS, bukan cadangan), tombol gabung grup otomatis muncul di bagian atas dashboard-nya; sebelum itu link tidak terlihat (fungsi database `grup_santri_baru()`, tabel `ppdb_grup_lulus`). Saat tombol ditekan, kolom `pendaftar.gabung_santri_baru` tercatat. Panitia bisa menyaring "Lulus tahap akhir, belum buka grup Santri Baru" dan, di halaman pendaftar, mengirim link lewat WhatsApp panitia. WhatsApp tidak mengizinkan website memasukkan nomor ke grup secara otomatis, jadi calon santri tetap menekan link undangan sendiri.
- Pemasangan database (sekali, aman diulang): jalankan `supabase/ppdb-online.sql` di Supabase → SQL Editor. File ini juga menambahkan tautan Program Tahfizh & Program Takhassus ke submenu "Sekolah". Di Supabase → Authentication → Sign In / Providers: pastikan **Allow new users to sign up** aktif, dan matikan **Confirm email** kecuali sudah memasang SMTP sendiri (email bawaan Supabase hanya terkirim ke anggota tim).


## Struktur file
| File / folder | Isi |
|---|---|
| `pendaftaran/`, `assets/ppdb-online.*` | Dashboard calon santri |
| `admin/` | Panel admin, panitia, tim penilai (`konfigurasi.json` = alamat Supabase) |
| `supabase/setup.sql` | Seluruh tabel, peran, keamanan, dan isi awal (dibuat oleh `scripts/buat-sql-awal.py`) |
| `supabase/akun-awal.sql` | Akun Admin, Ketua Panitia, Tim Penilai |
| `scripts/sinkron.mjs`, `.github/workflows/sinkron.yml` | Menyalin isi panel ke website otomatis |
| `_data/` | Isi halaman (ditimpa otomatis dari panel) |
