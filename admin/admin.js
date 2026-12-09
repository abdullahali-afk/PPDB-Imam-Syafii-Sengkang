/* Panel Admin Imam As-Syafi’i Sengkang — Supabase (login, peran & akses, isi website) */
(function () {
'use strict';

const app = document.getElementById('app');
const SITUS = new URL('../', location.href).href;
// Dibuka dari aplikasi Android / aplikasi terpasang: keluar akun kembali ke pintu masuk aplikasi.
const DI_APLIKASI = /DarulMarhamahApp/.test(navigator.userAgent) || !!(window.matchMedia && matchMedia('(display-mode: standalone)').matches);
const KATEGORI_BERITA = ['Prestasi', 'Kegiatan', 'Akademik', 'PPDB', 'Pengumuman'];
const KATEGORI_ARTIKEL = ['Pendidikan', 'Keislaman', 'Parenting', 'Opini', 'Karya Santri', 'Lainnya'];
let sb = null, cfg = {}, sesi = null, profil = null, peranSaya = null, semuaPeran = [];

/* ---------- Bantuan DOM ---------- */
function h(tag, attrs, ...anak) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const a of anak.flat()) if (a != null && a !== false) el.append(a.nodeType ? a : document.createTextNode(String(a)));
  return el;
}
function toast(teks, galat) {
  const t = document.getElementById('toast');
  t.textContent = teks; t.className = 'tampil' + (galat ? ' galat' : '');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.className = '', galat ? 6000 : 3000);
}
function pesanGalat(e) {
  const m = (e && (e.message || e.error_description)) || String(e);
  const peta = {
    'Invalid login credentials': 'Email atau password salah.',
    'Email not confirmed': 'Email belum dikonfirmasi. Buka email Anda dan klik link konfirmasi.',
    'User already registered': 'Email ini sudah terdaftar. Silakan masuk.',
    'Password should be at least 6 characters': 'Password minimal 6 karakter.',
    'Error sending confirmation email': 'Supabase gagal mengirim email konfirmasi. Matikan "Confirm email" di Supabase (Authentication → Sign In / Providers → Email).',
    'Error sending recovery email': 'Email reset tidak bisa dikirim. Minta admin membuatkan password baru lewat menu Pengguna.',
    'email rate limit exceeded': 'Terlalu banyak email dikirim. Coba lagi sekitar 1 jam lagi, atau minta admin membuatkan password baru.',
    'Signups not allowed for this instance': 'Pendaftaran akun sedang ditutup oleh admin.',
  };
  if (peta[m]) return peta[m];
  if (/jwt|exp claim|token.*expired|invalid token/i.test(m)) return 'Sesi login sudah habis. Muat ulang halaman (refresh) lalu masuk lagi.';
  if (/row-level security|violates.*policy|unauthorized|403/i.test(m)) return 'Akun Anda belum punya izin untuk ini. Minta admin memeriksa akses akun Anda di menu Pengguna.';
  if (/exceeded the maximum allowed size|payload too large|413/i.test(m)) return 'File terlalu besar untuk diunggah.';
  if (/mime type|not supported/i.test(m)) return 'Jenis file ini tidak didukung. Gunakan foto JPG atau PNG.';
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(m)) return 'Koneksi internet terputus. Periksa sinyal lalu coba lagi.';
  return m;
}
function slugify(t) {
  return String(t || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'berita';
}
function salin(o) { return JSON.parse(JSON.stringify(o)); }
function sibuk(btn, ya, teks) { btn.disabled = ya; if (teks) btn.textContent = teks; }

/* ---------- Hak akses ---------- */
const adalahAdmin = () => !!(peranSaya && peranSaya.akses.includes('*'));
const boleh = (bagian) => adalahAdmin() || !!(peranSaya && peranSaya.akses.includes(bagian));
const semuaBagian = () => [window.BAGIAN_BERITA, window.BAGIAN_ARTIKEL, ...window.SKEMA, window.BAGIAN_PENDAFTAR, window.BAGIAN_NILAI, window.BAGIAN_GURU, window.BAGIAN_KURIKULUM].filter(Boolean);
const BAGIAN_MENGAJAR = ['aplikasi_guru', 'kurikulum'];
const hrefBagian = (b) => b.kunci === 'aplikasi_guru' ? '../guru/' : b.kunci === 'kurikulum' ? '#/mengajar' : b.kunci === 'berita' || b.kunci === 'artikel' ? '#/' + b.kunci : b.kunci === 'pendaftar' ? '#/pendaftar' : b.kunci === 'nilai_ppdb' ? '#/nilai-tes' : '#/konten/' + b.kunci;

/* ---------- Mulai ---------- */
async function mulai() {
  try { cfg = await (await fetch('konfigurasi.json', { cache: 'no-store' })).json(); } catch (e) { cfg = {}; }
  if (!cfg.url || !cfg.anonKey || !window.supabase) {
    app.replaceChildren(layarMasuk(h('div', { class: 'pesan peringatan' },
      'Panel admin belum tersambung ke database. Isi Project URL dan anon key Supabase di file admin/konfigurasi.json.')));
    return;
  }
  sb = window.supabase.createClient(cfg.url, cfg.anonKey);
  sb.auth.onAuthStateChange((ev, s) => {
    if (ev === 'PASSWORD_RECOVERY') { sesi = s; tampilGantiPassword(true); return; }
    if (ev === 'SIGNED_OUT') { sesi = null; profil = null; peranSaya = null; if (DI_APLIKASI) return location.replace(SITUS + 'aplikasi/#ganti'); tampilMasuk(); }
  });
  const { data } = await sb.auth.getSession();
  sesi = data.session;
  if (location.hash.includes('type=recovery')) return; // ditangani PASSWORD_RECOVERY
  if (sesi) await muatProfil(); else if (DI_APLIKASI && !/lupa/.test(location.hash)) location.replace(SITUS + 'aplikasi/#ganti'); else tampilMasuk(/lupa/.test(location.hash) ? 'lupa' : 'masuk');
}

async function muatProfil() {
  const uid = sesi.user.id;
  const { data: p, error } = await sb.from('profil').select('*').eq('id', uid).maybeSingle();
  if (error) { app.replaceChildren(layarMasuk(h('div', { class: 'pesan galat' }, 'Gagal memuat akun: ' + pesanGalat(error)), tombolKeluar())); return; }
  if (!p && sesi.user.user_metadata && sesi.user.user_metadata.jenis === 'pendaftar') {
    app.replaceChildren(layarMasuk(h('div', { class: 'pesan info' }, 'Ini akun calon santri. Silakan masuk melalui halaman ',
      h('a', { href: SITUS + 'pendaftaran/' }, 'PPDB Online'), '.'), tombolKeluar())); return;
  }
  if (!p) { app.replaceChildren(layarMasuk(h('div', { class: 'pesan galat' }, 'Akun ini tidak lagi memiliki akses. Hubungi admin sekolah.'), tombolKeluar())); return; }
  profil = p;
  const { data: rs } = await sb.from('peran').select('*').order('urutan');
  semuaPeran = rs || [];
  peranSaya = semuaPeran.find(r => r.kode === p.peran) || { kode: p.peran, nama: p.peran, akses: [] };
  if (!p.aktif) { app.replaceChildren(layarMasuk(h('div', { class: 'pesan galat' }, 'Akun Anda sedang dinonaktifkan oleh admin.'), tombolKeluar())); return; }
  // Akun guru (hanya akses Portal Guru) tidak memakai Panel Admin: langsung ke Portal Guru.
  if (!adalahAdmin() && peranSaya.akses.includes('aplikasi_guru') && !semuaBagian().some(b => b.kunci !== 'aplikasi_guru' && boleh(b.kunci))) {
    if (!/#\/akun|#lupa|type=recovery/.test(location.hash)) { location.replace(SITUS + 'guru/'); return; }
  }
  window.removeEventListener('hashchange', rute);
  window.addEventListener('hashchange', rute);
  rute();
}

function tombolKeluar() {
  return h('p', { style: 'text-align:center;margin-top:14px' }, h('a', { href: '#', onclick: (e) => { e.preventDefault(); sb.auth.signOut(); } }, 'Keluar'));
}

/* ---------- Layar masuk / daftar / lupa ---------- */
function layarMasuk(...isi) {
  return h('div', { class: 'masuk' }, h('div', { class: 'kotak-masuk' },
    h('img', { src: '../assets/logo.png', alt: 'Logo' }),
    h('h1', null, 'Panel Admin'),
    h('p', { class: 'kecil' }, 'Pesantren Al-Qur’an dan Bahasa Arab Imam As-Syafi’i Sengkang'),
    ...isi));
}

function tampilMasuk(mode = 'masuk', info) {
  const err = h('div');
  const tampilErr = (t, jenis = 'galat') => err.replaceChildren(h('div', { class: 'pesan ' + jenis }, t));
  let form, tautan;
  if (mode === 'masuk') {
    const email = h('input', { type: 'email', required: true, autocomplete: 'username', placeholder: 'nama@email.com' });
    const pw = h('input', { type: 'password', required: true, autocomplete: 'current-password' });
    const btn = h('button', { class: 'btn', type: 'submit', style: 'justify-content:center' }, 'Masuk');
    form = h('form', { onsubmit: async (e) => {
      e.preventDefault(); sibuk(btn, true, 'Memproses…');
      const { data, error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pw.value });
      sibuk(btn, false, 'Masuk');
      if (error) return tampilErr(pesanGalat(error));
      sesi = data.session; location.hash = '#/'; muatProfil();
    } }, h('div', null, h('label', null, 'Email'), email), h('div', null, h('label', null, 'Password'), pw), btn);
    tautan = h('div', { class: 'tautan-bawah' },
      h('a', { onclick: () => tampilMasuk('daftar') }, 'Belum punya akun? Daftar'),
      h('a', { onclick: () => tampilMasuk('lupa') }, 'Lupa password?'));
  } else if (mode === 'daftar') {
    const nama = h('input', { type: 'text', required: true, placeholder: 'Nama lengkap' });
    const email = h('input', { type: 'email', required: true, autocomplete: 'username' });
    const pw = h('input', { type: 'password', required: true, minlength: 6, autocomplete: 'new-password' });
    const btn = h('button', { class: 'btn', type: 'submit', style: 'justify-content:center' }, 'Daftar');
    form = h('form', { onsubmit: async (e) => {
      e.preventDefault(); sibuk(btn, true, 'Memproses…');
      const { data, error } = await sb.auth.signUp({ email: email.value.trim(), password: pw.value,
        options: { data: { nama: nama.value.trim() }, emailRedirectTo: location.href.split('#')[0] } });
      sibuk(btn, false, 'Daftar');
      if (error) return tampilErr(pesanGalat(error));
      if (data.session) { sesi = data.session; return muatProfil(); }
      tampilMasuk('masuk', 'Pendaftaran berhasil. Cek email Anda untuk konfirmasi, lalu masuk. Setelah itu admin akan mengatur hak akses Anda.');
    } }, h('div', null, h('label', null, 'Nama lengkap'), nama), h('div', null, h('label', null, 'Email'), email),
      h('div', null, h('label', null, 'Password (min. 6 karakter)'), pw), btn);
    tautan = h('div', { class: 'tautan-bawah' }, h('a', { onclick: () => tampilMasuk('masuk') }, '← Kembali ke halaman masuk'));
  } else {
    const email = h('input', { type: 'email', required: true });
    const btn = h('button', { class: 'btn', type: 'submit', style: 'justify-content:center' }, 'Kirim link reset');
    form = h('form', { onsubmit: async (e) => {
      e.preventDefault(); sibuk(btn, true, 'Mengirim…');
      const { error } = await sb.auth.resetPasswordForEmail(email.value.trim(), { redirectTo: location.href.split('#')[0] });
      sibuk(btn, false, 'Kirim link reset');
      if (error) return tampilErr(pesanGalat(error));
      tampilErr('Link untuk membuat password baru sudah dikirim ke email Anda.', 'info');
    } }, h('div', null, h('label', null, 'Email akun Anda'), email), btn);
    tautan = h('div', { class: 'tautan-bawah' }, h('a', { onclick: () => tampilMasuk('masuk') }, '← Kembali ke halaman masuk'));
  }
  app.replaceChildren(layarMasuk(info ? h('div', { class: 'pesan info', style: 'margin-bottom:12px' }, info) : null, err, form, tautan));
}

function tampilGantiPassword(dariEmail) {
  const pw = h('input', { type: 'password', required: true, minlength: 6, autocomplete: 'new-password' });
  const pw2 = h('input', { type: 'password', required: true, minlength: 6, autocomplete: 'new-password' });
  const err = h('div');
  const btn = h('button', { class: 'btn', type: 'submit' }, 'Simpan password baru');
  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault();
    if (pw.value !== pw2.value) return err.replaceChildren(h('div', { class: 'pesan galat' }, 'Kedua password tidak sama.'));
    sibuk(btn, true, 'Menyimpan…');
    const { error } = await sb.auth.updateUser({ password: pw.value });
    sibuk(btn, false, 'Simpan password baru');
    if (error) return err.replaceChildren(h('div', { class: 'pesan galat' }, pesanGalat(error)));
    toast('Password berhasil diganti.');
    if (dariEmail) { history.replaceState(null, '', location.pathname + '#/'); const { data } = await sb.auth.getSession(); sesi = data.session; muatProfil(); }
    else { pw.value = pw2.value = ''; }
  } }, h('div', null, h('label', null, 'Password baru'), pw), h('div', null, h('label', null, 'Ulangi password baru'), pw2), err, btn);
  if (dariEmail) app.replaceChildren(layarMasuk(h('p', { style: 'margin-bottom:10px' }, 'Buat password baru untuk akun Anda.'), form));
  return form;
}

/* ---------- Kerangka setelah masuk ---------- */
function kerangka(judul, sub, ...isi) {
  const rt = location.hash || '#/';
  const cocok = (href) => rt === href || (href !== '#/' && rt.startsWith(href + '/'));
  const tautan = (href, ik, teks) => h('a', { href, class: cocok(href) ? 'aktif' : null }, h('span', null, ik), teks);
  const samping = h('aside', { class: 'samping' },
    h('div', { class: 'merek' }, h('img', { src: '../assets/logo.png', alt: '' }), h('div', null, h('b', null, 'Imam As-Syafi’i Sengkang'), h('small', null, 'Panel Admin'))),
    tautan('#/', '🏠', 'Dasbor'));
  if (profil.peran !== 'menunggu') {
    const spmb = ['pendaftar', 'nilai_ppdb'];
    const terbuka = semuaBagian().filter(b => boleh(b.kunci));
    const isiWeb = terbuka.filter(b => !spmb.includes(b.kunci) && !BAGIAN_MENGAJAR.includes(b.kunci)), menuSpmb = terbuka.filter(b => spmb.includes(b.kunci));
    if (terbuka.some(b => BAGIAN_MENGAJAR.includes(b.kunci))) samping.append(h('h4', null, 'Mengajar'));
    if (bolehKurikulum()) samping.append(tautan('#/mengajar', '🗓️', 'Kurikulum & Jadwal'));
    if (terbuka.some(b => b.kunci === 'aplikasi_guru')) samping.append(tautan('../guru/', '🧑‍🏫', 'Portal Guru'));
    if (isiWeb.length) { samping.append(h('h4', null, 'Isi Website')); isiWeb.forEach(b => samping.append(tautan(hrefBagian(b), b.ikon, b.label))); }
    if (menuSpmb.length) { samping.append(h('h4', null, 'SPMB')); menuSpmb.forEach(b => samping.append(tautan(hrefBagian(b), b.ikon, b.label))); }
  }
  if (adalahAdmin()) samping.append(h('h4', null, 'Administrasi'), tautan('#/pengguna', '👥', 'Pengguna'), tautan('#/peran', '🔐', 'Peran & Hak Akses'));
  samping.append(h('h4', null, 'Akun'), tautan('#/akun', '⚙️', 'Pengaturan Akun'),
    h('a', { href: SITUS, target: '_blank' }, h('span', null, '🌐'), 'Lihat Website'),
    h('a', { href: '#', onclick: (e) => { e.preventDefault(); sb.auth.signOut(); } }, h('span', null, '🚪'), 'Keluar'));
  const burger = h('button', { class: 'burger', 'aria-label': 'Menu', onclick: () => samping.classList.toggle('buka') }, '☰');
  samping.addEventListener('click', (e) => { if (e.target.closest('a')) samping.classList.remove('buka'); });
  const atas = h('div', { class: 'atas' }, burger, h('div', { class: 'siapa' }, 'Masuk sebagai ', h('b', null, profil.nama || profil.email), h('span', { class: 'lencana' }, peranSaya.nama + (programSaya() ? ' · ' + namaProgram(programSaya()) : ''))));
  app.replaceChildren(h('div', { class: 'kerangka' }, samping, h('div', { class: 'utama' }, atas,
    h('div', { class: 'isi' }, h('h1', null, judul), sub ? h('p', { class: 'sub' }, sub) : null, ...isi))));
}

/* ---------- Perubahan yang belum disimpan ---------- */
let kotor = false, hashTerakhir = location.hash;
function tandaiKotor() { kotor = true; if (tandaiKotor.cb) tandaiKotor.cb(); }
function bersih() { kotor = false; tandaiKotor.cb = null; }
window.addEventListener('beforeunload', (e) => { if (kotor) { e.preventDefault(); e.returnValue = ''; } });

/* ---------- Rute ---------- */
function rute() {
  if (!profil) return;
  if (kotor && location.hash !== hashTerakhir) {
    if (!confirm('Ada perubahan (misalnya foto baru) yang BELUM disimpan. Tinggalkan halaman ini tanpa menyimpan?')) {
      history.replaceState(null, '', hashTerakhir || '#/'); return;
    }
  }
  bersih(); hashTerakhir = location.hash;
  const r = (location.hash || '#/').slice(1).split('/').filter(Boolean);
  window.scrollTo(0, 0);
  if (r[0] === 'akun') return halamanAkun();
  if (profil.peran === 'menunggu' || !profil.aktif) return halamanDasbor();
  if (r[0] === 'konten' && r[1]) return boleh(r[1]) ? halamanKonten(r[1]) : tolak();
  if (r[0] === 'pendaftar') return !boleh('pendaftar') ? tolak() : r[1] === 'nilai' ? halamanRekapNilai() : r[1] === 'berkas' ? halamanBerkasSyarat()
    : r[1] ? halamanPendaftarDetail(r[1], r[2] === 'nilai' || r[2] === 'berkas' ? r[2] : '') : halamanPendaftar();
  if (r[0] === 'nilai-tes') return !(boleh('nilai_ppdb') || boleh('pendaftar')) ? tolak() : r[1] ? halamanNilaiPeserta(r[1]) : halamanDaftarPenguji();
  if (r[0] === 'berita' || r[0] === 'artikel') return !boleh(r[0]) ? tolak() : (r[1] ? halamanTulisanForm(r[0], r[1]) : halamanTulisan(r[0]));
  if (r[0] === 'pengguna') return adalahAdmin() ? halamanPengguna() : tolak();
  if (r[0] === 'peran') return adalahAdmin() ? halamanPeran() : tolak();
  if (r[0] === 'mengajar') return bolehKurikulum() && window.halamanKurikulum ? window.halamanKurikulum(r[1]) : tolak();
  return halamanDasbor();
}
function tolak() { kerangka('Tidak ada akses', null, h('div', { class: 'pesan galat' }, 'Peran Anda tidak memiliki akses ke bagian ini. Hubungi admin.')); }

/* ---------- Dasbor ---------- */
function halamanDasbor() {
  if (profil.peran === 'menunggu') {
    return kerangka('Assalamu\'alaikum, ' + (profil.nama || 'Bapak/Ibu'), null,
      h('div', { class: 'pesan peringatan' }, 'Akun Anda sudah terdaftar dan sedang menunggu persetujuan admin. Setelah admin memberi peran (misalnya Guru atau Pegawai), menu pengelolaan akan muncul di sini.'));
  }
  const ubin = semuaBagian().filter(b => boleh(b.kunci)).map(b =>
    h('a', { class: 'ubin', href: hrefBagian(b) }, h('span', { class: 'ik' }, b.ikon), h('div', null, h('b', null, b.label), h('small', null, b.kunci === 'aplikasi_guru' ? 'Jadwal, daftar hadir, nilai' : b.kunci === 'kurikulum' ? 'Pembagian, jadwal otomatis, bobot nilai' : 'Kelola')) ));
  if (adalahAdmin()) ubin.push(
    h('a', { class: 'ubin', href: '#/pengguna' }, h('span', { class: 'ik' }, '👥'), h('div', null, h('b', null, 'Pengguna'), h('small', null, 'Akun & peran'))),
    h('a', { class: 'ubin', href: '#/peran' }, h('span', { class: 'ik' }, '🔐'), h('div', null, h('b', null, 'Peran & Hak Akses'), h('small', null, 'Buka/tutup akses'))));
  kerangka('Assalamu\'alaikum, ' + (profil.nama || ''), 'Pilih bagian yang ingin Anda kelola.',
    h('div', { class: 'pesan info', style: 'margin-bottom:18px' }, 'Perubahan yang disimpan tampil di website dalam ±3 menit. Jika belum terlihat, muat ulang (refresh) halaman website.'),
    h('div', { class: 'kisi' }, ubin));
}

/* ---------- Editor isi (berdasarkan skema) ---------- */
async function halamanKonten(kunci) {
  const bagian = window.SKEMA.find(s => s.kunci === kunci);
  if (!bagian) return tolak();
  kerangka(bagian.ikon + ' ' + bagian.label, 'Memuat…');
  const awal0 = location.hash;
  const { data: baris, error } = await sb.from('konten').select('data, diubah').eq('kunci', kunci).maybeSingle();
  if (location.hash !== awal0) return;
  if (error) return kerangka(bagian.label, null, h('div', { class: 'pesan galat' }, pesanGalat(error)));
  let ada = !!baris, data = baris ? salin(baris.data) : null, info = null;
  if (data) {
    // Isian yang ditambahkan belakangan (belum ada di database) diisi dari isi website saat ini
    const kosong = bagian.fields.filter(f => data[f.name] === undefined);
    // Isian baru di dalam item daftar (mis. lokasi kampus tiap program): dicocokkan lewat nama/judul item
    const kurangItem = bagian.fields.filter(f => f.list && f.type === 'object' && Array.isArray(data[f.name]) &&
      data[f.name].some(it => it && typeof it === 'object' && (f.fields || []).some(x => it[x.name] === undefined)));
    if (kosong.length || kurangItem.length) {
      try {
        const awal = await (await fetch('data-awal.json', { cache: 'no-store' })).json();
        const a = awal && awal[kunci];
        const terisi = kosong.filter(f => a && a[f.name] !== undefined);
        terisi.forEach(f => { data[f.name] = salin(a[f.name]); });
        const labelBaru = terisi.map(f => f.label);
        kurangItem.forEach(f => {
          const asal = a && Array.isArray(a[f.name]) ? a[f.name] : [];
          data[f.name].forEach(it => {
            const nm = it && (it.nama || it.judul); if (!nm || milikProgramLain(kunci, it) || ((f.fields || []).some(x => x.name === 'program') && itemBersamaTerkunci(it))) return;
            const pas = asal.find(x => x && (x.nama || x.judul) === nm); if (!pas) return;
            (f.fields || []).forEach(x => {
              if (it[x.name] === undefined && pas[x.name] !== undefined) { it[x.name] = salin(pas[x.name]); if (!labelBaru.includes(x.label)) labelBaru.push(x.label); }
            });
          });
        });
        if (labelBaru.length) info = h('div', { class: 'pesan info', style: 'margin-bottom:14px' },
          'Isian baru "' + labelBaru.join('", "') + '" sudah diisi sesuai yang tampil di website. Klik Simpan agar tersimpan di panel.');
      } catch (e) { /* abaikan */ }
      if (location.hash !== awal0) return;
    }
  }
  if (!data) {
    // Belum pernah disimpan dari panel: mulai dari isi yang sekarang tampil di website
    try { const awal = await (await fetch('data-awal.json', { cache: 'no-store' })).json(); data = awal && awal[kunci] ? salin(awal[kunci]) : {}; } catch (e) { data = {}; }
    if (location.hash !== awal0) return;
    info = h('div', { class: 'pesan info', style: 'margin-bottom:14px' }, 'Bagian ini belum pernah disimpan dari panel. Isian di bawah diambil dari website saat ini; klik Simpan agar mulai dikelola dari panel.');
  }
  const form = h('div', { class: 'panel' }, ...bagian.fields.map(f => medan(f, data, kunci)));
  const btn = h('button', { class: 'btn btn-emas' }, '💾 Simpan perubahan');
  const ket = h('small', { style: 'color:var(--abu)' }, baris ? 'Terakhir diubah: ' + new Date(baris.diubah).toLocaleString('id-ID') : '');
  form.addEventListener('input', tandaiKotor);
  form.addEventListener('change', (e) => { if (e.target.type !== 'file') tandaiKotor(); });
  tandaiKotor.cb = () => { ket.textContent = '⚠️ Ada perubahan yang belum disimpan. Klik Simpan.'; ket.style.color = '#b45309'; };
  btn.addEventListener('click', async () => {
    sibuk(btn, true, 'Menyimpan…');
    try { await pastikanSesi(); } catch (e) { sibuk(btn, false, '💾 Simpan perubahan'); return toast('Gagal menyimpan: ' + pesanGalat(e), true); }
    const q = ada
      ? sb.from('konten').update({ data, diubah: new Date().toISOString() }).eq('kunci', kunci).select()
      : sb.from('konten').insert({ kunci, data }).select();
    const { data: hasil, error } = await q;
    sibuk(btn, false, '💾 Simpan perubahan');
    if (error || !hasil || !hasil.length) return toast('Gagal menyimpan: ' + (error ? pesanGalat(error) : 'tidak ada akses'), true);
    ada = true; kotor = false; if (info) info.remove();
    ket.style.color = 'var(--abu)';
    ket.textContent = 'Tersimpan ' + new Date().toLocaleTimeString('id-ID') + '. Tampil di website dalam ±3 menit (muat ulang halaman website).';
    toast('Perubahan tersimpan.');
  });
  kerangka(bagian.ikon + ' ' + bagian.label, 'Ubah isian lalu klik Simpan.', info, form, h('div', { class: 'aksi-simpan' }, btn, ket));
}

function nilaiAwal(f) {
  if (f.default !== undefined && !f.list) return salin(f.default);
  if (f.list) return [];
  if (f.type === 'object') { const o = {}; (f.fields || []).forEach(x => o[x.name] = nilaiAwal(x)); return o; }
  if (f.type === 'boolean') return false;
  if (f.type === 'number') return 0;
  return '';
}

/* Membuat satu medan isian yang terikat ke obj[f.name] */
function medan(f, obj, kunci) {
  if (obj[f.name] === undefined || obj[f.name] === null) obj[f.name] = nilaiAwal(f);
  const wrap = h('div', { class: 'medan' });
  if (f.list) {
    wrap.classList.add('medan-daftar');
    wrap.append(h('label', { class: 'label-daftar' }, f.label), daftarMedan(f, obj, kunci));
  } else if (f.type === 'object') {
    const fs = h('fieldset', { class: 'grup' }, h('legend', null, f.label));
    (f.fields || []).forEach(x => fs.append(medan(x, obj[f.name], kunci)));
    wrap.append(fs);
  } else {
    if (f.type !== 'boolean') wrap.append(h('label', null, f.label));
    wrap.append(masukan(f, () => obj[f.name], v => obj[f.name] = v, kunci));
  }
  if (f.description) wrap.append(h('div', { class: 'ket' }, f.description));
  return wrap;
}

function masukan(f, ambil, set, kunci) {
  const v = ambil();
  switch (f.type) {
    case 'text': return h('textarea', { value: v || '', oninput: e => set(e.target.value) });
    case 'rich-text': return editorKaya(v || '', set, kunci);
    case 'date': return h('input', { type: 'date', value: v || '', oninput: e => set(e.target.value) });
    case 'number': return h('input', { type: 'number', value: v ?? '', oninput: e => set(Number(e.target.value)) });
    case 'boolean': return h('label', { style: 'display:flex;gap:8px;align-items:center;font-weight:500' },
      h('input', { type: 'checkbox', checked: !!v, onchange: e => set(e.target.checked) }), f.label);
    case 'select': {
      const opsi = [...(f.options || [])]; if (v && !opsi.includes(v)) opsi.unshift(v);
      return h('select', { onchange: e => set(e.target.value) }, h('option', { value: '' }, '— pilih —'),
        ...opsi.map(o => { const op = h('option', { value: o }, o); if (o === v) op.selected = true; return op; }));
    }
    case 'image': case 'file': return medanBerkas(f, ambil, set, kunci);
    case 'peta': return medanPeta(ambil, set);
    case 'video': return medanVideo(ambil, set);
    default: return h('input', { type: 'text', value: v ?? '', maxlength: f.maxlength || null, oninput: e => set(e.target.value) });
  }
}

function daftarMedan(f, obj, kunci) {
  const box = h('div', { class: 'daftar-item' });
  const arr = obj[f.name];
  const sederhana = f.type !== 'object';
  // Daftar yang punya isian "Program" (fasilitas, ekstrakurikuler, unggulan, galeri, …) dipisah per program,
  // agar item Program Tahfizh dan Program Takhassus diisi sendiri-sendiri, tidak saling menimpa.
  const fProg = !SATU_PROGRAM && !sederhana && (f.fields || []).find(x => x.name === 'program' && x.type === 'select');
  const opsiProg = fProg ? (fProg.options || []) : [];
  const nilaiProg = (k) => k === 'kedua' ? (opsiProg.find(o => !/takh|tahf/i.test(o)) || '') : (opsiProg.find(o => kodeProgram(o) === k) || namaProgram(k));
  const kodeItem = (it) => { const k = kodeProgram(it && it.program); return k === 'takhassus' || k === 'tahfizh' ? k : 'kedua'; };
  // Akun khusus satu program hanya melihat item programnya dan item "Kedua program"
  const progSaya = programLainSaya() ? programSaya() : '';
  const TAB = progSaya ? [[progSaya, namaProgram(progSaya)], ['kedua', 'Kedua program']]
    : [...PROGRAM_PPDB, ['kedua', 'Kedua program'], ['semua', 'Semua']];
  const fProgSaya = fProg && progSaya ? { ...fProg, options: opsiProg.filter(o => kodeProgram(o) === progSaya) } : fProg;
  const terkunci = (it) => !!(fProg && progSaya) && itemBersamaTerkunci(it);
  const benda = f.item || 'item';
  const kunciIngat = 'program-daftar-' + kunci + '-' + f.name;
  let tab = fProg ? bacaIngat(kunciIngat) : 'semua';
  if (fProg && !TAB.some(t => t[0] === tab)) tab = progSaya || (arr.some(it => kodeItem(it) !== 'kedua') ? 'takhassus' : 'kedua');
  const saklar = fProg ? h('div', { class: 'saklar-program saklar-daftar', role: 'group', 'aria-label': 'Pilih program' }) : null;
  const gambarSaklar = () => saklar && saklar.replaceChildren(...TAB.map(([k, t]) =>
    h('button', { type: 'button', class: k === tab ? 'aktif' : null, 'aria-pressed': String(k === tab),
      onclick: () => { if (tab === k) return; tab = k; tulisIngat(kunciIngat, k); gambar(); } },
      h('span', null, t), h('span', { class: 'jml' }, k === 'semua' ? arr.length : arr.filter(it => kodeItem(it) === k).length))));
  if (saklar) box.addEventListener('change', (e) => { if (e.target.tagName === 'SELECT') gambarSaklar(); });
  function gambar() {
    box.replaceChildren();
    gambarSaklar();
    if (saklar) box.append(saklar);
    const tampil = arr.map((_, i) => i).filter(i => !milikProgramLain(kunci, arr[i]) && (!fProg || tab === 'semua' || kodeItem(arr[i]) === tab));
    const tersembunyi = progSaya && !sederhana ? arr.filter(it => milikProgramLain(kunci, it)).length : 0;
    tampil.forEach((i, p) => {
      const kunciItem = terkunci(arr[i]);
      const item = kunciItem ? salin(arr[i]) : arr[i];
      const tukar = (q) => { const j = tampil[q]; [arr[j], arr[i]] = [arr[i], arr[j]]; gambar(); };
      const kontrol = kunciItem ? [h('span', { class: 'ket-kunci', title: 'Item bersama kedua program hanya bisa diubah admin utama' }, '🔒 hanya dilihat')] : [
        h('button', { class: 'ikon-btn', title: 'Naikkan', type: 'button', disabled: p === 0, onclick: (e) => { e.stopPropagation(); tukar(p - 1); } }, '↑'),
        h('button', { class: 'ikon-btn', title: 'Turunkan', type: 'button', disabled: p === tampil.length - 1, onclick: (e) => { e.stopPropagation(); tukar(p + 1); } }, '↓'),
        h('button', { class: 'ikon-btn hapus', title: 'Hapus', type: 'button', onclick: (e) => { e.stopPropagation(); if (confirm('Hapus item ini?')) { arr.splice(i, 1); gambar(); } } }, '✕')];
      if (sederhana) {
        box.append(h('div', { class: 'baris-teks' },
          h('div', { style: 'flex:1' }, masukan(f, () => arr[i], val => arr[i] = val, kunci)), ...kontrol));
      } else {
        const judul = () => {
          const fs = f.fields || [];
          const pj = fs.find(x => x.type === 'string' && item[x.name]) || fs.find(x => x.type === 'text' && item[x.name]);
          const t = String((pj && item[pj.name]) || '').replace(/\s+/g, ' ').trim();
          return t ? (t.length > 90 ? t.slice(0, 88) + '…' : t) : '(baru)';
        };
        const jd = h('span', { class: 'judul-item' }, (p + 1) + '. ' + judul());
        // Tanda foto: gambar kecil bila sudah ada foto, "belum ada foto" bila kosong (agar mudah terlihat item mana yang belum berfoto)
        const fFoto = (f.fields || []).find(x => x.type === 'image');
        const tandaFoto = fFoto ? h('span', { class: 'tanda-foto' }) : null;
        const isiTandaFoto = () => { if (!tandaFoto) return; const v = String(item[fFoto.name] || '').trim();
          tandaFoto.classList.toggle('kosong', !v); tandaFoto.title = v ? 'Sudah ada foto' : 'Belum ada foto';
          tandaFoto.replaceChildren(v ? h('img', { src: absolut(v), alt: '', loading: 'lazy' }) : h('span', null, '📷', h('span', { class: 'tf-teks' }, ' belum ada foto'))); };
        isiTandaFoto();
        const lencana = fProg ? h('span', { class: 'lencana-prog' }) : null;
        const isiLencana = () => { if (lencana) { const k = kodeItem(item); lencana.textContent = k === 'kedua' ? 'Kedua program' : namaProgram(k).replace('Program ', ''); lencana.className = 'lencana-prog lp-' + k; } };
        isiLencana();
        const isian = (f.fields || []).filter(x => !(SATU_PROGRAM && x.name === 'program' && x.type === 'select')).map(x => medan(x === fProg && !kunciItem ? fProgSaya : x, item, kunci));
        const badan = kunciItem ? h('fieldset', { class: 'badan-item terkunci', disabled: true }, ...isian) : h('div', { class: 'badan-item' }, ...isian);
        badan.addEventListener('input', () => { jd.textContent = (p + 1) + '. ' + judul(); isiTandaFoto(); });
        badan.addEventListener('change', () => { isiLencana(); isiTandaFoto(); });
        const el = h('div', { class: 'item tutup' }, h('div', { class: 'kepala-item', onclick: () => el.classList.toggle('tutup') }, h('span', null, '▸'), jd, tandaFoto, lencana, ...kontrol), badan);
        if (item.__baru) { el.classList.remove('tutup'); delete item.__baru; }
        box.append(el);
      }
    });
    if (tersembunyi && !fProg) box.append(h('p', { class: 'ket catatan-bersama' }, tersembunyi + ' item ' + namaProgram(programLainSaya())
      + ' tidak ditampilkan karena akun ini khusus ' + namaProgram(progSaya) + '.'));
    if (fProg && !tampil.length) box.append(h('p', { class: 'ket kosong-daftar' }, tab === 'semua' ? 'Belum ada item.'
      : 'Belum ada ' + benda + ' untuk ' + (tab === 'kedua' ? 'kedua program' : namaProgram(tab)) + (progSaya && tab === 'kedua' ? '.' : '. Klik "+ Tambah ' + benda + '" di bawah.')));
    const aksi = h('div', { class: 'aksi-daftar' }, progSaya && fProg && tab === 'kedua' ? null : h('button', { class: 'btn btn-garis btn-kecil', type: 'button', onclick: () => {
      const baru = sederhana ? '' : nilaiAwal({ ...f, list: false });
      if (!sederhana) baru.__baru = true;
      if (fProg && tab !== 'semua') baru.program = nilaiProg(tab);
      arr.push(baru); gambar();
    } }, '+ Tambah ' + (sederhana ? '' : benda) + (fProg && tab !== 'semua' ? ' ' + (tab === 'kedua' ? 'untuk kedua program' : namaProgram(tab)) : '')));
    // Salin nama & ikon dari program lain (tanpa foto) agar cepat mengisi daftar program ini
    // Daftar yang itemnya milik satu orang (mis. testimoni) tidak disalin/dipisah, cukup ubah isian Program
    const bolehSalin = fProg && fProg.salin !== false;
    const lain = !bolehSalin ? null : tab === 'takhassus' ? 'tahfizh' : tab === 'tahfizh' ? 'takhassus' : null;
    const sumber = lain ? arr.filter(it => kodeItem(it) === lain) : [];
    if (sumber.length) aksi.append(h('button', { class: 'btn btn-garis btn-kecil', type: 'button', onclick: () => {
      const fs = f.fields || [], pj = fs.find(x => x.type === 'string');
      const sudah = new Set(arr.filter(it => kodeItem(it) === tab).map(it => pj ? String(it[pj.name] || '').trim().toLowerCase() : ''));
      const salinan = sumber.filter(it => !pj || !sudah.has(String(it[pj.name] || '').trim().toLowerCase())).map(it => {
        const c = salin(it); fs.forEach(x => { if (x.type === 'image' || x.type === 'file' || x.type === 'video') c[x.name] = nilaiAwal(x); });
        c.program = nilaiProg(tab); return c; });
      if (!salinan.length) return toast('Semua item ' + namaProgram(lain) + ' sudah ada di ' + namaProgram(tab) + '.');
      if (!confirm('Salin ' + salinan.length + ' item dari ' + namaProgram(lain) + ' ke ' + namaProgram(tab) + '? Nama dan ikon ikut tersalin, fotonya dikosongkan agar Anda unggah foto ' + namaProgram(tab) + ' sendiri.')) return;
      arr.push(...salinan); gambar(); tandaiKotor();
      toast(salinan.length + ' item disalin. Unggah fotonya, lalu klik Simpan.');
    } }, '📋 Salin daftar dari ' + namaProgram(lain) + ' (tanpa foto)'));
    // Item "Kedua program" dipakai bersama; bisa dipisah agar tiap program punya item & foto sendiri
    const bersama = fProg ? arr.filter(it => kodeItem(it) === 'kedua') : [];
    if (progSaya && bersama.length && tab === 'kedua')
      box.append(h('p', { class: 'ket catatan-bersama' }, bersama.length + ' ' + benda + ' ini tampil di kedua program, jadi hanya bisa diubah admin utama. '
        + 'Untuk ' + namaProgram(progSaya) + ', buka tombol "' + namaProgram(progSaya) + '" lalu klik "+ Tambah ' + benda + '".'));
    if (fProg && !bolehSalin && !progSaya && bersama.length && tab !== 'semua')
      box.append(h('p', { class: 'ket catatan-bersama' }, tab === 'kedua'
        ? bersama.length + ' item tampil di kedua program. Untuk memindahkan ke satu program, buka itemnya lalu ubah isian Program.'
        : bersama.length + ' item "Kedua program" juga tampil di halaman ' + namaProgram(tab) + '. Untuk memindahkannya, buka tombol "Kedua program" lalu ubah isian Program pada itemnya.'));
    if (progSaya && bersama.length && tab === progSaya)
      box.append(h('p', { class: 'ket catatan-bersama' }, bersama.length + ' ' + benda + ' "Kedua program" juga tampil di halaman ' + namaProgram(tab)
        + ' (lihat tombol "Kedua program"; hanya bisa diubah admin utama). Untuk menambah ' + benda + ' khusus ' + namaProgram(tab) + ', klik "+ Tambah ' + benda + '" di sini.'));
    if (bolehSalin && !progSaya && bersama.length && (tab === 'takhassus' || tab === 'tahfizh'))
      box.append(h('p', { class: 'ket catatan-bersama' }, bersama.length + ' item "Kedua program" juga tampil di halaman ' + namaProgram(tab)
        + '. Agar tiap program punya item dan foto sendiri, buka tombol "Kedua program" lalu klik "Pisahkan per program".'));
    if (bolehSalin && !progSaya && bersama.length && tab === 'kedua') aksi.append(h('button', { class: 'btn btn-garis btn-kecil', type: 'button', onclick: () => {
      if (!confirm('Pisahkan ' + bersama.length + ' item "Kedua program" menjadi item Program Takhassus dan item Program Tahfizh sendiri-sendiri? Foto yang sudah ada ikut tersalin ke keduanya, lalu bisa Anda ganti per program.')) return;
      const hasil = [];
      arr.forEach(it => {
        if (kodeItem(it) !== 'kedua') return hasil.push(it);
        const a1 = salin(it), a2 = salin(it);
        a1.program = nilaiProg('takhassus'); a2.program = nilaiProg('tahfizh');
        hasil.push(a1, a2);
      });
      arr.splice(0, arr.length, ...hasil); tab = 'takhassus'; tulisIngat(kunciIngat, tab); gambar(); tandaiKotor();
      toast('Item dipisah per program. Periksa fotonya, lalu klik Simpan.');
    } }, '✂️ Pisahkan per program (Takhassus & Tahfizh)'));
    box.append(aksi);
  }
  gambar();
  return box;
}

// Pastikan sesi login masih berlaku (diperbarui otomatis bila hampir habis)
async function pastikanSesi() {
  let { data: { session } } = await sb.auth.getSession();
  if (session && session.expires_at && session.expires_at * 1000 - Date.now() < 120000) {
    const r = await sb.auth.refreshSession(); session = r.data.session;
  }
  if (!session) throw new Error('jwt expired');
  sesi = session;
}

async function unggah(file, folder) {
  await pastikanSesi();
  const nama = (file.name || 'file').toLowerCase().normalize('NFKD').replace(/[^a-z0-9.]+/g, '-').replace(/^-+|-+$/g, '').slice(-60) || 'file';
  const jalur = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${nama}`;
  let hasil;
  for (let coba = 0; coba < 2; coba++) {
    hasil = await sb.storage.from('media').upload(jalur, file, { cacheControl: '31536000', upsert: false, contentType: file.type || undefined });
    if (!hasil.error || !/failed to fetch|network|load failed|timeout/i.test(hasil.error.message || '')) break;
  }
  if (hasil.error) throw hasil.error;
  return sb.storage.from('media').getPublicUrl(jalur).data.publicUrl;
}

function medanBerkas(f, ambil, set, kunci) {
  const gambar = f.type === 'image';
  const prev = h('div', { class: 'pratinjau' + (f.utuh ? ' utuh' : '') });
  // Kotak alamat hanya terisi otomatis setelah unggah (agar tidak tertimpa ketikan keterangan).
  // Link foto/file dari tempat lain bisa ditempel lewat tombol "Tempel link".
  const url = h('input', { type: 'text', value: ambil() || '', readonly: true, class: 'alamat-berkas',
    placeholder: gambar ? 'Belum ada foto. Klik "Unggah foto".' : 'Belum ada file. Klik "Unggah file".',
    title: 'Alamat ' + (gambar ? 'foto' : 'file') + ' terisi otomatis setelah unggah' });
  const salahUrl = h('div', { class: 'ket galat-isian', hidden: true });
  const sahUrl = (v) => !v || /^(https?:\/\/\S+|\/\S*|assets\/\S+)$/i.test(v);
  const tempel = h('button', { class: 'btn btn-garis btn-kecil', type: 'button', title: 'Tempel link ' + (gambar ? 'foto' : 'file') + ' dari tempat lain', onclick: () => {
    url.readOnly = false; url.placeholder = 'Tempel link ' + (gambar ? 'foto' : 'file') + ' (https://…)'; url.select(); url.focus(); } }, '🔗 Tempel link');
  const tampil = () => {
    const v = ambil();
    if (!gambar) { prev.replaceChildren(v ? h('a', { href: absolut(v), target: '_blank' }, '📄 Buka') : 'Tidak ada'); return; }
    prev.replaceChildren(v ? h('img', { src: absolut(v), alt: '' }) : 'Tidak ada foto');
  };
  url.addEventListener('change', () => {
    const v = url.value.trim();
    if (!sahUrl(v)) {
      salahUrl.hidden = false;
      salahUrl.textContent = 'Kotak ini khusus alamat ' + (gambar ? 'foto' : 'file') + ' (https://…), bukan keterangan. "' + v.slice(0, 40) + '" tidak disimpan. '
        + 'Tulis keterangan di isian nama/keterangan, lalu unggah ' + (gambar ? 'fotonya' : 'filenya') + ' dengan tombol Unggah.';
      url.value = ambil() || ''; return;
    }
    salahUrl.hidden = true; set(v); tampil();
  });
  url.addEventListener('blur', () => { if (!salahUrl.hidden || url.value.trim() === (ambil() || '')) url.readOnly = true; });
  const label = h('span', { class: 'btn btn-garis btn-kecil' }, gambar ? '📷 Unggah foto' : '📎 Unggah file');
  const input = h('input', { type: 'file', accept: gambar ? 'image/*' : '' });
  input.addEventListener('change', async () => {
    const file = input.files[0]; if (!file) return;
    if (file.size > (gambar ? 40 : 20) * 1024 * 1024) { input.value = ''; return toast(`Ukuran file maksimal ${gambar ? 40 : 20} MB.`, true); }
    label.textContent = 'Mengunggah…';
    try {
      const siap = gambar ? await kecilkan(file, 1600, { png: f.transparan, rapikan: f.rapikan }) : file;
      if (gambar && !/^image\/(jpeg|png|webp|gif)$/.test(siap.type)) throw new Error('mime type not supported');
      if (siap.size > 20 * 1024 * 1024) throw new Error('exceeded the maximum allowed size');
      const u = await unggah(siap, kunci || 'umum');
      set(u); url.value = u; url.readOnly = true; salahUrl.hidden = true; tampil(); tandaiKotor(); url.dispatchEvent(new Event('input', { bubbles: true }));
      toast((gambar ? 'Foto' : 'File') + ' terunggah. Klik tombol Simpan agar tersimpan.');
    } catch (e) { toast('Gagal mengunggah: ' + pesanGalat(e), true); }
    label.textContent = gambar ? '📷 Unggah foto' : '📎 Unggah file'; input.value = '';
  });
  tampil();
  return h('div', { class: 'gambar-medan' }, prev, h('div', { class: 'kontrol' },
    h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap' }, h('span', { class: 'unggah' }, label, input),
      tempel, h('button', { class: 'btn btn-merah btn-kecil', type: 'button', onclick: () => { set(''); url.value = ''; salahUrl.hidden = true; tampil(); tandaiKotor(); url.dispatchEvent(new Event('input', { bubbles: true })); } }, 'Kosongkan')),
    url, salahUrl));
}
// Isian lokasi Google Maps: tempel link/kode sematan/koordinat/alamat, langsung ada pratinjau
function medanPeta(ambil, set) {
  const isi = h('textarea', { rows: 2, placeholder: 'Contoh: https://maps.app.goo.gl/…  atau  https://www.google.com/maps/place/…', value: ambil() || '' });
  const status = h('div', { class: 'ket' });
  const prev = h('div', { class: 'peta-pratinjau' });
  const tampil = () => {
    const v = (ambil() || '').trim();
    const r = v ? window.bacaPeta(v) : null;
    prev.replaceChildren();
    status.style.color = '';
    if (!v) { status.textContent = 'Kosong: peta di website memakai alamat sekolah.'; return; }
    if (!r) { status.style.color = '#b91c1c'; status.textContent = '✗ Isian ini tidak dikenali sebagai lokasi Google Maps. Tempel link dari tombol Bagikan di Google Maps.'; return; }
    if (r.pendek) {
      status.style.color = '#217804';
      status.replaceChildren('✓ Link Google Maps diterima. Peta tampil di website ±3 menit setelah Simpan (pratinjau tidak tersedia untuk link pendek). ',
        h('a', { href: r.link, target: '_blank', rel: 'noopener' }, 'Cek link'));
      return;
    }
    status.style.color = '#217804'; status.textContent = '✓ Lokasi terbaca. Pratinjau:';
    prev.append(h('iframe', { src: r.embed, loading: 'lazy', title: 'Pratinjau peta', style: 'border:0;width:100%;height:240px;border-radius:10px;margin-top:6px' }));
  };
  let t;
  isi.addEventListener('input', () => { set(isi.value.trim()); clearTimeout(t); t = setTimeout(tampil, 600); });
  tampil();
  return h('div', null, isi, status, prev);
}
// Isian link video: langsung dikenali dan diberi pratinjau pemutar
function medanVideo(ambil, set) {
  const isi = h('input', { type: 'url', placeholder: 'Contoh: https://youtu.be/…  atau  https://www.instagram.com/reel/…', value: ambil() || '' });
  const status = h('div', { class: 'ket' });
  const prev = h('div');
  const NAMA = { youtube: 'YouTube', drive: 'Google Drive', instagram: 'Instagram', tiktok: 'TikTok', facebook: 'Facebook', file: 'file video' };
  const tampil = () => {
    const v = (ambil() || '').trim();
    const r = v ? window.bacaVideo(v) : null;
    prev.replaceChildren(); status.style.color = '';
    if (!v) { status.textContent = 'Kosong: testimoni tampil tanpa video.'; return; }
    if (!r) { status.style.color = '#b91c1c'; status.textContent = '✗ Link ini tidak dikenali. Gunakan link video YouTube, Google Drive, Instagram, TikTok, atau Facebook.'; return; }
    status.style.color = '#217804';
    if (r.pendek) { status.textContent = '✓ Link video diterima. Pemutar muncul di website ±3 menit setelah Simpan (pratinjau tidak tersedia untuk link pendek).'; return; }
    status.textContent = '✓ Video ' + NAMA[r.jenis] + ' terbaca.' + (r.jenis === 'drive' ? ' Pastikan file Drive dibagikan ke "Siapa saja yang memiliki link".' : '') + ' Pratinjau:';
    const gaya = 'border:0;display:block;margin-top:6px;border-radius:10px;background:#000;' + (r.tegak ? 'width:240px;height:426px' : 'width:100%;max-width:480px;aspect-ratio:16/9');
    prev.append(r.jenis === 'file' ? h('video', { src: r.embed, controls: true, style: gaya }) : h('iframe', { src: r.embed, loading: 'lazy', allowfullscreen: true, title: 'Pratinjau video', style: gaya }));
  };
  let t;
  isi.addEventListener('input', () => { set(isi.value.trim()); clearTimeout(t); t = setTimeout(tampil, 600); });
  tampil();
  return h('div', null, isi, status, prev);
}
function absolut(v) { return /^https?:/i.test(v) ? v : SITUS + String(v).replace(/^\//, ''); }

/* Perkecil foto besar sebelum diunggah (hemat kuota & cepat dibuka) */
// Foto dengan format lain (mis. HEIC dari iPhone) diubah ke JPG bila browser bisa membukanya.
// Mengecilkan foto sebelum diunggah (JPEG, latar putih).
// opsi.png: simpan sebagai PNG agar latar transparan tetap transparan (logo).
// opsi.rapikan: potong pinggiran kosong (transparan/putih) di sekeliling gambar (gambar kepala website).
function kecilkan(file, maks = 1600, opsi = {}) {
  return new Promise((res) => {
    if (file.type === 'image/gif') return res(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(img.src);
      const s = Math.min(1, maks / Math.max(img.width, img.height));
      const png = !!opsi.png && /^image\/(png|webp)$/.test(file.type);
      if (!opsi.rapikan && s === 1 && file.size < 900 * 1024 && /^image\/(jpeg|png|webp)$/.test(file.type)) return res(file);
      let c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      let g = c.getContext('2d');
      if (!png) { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
      g.drawImage(img, 0, 0, c.width, c.height);
      if (opsi.rapikan) {
        const { data: d } = g.getImageData(0, 0, c.width, c.height), W = c.width, H = c.height;
        const isi = (x, y) => { const i = (y * W + x) * 4; return d[i + 3] > 16 && !(d[i] > 245 && d[i + 1] > 245 && d[i + 2] > 245); };
        let x0 = W, y0 = H, x1 = -1, y1 = -1;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (isi(x, y)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        if (x1 >= x0 && y1 >= y0 && (x1 - x0 + 1 < W - 4 || y1 - y0 + 1 < H - 4)) {
          const p = 4; x0 = Math.max(0, x0 - p); y0 = Math.max(0, y0 - p); x1 = Math.min(W - 1, x1 + p); y1 = Math.min(H - 1, y1 + p);
          const c2 = document.createElement('canvas'); c2.width = x1 - x0 + 1; c2.height = y1 - y0 + 1;
          c2.getContext('2d').drawImage(c, x0, y0, c2.width, c2.height, 0, 0, c2.width, c2.height);
          c = c2;
        }
      }
      const jenis = png ? 'image/png' : 'image/jpeg';
      c.toBlob(b => res(b ? new File([b], (file.name || 'foto').replace(/\.\w+$/, '') + (png ? '.png' : '.jpg'), { type: jenis }) : file), jenis, 0.88);
    };
    img.onerror = () => res(file);
    img.src = URL.createObjectURL(file);
  });
}

function editorKaya(html, set, folder) {
  const isi = h('div', { class: 'editor-isi', contenteditable: 'true' });
  isi.innerHTML = html;
  const simpan = () => set(isi.innerHTML);
  isi.addEventListener('input', simpan);
  const cmd = (c, v) => () => { isi.focus(); document.execCommand(c, false, v); simpan(); };
  const fotoInput = h('input', { type: 'file', accept: 'image/*', style: 'display:none' });
  fotoInput.addEventListener('change', async () => {
    const f = fotoInput.files[0]; if (!f) return;
    try { const u = await unggah(await kecilkan(f), folder || 'berita'); isi.focus(); document.execCommand('insertImage', false, u); simpan(); toast('Foto disisipkan.'); }
    catch (e) { toast('Gagal mengunggah: ' + pesanGalat(e), true); }
    fotoInput.value = '';
  });
  const alat = h('div', { class: 'alat' },
    h('button', { type: 'button', title: 'Tebal', onclick: cmd('bold') }, h('b', null, 'B')),
    h('button', { type: 'button', title: 'Miring', onclick: cmd('italic') }, h('i', null, 'I')),
    h('button', { type: 'button', title: 'Subjudul', onclick: cmd('formatBlock', 'h3') }, 'Subjudul'),
    h('button', { type: 'button', title: 'Paragraf', onclick: cmd('formatBlock', 'p') }, '¶'),
    h('button', { type: 'button', title: 'Daftar', onclick: cmd('insertUnorderedList') }, '• Daftar'),
    h('button', { type: 'button', title: 'Daftar nomor', onclick: cmd('insertOrderedList') }, '1. Daftar'),
    h('button', { type: 'button', title: 'Tautan', onclick: () => { const u = prompt('Alamat tautan (https://...)'); if (u) cmd('createLink', u)(); } }, '🔗 Tautan'),
    h('button', { type: 'button', title: 'Sisipkan foto', onclick: () => fotoInput.click() }, '📷 Foto'),
    h('button', { type: 'button', title: 'Hapus format', onclick: cmd('removeFormat') }, '⌫ Format'), fotoInput);
  return h('div', null, alat, isi);
}

/* ---------- Berita & Artikel (tulisan dengan foto) ---------- */
const JENIS_TULISAN = {
  berita: { tabel: 'berita', ikon: '📰', nama: 'berita', Nama: 'Berita', kategori: KATEGORI_BERITA, kategoriAwal: 'Kegiatan', penulis: false },
  artikel: { tabel: 'artikel', ikon: '✍️', nama: 'artikel', Nama: 'Artikel', kategori: KATEGORI_ARTIKEL, kategoriAwal: 'Pendidikan', penulis: true },
};
// Tabel belum dibuat di database (mis. artikel.sql belum dijalankan): lihat tabelBelumAda() di bagian Pendaftar.
function pesanTabelBelumAda(J) {
  return h('div', { class: 'pesan peringatan' }, 'Fitur ' + J.Nama + ' belum diaktifkan di database. Admin utama perlu menjalankan file ',
    h('b', null, 'supabase/' + J.tabel + '.sql'), ' sekali di Supabase → SQL Editor (tempel isinya lalu Run), kemudian muat ulang halaman ini.');
}

async function halamanTulisan(jenis) {
  const J = JENIS_TULISAN[jenis], judul = J.ikon + ' ' + J.Nama;
  kerangka(judul, 'Memuat…');
  const { data, error } = await sb.from(J.tabel).select('id, judul, tanggal, kategori, terbit').order('tanggal', { ascending: false });
  if (error) return kerangka(judul, null, tabelBelumAda(error) ? pesanTabelBelumAda(J) : h('div', { class: 'pesan galat' }, pesanGalat(error)));
  // Jumlah dibaca & dibagikan (supabase/statistik.sql). Bila belum dipasang, kolomnya tidak ditampilkan.
  const st = await sb.from('statistik_tulisan').select('id, dibaca, dibagikan').eq('jenis', J.tabel);
  const stat = st.error ? null : Object.fromEntries((st.data || []).map(x => [x.id, x]));
  const angka = (b, k) => Number((stat[b.id] || {})[k] || 0).toLocaleString('id-ID');
  const tbody = h('tbody');
  (data || []).forEach(b => tbody.append(h('tr', null,
    h('td', { style: 'white-space:nowrap' }, new Date(b.tanggal + 'T00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })),
    h('td', null, h('a', { href: '#/' + jenis + '/' + b.id }, b.judul)),
    h('td', null, b.kategori || ''),
    h('td', null, h('span', { class: 'status ' + (b.terbit ? 'ya' : 'tidak') }, b.terbit ? 'Terbit' : 'Draf')),
    stat && h('td', { class: 'angka-stat' }, angka(b, 'dibaca')),
    stat && h('td', { class: 'angka-stat' }, angka(b, 'dibagikan')),
    h('td', { style: 'white-space:nowrap' }, h('a', { class: 'btn btn-garis btn-kecil', href: '#/' + jenis + '/' + b.id }, 'Edit'), ' ',
      h('button', { class: 'btn btn-merah btn-kecil', onclick: async () => {
        if (!confirm('Hapus ' + J.nama + ' "' + b.judul + '"? Tindakan ini tidak bisa dibatalkan.')) return;
        const { error } = await sb.from(J.tabel).delete().eq('id', b.id);
        if (error) return toast('Gagal menghapus: ' + pesanGalat(error), true);
        toast(J.Nama + ' dihapus.'); halamanTulisan(jenis);
      } }, 'Hapus')))));
  kerangka(judul, (data || []).length + ' ' + J.nama,
    h('p', { style: 'margin-bottom:14px' }, h('a', { class: 'btn btn-emas', href: '#/' + jenis + '/baru' }, '+ Tulis ' + J.nama + ' baru')),
    (data || []).length ? h('div', { class: 'panel tabel-wrap' }, h('table', null, h('thead', null, h('tr', null, h('th', null, 'Tanggal'), h('th', null, 'Judul'), h('th', null, 'Kategori'), h('th', null, 'Status'),
      stat && h('th', { title: 'Jumlah dibaca' }, '👁 Dibaca'), stat && h('th', { title: 'Jumlah dibagikan' }, '↗ Dibagikan'), h('th', null, ''))), tbody))
      : h('div', { class: 'pesan info' }, 'Belum ada ' + J.nama + '. Tekan "+ Tulis ' + J.nama + ' baru" untuk mulai menulis.'));
}

async function halamanTulisanForm(jenis, id) {
  const J = JENIS_TULISAN[jenis], baru = id === 'baru';
  let b = { judul: '', tanggal: new Date().toISOString().slice(0, 10), kategori: J.kategoriAwal, gambar: '', ringkasan: '', isi: '', terbit: true };
  if (J.penulis) b.penulis_nama = profil.nama || '';
  if (!baru) {
    kerangka(J.ikon + ' Edit ' + J.nama, 'Memuat…');
    const { data, error } = await sb.from(J.tabel).select('*').eq('id', id).maybeSingle();
    if (error || !data) return kerangka(J.ikon + ' ' + J.Nama, null, error && tabelBelumAda(error) ? pesanTabelBelumAda(J)
      : h('div', { class: 'pesan galat' }, error ? pesanGalat(error) : J.Nama + ' tidak ditemukan.'));
    b = data;
  }
  const F = [
    { name: 'judul', label: 'Judul ' + J.nama, type: 'string' },
    { name: 'tanggal', label: 'Tanggal', type: 'date' },
    { name: 'kategori', label: 'Kategori', type: 'select', options: J.kategori },
    J.penulis && { name: 'penulis_nama', label: 'Nama penulis', type: 'string', description: 'Tampil di bawah judul, mis. "Ust. Ahmad, S.Pd." atau "Aisyah, kelas XI".' },
    { name: 'gambar', label: 'Foto utama', type: 'image', description: 'Opsional. Foto mendatar terlihat paling bagus.' },
    { name: 'ringkasan', label: 'Ringkasan singkat', type: 'text', description: '1–2 kalimat yang tampil di daftar ' + J.nama + '.' },
    { name: 'isi', label: 'Isi ' + J.nama, type: 'rich-text', description: 'Tombol 📷 Foto menyisipkan foto di dalam tulisan.' },
    { name: 'terbit', label: 'Terbitkan di website (hilangkan centang untuk menyimpan sebagai draf)', type: 'boolean' }].filter(Boolean);
  const form = h('div', { class: 'panel' }, ...F.map(f => medan(f, b, J.tabel)));
  form.addEventListener('input', tandaiKotor);
  const teksSimpan = '💾 Simpan ' + J.nama;
  const btn = h('button', { class: 'btn btn-emas' }, teksSimpan);
  btn.addEventListener('click', async () => {
    if (!String(b.judul || '').trim()) return toast('Judul ' + J.nama + ' wajib diisi.', true);
    sibuk(btn, true, 'Menyimpan…');
    try { await pastikanSesi(); } catch (e) { sibuk(btn, false, teksSimpan); return toast('Gagal menyimpan: ' + pesanGalat(e), true); }
    const isian = { judul: b.judul.trim(), tanggal: b.tanggal, kategori: b.kategori, gambar: b.gambar, ringkasan: b.ringkasan, isi: b.isi, terbit: b.terbit, diubah: new Date().toISOString() };
    if (J.penulis) isian.penulis_nama = String(b.penulis_nama || '').trim();
    if (baru) isian.slug = slugify(b.judul);
    const { data, error } = baru ? await sb.from(J.tabel).insert(isian).select() : await sb.from(J.tabel).update(isian).eq('id', id).select();
    sibuk(btn, false, teksSimpan);
    if (error || !data || !data.length) return toast('Gagal menyimpan: ' + (error ? (tabelBelumAda(error) ? 'fitur ' + J.Nama + ' belum diaktifkan di database (jalankan supabase/' + J.tabel + '.sql).' : pesanGalat(error)) : 'tidak ada akses'), true);
    kotor = false;
    toast(J.Nama + ' tersimpan. Tampil di website dalam ±3 menit.');
    location.hash = '#/' + jenis;
  });
  kerangka(baru ? J.ikon + ' Tulis ' + J.nama + ' baru' : J.ikon + ' Edit ' + J.nama, null, form,
    h('div', { class: 'aksi-simpan' }, btn, h('a', { class: 'btn btn-garis', href: '#/' + jenis }, 'Batal')));
}

/* ---------- Pengguna (admin) ---------- */
function opsiPeran(pilihan) {
  return semuaPeran.map(r => { const o = h('option', { value: r.kode }, r.nama); if (r.kode === pilihan) o.selected = true; return o; });
}

async function halamanPengguna() {
  kerangka('👥 Pengguna', 'Memuat…');
  const [{ data: org, error }, { data: rs }] = await Promise.all([
    sb.from('profil').select('*').order('dibuat'), sb.from('peran').select('*').order('urutan')]);
  if (error) return kerangka('👥 Pengguna', null, h('div', { class: 'pesan galat' }, pesanGalat(error)));
  semuaPeran = rs || semuaPeran;
  const linkDaftar = location.href.split('#')[0];
  const tbody = h('tbody');
  // Kolom program_ppdb ada setelah ppdb-online.sql versi terbaru dijalankan
  const adaProgram = !SATU_PROGRAM && (org || []).some(p => p && 'program_ppdb' in p);
  const pilihProgramAkun = (v) => h('select', { title: 'Program yang boleh dikelola akun ini (data PPDB, isi website, dan Bidang Kurikulum)' },
    [['', 'Semua program'], ...PROGRAM_PPDB].map(([k, t]) => h('option', { value: k, selected: (v || '') === k }, t)));
  (org || []).forEach(p => {
    const nama = h('input', { type: 'text', value: p.nama || '' });
    const pilih = h('select', null, ...opsiPeran(p.peran));
    const prog = adaProgram ? pilihProgramAkun(p.program_ppdb) : null;
    const aktif = h('input', { type: 'checkbox', checked: p.aktif, title: 'Aktif' });
    const diriSendiri = p.id === sesi.user.id;
    if (diriSendiri) { pilih.disabled = true; aktif.disabled = true; if (prog) prog.disabled = true; }
    const simpan = h('button', { class: 'btn btn-kecil', onclick: async () => {
      sibuk(simpan, true);
      const isian = { nama: nama.value.trim(), peran: pilih.value, aktif: aktif.checked };
      if (prog) isian.program_ppdb = prog.value;
      const { data, error } = await sb.from('profil').update(isian).eq('id', p.id).select();
      sibuk(simpan, false);
      if (error || !data.length) return toast('Gagal: ' + (error ? pesanGalat(error) : 'tidak ada akses'), true);
      toast('Akun ' + (nama.value || p.email) + ' diperbarui.');
    } }, 'Simpan');
    const sandi = diriSendiri ? '' : h('button', { class: 'btn btn-garis btn-kecil', title: 'Buat password baru untuk akun ini', onclick: async () => {
      const pw = prompt('Password baru untuk ' + p.email + ' (minimal 6 karakter).\nSampaikan password ini kepada pemilik akun.');
      if (pw == null) return;
      if (pw.length < 6) return toast('Password minimal 6 karakter.', true);
      const { error } = await sb.rpc('admin_atur_password', { pengguna: p.id, password_baru: pw });
      if (error) return toast('Gagal: ' + pesanGalat(error), true);
      toast('Password ' + p.email + ' sudah diganti.');
    } }, '🔑 Password');
    const hapus = diriSendiri ? '' : h('button', { class: 'btn btn-merah btn-kecil', onclick: async () => {
      if (!confirm('Hapus akun ' + p.email + '? Akun ini tidak bisa masuk lagi. Berita yang pernah ditulisnya tetap ada. Tindakan ini tidak bisa dibatalkan.')) return;
      const { error } = await sb.rpc('admin_hapus_akun', { pengguna: p.id });
      if (error) return toast('Gagal: ' + pesanGalat(error), true);
      toast('Akun dihapus.'); halamanPengguna();
    } }, 'Hapus');
    tbody.append(h('tr', null, h('td', null, nama), h('td', null, p.email, diriSendiri ? h('span', { class: 'lencana' }, 'Anda') : ''), h('td', null, pilih),
      adaProgram ? h('td', null, prog) : null, h('td', { class: 'tengah' }, aktif), h('td', { style: 'white-space:nowrap' }, simpan, ' ', sandi, ' ', hapus)));
  });
  const menunggu = (org || []).filter(p => p.peran === 'menunggu').length;

  // Form tambah akun langsung oleh admin
  const tNama = h('input', { type: 'text', required: true, placeholder: 'Nama lengkap' });
  const tEmail = h('input', { type: 'email', required: true, placeholder: 'nama@email.com', autocomplete: 'off' });
  const tPw = h('input', { type: 'text', required: true, minlength: 6, placeholder: 'Minimal 6 karakter', autocomplete: 'off' });
  const tPeran = h('select', null, ...opsiPeran('guru').filter(o => o.value !== 'menunggu'));
  const tProg = adaProgram ? pilihProgramAkun('') : null;
  const tBtn = h('button', { class: 'btn btn-emas', type: 'submit' }, '+ Buat akun');
  const tambah = h('form', { class: 'form-tambah', onsubmit: async (e) => {
    e.preventDefault(); sibuk(tBtn, true, 'Membuat akun…');
    try {
      const sb2 = window.supabase.createClient(cfg.url, cfg.anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'sb-tambah-akun' } });
      const { data, error } = await sb2.auth.signUp({ email: tEmail.value.trim(), password: tPw.value, options: { data: { nama: tNama.value.trim() } } });
      if (error) throw error;
      if (!data.user || (data.user.identities && data.user.identities.length === 0)) throw new Error('Email ini sudah terdaftar.');
      const uid = data.user.id;
      if (!data.session) { const r = await sb.rpc('admin_atur_password', { pengguna: uid, password_baru: tPw.value }); if (r.error) throw r.error; }
      const isianBaru = { nama: tNama.value.trim(), peran: tPeran.value, aktif: true };
      if (tProg) isianBaru.program_ppdb = tProg.value;
      const { error: e2 } = await sb.from('profil').update(isianBaru).eq('id', uid);
      if (e2) throw e2;
      toast('Akun ' + tEmail.value.trim() + ' dibuat. Sampaikan email & password kepada pemiliknya.');
      halamanPengguna();
    } catch (err) { toast('Gagal membuat akun: ' + pesanGalat(err), true); sibuk(tBtn, false, '+ Buat akun'); }
  } }, h('div', null, h('label', null, 'Nama'), tNama), h('div', null, h('label', null, 'Email'), tEmail),
    h('div', null, h('label', null, 'Password awal'), tPw), h('div', null, h('label', null, 'Peran'), tPeran),
    tProg ? h('div', null, h('label', null, 'Program'), tProg) : null, h('div', null, tBtn));

  kerangka('👥 Pengguna', 'Buat akun guru/pegawai, atur perannya, ganti password, atau hapus akun.',
    menunggu ? h('div', { class: 'pesan peringatan', style: 'margin-bottom:14px' }, menunggu + ' akun menunggu persetujuan. Pilih perannya lalu klik Simpan.') : null,
    h('div', { class: 'panel' }, h('h2', null, 'Buat akun baru'), tambah,
      adaProgram ? h('p', { class: 'ket', style: 'margin-top:12px' }, 'Kolom Program: akun yang diberi satu program hanya bisa mengelola program itu. '
        + 'Ketua Panitia PPDB hanya melihat pendaftar programnya; Tim Media (mengedit isi website dan mengunggah foto/video, tanpa akses data PPDB) '
        + 'tidak bisa mengubah isi milik program lain. "Semua program" = tanpa batasan program.') : null,
      h('p', { class: 'ket', style: 'margin-top:12px' }, 'Atau minta guru/pegawai mendaftar sendiri lewat link ini, lalu setujui akunnya di tabel di bawah:'),
      h('div', { style: 'display:flex;gap:8px;margin-top:6px;flex-wrap:wrap' }, h('input', { type: 'text', value: linkDaftar, readonly: true, style: 'flex:1;min-width:220px' }),
        h('button', { class: 'btn btn-garis', onclick: () => { navigator.clipboard.writeText(linkDaftar).then(() => toast('Link disalin.')); } }, 'Salin link'))),
    panelBanyakAkun(),
    h('div', { class: 'panel tabel-wrap' }, h('table', null, h('thead', null, h('tr', null, h('th', null, 'Nama'), h('th', null, 'Email'), h('th', null, 'Peran'),
      adaProgram ? h('th', null, 'Program') : null, h('th', { class: 'tengah' }, 'Aktif'), h('th', null, ''))), tbody)),
    adaProgram ? h('div', { class: 'pesan info' }, 'Kolom Program: pilih "Program Tahfizh" atau "Program Takhassus" untuk akun yang hanya boleh mengelola satu program, misalnya peran "Ketua Panitia PPDB" atau "Bidang Kurikulum". Akun Bidang Kurikulum Program Tahfizh hanya mengatur kelas, pembagian mengajar, jadwal, dan bobot nilai Program Tahfizh (begitu juga Takhassus). "Semua program" = tanpa batasan. Admin selalu melihat semua program.')
      : h('div', { class: 'pesan peringatan' }, 'Untuk membatasi akun panitia per program (Tahfizh/Takhassus), jalankan ulang file supabase/ppdb-online.sql versi terbaru di Supabase → SQL Editor.'));
}

/* ---------- Buat banyak akun sekaligus (admin) ---------- */
// opsi.kurikulum: dipakai Bidang Kurikulum (peran selalu Guru, lewat RPC ag_kurikulum_siapkan_guru)
function panelBanyakAkun(opsi) {
  opsi = opsi || {};
  const kur = !!opsi.kurikulum;
  const ta = h('textarea', { rows: 6, placeholder: 'Satu guru per baris: Nama; email; password (opsional)\nAhmad Fauzi, S.Pd.; ahmad.fauzi@gmail.com\nSiti Aisyah, S.Pd.; siti.aisyah@gmail.com; rahasia123', style: 'font-family:inherit' });
  const tPeran = kur ? null : h('select', null, ...opsiPeran('guru').filter(o => o.value !== 'menunggu'));
  const btn = h('button', { class: 'btn btn-emas', type: 'button' }, 'Buat semua akun');
  const hasil = h('div');
  const pratinjau = h('p', { class: 'ket' });
  const buatSandi = () => { const k = 'abcdefghjkmnpqrstuvwxyz23456789'; let s = 'dm'; crypto.getRandomValues(new Uint32Array(6)).forEach(x => { s += k[x % k.length]; }); return s; };
  const polaEmail = /^[^@\s;]+@[^@\s;]+\.[^@\s;]+$/;
  function urai() {
    return ta.value.split(/\r?\n/).map(b => b.trim()).filter(Boolean).map(b => {
      const c = b.split(/\t|;/).map(x => x.trim()).filter(Boolean);
      const email = (c.find(x => polaEmail.test(x)) || '').toLowerCase();
      const lain = c.filter(x => x.toLowerCase() !== email);
      return { nama: lain[0] || '', email, pw: lain[1] || '' };
    }).filter(x => !(/^nama/i.test(x.nama) && !x.email));
  }
  ta.addEventListener('input', () => { const d = urai(); pratinjau.textContent = d.length ? d.length + ' baris terbaca' + (d.some(x => !x.email) ? ' · ada baris tanpa email yang valid' : '') + '.' : ''; });
  const L = window.Lembar;
  const alatFile = L ? h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin:0 0 10px' },
    h('button', { class: 'btn btn-garis', type: 'button', onclick: () => L.unduh('templat-akun-guru.xlsx', L.buatXlsx([
      { nama: 'Akun Guru', batasBaris: 500, kolom: [{ judul: 'Nama Lengkap', lebar: 36 }, { judul: 'Email', lebar: 34 }, { judul: 'Password (boleh kosong)', lebar: 24, teks: true }], baris: [] },
      { nama: 'Petunjuk', kolom: [{ judul: 'Petunjuk mengisi', lebar: 110 }], baris: [
        ['1. Satu guru per baris. Nama Lengkap dan Email wajib; email dipakai untuk masuk ke Portal Guru.'],
        ['2. Password boleh dikosongkan: sistem membuatkan password acak (minimal 6 karakter bila diisi sendiri).'],
        [kur ? '3. Simpan file (tetap .xlsx), lalu unggah di Kurikulum & Jadwal → Guru & Akun → "Unggah file", klik "Buat semua akun".' : '3. Simpan file (tetap .xlsx), lalu unggah di Panel Admin → Pengguna → "Unggah file", pilih peran, klik "Buat semua akun".'],
        ['4. Setelah selesai, unduh daftar akun & password untuk dibagikan ke guru.']] }])) }, '⬇ Unduh templat akun guru (Excel)'),
    h('button', { class: 'btn btn-garis', type: 'button', onclick: () => {
      const inp = h('input', { type: 'file', accept: '.xlsx,.csv,.txt,.xls', style: 'display:none', onchange: async () => {
        const f = inp.files && inp.files[0]; inp.remove(); if (!f) return;
        try {
          const t = L.tabel(await L.baca(f), { nama: /^nama( lengkap| guru)?$/, email: /^(e-?mail|surel|alamat e-?mail)$/, pw: /^(password|kata sandi|sandi)( \(boleh kosong\)| awal)?$/ }, 'nama', /akun|guru/i);
          if (!t || !t.ada.email) return toast('Kolom "Nama Lengkap" dan "Email" tidak ditemukan. Pakai templat akun guru.', true);
          const b = t.baris.filter(x => x.nama || x.email);
          if (!b.length) return toast('Belum ada guru di ' + f.name + '.', true);
          ta.value = b.map(x => [x.nama, x.email, x.pw].filter(Boolean).join('; ')).join('\n');
          ta.dispatchEvent(new Event('input'));
          pratinjau.textContent += ' Dari ' + f.name + '. Periksa' + (kur ? '' : ', pilih peran') + ', lalu klik "Buat semua akun".';
        } catch (e) { toast((e && e.message) || 'File tidak bisa dibaca.', true); }
      } });
      document.body.append(inp); inp.click();
    } }, '⬆ Unggah file Excel/CSV')) : null;
  btn.addEventListener('click', async () => {
    const d = urai();
    if (!d.length) return toast('Tempel daftar guru terlebih dahulu.', true);
    if (!confirm(kur ? 'Buat ' + d.length + ' akun guru' + (opsi.namaProgram ? ' untuk ' + opsi.namaProgram : '') + '? Akun ini hanya bisa membuka Portal Guru.'
      : 'Buat ' + d.length + ' akun dengan peran "' + tPeran.options[tPeran.selectedIndex].text + '"?')) return;
    sibuk(btn, true, 'Membuat akun…');
    const baris = d.map(x => ({ ...x, pw: x.pw || buatSandi(), status: 'Menunggu' }));
    const tbody = h('tbody');
    const gambar = () => tbody.replaceChildren(...baris.map(x => h('tr', null, h('td', null, x.nama), h('td', null, x.email || '-'), h('td', null, h('code', null, x.pw)),
      h('td', { style: 'color:' + (/^Berhasil/.test(x.status) ? 'var(--hijau)' : /^Gagal|^Dilewati|^Berhenti/.test(x.status) ? 'var(--merah)' : 'var(--abu)') }, x.status))));
    hasil.replaceChildren(h('div', { class: 'tabel-wrap', style: 'margin-top:14px' }, h('table', null, h('thead', null, h('tr', null, h('th', null, 'Nama'), h('th', null, 'Email'), h('th', null, 'Password awal'), h('th', null, 'Status'))), tbody)));
    gambar();
    let berhenti = false;
    for (const x of baris) {
      if (berhenti) { x.status = 'Belum diproses: batas Supabase, coba lagi 5–10 menit'; continue; }
      if (!x.nama || !x.email) { x.status = 'Dilewati: nama/email kosong'; gambar(); continue; }
      if (x.pw.length < 6) { x.status = 'Dilewati: password kurang dari 6 karakter'; gambar(); continue; }
      x.status = 'Memproses…'; gambar();
      try {
        const sb2 = window.supabase.createClient(cfg.url, cfg.anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'sb-tambah-akun' } });
        const { data, error } = await sb2.auth.signUp({ email: x.email, password: x.pw, options: { data: { nama: x.nama } } });
        if (error) throw error;
        if (!data.user || (data.user.identities && data.user.identities.length === 0)) throw new Error('Email ini sudah terdaftar.');
        if (kur) {
          const r = await sb.rpc('ag_kurikulum_siapkan_guru', { p_id: data.user.id, p_nama: x.nama, p_password: x.pw, p_program: opsi.program || null });
          if (r.error) throw r.error;
        } else {
          if (!data.session) { const r = await sb.rpc('admin_atur_password', { pengguna: data.user.id, password_baru: x.pw }); if (r.error) throw r.error; }
          const { error: e2 } = await sb.from('profil').update({ nama: x.nama, peran: tPeran.value, aktif: true }).eq('id', data.user.id);
          if (e2) throw e2;
        }
        x.status = 'Berhasil';
      } catch (err) {
        const m = pesanGalat(err);
        if (/rate limit|too many|429/i.test(m)) { berhenti = true; x.status = 'Berhenti: batas Supabase, coba lagi 5–10 menit'; }
        else x.status = 'Gagal: ' + m;
      }
      gambar();
      await new Promise(r => setTimeout(r, 900));
    }
    const ok = baris.filter(x => x.status === 'Berhasil').length;
    sibuk(btn, false, 'Buat semua akun');
    toast(ok + ' dari ' + baris.length + ' akun berhasil dibuat.', ok < baris.length);
    const sisa = baris.filter(x => x.status !== 'Berhasil');
    hasil.append(h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin-top:10px' },
      h('button', { class: 'btn btn-garis btn-kecil', onclick: () => {
        const t = [['Nama', 'Email', 'Password awal', 'Status'], ...baris.map(x => [x.nama, x.email, x.pw, x.status])].map(r => r.join('\t')).join('\n');
        navigator.clipboard.writeText(t).then(() => toast('Daftar akun disalin. Tempel di Excel/WhatsApp.'), () => toast('Gagal menyalin.', true));
      } }, 'Salin daftar akun & password'),
      window.Lembar ? h('button', { class: 'btn btn-garis btn-kecil', onclick: () => window.Lembar.unduh('akun-guru-' + new Date().toISOString().slice(0, 10) + '.xlsx', window.Lembar.buatXlsx([{ nama: 'Akun',
        kolom: [{ judul: 'Nama', lebar: 34 }, { judul: 'Email', lebar: 34 }, { judul: 'Password awal', lebar: 18, teks: true }, { judul: 'Status', lebar: 40 }], baris: baris.map(x => [x.nama, x.email, x.pw, x.status]) }])) }, 'Unduh daftar akun (Excel)') : null,
      sisa.length ? h('button', { class: 'btn btn-garis btn-kecil', onclick: () => { ta.value = sisa.filter(x => !/sudah terdaftar/.test(x.status)).map(x => x.nama + '; ' + x.email + '; ' + x.pw).join('\n'); ta.dispatchEvent(new Event('input')); } }, 'Masukkan yang belum berhasil ke kotak') : null,
      h('button', { class: 'btn btn-kecil', onclick: () => (opsi.selesai ? opsi.selesai() : halamanPengguna()) }, kur ? 'Muat ulang daftar akun' : 'Muat ulang daftar pengguna')),
      h('p', { class: 'ket', style: 'margin-top:8px' }, 'Password awal hanya tampil sekarang. Salin dan bagikan ke masing-masing guru; mereka bisa menggantinya di Portal Guru → Akun.'));
  });
  return h('div', { class: 'panel' }, h('h2', null, opsi.judul || 'Buat banyak akun guru sekaligus'),
    h('p', { class: 'ket', style: 'margin-bottom:10px' }, 'Paling cepat: unduh templat akun guru, isi Nama Lengkap dan Email (Password boleh kosong, dibuatkan otomatis), lalu unggah. Bisa juga tempel langsung dari Excel atau pisahkan kolom dengan titik koma (;).'),
    alatFile, ta, pratinjau, h('div', { style: 'display:flex;gap:10px;align-items:end;flex-wrap:wrap;margin-top:10px' }, tPeran ? h('div', null, h('label', null, 'Peran'), tPeran) : null, btn), hasil);
}

/* ---------- Bidang Kurikulum: lihat admin/kurikulum.js ---------- */
const bolehKurikulum = () => adalahAdmin() || boleh('kurikulum');
window.DMA = {
  get sb() { return sb; }, get profil() { return profil; }, get cfg() { return cfg; },
  h, toast, pesanGalat, salin, sibuk, kerangka, adalahAdmin, boleh, tandaiKotor, bersih, panelBanyakAkun,
  programSaya: () => programSaya(), namaProgram: (k) => namaProgram(k), get PROGRAM_PPDB() { return PROGRAM_PPDB; },
};

/* ---------- Peran & hak akses (admin) ---------- */
async function halamanPeran() {
  kerangka('🔐 Peran & Hak Akses', 'Memuat…');
  const { data: rs, error } = await sb.from('peran').select('*').order('urutan');
  if (error) return kerangka('🔐 Peran & Hak Akses', null, h('div', { class: 'pesan galat' }, pesanGalat(error)));
  semuaPeran = rs;
  const bagian = semuaBagian();
  const thead = h('tr', null, h('th', null, 'Peran'), h('th', { class: 'putar' }, 'Semua akses (Admin)'), ...bagian.map(b => h('th', { class: 'putar', title: b.label }, b.label)), h('th', null, ''));
  const tbody = h('tbody');
  rs.forEach(r => {
    const akses = new Set(r.akses);
    const terkunci = r.kode === 'admin' || r.kode === 'menunggu';
    const nama = h('input', { type: 'text', value: r.nama, style: 'min-width:150px', readonly: terkunci });
    const cbSemua = h('input', { type: 'checkbox', checked: akses.has('*'), disabled: terkunci });
    const cbs = bagian.map(b => h('input', { type: 'checkbox', checked: akses.has('*') || akses.has(b.kunci), disabled: terkunci || akses.has('*'), 'data-k': b.kunci }));
    cbSemua.addEventListener('change', () => cbs.forEach(c => { c.disabled = cbSemua.checked; if (cbSemua.checked) c.checked = true; }));
    const simpan = h('button', { class: 'btn btn-kecil', onclick: async () => {
      const baru = cbSemua.checked ? ['*'] : cbs.filter(c => c.checked).map(c => c.dataset.k);
      sibuk(simpan, true);
      const { data, error } = await sb.from('peran').update({ nama: nama.value.trim() || r.nama, akses: baru }).eq('kode', r.kode).select();
      sibuk(simpan, false);
      if (error || !data.length) return toast('Gagal: ' + (error ? pesanGalat(error) : 'tidak ada akses'), true);
      toast('Hak akses "' + nama.value + '" disimpan.');
    } }, 'Simpan');
    const hapus = terkunci ? '' : h('button', { class: 'btn btn-merah btn-kecil', onclick: async () => {
      if (!confirm('Hapus peran "' + r.nama + '"? Pastikan tidak ada akun yang masih memakai peran ini.')) return;
      const { error } = await sb.from('peran').delete().eq('kode', r.kode);
      if (error) return toast(/foreign key|violates/i.test(error.message) ? 'Masih ada akun dengan peran ini. Ubah peran akun tersebut dulu.' : 'Gagal: ' + pesanGalat(error), true);
      toast('Peran dihapus.'); halamanPeran();
    } }, 'Hapus');
    tbody.append(h('tr', null, h('td', null, nama, h('div', { style: 'font-size:.72rem;color:var(--abu)' }, 'kode: ' + r.kode)),
      h('td', { class: 'tengah' }, cbSemua), ...cbs.map(c => h('td', { class: 'tengah' }, c)),
      h('td', { style: 'white-space:nowrap' }, terkunci ? h('small', { style: 'color:var(--abu)' }, 'bawaan') : [simpan, ' ', hapus])));
  });
  const namaBaru = h('input', { type: 'text', placeholder: 'Contoh: Musyrifah, Panitia PPDB, Humas' });
  const tambah = h('button', { class: 'btn', onclick: async () => {
    const n = namaBaru.value.trim(); if (!n) return toast('Isi nama peran.', true);
    const kode = slugify(n).replace(/-/g, '_');
    const { error } = await sb.from('peran').insert({ kode, nama: n, akses: [], urutan: 50 });
    if (error) return toast(/duplicate/i.test(error.message) ? 'Peran dengan nama itu sudah ada.' : 'Gagal: ' + pesanGalat(error), true);
    toast('Peran "' + n + '" ditambahkan. Centang bagian yang boleh dikelola lalu Simpan.'); halamanPeran();
  } }, '+ Tambah peran');
  kerangka('🔐 Peran & Hak Akses', 'Centang bagian yang boleh dikelola setiap peran (buka/tutup akses), lalu klik Simpan pada baris tersebut.',
    h('div', { class: 'panel tabel-wrap' }, h('table', { class: 'matriks' }, h('thead', null, thead), tbody)),
    h('div', { class: 'panel' }, h('h2', null, 'Tambah peran baru'), h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, h('div', { style: 'flex:1;min-width:220px' }, namaBaru), tambah)),
    h('div', { class: 'pesan info' }, 'Peran "Admin" selalu memiliki semua akses, termasuk mengatur pengguna dan peran. Peran "Menunggu persetujuan" tidak memiliki akses apa pun.'));
}

/* ---------- Pengaturan akun ---------- */
function halamanAkun() {
  const nama = h('input', { type: 'text', value: profil.nama || '' });
  const btnNama = h('button', { class: 'btn' }, 'Simpan nama');
  btnNama.addEventListener('click', async () => {
    sibuk(btnNama, true);
    const { error } = await sb.rpc('ubah_nama_saya', { nama_baru: nama.value.trim() });
    sibuk(btnNama, false);
    if (error) return toast('Gagal: ' + pesanGalat(error), true);
    profil.nama = nama.value.trim(); toast('Nama disimpan.'); halamanAkun();
  });
  kerangka('⚙️ Pengaturan Akun', null,
    h('div', { class: 'panel' }, h('h2', null, 'Profil'),
      h('div', { class: 'medan' }, h('label', null, 'Email'), h('input', { type: 'email', value: profil.email || sesi.user.email, readonly: true })),
      h('div', { class: 'medan' }, h('label', null, 'Peran'), h('input', { type: 'text', value: peranSaya.nama, readonly: true })),
      h('div', { class: 'medan' }, h('label', null, 'Nama tampilan'), nama), btnNama),
    h('div', { class: 'panel' }, h('h2', null, 'Ganti password'), tampilGantiPassword(false)));
}

/* ---------- Pendaftar PPDB online (panitia) ---------- */
const tabelBelumAda = (e) => e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|could not find the table/i.test(e.message || ''));
const PESAN_BELUM_PASANG = 'Fitur PPDB online belum dipasang di database. Jalankan file supabase/ppdb-online.sql di Supabase → SQL Editor (sekali saja).';
const ST = () => window.PPDB_STATUS;
function lencanaStatus(jenis, nilai) {
  const warna = { diterima: 'hijau', lulus: 'hijau', menunggu: 'biru', ditolak: 'merah', tidak_lulus: 'merah', cadangan: 'kuning' }[nilai] || 'abu';
  return h('span', { class: 'lencana-st ' + warna }, (ST()[jenis] || {})[nilai] || nilai || '-');
}
function tglId(t) { return t ? new Date(t).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : ''; }
function waLink(n) { let d = String(n || '').replace(/\D/g, ''); if (d.startsWith('0')) d = '62' + d.slice(1); return d ? 'https://wa.me/' + d : null; }
async function bukaBerkasPpdb(jalur) {
  const w = DI_APLIKASI ? null : window.open('', '_blank');
  const { data, error } = await sb.storage.from('ppdb').createSignedUrl(jalur, 600);
  if (error || !data) { if (w) w.close(); return toast('Berkas tidak bisa dibuka: ' + (error ? pesanGalat(error) : ''), true); }
  if (w) w.location = data.signedUrl; else location.href = data.signedUrl;
}

async function halamanPendaftar() {
  const judul = '🧾 Pendaftar PPDB';
  kerangka(judul, 'Memuat…');
  const awal0 = location.hash;
  const { data, error } = await sb.from('pendaftar').select('*').order('dibuat', { ascending: false });
  if (location.hash !== awal0) return;
  if (error) return kerangka(judul, null, h('div', { class: 'pesan ' + (tabelBelumAda(error) ? 'peringatan' : 'galat') }, tabelBelumAda(error) ? PESAN_BELUM_PASANG : pesanGalat(error)));
  const semua = data || [];
  const sp = saklarProgram(semua, () => gambar(), x => x.status_bayar === 'menunggu');
  const ringkas = h('div', { class: 'ringkas-ppdb' });
  const gambarRingkas = (basis) => {
    const n = (f) => basis.filter(f).length;
    ringkas.replaceChildren(...[
      ['Total pendaftar', basis.length], ['Bukti bayar perlu dicek', n(x => x.status_bayar === 'menunggu')],
      ['Wawancara lengkap', n(x => x.wawancara_lengkap)], ['Lulus tes awal', n(x => x.tes_awal === 'lulus')], ['Dinyatakan LULUS', n(x => x.kelulusan === 'lulus')],
    ].map(([t, v]) => h('div', null, h('b', null, v), h('small', null, t))));
  };
  const FILTER = {
    semua: ['Semua pendaftar', () => true],
    bayar: ['Perlu cek bukti bayar', x => x.status_bayar === 'menunggu'],
    belum_bayar: ['Belum bayar / ditolak', x => x.status_bayar === 'belum' || x.status_bayar === 'ditolak'],
    proses: ['Sedang mengisi data', x => (x.status_bayar === 'menunggu' || x.status_bayar === 'diterima') && !x.wawancara_lengkap],
    tes_awal: ['Menunggu hasil tes awal', x => x.wawancara_lengkap && x.tes_awal === 'belum'],
    tes_akhir: ['Menunggu hasil tes akhir', x => x.tes_awal === 'lulus' && x.tes_akhir === 'belum'],
    grup_baru: ['Lulus tahap akhir, belum buka grup Santri Baru', x => layakGrupBaru(x) && !x.gabung_santri_baru],
    lulus: ['Lulus', x => x.kelulusan === 'lulus'], cadangan: ['Cadangan', x => x.kelulusan === 'cadangan'], tidak: ['Tidak lulus', x => x.kelulusan === 'tidak_lulus'],
  };
  const pilihF = h('select', null, Object.entries(FILTER).map(([k, [t]]) => h('option', { value: k }, t)));
  const pilihJ = h('select', null, h('option', { value: '' }, 'Semua jenjang'), h('option', { value: 'SMP' }, 'SMP'), h('option', { value: 'SMA' }, 'SMA'));
  const cari = h('input', { type: 'search', placeholder: 'Cari nama, nomor, atau email…' });
  const tbody = h('tbody');
  let tersaring = semua;
  const gambar = () => {
    const q = cari.value.trim().toLowerCase();
    const basis = semua.filter(sp.cocok);
    gambarRingkas(basis);
    tersaring = basis.filter(FILTER[pilihF.value][1]).filter(x => !pilihJ.value || x.jenjang === pilihJ.value)
      .filter(x => !q || [x.nama, x.nomor, x.email, x.no_wa].some(v => String(v || '').toLowerCase().includes(q)));
    tbody.replaceChildren(...(tersaring.length ? tersaring.map(x => h('tr', { class: 'baris-klik', onclick: () => { location.hash = '#/pendaftar/' + x.id; } },
      h('td', null, h('b', null, x.nomor || '-'), h('br'), h('small', null, tglId(x.dibuat))),
      h('td', null, h('b', null, x.nama || '(tanpa nama)'), h('br'), h('small', null, x.email || '')),
      h('td', null, x.jenjang ? x.jenjang + ' · ' + x.program : h('small', null, 'Belum memilih')),
      h('td', null, lencanaStatus('bayar', x.status_bayar)),
      h('td', null, (x.biodata_lengkap ? '✅' : '⬜') + ' / ' + (x.wawancara_lengkap ? '✅' : '⬜')),
      h('td', null, lencanaStatus('tes', x.tes_awal)), h('td', null, lencanaStatus('tes', x.tes_akhir)),
      h('td', null, lencanaStatus('kelulusan', x.kelulusan)))) : [h('tr', null, h('td', { colspan: 8, style: 'text-align:center;color:var(--abu);padding:24px' }, 'Tidak ada pendaftar.'))]));
    ingatUrutan(tersaring, '#/pendaftar');
  };
  [pilihF, pilihJ].forEach(el => el.addEventListener('change', gambar));
  cari.addEventListener('input', gambar);
  gambar();
  const unduh = h('button', { class: 'btn btn-garis btn-kecil', type: 'button', onclick: () => unduhCsvPendaftar(tersaring, akhiranProgram(sp)) }, '⬇️ Unduh data (Excel/CSV)');
  kerangka(judul, 'Pilih program di bawah. Data SMP dan SMA setiap program digabung; gunakan saringan jenjang untuk memisahkannya. Klik nama pendaftar untuk melihat berkas, biodata, wawancara, mengisi nilai, dan mengubah status seleksi.',
    tabPpdb('daftar'), sp.el, ringkas,
    h('div', { class: 'panel' },
      h('div', { class: 'alat-ppdb' }, pilihF, pilihJ, cari, unduh),
      h('div', { class: 'tabel-wrap' }, h('table', { class: 'tabel-ppdb' },
        h('thead', null, h('tr', null, ['No. / Tanggal', 'Nama', 'Pilihan', 'Pembayaran', 'Biodata / Wawancara', 'Tes awal', 'Tes akhir', 'Kelulusan'].map(t => h('th', null, t)))), tbody))),
    await panelGrupWa(), await panelGrupSantriBaru());
}

// Calon santri yang lulus Tes Tahap Akhir (atau LULUS, bukan cadangan/tidak lulus)
const layakGrupBaru = (x) => x.kelulusan === 'lulus' || (x.tes_akhir === 'lulus' && x.kelulusan === 'belum');
const LINK_WA = /^https:\/\/(chat\.whatsapp\.com|wa\.me|whatsapp\.com)\//i;
const grupUntuk = (daftar, x) => (daftar || []).filter(g => g && LINK_WA.test(g.link || '')
  && (!g.program || g.program === kodeProgram(x.program)) && (!g.jenjang || g.jenjang === x.jenjang));
async function panelGrupSantriBaru() {
  const kunci = programSaya();
  const box = h('div', { class: 'panel' }, h('h3', null, '🎓 Link grup WhatsApp Santri Baru'),
    h('p', { class: 'ket' }, 'Tombol gabung grup ini otomatis muncul di bagian atas dashboard calon santri begitu ia dinyatakan lulus Tes Tahap Akhir (atau LULUS). Sebelum itu link tidak terlihat. Calon santri hanya melihat grup yang cocok dengan program dan jenjangnya. Saat ia menekan tombolnya, tanda "sudah membuka link grup" tercatat di datanya.'));
  const { data, error } = await sb.from('ppdb_grup_lulus').select('grup').eq('id', 1).maybeSingle();
  if (error) {
    box.append(h('div', { class: 'pesan ' + (tabelBelumAda(error) ? 'peringatan' : 'galat') }, tabelBelumAda(error)
      ? 'Fitur grup Santri Baru belum dipasang di database. Jalankan ulang file supabase/ppdb-online.sql (versi terbaru) di Supabase → SQL Editor. File itu aman dijalankan ulang.' : pesanGalat(error)));
    return box;
  }
  const semuaGrup = salin((data && data.grup) || []);
  const grup = kunci ? semuaGrup.filter(g => (g.program || '') === kunci) : semuaGrup;
  const lain = semuaGrup.length - grup.length;
  const opsiProgram = kunci ? [[kunci, namaProgram(kunci)]] : [['', 'Semua program'], ...PROGRAM_PPDB];
  const daftar = h('div');
  const gambar = () => daftar.replaceChildren(...grup.map((g, i) => h('div', { class: 'baris-grup baris-grup-baru' },
    h('input', { type: 'text', placeholder: 'Nama grup, mis. Santri Baru Tahfizh 2027', value: g.nama || '', oninput: e => { g.nama = e.target.value; } }),
    h('input', { type: 'url', placeholder: 'https://chat.whatsapp.com/…', value: g.link || '', oninput: e => { g.link = e.target.value.trim(); } }),
    h('select', { title: 'Untuk program', onchange: e => { g.program = e.target.value; } },
      opsiProgram.map(([k, t]) => h('option', { value: k, selected: (g.program || '') === k }, t))),
    h('select', { title: 'Untuk jenjang', onchange: e => { g.jenjang = e.target.value; } },
      [['', 'SMP & SMA'], ['SMP', 'SMP saja'], ['SMA', 'SMA saja']].map(([k, t]) => h('option', { value: k, selected: (g.jenjang || '') === k }, t))),
    h('button', { class: 'ikon-btn hapus', type: 'button', title: 'Hapus', onclick: () => { grup.splice(i, 1); gambar(); } }, '✕'))));
  gambar();
  const btn = h('button', { class: 'btn btn-emas btn-kecil', type: 'button', onclick: async () => {
    const bersih = grup.filter(g => g.link).map(g => ({ nama: String(g.nama || '').trim(), link: String(g.link).trim(), program: kunci || g.program || '', jenjang: g.jenjang || '' }));
    if (bersih.some(g => !LINK_WA.test(g.link))) return toast('Link grup harus diawali https://chat.whatsapp.com/', true);
    sibuk(btn, true, 'Menyimpan…');
    const { data: d2, error: e2 } = await sb.from('ppdb_grup_lulus').upsert({ id: 1, grup: bersih }).select();
    sibuk(btn, false, '💾 Simpan grup Santri Baru');
    if (e2 || !d2 || !d2.length) return toast('Gagal menyimpan: ' + (e2 ? pesanGalat(e2) : 'tidak ada akses'), true);
    toast('Link grup WhatsApp Santri Baru disimpan.');
  } }, '💾 Simpan grup Santri Baru');
  box.append(daftar, h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin-top:10px' },
    h('button', { class: 'btn btn-garis btn-kecil', type: 'button', onclick: () => { grup.push({ nama: '', link: '', program: kunci || '', jenjang: '' }); gambar(); } }, '+ Tambah grup'), btn));
  if (kunci && lain) box.append(h('p', { class: 'ket', style: 'margin-top:10px' }, lain + ' grup lain (untuk program lain atau kedua program) diatur admin dan tidak berubah.'));
  return box;
}

async function panelGrupWa() {
  const box = h('div', { class: 'panel' }, h('h3', null, '💬 Link grup WhatsApp calon santri'),
    h('p', { class: 'ket' }, 'Link ini hanya terlihat oleh calon santri yang sudah mengisi formulir wawancara (langkah 07). Contoh link: https://chat.whatsapp.com/…'));
  const { data, error } = await sb.from('ppdb_rahasia').select('grup_wa').eq('id', 1).maybeSingle();
  if (error) { box.append(h('div', { class: 'pesan galat' }, pesanGalat(error))); return box; }
  const grup = salin((data && data.grup_wa) || []);
  const daftar = h('div');
  const gambar = () => daftar.replaceChildren(...grup.map((g, i) => h('div', { class: 'baris-grup' },
    h('input', { type: 'text', placeholder: 'Nama grup, mis. Grup PPDB SMP', value: g.nama || '', oninput: e => { g.nama = e.target.value; } }),
    h('input', { type: 'url', placeholder: 'https://chat.whatsapp.com/…', value: g.link || '', oninput: e => { g.link = e.target.value.trim(); } }),
    h('button', { class: 'ikon-btn hapus', type: 'button', title: 'Hapus', onclick: () => { grup.splice(i, 1); gambar(); } }, '✕'))));
  gambar();
  const btn = h('button', { class: 'btn btn-emas btn-kecil', type: 'button', onclick: async () => {
    const bersihGrup = grup.filter(g => g.link);
    if (bersihGrup.some(g => !/^https:\/\/(chat\.whatsapp\.com|wa\.me|whatsapp\.com)\//i.test(g.link))) return toast('Link grup harus diawali https://chat.whatsapp.com/', true);
    sibuk(btn, true, 'Menyimpan…');
    const { data: d2, error: e2 } = await sb.from('ppdb_rahasia').upsert({ id: 1, grup_wa: bersihGrup, diubah: new Date().toISOString() }).select();
    sibuk(btn, false, '💾 Simpan link grup');
    if (e2 || !d2 || !d2.length) return toast('Gagal menyimpan: ' + (e2 ? pesanGalat(e2) : 'tidak ada akses'), true);
    toast('Link grup WhatsApp disimpan.');
  } }, '💾 Simpan link grup');
  box.append(daftar, h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin-top:10px' },
    h('button', { class: 'btn btn-garis btn-kecil', type: 'button', onclick: () => { grup.push({ nama: '', link: '' }); gambar(); } }, '+ Tambah grup'), btn));
  return box;
}

function unduhCsvPendaftar(baris, akhiran = '') {
  const bio = (window.PPDB_BIODATA || []).flatMap(g => g.isian);
  const tanya = [...new Set(baris.flatMap(x => Object.keys(x.wawancara || {})))];
  const kolom = [['Nomor', x => x.nomor], ['Tanggal daftar', x => tglId(x.dibuat)], ['Nama', x => x.nama], ['Email', x => x.email], ['No. WA', x => x.no_wa],
    ['Jenjang', x => x.jenjang], ['Program', x => x.program], ['Pembayaran', x => ST().bayar[x.status_bayar]],
    ...bio.map(([k, label]) => [label, x => (x.biodata || {})[k]]),
    ...tanya.map(q => ['Wawancara: ' + q, x => (x.wawancara || {})[q]]),
    ['Gabung grup WA', x => x.gabung_grup ? 'Ya' : 'Belum'], ['Tes awal', x => ST().tes[x.tes_awal]], ['Tes akhir', x => ST().tes[x.tes_akhir]],
    ['Kelulusan', x => ST().kelulusan[x.kelulusan]], ['Grup WA Santri Baru', x => x.gabung_santri_baru ? 'Sudah membuka link' : layakGrupBaru(x) ? 'Belum' : ''],
    ['Pesan panitia', x => x.pesan_panitia]];
  const sel = (v) => { let t = String(v == null ? '' : v).replace(/\r?\n/g, ' '); if (/^[=+\-@]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
  const csv = [kolom.map(k => sel(k[0])).join(';'), ...baris.map(x => kolom.map(k => sel(k[1](x))).join(';'))].join('\r\n');
  const a = h('a', { href: URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' })), download: 'pendaftar-ppdb' + akhiran + '-' + new Date().toISOString().slice(0, 10) + '.csv' });
  document.body.append(a); a.click(); a.remove();
}

async function halamanPendaftarDetail(id, bagian) {
  kerangka('🧾 Data pendaftar', 'Memuat…');
  const awal0 = location.hash;
  const { data: x, error } = await sb.from('pendaftar').select('*').eq('id', id).maybeSingle();
  if (location.hash !== awal0) return;
  const ASAL = { '#/pendaftar/nilai': '← Kembali ke rekap nilai', '#/pendaftar/berkas': '← Kembali ke berkas & tagihan' };
  const a0 = bacaSesi('asal-ppdb');
  const asal = ASAL[a0] ? [a0, ASAL[a0]] : ['#/pendaftar', '← Kembali ke daftar pendaftar'];
  if (error || !x) return kerangka('🧾 Data pendaftar', null, h('div', { class: 'pesan galat' }, error ? (tabelBelumAda(error) ? PESAN_BELUM_PASANG : pesanGalat(error)) : 'Pendaftar tidak ditemukan.'),
    h('a', { href: asal[0] }, asal[1]));
  const infoBerkas = { lengkap: null, teks: '' };
  const [navigasi, nilaiPanel, berkasPanel, grupBaruPanel] = await Promise.all([navigasiPendaftar(id, bagian), panelNilai(x), panelBerkas(x, infoBerkas), panelGrupBaruPendaftar(x)]);
  if (location.hash !== awal0) return;
  const ubah = { status_bayar: x.status_bayar, tes_awal: x.tes_awal, tes_akhir: x.tes_akhir, kelulusan: x.kelulusan, pesan_panitia: x.pesan_panitia || '' };
  const pilih = (kolom, jenis, label, ket) => h('div', { class: 'medan' }, h('label', null, label),
    h('select', { onchange: e => { ubah[kolom] = e.target.value; tandaiKotor(); } },
      Object.entries(ST()[jenis]).map(([k, t]) => h('option', { value: k, selected: ubah[kolom] === k }, t))), ket ? h('div', { class: 'ket' }, ket) : null);
  const btn = h('button', { class: 'btn btn-emas', type: 'button', onclick: async () => {
    if (ubah.tes_akhir === 'lulus' && x.tes_akhir !== 'lulus' && infoBerkas.lengkap === false
      && !confirm('Berkas syarat lulus belum lengkap (' + infoBerkas.teks + '). Tetap nyatakan lulus tes tahap akhir?')) return;
    sibuk(btn, true, 'Menyimpan…');
    const { data: d2, error: e2 } = await sb.from('pendaftar').update(ubah).eq('id', id).select();
    sibuk(btn, false, '💾 Simpan status');
    if (e2 || !d2 || !d2.length) return toast('Gagal menyimpan: ' + (e2 ? pesanGalat(e2) : 'tidak ada akses'), true);
    kotor = false; Object.assign(x, ubah); toast('Status pendaftar disimpan. Calon santri langsung melihatnya di dashboard.');
  } }, '💾 Simpan status');
  const tombolBerkas = (jalur, teks) => jalur ? h('button', { class: 'btn btn-garis btn-kecil', type: 'button', onclick: () => bukaBerkasPpdb(jalur) }, teks) : h('small', { style: 'color:var(--abu)' }, 'Belum diunggah');
  const bio = x.biodata || {};
  const biodata = (window.PPDB_BIODATA || []).map(g => h('div', { class: 'grup-data' }, h('h4', null, g.judul),
    h('dl', { class: 'data-ppdb' }, g.isian.flatMap(([k, label]) => [h('dt', null, label), h('dd', null, bio[k] || '-')]))));
  const waw = Object.entries(x.wawancara || {});
  const hp = waLink(x.no_wa);
  const hapus = h('button', { class: 'btn btn-merah btn-kecil', type: 'button', onclick: async () => {
    if (!confirm('Hapus data pendaftar ' + (x.nama || x.email) + '? ' + (adalahAdmin() ? 'Akunnya juga ikut dihapus. ' : '') + 'Tindakan ini tidak bisa dibatalkan.')) return;
    const { error: e3 } = adalahAdmin() ? await sb.rpc('admin_hapus_akun', { pengguna: id }) : await sb.from('pendaftar').delete().eq('id', id);
    if (e3) return toast('Gagal menghapus: ' + pesanGalat(e3), true);
    toast('Pendaftar dihapus.'); kotor = false; location.hash = '#/pendaftar';
  } }, 'Hapus pendaftar');
  kerangka('🧾 ' + (x.nama || 'Pendaftar'), null,
    h('div', { class: 'nav-pendaftar' }, h('a', { href: asal[0] }, asal[1]), navigasi),
    h('div', { class: 'panel' }, h('div', { class: 'kepala-ppdb' },
      h('div', null, h('small', null, 'No. pendaftaran'), h('b', null, x.nomor || '-')),
      h('div', null, h('small', null, 'Email'), h('b', null, x.email || '-')),
      h('div', null, h('small', null, 'WhatsApp'), hp ? h('a', { href: hp, target: '_blank', rel: 'noopener' }, x.no_wa) : h('b', null, '-')),
      h('div', null, h('small', null, 'Mendaftar'), h('b', null, tglId(x.dibuat))),
      h('div', null, h('small', null, 'Pilihan'), h('b', null, x.jenjang ? x.jenjang + ' · ' + x.program : 'Belum memilih')))),
    h('div', { class: 'panel' }, h('h3', null, 'Status seleksi'),
      h('div', { class: 'kisi-status' },
        h('div', null, pilih('status_bayar', 'bayar', '03 · Pembayaran registrasi'), h('div', { class: 'medan' }, tombolBerkas(x.bukti_bayar, '📄 Lihat bukti bayar'))),
        pilih('tes_awal', 'tes', '08 · Tes tahap awal'),
        h('div', null, pilih('tes_akhir', 'tes', '09 · Tes tahap akhir'), h('div', { class: 'medan' }, infoBerkas.lengkap === null ? tombolBerkas(x.surat_sehat, '📄 Lihat surat kesehatan')
          : h('button', { class: 'btn btn-garis btn-kecil', type: 'button', onclick: () => document.getElementById('panel-berkas').scrollIntoView({ behavior: 'smooth' }) }, '📎 Berkas syarat: ' + infoBerkas.teks))),
        pilih('kelulusan', 'kelulusan', '10 · Pengumuman kelulusan', 'Hasil ini langsung tampil di dashboard calon santri.')),
      h('div', { class: 'medan' }, h('label', null, 'Pesan untuk calon santri (tampil di dashboard-nya)'),
        h('textarea', { value: ubah.pesan_panitia, placeholder: 'Contoh: Bukti transfer kurang jelas, mohon unggah ulang.', oninput: e => { ubah.pesan_panitia = e.target.value; tandaiKotor(); } })),
      h('div', { class: 'aksi-simpan' }, btn)),
    grupBaruPanel,
    berkasPanel,
    nilaiPanel,
    h('div', { class: 'panel' }, h('h3', null, '05 · Biodata ', x.biodata_lengkap ? '✅' : '(belum lengkap)'), ...biodata),
    h('div', { class: 'panel' }, h('h3', null, '06 · Formulir wawancara ', x.wawancara_lengkap ? '✅' : '(belum lengkap)'),
      waw.length ? h('dl', { class: 'data-ppdb tanya' }, waw.flatMap(([q, a]) => [h('dt', null, q), h('dd', null, a || '-')])) : h('p', { class: 'ket' }, 'Belum diisi.'),
      h('p', { class: 'ket' }, '07 · Join grup WhatsApp: ', x.gabung_grup ? 'sudah bergabung ✅' : 'belum')),
    h('div', { class: 'panel' }, h('h3', null, 'Hapus data'), h('p', { class: 'ket' }, 'Gunakan hanya untuk data ganda atau pendaftaran yang dibatalkan.'), hapus));
  if (bagian === 'nilai') { const el = document.getElementById('panel-nilai'); if (el) { el.scrollIntoView({ block: 'start' }); const i = el.querySelector('input'); if (i) i.focus({ preventScroll: true }); } }
  if (bagian === 'berkas') { const el = document.getElementById('panel-berkas'); if (el) el.scrollIntoView({ block: 'start' }); }
}

// Panel di halaman pendaftar: status grup WA Santri Baru + kirim link lewat WhatsApp panitia
async function panelGrupBaruPendaftar(x) {
  if (!layakGrupBaru(x) && !x.gabung_santri_baru) return null;
  const { data, error } = await sb.from('ppdb_grup_lulus').select('grup').eq('id', 1).maybeSingle();
  if (error) return null; // fitur belum dipasang di database
  const cocok = grupUntuk(data && data.grup, x);
  const hp = waLink(x.no_wa);
  const pesan = 'Assalamu\'alaikum. Alhamdulillah, ananda ' + (x.nama || '') + ' (' + (x.nomor || '') + ') lulus Tes Tahap Akhir PPDB Imam As-Syafi’i Sengkang. Silakan bergabung ke Grup WhatsApp Santri Baru:\n'
    + cocok.map(g => (g.nama ? g.nama + ': ' : '') + g.link).join('\n');
  return h('div', { class: 'panel' }, h('h3', null, '🎓 Grup WhatsApp Santri Baru'),
    h('p', null, x.gabung_santri_baru ? '✅ Calon santri sudah membuka link grup dari dashboard-nya.' : 'Calon santri belum membuka link grup. Tombol gabung sudah tampil otomatis di dashboard-nya.'),
    !cocok.length ? h('div', { class: 'pesan peringatan' }, 'Belum ada link grup untuk ' + (x.program || 'program ini') + (x.jenjang ? ' ' + x.jenjang : '') + '. Isi di halaman Pendaftar PPDB → Link grup WhatsApp Santri Baru.')
      : hp && !x.gabung_santri_baru ? h('a', { class: 'btn btn-garis btn-kecil', href: hp + '?text=' + encodeURIComponent(pesan), target: '_blank', rel: 'noopener' }, '💬 Kirim link grup ke WhatsApp ' + x.no_wa) : null);
}

/* ---------- Nilai tes & rekap kelulusan PPDB (panitia) ---------- */
const PESAN_NILAI_BELUM = 'Fitur nilai tes belum dipasang di database. Jalankan ulang file supabase/ppdb-online.sql (versi terbaru) di Supabase → SQL Editor. File itu aman dijalankan ulang.';
const fiturBelumAda = (e) => tabelBelumAda(e) || (e && (e.code === 'PGRST202' || e.code === '42883' || /could not find the function/i.test(e.message || '')));
const angkaId = (v, d = 1) => (v == null || v === '' || isNaN(v)) ? '–' : Number(v).toLocaleString('id-ID', { maximumFractionDigits: d });
const maksKomponen = (k) => Number(k.maks) > 0 ? Number(k.maks) : 100;
const bobotKomponen = (k) => (k.bobot === undefined || k.bobot === null || k.bobot === '' || isNaN(Number(k.bobot))) ? 1 : Math.max(0, Number(k.bobot));
const adaNilai = (v) => v !== undefined && v !== null && v !== '' && !isNaN(Number(v));
function bacaSesi(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
function catatanPengaturanBersama(apa) {
  return h('div', { class: 'pesan info', style: 'margin-bottom:16px' }, '⚙️ ' + apa + ' berlaku untuk kedua program, sehingga hanya bisa diubah oleh admin atau panitia semua program.');
}
function bacaIngat(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function tulisIngat(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* abaikan */ } }
// Data pendaftar dipisah per program; SMP & SMA dalam satu program digabung (jenjang tetap bisa disaring).
// Sekolah ini tidak memakai program Tahfizh/Takhassus, hanya jenjang SMP & SMA: saklar per program disembunyikan.
// Kode internal 'tahfizh' dipakai sebagai satu-satunya program Bidang Kurikulum (tabel ag_* menyimpan kode ini).
const SATU_PROGRAM = true;
const PROGRAM_PPDB = SATU_PROGRAM ? [['tahfizh', 'SMP & SMA']] : [['takhassus', 'Program Takhassus'], ['tahfizh', 'Program Tahfizh']];
const kodeProgram = (nama) => { const t = String(nama || '').toLowerCase(); return /takh/.test(t) ? 'takhassus' : /tahf/.test(t) ? 'tahfizh' : t ? 'lain' : 'belum'; };
// semua: baris pendaftar (berisi .program); ubah(): dipanggil saat program diganti; perluCek(x): penanda pekerjaan yang menunggu (opsional)
function saklarProgram(semua, ubah, perluCek) {
  const kunci = programSaya(); // akun khusus satu program: hanya program itu (+ yang belum memilih)
  if (SATU_PROGRAM) return { el: h('div', { hidden: true }), gambar: () => {}, cocok: () => true, kode: () => 'semua' };
  let aktif = kunci || bacaIngat('program-ppdb');
  if (!['takhassus', 'tahfizh', 'belum', 'semua'].includes(aktif)) aktif = 'takhassus';
  const cocok = (x, k) => k === 'semua' || kodeProgram(x.program) === k;
  const el = h('div', { class: 'saklar-program', role: 'group', 'aria-label': 'Pilih program' });
  const gambar = () => {
    const opsi = [...PROGRAM_PPDB, ['belum', 'Belum memilih program'], ['semua', 'Semua program']]
      .filter(([k]) => !kunci || k === kunci || k === 'belum')
      .filter(([k]) => k !== 'belum' || aktif === 'belum' || semua.some(x => cocok(x, 'belum')));
    el.replaceChildren(...opsi.map(([k, t]) => {
      const n = semua.filter(x => cocok(x, k)).length;
      const cek = perluCek && k !== 'semua' && k !== aktif ? semua.filter(x => cocok(x, k) && perluCek(x)).length : 0;
      return h('button', { type: 'button', class: k === aktif ? 'aktif' : null, 'aria-pressed': String(k === aktif),
        onclick: () => { if (aktif === k) return; aktif = k; if (!kunci) tulisIngat('program-ppdb', k); gambar(); ubah(); } },
        h('span', null, t), h('span', { class: 'jml' }, n), cek ? h('span', { class: 'cek' }, cek + ' perlu dicek') : null);
    }));
  };
  gambar();
  return { el, gambar, cocok: (x) => cocok(x, aktif), kode: () => aktif };
}
const akhiranProgram = (sp) => sp && sp.kode() !== 'semua' ? '-' + sp.kode() : '';
// Program akun yang sedang masuk ('' = semua program). Admin selalu semua program.
const programSaya = () => (!profil || !peranSaya || (peranSaya.akses || []).includes('*')) ? '' : (profil.program_ppdb || '');
const namaProgram = (k) => (PROGRAM_PPDB.find(p => p[0] === k) || [])[1] || '';
// Akun khusus satu program (mis. Tim Media Program Tahfizh): program lain yang isinya tidak boleh diubah
const programLainSaya = () => { const p = programSaya(); return p === 'tahfizh' ? 'takhassus' : p === 'takhassus' ? 'tahfizh' : ''; };
// Item isi website milik program lain (dijaga juga di database: trigger jaga_konten_program, tim-media.sql)
const milikProgramLain = (kunci, it) => {
  const lain = programLainSaya(); if (!lain || !it || typeof it !== 'object') return false;
  if (typeof it.program === 'string') return kodeProgram(it.program) === lain;
  return kunci === 'program_pendidikan' && typeof it.nama === 'string' && kodeProgram(it.nama) === lain;
};
// Item "Kedua program" (isian Program kosong/"Kedua program"/belum ada) di daftar yang punya isian Program
// dipakai kedua program: akun berprogram hanya bisa melihatnya (dijaga juga di database)
const itemBersamaTerkunci = (it) => !!programLainSaya() && !!it && typeof it === 'object'
  && (it.program == null || typeof it.program === 'string') && !['takhassus', 'tahfizh'].includes(kodeProgram(it.program));
function ingatUrutan(baris, asal) { try { sessionStorage.setItem('urutan-ppdb', JSON.stringify(baris.map(x => x.id))); sessionStorage.setItem('asal-ppdb', asal); } catch (e) { /* abaikan */ } }
function tabPpdb(aktif) {
  return h('nav', { class: 'tab-ppdb' },
    h('a', { href: '#/pendaftar', class: aktif === 'daftar' ? 'aktif' : null }, '🧾 Daftar pendaftar'),
    h('a', { href: '#/pendaftar/nilai', class: aktif === 'nilai' ? 'aktif' : null }, '📊 Rekap nilai & kelulusan'),
    h('a', { href: '#/pendaftar/berkas', class: aktif === 'berkas' ? 'aktif' : null }, '📎 Berkas & tagihan'));
}
// Nilai akhir = rata-rata (berbobot) semua komponen yang sudah diisi, diubah ke skala 0–100
const berlakuUntuk = (k, jenjang) => !k.berlaku || k.berlaku === 'Semua jenjang' || !jenjang || k.berlaku === jenjang;
function hitungNilai(kompSemua, nilai, jenjang) {
  nilai = nilai || {};
  const komp = kompSemua.filter(k => berlakuUntuk(k, jenjang));
  let jumlah = 0, bobot = 0, terisi = 0, dihitung = 0, dihitungTerisi = 0;
  for (const k of komp) {
    const ada = adaNilai(nilai[k.kode]);
    if (ada) terisi++;
    const w = bobotKomponen(k);
    if (!w) continue;
    dihitung++;
    if (!ada) continue;
    dihitungTerisi++;
    jumlah += Math.min(100, Math.max(0, Number(nilai[k.kode]) / maksKomponen(k) * 100)) * w; bobot += w;
  }
  return { akhir: bobot ? jumlah / bobot : null, terisi, total: komp.length, lengkap: dihitung > 0 && dihitungTerisi === dihitung };
}
async function muatPenilaian() {
  const { data, error } = await sb.from('ppdb_penilaian').select('*').eq('id', 1).maybeSingle();
  if (error) return { error };
  const komponen = data ? (Array.isArray(data.komponen) ? data.komponen : []) : salin(window.PPDB_KOMPONEN_AWAL || []);
  // Versi awal menyimpan surah di "keterangan" (mis. "Dari 13 ayat (QS. Al-Jumu'ah ayat 1-8)") → pindahkan ke isian surah
  komponen.forEach(k => {
    const m = !k.materi && typeof k.keterangan === 'string' && k.keterangan.match(/^dari\s+\d+(?:[.,]\d+)?\s*[^()]*\((.+)\)\s*$/i);
    if (m) { k.materi = m[1].trim(); k.keterangan = ''; }
  });
  return { komponen, batas: data && data.batas_lulus != null && data.batas_lulus !== '' ? Number(data.batas_lulus) : null };
}
function teksIsian(k) {
  const jml = k.jenis === 'Jumlah', maks = maksKomponen(k), materi = String(k.materi || '').trim();
  let ket = jml ? 'Dari ' + maks + ' ' + (k.satuan || '') + (materi ? ' (' + materi + ')' : '')
    : [materi, maks !== 100 ? 'maks. ' + maks : ''].filter(Boolean).join(' · ');
  if (k.keterangan) ket = (ket ? ket + ' · ' : '') + k.keterangan;
  return { contoh: jml ? 'Jumlah ' + (k.satuan || '') + ' dihafalkan' : 'Nilai ' + (k.nama || ''), ket: ket.replace(/\s+/g, ' ').trim() };
}

// dasar: '#/pendaftar/' (panitia) atau '#/nilai-tes/' (penguji)
async function navigasiPendaftar(id, bagian, dasar = '#/pendaftar/') {
  let urutan = null;
  try { urutan = JSON.parse(bacaSesi('urutan-ppdb') || 'null'); } catch (e) { urutan = null; }
  if (!Array.isArray(urutan) || !urutan.includes(id)) {
    const { data } = dasar === '#/nilai-tes/' ? await sb.rpc('peserta_tes') : await sb.from('pendaftar').select('id').order('dibuat', { ascending: true });
    urutan = (data || []).map(r => r.id);
  }
  const i = urutan.indexOf(id);
  if (i < 0 || urutan.length < 2) return null;
  const ke = (j) => dasar + urutan[j] + (bagian ? '/' + bagian : '');
  const keNilaiBerikut = dasar === '#/pendaftar/' ? dasar + urutan[i + 1] + '/nilai' : dasar + urutan[i + 1];
  return h('div', { class: 'geser-pendaftar' },
    i > 0 ? h('a', { href: ke(i - 1) }, '‹ Sebelumnya') : h('span', null, '‹ Sebelumnya'),
    h('small', null, (i + 1) + ' dari ' + urutan.length),
    i < urutan.length - 1 ? h('a', { href: ke(i + 1), 'data-lanjut': keNilaiBerikut }, 'Berikutnya ›') : h('span', null, 'Berikutnya ›'));
}

async function panelNilai(x) {
  const box = h('div', { class: 'panel', id: 'panel-nilai' }, h('h3', null, '📝 Nilai tes'));
  const [pn, nl] = await Promise.all([muatPenilaian(), sb.from('pendaftar_nilai').select('*').eq('id', x.id).maybeSingle()]);
  const err = pn.error || nl.error;
  if (err) { box.append(h('div', { class: 'pesan ' + (tabelBelumAda(err) ? 'peringatan' : 'galat') }, tabelBelumAda(err) ? PESAN_NILAI_BELUM : pesanGalat(err))); return box; }
  const komp = pn.komponen.filter(k => berlakuUntuk(k, x.jenjang));
  const linkAtur = boleh('pendaftar') && !programSaya() ? h('a', { href: '#/pendaftar/nilai' }, 'Rekap nilai → Pengaturan nilai') : null;
  if (!komp.length) { box.append(h('p', { class: 'ket' }, 'Belum ada komponen nilai' + (x.jenjang ? ' untuk ' + x.jenjang : '') + '. ', linkAtur ? ['Atur dulu di ', linkAtur, '.'] : 'Hubungi panitia SPMB.')); return box; }
  const nilai = salin((nl.data && nl.data.nilai) || {}), catatan = salin((nl.data && nl.data.catatan) || {});
  const akhir = h('div', { class: 'nilai-akhir' });
  const hitungUlang = () => {
    const r = hitungNilai(komp, nilai, x.jenjang);
    let ket = r.terisi + ' dari ' + r.total + ' komponen terisi';
    if (pn.batas != null && r.akhir != null) ket += r.akhir >= pn.batas ? ' · memenuhi batas lulus (' + angkaId(pn.batas) + ')' : ' · di bawah batas lulus (' + angkaId(pn.batas) + ')';
    akhir.className = 'nilai-akhir' + (pn.batas != null && r.lengkap ? (r.akhir >= pn.batas ? ' lulus' : ' kurang') : '');
    akhir.replaceChildren(h('span', null, 'Nilai akhir'), h('b', null, angkaId(r.akhir)), h('small', null, ket));
  };
  const form = h('div', { class: 'form-nilai' });
  komp.forEach(k => {
    const t = teksIsian(k), maks = maksKomponen(k);
    const inp = h('input', { type: 'number', min: 0, max: maks, step: 'any', inputmode: 'decimal', placeholder: t.contoh, value: adaNilai(nilai[k.kode]) ? nilai[k.kode] : '',
      'aria-label': k.nama, class: k.jenis === 'Jumlah' ? 'pendek' : null });
    inp.addEventListener('input', () => {
      const v = inp.value.trim();
      if (v === '') delete nilai[k.kode]; else nilai[k.kode] = Number(v);
      inp.classList.toggle('salah', v !== '' && (Number(v) < 0 || Number(v) > maks));
      tandaiKotor(); hitungUlang();
    });
    const sel = h('div', { class: 'isian-nilai' }, h('div', { class: 'baris-isian' }, inp, t.ket ? h('span', { class: 'ket-nilai' }, t.ket) : null));
    if (k.catatan) sel.append(h('textarea', { rows: 3, placeholder: 'Catatan nilai ' + (k.nama || ''), value: catatan[k.kode] || '',
      oninput: e => { catatan[k.kode] = e.target.value; tandaiKotor(); } }));
    form.append(h('label', { class: 'label-nilai' }, k.nama || '(tanpa nama)'), sel);
  });
  hitungUlang();
  const simpan = async (btn, lanjut) => {
    const salah = komp.find(k => adaNilai(nilai[k.kode]) && (Number(nilai[k.kode]) < 0 || Number(nilai[k.kode]) > maksKomponen(k)));
    if (salah) return toast('Nilai ' + salah.nama + ' harus antara 0 dan ' + maksKomponen(salah) + '.', true);
    const cat = {};
    Object.entries(catatan).forEach(([kk, v]) => { if (String(v || '').trim()) cat[kk] = String(v).trim(); });
    const teks = btn.textContent;
    sibuk(btn, true, 'Menyimpan…');
    try { await pastikanSesi(); } catch (e) { sibuk(btn, false, teks); return toast('Gagal menyimpan: ' + pesanGalat(e), true); }
    const { data, error } = await sb.from('pendaftar_nilai').upsert({ id: x.id, nilai, catatan: cat, penilai: profil.nama || profil.email || '', diubah: new Date().toISOString() }).select();
    sibuk(btn, false, teks);
    if (error || !data || !data.length) return toast('Gagal menyimpan nilai: ' + (error ? pesanGalat(error) : 'tidak ada akses'), true);
    kotor = false;
    toast('Nilai ' + (x.nama || '') + ' disimpan.');
    if (lanjut) {
      const a = document.querySelector('.geser-pendaftar a[data-lanjut]');
      if (a) location.hash = a.dataset.lanjut;
      else toast('Nilai disimpan. Ini pendaftar terakhir di daftar.');
    }
  };
  const btnSimpan = h('button', { class: 'btn btn-emas', type: 'button', onclick: () => simpan(btnSimpan, false) }, '💾 Simpan nilai');
  const btnLanjut = h('button', { class: 'btn btn-hijau', type: 'button', onclick: () => simpan(btnLanjut, true) }, 'Simpan & lanjut ke pendaftar berikutnya ›');
  const info = nl.data && nl.data.penilai ? h('small', { class: 'ket' }, 'Terakhir diisi oleh ' + nl.data.penilai + ', ' + new Date(nl.data.diubah).toLocaleString('id-ID')) : null;
  box.append(h('p', { class: 'ket' }, 'Nilai hanya terlihat oleh panitia. Kosongkan isian yang belum dinilai.'), form, akhir,
    h('div', { class: 'aksi-simpan' }, btnSimpan, btnLanjut, info));
  return box;
}

const F_KOMPONEN = { name: 'komponen', label: 'Komponen nilai (urutannya = urutan isian di formulir nilai)', type: 'object', list: true, fields: [
  { name: 'nama', label: 'Nama komponen', type: 'string', description: 'Contoh: Sholat, Tajwid, Tahfizh, Akademik' },
  { name: 'jenis', label: 'Jenis isian', type: 'select', options: ['Nilai', 'Jumlah'], default: 'Nilai',
    description: 'Nilai = angka 0 sampai nilai maksimal. Jumlah = hitungan, misalnya jumlah ayat yang dihafal.' },
  { name: 'maks', label: 'Nilai / jumlah maksimal', type: 'number', default: 100, description: 'Contoh: 100 untuk nilai, 13 untuk jumlah ayat.' },
  { name: 'satuan', label: 'Satuan (untuk jenis Jumlah)', type: 'string', description: 'Contoh: ayat' },
  { name: 'materi', label: 'Surah / ayat yang diujikan', type: 'string',
    description: "Contoh: QS. Al-Jumu'ah ayat 1–8 atau QS. Al-Mulk ayat 1–15. Tampil di samping isian nilai, mis. \"Dari 13 ayat (QS. Al-Jumu'ah ayat 1–8)\". Jika surah diganti, sesuaikan juga jumlah maksimalnya." },
  { name: 'berlaku', label: 'Berlaku untuk jenjang', type: 'select', options: ['Semua jenjang', 'SMP', 'SMA'], default: 'Semua jenjang',
    description: 'Pilih SMP atau SMA jika materi tesnya berbeda, lalu buat komponen kedua untuk jenjang lainnya (mis. hafalan SMP dan hafalan SMA dengan surah berbeda).' },
  { name: 'keterangan', label: 'Keterangan tambahan (opsional)', type: 'string', description: 'Teks tambahan di samping isian nilai.' },
  { name: 'catatan', label: 'Tambahkan kotak catatan untuk komponen ini', type: 'boolean' },
  { name: 'bobot', label: 'Bobot dalam nilai akhir', type: 'number', default: 1, description: '1 = dihitung biasa, 2 = dihitung dua kali lipat, 0 = tidak ikut dihitung dalam nilai akhir.' },
] };

async function halamanRekapNilai() {
  const judul = '📊 Rekap Nilai & Kelulusan';
  kerangka(judul, 'Memuat…');
  const awal0 = location.hash;
  const [rp, rn, pn] = await Promise.all([
    sb.from('pendaftar').select('id, nomor, nama, email, jenjang, program, status_bayar, wawancara_lengkap, tes_awal, tes_akhir, kelulusan, dibuat').order('dibuat', { ascending: true }),
    sb.from('pendaftar_nilai').select('*'),
    muatPenilaian()]);
  if (location.hash !== awal0) return;
  const galat = rp.error || rn.error || pn.error;
  if (galat) {
    const belum = tabelBelumAda(galat);
    return kerangka(judul, null, tabPpdb('nilai'), h('div', { class: 'pesan ' + (belum ? 'peringatan' : 'galat') }, belum ? (rp.error ? PESAN_BELUM_PASANG : PESAN_NILAI_BELUM) : pesanGalat(galat)));
  }
  let komp = pn.komponen, batas = pn.batas;
  const petaNilai = new Map((rn.data || []).map(r => [r.id, r]));
  const semua = (rp.data || []).map(x => Object.assign(x, { _n: petaNilai.get(x.id) || null }));
  const hitungSemua = () => semua.forEach(x => { x._r = hitungNilai(komp, x._n && x._n.nilai, x.jenjang); });
  hitungSemua();

  // ----- Pengaturan nilai (komponen & batas lulus) -----
  const cfg = { komponen: salin(komp) };
  const inBatas = h('input', { type: 'number', min: 0, max: 100, step: 'any', value: batas ?? '', placeholder: 'Contoh: 70', style: 'max-width:160px' });
  const btnCfg = h('button', { class: 'btn btn-emas', type: 'button' }, '💾 Simpan pengaturan nilai');
  const atur = h('details', { class: 'panel atur-nilai' }, h('summary', null, '⚙️ Pengaturan nilai: komponen & batas lulus'),
    h('p', { class: 'ket' }, 'Tambah, hapus, atau ubah urutan komponen nilai. Surah hafalan yang diujikan diubah di komponen "Pencapaian Hafalan" (isian "Surah / ayat yang diujikan" dan "Nilai / jumlah maksimal"). Nilai akhir = rata-rata semua komponen (dihitung dalam skala 0–100 sesuai bobotnya). Nilai yang sudah diisi tidak hilang jika nama komponen diubah.'),
    medan(F_KOMPONEN, cfg, 'ppdb'),
    h('div', { class: 'medan' }, h('label', null, 'Batas lulus (nilai akhir minimal, 0–100)'), inBatas,
      h('div', { class: 'ket' }, 'Baris yang nilainya mencapai batas ini ditandai hijau dan bisa diluluskan sekaligus. Kosongkan jika belum ditentukan.')),
    h('div', { class: 'aksi-simpan aksi-biasa' }, btnCfg));
  if (!komp.length || batas == null) atur.open = true;
  atur.addEventListener('input', tandaiKotor);
  btnCfg.addEventListener('click', async () => {
    const baru = cfg.komponen.filter(k => String(k.nama || '').trim());
    const dipakai = new Set(baru.filter(k => k.kode).map(k => k.kode));
    baru.forEach(k => {
      k.nama = String(k.nama).trim();
      if (!k.jenis) k.jenis = 'Nilai';
      if (!(Number(k.maks) > 0)) k.maks = k.jenis === 'Jumlah' ? 10 : 100;
      if (!k.kode) { const dasar = slugify(k.nama).replace(/-/g, '_') || 'komponen'; let kd = dasar, n = 2; while (dipakai.has(kd)) kd = dasar + '_' + n++; k.kode = kd; dipakai.add(kd); }
    });
    const b = inBatas.value.trim() === '' ? null : Number(inBatas.value);
    if (b != null && (isNaN(b) || b < 0 || b > 100)) return toast('Batas lulus harus angka 0 sampai 100.', true);
    sibuk(btnCfg, true, 'Menyimpan…');
    const { data, error } = await sb.from('ppdb_penilaian').upsert({ id: 1, komponen: baru, batas_lulus: b, diubah: new Date().toISOString() }).select();
    sibuk(btnCfg, false, '💾 Simpan pengaturan nilai');
    if (error || !data || !data.length) return toast('Gagal menyimpan: ' + (error ? pesanGalat(error) : 'tidak ada akses'), true);
    kotor = false; komp = salin(baru); batas = b; cfg.komponen.splice(0, cfg.komponen.length, ...salin(baru));
    hitungSemua(); gambar();
    toast('Pengaturan nilai disimpan.');
  });

  // ----- Saringan & tabel -----
  const sp = saklarProgram(semua, () => gambar());
  const pilihJ = h('select', null, h('option', { value: '' }, 'Semua jenjang'), h('option', { value: 'SMP' }, 'SMP'), h('option', { value: 'SMA' }, 'SMA'));
  const SARING = {
    semua: ['Semua pendaftar', () => true],
    dinilai: ['Sudah dinilai lengkap', x => x._r.lengkap],
    belum: ['Belum dinilai / belum lengkap', x => !x._r.lengkap],
    memenuhi: ['Memenuhi batas lulus', x => batas != null && x._r.lengkap && x._r.akhir >= batas],
    kurang: ['Di bawah batas lulus', x => batas != null && x._r.lengkap && x._r.akhir < batas],
    lulus: ['Sudah dinyatakan LULUS', x => x.kelulusan === 'lulus'],
  };
  const pilihS = h('select', null, Object.entries(SARING).map(([k, [t]]) => h('option', { value: k }, t)));
  const cari = h('input', { type: 'search', placeholder: 'Cari nama atau nomor…' });
  let urut = { kunci: 'akhir', turun: true }, tersaring = [];
  const ringkas = h('div', { class: 'ringkas-ppdb' });
  const massal = h('div', { class: 'massal-ppdb' });
  const thead = h('thead'), tbody = h('tbody');

  const nilaiUrut = (x, kunci) => {
    if (kunci === 'akhir') return x._r.akhir;
    if (kunci === 'nama') return String(x.nama || '').toLowerCase();
    if (kunci === 'nomor') return x.nomor || '';
    if (kunci === 'tes_awal' || kunci === 'kelulusan') return x[kunci] || '';
    if (kunci.startsWith('k:')) { const v = x._n && x._n.nilai ? x._n.nilai[kunci.slice(2)] : undefined; return adaNilai(v) ? Number(v) : null; }
    return '';
  };
  const SINGKAT = { tes: { belum: 'Belum', lulus: 'Lulus', tidak_lulus: 'Tidak lulus' }, kelulusan: { belum: 'Belum', lulus: 'LULUS', tidak_lulus: 'Tidak lulus', cadangan: 'Cadangan' } };
  const pilihCepat = (x, kolom, jenis) => {
    const sel = h('select', { class: 'pilih-cepat st-' + x[kolom], 'aria-label': (jenis === 'tes' ? 'Tes awal ' : 'Kelulusan ') + (x.nama || ''), onclick: e => e.stopPropagation() },
      Object.entries(SINGKAT[jenis]).map(([k, t]) => h('option', { value: k, selected: x[kolom] === k }, t)));
    sel.addEventListener('change', async () => {
      const lama = x[kolom], baru = sel.value;
      if (kolom === 'kelulusan' && baru !== 'belum' && !confirm('Umumkan "' + ST().kelulusan[baru] + '" untuk ' + (x.nama || x.email) + '? Hasil ini langsung tampil di dashboard calon santri.')) { sel.value = lama; return; }
      sel.disabled = true;
      const { data, error } = await sb.from('pendaftar').update({ [kolom]: baru }).eq('id', x.id).select('id');
      sel.disabled = false;
      if (error || !data || !data.length) { sel.value = lama; return toast('Gagal menyimpan: ' + (error ? pesanGalat(error) : 'tidak ada akses'), true); }
      x[kolom] = baru; sel.className = 'pilih-cepat st-' + baru;
      toast((kolom === 'kelulusan' ? 'Kelulusan ' : 'Tes awal ') + (x.nama || '') + ': ' + ST()[jenis][baru]);
      gambarRingkas(); gambarMassal();
    });
    return sel;
  };
  function gambarRingkas() {
    const basis = semua.filter(sp.cocok);
    const dinilai = basis.filter(x => x._r.lengkap);
    const rata = dinilai.length ? dinilai.reduce((a, x) => a + x._r.akhir, 0) / dinilai.length : null;
    const tertinggi = dinilai.length ? Math.max(...dinilai.map(x => x._r.akhir)) : null;
    ringkas.replaceChildren(...[
      ['Pendaftar', basis.length], ['Sudah dinilai lengkap', dinilai.length], ['Rata-rata nilai akhir', angkaId(rata)], ['Nilai tertinggi', angkaId(tertinggi)],
      ['Memenuhi batas lulus', batas == null ? '–' : dinilai.filter(x => x._r.akhir >= batas).length], ['Dinyatakan LULUS', basis.filter(x => x.kelulusan === 'lulus').length],
    ].map(([t, v]) => h('div', null, h('b', null, v), h('small', null, t))));
  }
  function gambarMassal() {
    if (batas == null) { massal.replaceChildren(h('span', null, 'Isi ', h('b', null, 'Batas lulus'), ' di Pengaturan nilai agar santri yang memenuhi batas bisa diluluskan sekaligus.')); return; }
    const lolos = tersaring.filter(x => x._r.lengkap && x._r.akhir >= batas);
    const tombol = (kolom, teks) => {
      const calon = lolos.filter(x => x[kolom] === 'belum');
      return h('button', { class: 'btn btn-hijau btn-kecil', type: 'button', disabled: !calon.length, onclick: () => luluskan(calon, kolom, teks) }, teks + ' (' + calon.length + ')');
    };
    massal.replaceChildren(h('span', null, h('b', null, lolos.length), ' santri di tabel ini nilainya lengkap dan mencapai batas lulus ', h('b', null, angkaId(batas)), '.'),
      tombol('tes_awal', '✓ Luluskan Tes Awal'), tombol('kelulusan', '✓ Umumkan LULUS'));
  }
  async function luluskan(calon, kolom, teks) {
    const daftarNama = calon.slice(0, 12).map(x => '• ' + (x.nama || x.email) + ' (' + angkaId(x._r.akhir) + ')').join('\n') + (calon.length > 12 ? '\n• …dan ' + (calon.length - 12) + ' lainnya' : '');
    if (!confirm(teks.replace('✓ ', '') + ' untuk ' + calon.length + ' santri berikut?\n\n' + daftarNama + (kolom === 'kelulusan' ? '\n\nHasil LULUS langsung tampil di dashboard calon santri.' : ''))) return;
    const { data, error } = await sb.from('pendaftar').update({ [kolom]: 'lulus' }).in('id', calon.map(x => x.id)).select('id');
    if (error) return toast('Gagal menyimpan: ' + pesanGalat(error), true);
    const ok = new Set((data || []).map(r => r.id));
    calon.forEach(x => { if (ok.has(x.id)) x[kolom] = 'lulus'; });
    toast(ok.size + ' santri diperbarui: ' + (kolom === 'kelulusan' ? 'LULUS.' : 'lulus tes awal.'));
    gambar();
  }
  function gambar() {
    const q = cari.value.trim().toLowerCase();
    tersaring = semua.filter(sp.cocok).filter(SARING[pilihS.value][1]).filter(x => !pilihJ.value || x.jenjang === pilihJ.value)
      .filter(x => !q || [x.nama, x.nomor, x.email].some(v => String(v || '').toLowerCase().includes(q)));
    // Peringkat menurut nilai akhir, hanya yang nilainya lengkap (nilai sama = peringkat sama)
    const berperingkat = tersaring.filter(x => x._r.lengkap).sort((a, b) => b._r.akhir - a._r.akhir);
    const peringkat = new Map(); berperingkat.forEach((x, i) => peringkat.set(x.id, i && Math.abs(x._r.akhir - berperingkat[i - 1]._r.akhir) < 1e-9 ? peringkat.get(berperingkat[i - 1].id) : i + 1));
    const arah = urut.turun ? -1 : 1;
    tersaring.sort((a, b) => {
      const va = nilaiUrut(a, urut.kunci), vb = nilaiUrut(b, urut.kunci);
      if (va === vb) return String(a.nomor).localeCompare(String(b.nomor));
      if (va == null) return 1; if (vb == null) return -1;
      return (va > vb ? 1 : -1) * arah;
    });
    ingatUrutan(tersaring, '#/pendaftar/nilai');
    const kolom = [['#', null], ['Nama', 'nama'], ...komp.map(k => [k.nama + (k.jenis === 'Jumlah' ? ' (' + (k.satuan || 'jumlah') + ')' : '') + (k.berlaku && k.berlaku !== 'Semua jenjang' ? ' · ' + k.berlaku : ''), 'k:' + k.kode]), ['Nilai akhir', 'akhir'], ['Tes awal', 'tes_awal'], ['Kelulusan', 'kelulusan'], ['', null]];
    thead.replaceChildren(h('tr', null, kolom.map(([t, kunci]) => !kunci ? h('th', null, t) :
      h('th', { class: 'bisa-urut' + (urut.kunci === kunci ? ' aktif' : ''), title: 'Klik untuk mengurutkan', onclick: () => {
        if (urut.kunci === kunci) urut.turun = !urut.turun; else urut = { kunci, turun: kunci === 'akhir' || kunci.startsWith('k:') };
        gambar();
      } }, t, urut.kunci === kunci ? (urut.turun ? ' ▼' : ' ▲') : ''))));
    const kosongKolom = kolom.length;
    tbody.replaceChildren(...(tersaring.length ? tersaring.map(x => {
      const r = x._r, n = (x._n && x._n.nilai) || {}, c = (x._n && x._n.catatan) || {};
      const kelas = r.lengkap ? (batas == null ? 'lengkap' : r.akhir >= batas ? 'memenuhi' : 'kurang') : (r.terisi ? 'sebagian' : 'kosong');
      return h('tr', { class: 'baris-klik ' + kelas, onclick: () => { location.hash = '#/pendaftar/' + x.id + '/nilai'; } },
        h('td', { class: 'peringkat' }, peringkat.get(x.id) || '–'),
        h('td', null, h('b', null, x.nama || '(tanpa nama)'), h('br'), h('small', null, (x.nomor || '-') + (x.jenjang ? ' · ' + x.jenjang + ' · ' + x.program : ''))),
        ...komp.map(k => !berlakuUntuk(k, x.jenjang) ? h('td', { class: 'angka tidak-berlaku', title: 'Tidak diujikan untuk ' + x.jenjang }, '·') :
          h('td', { class: 'angka', title: c[k.kode] ? 'Catatan: ' + c[k.kode] : null },
          adaNilai(n[k.kode]) ? angkaId(n[k.kode], 2) + (k.jenis === 'Jumlah' ? '/' + maksKomponen(k) : '') : h('span', { class: 'kosong-nilai' }, '–'), c[k.kode] ? ' 📝' : null)),
        h('td', { class: 'angka akhir' }, h('b', null, angkaId(r.akhir)), r.terisi && !r.lengkap ? h('small', { class: 'belum-lengkap' }, ' belum lengkap') : null),
        h('td', null, pilihCepat(x, 'tes_awal', 'tes')),
        h('td', null, pilihCepat(x, 'kelulusan', 'kelulusan')),
        h('td', null, h('a', { href: '#/pendaftar/' + x.id + '/nilai', class: 'btn btn-garis btn-kecil', onclick: e => e.stopPropagation(), title: r.terisi ? 'Ubah nilai' : 'Isi nilai', 'aria-label': (r.terisi ? 'Ubah nilai ' : 'Isi nilai ') + (x.nama || '') }, '✏️')));
    }) : [h('tr', null, h('td', { colspan: kosongKolom, style: 'text-align:center;color:var(--abu);padding:24px' }, 'Tidak ada pendaftar.'))]));
    gambarRingkas(); gambarMassal();
  }
  [pilihJ, pilihS].forEach(el => el.addEventListener('change', gambar));
  cari.addEventListener('input', gambar);
  gambar();
  const unduh = h('button', { class: 'btn btn-garis btn-kecil', type: 'button', onclick: () => unduhCsvNilai(tersaring, komp, batas, akhiranProgram(sp)) }, '⬇️ Unduh rekap (Excel/CSV)');
  const cetak = h('button', { class: 'btn btn-garis btn-kecil', type: 'button', onclick: () => window.print() }, '🖨️ Cetak');
  kerangka(judul, 'Klik baris untuk mengisi atau mengubah nilai. Klik judul kolom untuk mengurutkan. Kelulusan bisa diubah langsung di tabel.',
    tabPpdb('nilai'), sp.el, ringkas, programSaya() ? catatanPengaturanBersama('Komponen nilai dan batas lulus') : atur,
    h('div', { class: 'panel' },
      h('div', { class: 'alat-ppdb alat-nilai' }, pilihS, pilihJ, cari, h('div', { class: 'tombol-alat' }, unduh, cetak)),
      massal,
      h('div', { class: 'tabel-wrap' }, h('table', { class: 'tabel-ppdb tabel-nilai' }, thead, tbody)),
      h('p', { class: 'ket' }, 'Hijau = nilai lengkap dan mencapai batas lulus. Merah muda = di bawah batas. Peringkat (#) hanya untuk yang nilainya sudah lengkap. 📝 = ada catatan (arahkan kursor untuk membaca).')));
}

function unduhCsvNilai(baris, komp, batas, akhiran = '') {
  const kolom = [['Nomor', x => x.nomor], ['Nama', x => x.nama], ['Jenjang', x => x.jenjang], ['Program', x => x.program],
    ...komp.flatMap(k => {
      const judulK = k.nama + (k.jenis === 'Jumlah' ? ' (dari ' + maksKomponen(k) + ' ' + (k.satuan || '') + (k.materi ? ', ' + k.materi : '') + ')' : k.materi ? ' (' + k.materi + ')' : '') + (k.berlaku && k.berlaku !== 'Semua jenjang' ? ' - ' + k.berlaku : '');
      const isi = [[judulK.replace(/\s+/g, ' '), x => { const v = x._n && x._n.nilai ? x._n.nilai[k.kode] : ''; return adaNilai(v) ? angkaId(v, 2) : ''; }]];
      if (k.catatan) isi.push(['Catatan ' + k.nama, x => (x._n && x._n.catatan && x._n.catatan[k.kode]) || '']);
      return isi;
    }),
    ['Nilai akhir', x => x._r.akhir == null ? '' : angkaId(x._r.akhir, 2)], ['Nilai lengkap', x => x._r.lengkap ? 'Ya' : 'Belum'],
    ['Memenuhi batas lulus' + (batas != null ? ' (' + angkaId(batas) + ')' : ''), x => batas == null || !x._r.lengkap ? '' : (x._r.akhir >= batas ? 'Ya' : 'Tidak')],
    ['Tes awal', x => ST().tes[x.tes_awal]], ['Tes akhir', x => ST().tes[x.tes_akhir]], ['Kelulusan', x => ST().kelulusan[x.kelulusan]], ['Penilai', x => (x._n && x._n.penilai) || '']];
  const sel = (v) => { let t = String(v == null ? '' : v).replace(/\r?\n/g, ' '); if (/^[=+\-@]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
  const csv = [kolom.map(k => sel(k[0])).join(';'), ...baris.map(x => kolom.map(k => sel(k[1](x))).join(';'))].join('\r\n');
  const a = h('a', { href: URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' })), download: 'rekap-nilai-ppdb' + akhiran + '-' + new Date().toISOString().slice(0, 10) + '.csv' });
  document.body.append(a); a.click(); a.remove();
}


/* ---------- Berkas syarat lulus Tes Tahap Akhir & tagihan (langkah 09) ---------- */
const PESAN_BERKAS_BELUM = 'Fitur berkas syarat lulus belum dipasang di database. Jalankan ulang file supabase/ppdb-online.sql (versi terbaru) di Supabase → SQL Editor. File itu aman dijalankan ulang.';
const rupiah = (n) => window.PPDB_RUPIAH(n);
const tglJam = (t) => t ? new Date(t).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
async function muatSyarat() {
  const { data, error } = await sb.from('ppdb_syarat').select('*').eq('id', 1).maybeSingle();
  if (error) return { error };
  const mentah = data && Array.isArray(data.berkas) ? data.berkas : salin(window.PPDB_SYARAT_AWAL || []);
  return { ada: !!data, mentah, daftar: window.PPDB_SYARAT_RAPI(mentah) };
}
// berkas: { kode: baris pendaftar_berkas }
function ringkasSyarat(daftar, berkas) {
  const st = (i) => (berkas[i.kode] || {}).status || 'belum';
  const wajib = daftar.filter(i => i.wajib);
  return { wajib: wajib.length, diterima: wajib.filter(i => st(i) === 'diterima').length,
    diunggah: wajib.filter(i => st(i) === 'menunggu' || st(i) === 'diterima').length,
    menunggu: daftar.filter(i => st(i) === 'menunggu').length, ditolak: daftar.filter(i => st(i) === 'ditolak').length,
    lengkap: wajib.every(i => st(i) === 'diterima') };
}
function lencanaBerkas(st, pendek) {
  const w = { diterima: 'hijau', menunggu: 'biru', ditolak: 'merah' }[st] || 'abu';
  const t = pendek ? { belum: '–', menunggu: 'Perlu dicek', diterima: '✓ Diterima', ditolak: '✗ Ditolak' }[st] : window.PPDB_STATUS.berkas[st];
  return h('span', { class: 'lencana-st ' + w }, t || st);
}

async function panelBerkas(x, info) {
  const box = h('div', { class: 'panel', id: 'panel-berkas' });
  const gambar = async () => {
    const [sy, rb, rt] = await Promise.all([muatSyarat(), sb.from('pendaftar_berkas').select('*').eq('pendaftar', x.id), sb.from('tagihan').select('*').eq('akun', x.id)]);
    const err = sy.error || rb.error;
    box.replaceChildren(h('h3', null, '📎 09 · Berkas syarat lulus tes tahap akhir'));
    if (err) {
      info.lengkap = null;
      box.append(h('div', { class: 'pesan ' + (tabelBelumAda(err) ? 'peringatan' : 'galat') }, tabelBelumAda(err) ? PESAN_BERKAS_BELUM : pesanGalat(err)),
        x.surat_sehat ? h('p', { style: 'margin-top:10px' }, h('button', { class: 'btn btn-garis btn-kecil', type: 'button', onclick: () => bukaBerkasPpdb(x.surat_sehat) }, '📄 Lihat surat kesehatan')) : null);
      return;
    }
    const berkas = Object.fromEntries((rb.data || []).map(r => [r.kode, r]));
    const tagihan = Object.fromEntries(((!rt.error && rt.data) || []).map(r => [r.kode, r]));
    const r = ringkasSyarat(sy.daftar, berkas);
    info.lengkap = r.lengkap; info.teks = r.diterima + ' dari ' + r.wajib + ' diterima';
    box.append(h('p', { class: 'ket' },
      x.tes_awal !== 'lulus' ? 'Calon santri bisa mengunggah berkas ini setelah dinyatakan lulus tes tahap awal. ' : '',
      sy.daftar.length ? r.diterima + ' dari ' + r.wajib + ' berkas wajib sudah diterima' + (r.menunggu ? ', ' + r.menunggu + ' menunggu pemeriksaan' : '') + '. ' : 'Belum ada berkas syarat. ',
      h('a', { href: '#/pendaftar/berkas' }, 'Atur daftar berkas'), '.'));
    sy.daftar.forEach(item => box.append(barisBerkas(x, item, berkas[item.kode], tagihan[item.kode], gambar)));
    // Berkas yang sudah diunggah tetapi jenisnya sudah dihapus dari daftar
    Object.values(berkas).filter(b => !sy.daftar.some(i => i.kode === b.kode)).forEach(b => box.append(h('div', { class: 'syarat-baris lama' },
      h('div', { class: 'syarat-kepala' }, h('div', null, h('b', null, b.kode), h('small', null, ' (tidak lagi diminta)')), lencanaBerkas(b.status)),
      h('div', { class: 'syarat-aksi' }, h('button', { class: 'btn btn-garis btn-kecil', type: 'button', onclick: () => bukaBerkasPpdb(b.berkas) }, '📄 Lihat')))));
  };
  await gambar();
  return box;
}

function barisBerkas(x, item, b, tg, ulang) {
  const st = b ? b.status : 'belum', bayar = item.jenis === 'Pembayaran', ada = !!(b && b.berkas);
  const form = h('div', { class: 'syarat-form' });
  const tutup = () => form.replaceChildren();
  const ubahStatus = async (status, catatan, btn) => {
    const teks = btn.textContent;
    sibuk(btn, true, 'Menyimpan…');
    const { data, error } = await sb.from('pendaftar_berkas').update({ status, catatan: catatan || '' }).eq('pendaftar', x.id).eq('kode', item.kode).select();
    if (error || !data || !data.length) { sibuk(btn, false, teks); return toast('Gagal: ' + (error ? pesanGalat(error) : 'tidak ada akses'), true); }
    toast(item.nama + ': ' + window.PPDB_STATUS.berkas[status].toLowerCase() + '.');
    ulang();
  };
  const formTolak = () => {
    const alasan = h('input', { type: 'text', value: st === 'ditolak' ? b.catatan : '', placeholder: 'Contoh: tanda tangan belum ada / foto buram' });
    const kirim = h('button', { class: 'btn btn-merah btn-kecil', type: 'button', onclick: () => {
      if (!alasan.value.trim()) return toast('Tulis alasan penolakan agar calon santri tahu apa yang harus diperbaiki.', true);
      ubahStatus('ditolak', alasan.value.trim(), kirim);
    } }, 'Tolak berkas');
    form.replaceChildren(h('label', null, 'Alasan penolakan (tampil di dashboard calon santri)'),
      h('div', { class: 'syarat-isian' }, alasan, kirim, h('button', { class: 'btn btn-garis btn-kecil', type: 'button', onclick: tutup }, 'Batal')),
      bayar && st === 'diterima' ? h('div', { class: 'ket' }, 'Pembayaran yang sudah dicatat dari bukti ini akan dihapus dari tagihan, lalu calon santri diminta mengunggah ulang.') : null);
    alasan.focus();
  };
  const formBayar = () => {
    const total0 = tg ? Number(tg.jumlah) : window.PPDB_BIAYA_SYARAT(item, x.jenjang);
    const total = h('input', { type: 'number', min: 0, step: 'any', inputmode: 'numeric', value: total0 || '', placeholder: 'Contoh: 1500000' });
    const dibayar = h('input', { type: 'number', min: 0, step: 'any', inputmode: 'numeric', value: st === 'diterima' && tg ? Number(tg.dibayar) : '', placeholder: 'Sesuai bukti transfer' });
    const hasil = h('b');
    const hitung = () => {
      const t = Number(total.value) || 0, d = Number(dibayar.value) || 0;
      hasil.textContent = !d ? '–' : t - d > 0 ? 'Sisa tagihan ' + rupiah(t - d) : 'Lunas';
      hasil.className = d && t - d > 0 ? 'kurang' : d ? 'lunas' : '';
    };
    total.addEventListener('input', hitung); dibayar.addEventListener('input', hitung); hitung();
    const simpanB = h('button', { class: 'btn btn-emas btn-kecil', type: 'button', onclick: async () => {
      const t = Number(total.value), d = Number(dibayar.value);
      if (!(t > 0)) return toast('Isi total biaya ' + item.nama + ' (angka saja, contoh 1500000).', true);
      if (!(d > 0)) return toast('Isi nominal yang dibayar sesuai bukti transfer.', true);
      sibuk(simpanB, true, 'Menyimpan…');
      const { data, error } = await sb.rpc('terima_pembayaran_ppdb', { p_pendaftar: x.id, p_kode: item.kode, p_total: t, p_dibayar: d });
      if (error) { sibuk(simpanB, false, '✅ Terima & catat'); return toast('Gagal: ' + (fiturBelumAda(error) ? PESAN_BERKAS_BELUM : pesanGalat(error)), true); }
      const t2 = Array.isArray(data) ? data[0] : data;
      toast(t2 && Number(t2.sisa) > 0 ? 'Bukti bayar diterima. Sisa ' + rupiah(t2.sisa) + ' dicatat sebagai tagihan.' : 'Bukti bayar diterima. Pembayaran lunas.');
      ulang();
    } }, '✅ Terima & catat');
    form.replaceChildren(h('div', { class: 'syarat-bayar' },
      h('div', null, h('label', null, 'Total biaya ' + (x.jenjang || '') + ' (Rp)'), total),
      h('div', null, h('label', null, 'Nominal dibayar (Rp)'), dibayar),
      h('div', { class: 'syarat-hasil' }, h('small', null, 'Hasil'), hasil)),
      h('div', { class: 'syarat-isian' }, simpanB, h('button', { class: 'btn btn-garis btn-kecil', type: 'button', onclick: tutup }, 'Batal')),
      h('div', { class: 'ket' }, 'Jika belum lunas, berkas tetap diterima sebagai syarat dan sisanya otomatis dicatat sebagai tagihan atas nama calon santri ini (untuk modul keuangan nanti).'));
    dibayar.focus();
  };
  const aksi = h('div', { class: 'syarat-aksi' });
  if (ada) {
    aksi.append(h('button', { class: 'btn btn-garis btn-kecil', type: 'button', onclick: () => bukaBerkasPpdb(b.berkas) }, '📄 Lihat'));
    if (st !== 'diterima') aksi.append(bayar ? h('button', { class: 'btn btn-kecil', type: 'button', onclick: formBayar }, '✅ Terima & catat pembayaran')
      : h('button', { class: 'btn btn-kecil', type: 'button', onclick: (e) => ubahStatus('diterima', '', e.currentTarget) }, '✅ Terima'));
    if (st === 'diterima' && bayar) aksi.append(h('button', { class: 'btn btn-garis btn-kecil', type: 'button', onclick: formBayar }, '✏️ Ubah nominal'));
    aksi.append(h('button', { class: 'btn btn-merah btn-kecil', type: 'button', onclick: formTolak }, st === 'ditolak' ? '✏️ Ubah alasan' : st === 'diterima' ? 'Batalkan & tolak' : '❌ Tolak'));
  }
  const ket = !b ? 'Belum diunggah calon santri.'
    : 'Diunggah ' + tglJam(b.diunggah) + (st !== 'menunggu' && b.pemeriksa ? ' · diperiksa ' + b.pemeriksa : '') + (st === 'ditolak' && b.catatan ? ' · Alasan: ' + b.catatan : '');
  return h('div', { class: 'syarat-baris st-' + st },
    h('div', { class: 'syarat-kepala' }, h('div', null, h('b', null, item.nama), h('small', null, (bayar ? ' · Pembayaran' : '') + (item.wajib ? '' : ' · tidak wajib'))), lencanaBerkas(st)),
    h('div', { class: 'syarat-info' }, ket),
    tg ? h('div', { class: 'syarat-tagihan ' + tg.status }, 'Tagihan ' + rupiah(tg.jumlah) + ' · dibayar ' + rupiah(tg.dibayar) + ' · ', h('b', null, tg.status === 'lunas' ? 'Lunas' : 'sisa ' + rupiah(tg.sisa))) : null,
    ada ? aksi : null, form);
}

const F_SYARAT = { name: 'berkas', label: 'Berkas syarat lulus (urutannya = urutan di dashboard calon santri)', type: 'object', list: true, fields: [
  { name: 'nama', label: 'Nama berkas', type: 'string', description: 'Contoh: Surat Hasil Pemeriksaan Kesehatan, Bukti Bayar Administrasi, Surat Pernyataan' },
  { name: 'jenis', label: 'Jenis', type: 'select', options: ['Berkas', 'Pembayaran'], default: 'Berkas',
    description: 'Pembayaran = bukti transfer. Saat menerimanya, panitia mencatat nominal yang dibayar; jika belum lunas, sisanya otomatis menjadi tagihan.' },
  { name: 'keterangan', label: 'Petunjuk untuk calon santri', type: 'text' },
  { name: 'format', label: 'File format / contoh surat yang bisa diunduh (opsional)', type: 'file',
    description: 'Unggah file Word atau PDF. Calon santri mengunduhnya dari dashboard, mengisi, lalu mengunggah kembali.' },
  { name: 'biaya_smp', label: 'Total biaya untuk SMP (Rp), khusus jenis Pembayaran', type: 'number', description: 'Angka saja, contoh: 1500000. Isi 0 jika belum ditentukan.' },
  { name: 'biaya_sma', label: 'Total biaya untuk SMA (Rp), khusus jenis Pembayaran', type: 'number' },
  { name: 'wajib', label: 'Wajib sebagai syarat lulus', type: 'boolean', default: true },
] };

async function halamanBerkasSyarat() {
  const judul = '📎 Berkas Syarat & Tagihan';
  kerangka(judul, 'Memuat…');
  const awal0 = location.hash;
  const [rp, rb, rt, sy] = await Promise.all([
    sb.from('pendaftar').select('id, nomor, nama, email, jenjang, program, tes_awal, tes_akhir, kelulusan, dibuat').order('dibuat', { ascending: true }),
    sb.from('pendaftar_berkas').select('pendaftar, kode, status, diunggah'),
    sb.from('tagihan').select('*'),
    muatSyarat()]);
  if (location.hash !== awal0) return;
  const galat = rp.error || rb.error || rt.error || sy.error;
  if (galat) {
    const belum = tabelBelumAda(galat);
    return kerangka(judul, null, tabPpdb('berkas'), h('div', { class: 'pesan ' + (belum ? 'peringatan' : 'galat') }, belum ? (rp.error ? PESAN_BELUM_PASANG : PESAN_BERKAS_BELUM) : pesanGalat(galat)));
  }
  let daftar = sy.daftar;
  const petaB = new Map(), petaT = new Map();
  (rb.data || []).forEach(r => { if (!petaB.has(r.pendaftar)) petaB.set(r.pendaftar, {}); petaB.get(r.pendaftar)[r.kode] = r; });
  (rt.data || []).forEach(t => { if (!petaT.has(t.akun)) petaT.set(t.akun, []); petaT.get(t.akun).push(t); });
  const semua = (rp.data || []).map(x => Object.assign(x, { _b: petaB.get(x.id) || {}, _t: petaT.get(x.id) || [] }));
  const hitungSemua = () => semua.forEach(x => { x._r = ringkasSyarat(daftar, x._b); x._sisa = x._t.reduce((a, t) => a + Number(t.sisa || 0), 0); });
  hitungSemua();

  // ----- Pengaturan daftar berkas -----
  const cfg = { berkas: salin(sy.mentah).map(i => Object.assign(i, { wajib: i.wajib !== false })) };
  const btnCfg = h('button', { class: 'btn btn-emas', type: 'button' }, '💾 Simpan pengaturan berkas');
  const atur = h('details', { class: 'panel atur-nilai atur-berkas' }, h('summary', null, '⚙️ Pengaturan berkas syarat lulus (langkah 09)'),
    h('p', { class: 'ket' }, 'Tambah, hapus, atau ubah urutan berkas yang harus diunggah calon santri setelah lulus tes tahap awal. Unggah file format (Word/PDF) agar calon santri bisa mengunduhnya. Untuk jenis "Pembayaran", isi total biayanya; saat bukti bayar diterima, panitia mencatat nominal yang dibayar dan sisanya otomatis menjadi tagihan. Berkas yang sudah diunggah tidak hilang jika nama berkas diubah.'),
    medan(F_SYARAT, cfg, 'ppdb-format'),
    h('div', { class: 'aksi-simpan aksi-biasa' }, btnCfg));
  if (!sy.ada) atur.open = true;
  atur.addEventListener('input', tandaiKotor);
  btnCfg.addEventListener('click', async () => {
    const baru = cfg.berkas.filter(k => String(k.nama || '').trim());
    const dipakai = new Set(baru.filter(k => k.kode).map(k => k.kode));
    baru.forEach(k => {
      k.nama = String(k.nama).trim();
      if (!k.jenis) k.jenis = 'Berkas';
      k.wajib = k.wajib !== false;
      ['biaya_smp', 'biaya_sma'].forEach(f => { k[f] = Number(k[f]) > 0 ? Math.round(Number(k[f])) : 0; });
      if (!k.kode) { const dasar = slugify(k.nama).replace(/-/g, '_').slice(0, 40) || 'berkas'; let kd = dasar, n = 2; while (dipakai.has(kd)) kd = dasar + '_' + n++; k.kode = kd; dipakai.add(kd); }
    });
    sibuk(btnCfg, true, 'Menyimpan…');
    const { data, error } = await sb.from('ppdb_syarat').upsert({ id: 1, berkas: baru, diubah: new Date().toISOString() }).select();
    sibuk(btnCfg, false, '💾 Simpan pengaturan berkas');
    if (error || !data || !data.length) return toast('Gagal menyimpan: ' + (error ? (tabelBelumAda(error) ? PESAN_BERKAS_BELUM : pesanGalat(error)) : 'tidak ada akses'), true);
    kotor = false; daftar = window.PPDB_SYARAT_RAPI(baru); cfg.berkas.splice(0, cfg.berkas.length, ...salin(baru));
    hitungSemua(); sp.gambar(); gambar();
    toast('Pengaturan berkas disimpan. Langsung tampil di dashboard calon santri.');
  });

  // ----- Saringan & tabel -----
  const SARING = {
    akhir: ['Peserta tahap akhir (lulus tes awal)', x => x.tes_awal === 'lulus'],
    cek: ['Ada berkas perlu dicek', x => x._r.menunggu > 0],
    kurang: ['Berkas wajib belum lengkap', x => x.tes_awal === 'lulus' && !x._r.lengkap],
    lengkap: ['Berkas wajib lengkap', x => x.tes_awal === 'lulus' && x._r.lengkap],
    tagihan: ['Masih ada sisa tagihan', x => x._sisa > 0],
    semua: ['Semua pendaftar', () => true],
  };
  const pilihS = h('select', null, Object.entries(SARING).map(([k, [t]]) => h('option', { value: k }, t)));
  const pilihJ = h('select', null, h('option', { value: '' }, 'Semua jenjang'), h('option', { value: 'SMP' }, 'SMP'), h('option', { value: 'SMA' }, 'SMA'));
  const cari = h('input', { type: 'search', placeholder: 'Cari nama atau nomor…' });
  const ringkas = h('div', { class: 'ringkas-ppdb' });
  const thead = h('thead'), tbody = h('tbody');
  let tersaring = [];
  const sp = saklarProgram(semua, () => gambar(), x => x._r.menunggu > 0);
  const gambar = () => {
    const q = cari.value.trim().toLowerCase();
    const basis = semua.filter(sp.cocok);
    tersaring = basis.filter(SARING[pilihS.value][1]).filter(x => !pilihJ.value || x.jenjang === pilihJ.value)
      .filter(x => !q || [x.nama, x.nomor, x.email].some(v => String(v || '').toLowerCase().includes(q)));
    ingatUrutan(tersaring, '#/pendaftar/berkas');
    thead.replaceChildren(h('tr', null, h('th', null, 'Nama'), ...daftar.map(i => h('th', { title: i.nama }, i.nama, i.wajib ? '' : h('small', null, ' (tidak wajib)'))),
      h('th', null, 'Sisa tagihan'), h('th', null, 'Tes akhir')));
    tbody.replaceChildren(...(tersaring.length ? tersaring.map(x => h('tr', { class: 'baris-klik ' + (x._r.lengkap ? 'lengkap' : x._r.menunggu ? 'sebagian' : 'kosong'), onclick: () => { location.hash = '#/pendaftar/' + x.id + '/berkas'; } },
      h('td', null, h('b', null, x.nama || '(tanpa nama)'), h('br'), h('small', null, [x.nomor, x.jenjang].filter(Boolean).join(' · '))),
      ...daftar.map(i => h('td', null, lencanaBerkas((x._b[i.kode] || {}).status || 'belum', true))),
      h('td', { class: 'angka' }, x._t.length ? (x._sisa > 0 ? rupiah(x._sisa) : h('span', { class: 'lencana-st hijau' }, 'Lunas')) : '–'),
      h('td', null, lencanaStatus('tes', x.tes_akhir))))
      : [h('tr', null, h('td', { colspan: daftar.length + 3, style: 'text-align:center;color:var(--abu);padding:24px' }, 'Tidak ada pendaftar pada saringan ini.'))]));
    const akhir = basis.filter(x => x.tes_awal === 'lulus');
    ringkas.replaceChildren(...[
      ['Peserta tahap akhir', akhir.length],
      ['Berkas perlu dicek', basis.reduce((a, x) => a + x._r.menunggu, 0)],
      ['Berkas wajib lengkap', akhir.filter(x => x._r.lengkap).length],
      ['Total sisa tagihan', rupiah(basis.reduce((a, x) => a + x._sisa, 0))],
    ].map(([k, v]) => h('div', null, h('b', null, v), h('small', null, k))));
  };
  [pilihS, pilihJ].forEach(el => el.addEventListener('change', gambar));
  cari.addEventListener('input', gambar);
  gambar();
  const unduh = h('button', { class: 'btn btn-garis btn-kecil', type: 'button', onclick: () => unduhCsvTagihan(tersaring, akhiranProgram(sp)) }, '⬇️ Unduh tagihan (Excel/CSV)');
  kerangka(judul, 'Periksa berkas syarat lulus tes tahap akhir dan pantau tagihan pembayaran. Klik nama untuk memeriksa, menerima, atau menolak berkas.',
    tabPpdb('berkas'), sp.el, ringkas, programSaya() ? catatanPengaturanBersama('Daftar berkas syarat lulus dan biayanya') : atur,
    h('div', { class: 'panel' },
      h('div', { class: 'alat-ppdb' }, pilihS, pilihJ, cari, unduh),
      h('div', { class: 'tabel-wrap' }, h('table', { class: 'tabel-ppdb tabel-berkas' }, thead, tbody))));
}

function unduhCsvTagihan(baris, akhiran = '') {
  const data = baris.flatMap(x => x._t.map(t => ({ x, t })));
  if (!data.length) return toast('Belum ada tagihan pada daftar ini.', true);
  const kolom = [['Nomor', d => d.x.nomor], ['Nama', d => d.x.nama], ['Jenjang', d => d.x.jenjang], ['Program', d => d.x.program], ['Tagihan', d => d.t.nama || d.t.kode],
    ['Total (Rp)', d => d.t.jumlah], ['Dibayar (Rp)', d => d.t.dibayar], ['Sisa (Rp)', d => d.t.sisa], ['Status', d => (window.PPDB_STATUS.tagihan || {})[d.t.status] || d.t.status],
    ['Diperbarui', d => tglId(d.t.diubah)]];
  const sel = (v) => { let t = String(v == null ? '' : v).replace(/\r?\n/g, ' '); if (/^[=+\-@]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
  const csv = [kolom.map(k => sel(k[0])).join(';'), ...data.map(d => kolom.map(k => sel(k[1](d))).join(';'))].join('\r\n');
  const a = h('a', { href: URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' })), download: 'tagihan-ppdb' + akhiran + '-' + new Date().toISOString().slice(0, 10) + '.csv' });
  document.body.append(a); a.click(); a.remove();
}

/* ---------- Input nilai oleh penguji (hak akses "Input Nilai SPMB") ---------- */
// Penguji hanya melihat nomor, nama, dan pilihan sekolah peserta (fungsi database peserta_tes), lalu mengisi nilai.
async function halamanDaftarPenguji() {
  const judul = '📝 Input Nilai SPMB';
  kerangka(judul, 'Memuat…');
  const awal0 = location.hash;
  const [rp, rn, pn] = await Promise.all([sb.rpc('peserta_tes'), sb.from('pendaftar_nilai').select('id, nilai, penilai, diubah'), muatPenilaian()]);
  if (location.hash !== awal0) return;
  const galat = rp.error || rn.error || pn.error;
  if (galat) return kerangka(judul, null, h('div', { class: 'pesan ' + (fiturBelumAda(galat) ? 'peringatan' : 'galat') }, fiturBelumAda(galat) ? PESAN_NILAI_BELUM : pesanGalat(galat)));
  const komp = pn.komponen;
  const petaNilai = new Map((rn.data || []).map(r => [r.id, r]));
  const semua = (rp.data || []).map(x => Object.assign(x, { _n: petaNilai.get(x.id) || null }));
  semua.forEach(x => { x._r = hitungNilai(komp, x._n && x._n.nilai, x.jenjang); });
  const sp = saklarProgram(semua, () => gambar());
  const SARING = {
    semua: ['Semua peserta', () => true],
    belum: ['Belum dinilai', x => !x._r.terisi],
    sebagian: ['Belum lengkap', x => x._r.terisi && !x._r.lengkap],
    lengkap: ['Sudah lengkap', x => x._r.lengkap],
  };
  const pilihS = h('select', null, Object.entries(SARING).map(([k, [t]]) => h('option', { value: k }, t)));
  const pilihJ = h('select', null, h('option', { value: '' }, 'Semua jenjang'), h('option', { value: 'SMP' }, 'SMP'), h('option', { value: 'SMA' }, 'SMA'));
  const cari = h('input', { type: 'search', placeholder: 'Cari nama atau nomor…' });
  const tbody = h('tbody');
  const ringkas = h('div', { class: 'ringkas-ppdb' });
  const gambar = () => {
    const q = cari.value.trim().toLowerCase();
    const basis = semua.filter(sp.cocok);
    const t = basis.filter(SARING[pilihS.value][1]).filter(x => !pilihJ.value || x.jenjang === pilihJ.value)
      .filter(x => !q || [x.nama, x.nomor].some(v => String(v || '').toLowerCase().includes(q)));
    ingatUrutan(t, '#/nilai-tes');
    tbody.replaceChildren(...(t.length ? t.map(x => h('tr', { class: 'baris-klik ' + (x._r.lengkap ? 'lengkap' : x._r.terisi ? 'sebagian' : 'kosong'), onclick: () => { location.hash = '#/nilai-tes/' + x.id; } },
      h('td', null, h('b', null, x.nomor || '-')),
      h('td', null, h('b', null, x.nama || '(tanpa nama)')),
      h('td', null, x.jenjang ? x.jenjang + ' · ' + x.program : h('small', null, 'Belum memilih')),
      h('td', null, x._r.lengkap ? h('span', { class: 'lencana-st hijau' }, 'Lengkap') : x._r.terisi ? h('span', { class: 'lencana-st kuning' }, x._r.terisi + ' dari ' + x._r.total) : h('span', { class: 'lencana-st' }, 'Belum dinilai')),
      h('td', { class: 'angka' }, angkaId(x._r.akhir)),
      h('td', null, h('small', null, x._n && x._n.penilai ? x._n.penilai : '')),
      h('td', null, h('a', { href: '#/nilai-tes/' + x.id, class: 'btn btn-garis btn-kecil', onclick: e => e.stopPropagation() }, x._r.terisi ? '✏️ Ubah nilai' : '✏️ Isi nilai'))))
      : [h('tr', null, h('td', { colspan: 7, style: 'text-align:center;color:var(--abu);padding:24px' }, 'Tidak ada peserta.'))]));
    ringkas.replaceChildren(...[['Peserta', basis.length], ['Belum dinilai', basis.filter(x => !x._r.terisi).length], ['Belum lengkap', basis.filter(x => x._r.terisi && !x._r.lengkap).length], ['Sudah lengkap', basis.filter(x => x._r.lengkap).length]]
      .map(([k, v]) => h('div', null, h('b', null, v), h('small', null, k))));
  };
  [pilihS, pilihJ].forEach(el => el.addEventListener('change', gambar));
  cari.addEventListener('input', gambar);
  gambar();
  kerangka(judul, 'Pilih peserta, isi nilainya, lalu klik "Simpan & lanjut" untuk berpindah ke peserta berikutnya.',
    boleh('pendaftar') ? h('p', { class: 'ket' }, 'Anda juga punya akses panitia: rekap lengkap, batas lulus, dan kelulusan ada di ', h('a', { href: '#/pendaftar/nilai' }, 'Pendaftar PPDB → Rekap nilai & kelulusan'), '.') : null,
    sp.el, ringkas,
    h('div', { class: 'panel' },
      h('div', { class: 'alat-ppdb alat-penguji' }, pilihS, pilihJ, cari),
      h('div', { class: 'tabel-wrap' }, h('table', { class: 'tabel-ppdb tabel-penguji' },
        h('thead', null, h('tr', null, ['No. pendaftaran', 'Nama', 'Pilihan', 'Status nilai', 'Nilai akhir', 'Diisi oleh', ''].map(t => h('th', null, t)))), tbody))));
}

async function halamanNilaiPeserta(id) {
  kerangka('📝 Input Nilai SPMB', 'Memuat…');
  const awal0 = location.hash;
  const { data, error } = await sb.rpc('peserta_tes');
  if (location.hash !== awal0) return;
  const x = (data || []).find(r => r.id === id);
  if (error || !x) return kerangka('📝 Input Nilai SPMB', null, h('div', { class: 'pesan ' + (error && fiturBelumAda(error) ? 'peringatan' : 'galat') }, error ? (fiturBelumAda(error) ? PESAN_NILAI_BELUM : pesanGalat(error)) : 'Peserta tidak ditemukan.'),
    h('a', { href: '#/nilai-tes' }, '← Kembali ke daftar peserta'));
  const [navigasi, nilaiPanel] = await Promise.all([navigasiPendaftar(id, '', '#/nilai-tes/'), panelNilai(x)]);
  if (location.hash !== awal0) return;
  kerangka('📝 ' + (x.nama || 'Peserta'), null,
    h('div', { class: 'nav-pendaftar' }, h('a', { href: '#/nilai-tes' }, '← Kembali ke daftar peserta'), navigasi),
    h('div', { class: 'panel' }, h('div', { class: 'kepala-ppdb' },
      h('div', null, h('small', null, 'No. pendaftaran'), h('b', null, x.nomor || '-')),
      h('div', null, h('small', null, 'Nama'), h('b', null, x.nama || '-')),
      h('div', null, h('small', null, 'Pilihan'), h('b', null, x.jenjang ? x.jenjang + ' · ' + x.program : 'Belum memilih')))),
    nilaiPanel);
  const i = document.querySelector('#panel-nilai input'); if (i) i.focus();
}

mulai().catch(e => { console.error(e); app.replaceChildren(layarMasuk(h('div', { class: 'pesan galat' }, 'Terjadi kesalahan: ' + pesanGalat(e)))); });
})();
