/* Panel Admin — Bidang Kurikulum (per program Tahfizh / Takhassus)
 * Kelas & wali, pembagian mengajar, jam pelajaran, hari mengajar guru,
 * jadwal otomatis tanpa bentrok (bisa diatur manual), dan bobot nilai per mapel.
 * Butuh: admin.js (window.DMA), penjadwal.js (window.Penjadwal), supabase/kurikulum.sql. */
(function () {
'use strict';
const D = () => window.DMA;
const h = (...a) => D().h(...a);
const toast = (...a) => D().toast(...a);
const galat = (e) => D().pesanGalat(e);
const HARI = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', "Jum'at", 'Sabtu', 'Ahad'];
const MAPEL_UMUM = ['Pendidikan Agama Islam', 'Bahasa Indonesia', 'Bahasa Inggris', 'Bahasa Arab', 'Matematika', 'IPA', 'IPS', 'Fisika', 'Kimia', 'Biologi', 'Ekonomi', 'Geografi', 'Sosiologi', 'Sejarah', 'PPKn / Pendidikan Pancasila', 'Informatika', 'Seni Budaya', 'PJOK', 'Prakarya', 'Bahasa Daerah'];
const KOMPONEN_AWAL = () => [
  { id: 'k1', nama: 'Keaktifan & Sikap', bobot: 15, ket: 'Partisipasi, adab, dan kedisiplinan di kelas' },
  { id: 'k2', nama: 'Praktik / Proyek', bobot: 15, ket: 'Hasil praktik, proyek, atau portofolio' },
  { id: 'k3', nama: 'Tugas', bobot: 20, ket: 'Rata-rata tugas harian' },
  { id: 'k4', nama: 'Penilaian Tengah Semester', bobot: 20, ket: 'PTS' },
  { id: 'k5', nama: 'Penilaian Akhir Semester', bobot: 30, ket: 'PAS / PAT' }];
const JAM_AWAL = () => [['07:30', '08:10'], ['08:10', '08:50'], ['08:50', '09:30'], ['09:45', '10:25'], ['10:25', '11:05'], ['11:05', '11:45'], ['13:00', '13:40'], ['13:40', '14:20']].map(([mulai, selesai]) => ({ mulai, selesai }));
const ATUR_AWAL = () => ({ hari: [1, 2, 3, 4, 5, 6], jam: JAM_AWAL(), jml: { 5: 5 }, bobot: {} });
const TAB = [['pembagian', '👥', 'Pembagian Mengajar'], ['jadwal', '📅', 'Jadwal'], ['kelas', '🏫', 'Kelas & Wali'], ['jam', '⏰', 'Jam Pelajaran'], ['guru', '🙋', 'Guru & Akun'], ['bobot', '⚖️', 'Bobot Nilai']];
const J = '🗓️ Kurikulum & Jadwal';
const menit = (t) => window.Penjadwal.menit(t);
const jpE = (e, jam) => window.Penjadwal.jpEntri(e, jam);
const urutNama = (a, b) => String(a.nama || '').localeCompare(String(b.nama || ''), 'id', { numeric: true });
const kunciMapel = (m) => String(m || '').trim().toLowerCase();
const baca = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const tulis = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* abaikan */ } };
function periodeAwal() { const d = new Date(), y = d.getFullYear(); return d.getMonth() >= 6 ? { ta: y + '/' + (y + 1), sem: 'Ganjil' } : { ta: (y - 1) + '/' + y, sem: 'Genap' }; }

const ST = { periode: periodeAwal(), program: '', tab: 'pembagian', data: null, draf: null, gagal: {}, tampil: 'kelas', fokus: '', filterGuru: '' };

/* ---------- Data ---------- */
async function muat() {
  const sb = D().sb, P = ST.periode;
  const [rG, rK, rS, rA, rP, rT] = await Promise.all([
    sb.rpc('ag_daftar_guru'),
    sb.from('ag_kelas').select('*').eq('dihapus', false),
    sb.from('ag_siswa').select('kelas_id').eq('dihapus', false),
    sb.from('ag_ajar').select('id,guru_id,kelas_id,mapel,kode,tahun_ajaran,semester,target,kkm,jadwal,komponen,rencana,jp,blok').eq('dihapus', false).eq('tahun_ajaran', P.ta).eq('semester', P.sem),
    sb.from('ag_pengaturan').select('*'),
    sb.from('ag_ketersediaan').select('*')]);
  const g = [rG, rK, rS, rA, rP, rT].find(r => r.error);
  if (g) throw g.error;
  const santri = {}; (rS.data || []).forEach(s => { santri[s.kelas_id] = (santri[s.kelas_id] || 0) + 1; });
  const atur = {}; (rP.data || []).forEach(r => { atur[r.program] = r.data || {}; });
  const sedia = {}; (rT.data || []).forEach(r => { sedia[r.guru_id] = r; });
  const kelas = (rK.data || []).sort(urutNama);
  const adaK = new Set(kelas.map(k => k.id));
  return { guru: rG.data || [], kelas, santri, ajar: (rA.data || []).filter(a => adaK.has(a.kelas_id)), atur, sedia };
}
function ctx() {
  const d = ST.data, prog = ST.program;
  const kelas = d.kelas.filter(k => (k.program || '') === prog);
  const idK = new Set(kelas.map(k => k.id));
  const ajar = d.ajar.filter(a => idK.has(a.kelas_id));
  const lain = d.ajar.filter(a => !idK.has(a.kelas_id));
  const simpanan = d.atur[prog] || {};
  const atur = Object.assign(ATUR_AWAL(), simpanan);
  atur.jam = (atur.jam || []).filter(p => p && p.mulai && p.selesai).sort((a, b) => menit(a.mulai) - menit(b.mulai));
  atur.bobot = atur.bobot || {};
  atur.jml = atur.jml || {};
  return { prog, kelas, ajar, lain, atur, aturTersimpan: !!d.atur[prog] };
}
const namaGuru = (id) => { const g = ST.data.guru.find(x => x.id === id); return g ? g.nama : '(bukan akun guru)'; };
const adaGuru = (id) => ST.data.guru.some(x => x.id === id);
const singkat = (nama) => { const b = String(nama || '').replace(/,.*$/, '').replace(/^(ustadz(ah)?|ust\.?|ustz\.?|bapak|ibu|pak|bu|drs?\.?|hj?\.?)\s+/i, '').trim().split(/\s+/); return b.slice(0, 2).join(' '); };
const namaKelas = (id) => { const k = ST.data.kelas.find(x => x.id === id); return k ? k.nama : '(kelas terhapus)'; };
const tersedia = () => { const m = {}; Object.values(ST.data.sedia).forEach(r => { if (r.hari && r.hari.length) m[r.guru_id] = r.hari.map(Number); }); return m; };
const hariGuru = (gid, atur) => { const t = tersedia()[gid]; return t ? atur.hari.filter(d => t.includes(d)) : atur.hari.slice(); };
const jpTerjadwal = (jadwal, jam) => (jadwal || []).reduce((n, e) => n + jpE(e, jam), 0);
const rpsLengkap = (a) => { const t = Number(a.target) || 0, m = (a.rencana && a.rencana.materi) || []; if (!t) return false; for (let i = 0; i < t; i++) if (!String(m[i] || '').trim()) return false; return true; };
const rpsTerisi = (a) => ((a.rencana && a.rencana.materi) || []).slice(0, Number(a.target) || 0).filter(x => String(x || '').trim()).length;
const teksEntri = (e) => HARI[e.hari] + ' ' + e.mulai + '–' + e.selesai;
const sibukLain = (c) => c.lain.flatMap(a => (a.jadwal || []).map(e => ({ guru_id: a.guru_id, hari: Number(e.hari), mulai: e.mulai, selesai: e.selesai })));
const warnaMapel = (m) => { let x = 0; for (const ch of kunciMapel(m)) x = (x * 31 + ch.charCodeAt(0)) >>> 0; return 'hsl(' + (x % 360) + ' 62% 92%)'; };
const targetAwal = (jp, blok) => 16 * Math.max(1, Math.ceil((Number(jp) || 1) / Math.max(1, Number(blok) || 2)));

/* ---------- Kosongkan data program (konfirmasi dengan mengetik nama program) ---------- */
function konfirmasiKetik(judul, uraian, kata, aksi, label) {
  const inp = h('input', { type: 'text', autocomplete: 'off', placeholder: kata });
  const btn = h('button', { class: 'btn btn-merah', type: 'button', disabled: true }, label || 'Hapus');
  inp.addEventListener('input', () => { btn.disabled = inp.value.trim().toLowerCase() !== kata.toLowerCase(); });
  const tutup = dialog(judul, [h('div', { class: 'pesan galat', style: 'margin-bottom:12px' }, uraian),
    h('label', null, 'Ketik ', h('b', null, kata), ' untuk melanjutkan'), inp],
    [h('button', { class: 'btn btn-garis', type: 'button', onclick: () => tutup() }, 'Batal'), btn]);
  btn.addEventListener('click', async () => { D().sibuk(btn, true, 'Memproses…'); try { await aksi(); } finally { tutup(); } });
  setTimeout(() => inp.focus(), 30);
}
function panelKosongkan(c) {
  const d = D(), np = d.namaProgram(d.programSaya() || c.prog), per = ST.periode.ta + ' ' + ST.periode.sem;
  const terjadwal = c.ajar.filter(a => (a.jadwal || []).length);
  const kosongkanJadwal = () => konfirmasiKetik('Kosongkan semua jadwal ' + np,
    'Semua jam pelajaran ' + terjadwal.length + ' pembagian di ' + np + ' ' + per + ' dihapus, termasuk yang dikunci 🔒. Pembagian mengajar (guru, mapel, kelas, JP) tetap ada, jadi jadwal bisa disusun ulang dengan "↻ Susun ulang semua". Program lain tidak tersentuh.',
    np, async () => {
      const ids = terjadwal.map(a => a.id);
      for (let i = 0; i < ids.length; i += 200) {
        const { error } = await d.sb.from('ag_ajar').update({ jadwal: [] }).in('id', ids.slice(i, i + 200));
        if (error) { toast('Gagal: ' + galat(error), true); return muatUlang(); }
      }
      ST.draf = null; ST.gagal = {}; d.bersih(); ST.bukaBahaya = true;
      toast('Jadwal ' + ids.length + ' pembagian ' + np + ' dikosongkan.'); muatUlang();
    }, 'Kosongkan jadwal');
  const hapusPembagian = () => konfirmasiKetik('Hapus semua pembagian mengajar ' + np,
    c.ajar.length + ' pembagian mengajar ' + np + ' ' + per + ' beserta jadwalnya akan dihapus. Daftar hadir, RPS, dan nilai yang sudah diisi guru untuk pembagian itu ikut tersembunyi dari Portal Guru. Kelas, santri, dan akun guru tetap ada. Program lain dan semester lain tidak tersentuh.',
    np, async () => {
      const ids = c.ajar.map(a => a.id);
      for (let i = 0; i < ids.length; i += 200) {
        const { error } = await d.sb.from('ag_ajar').update({ dihapus: true }).in('id', ids.slice(i, i + 200));
        if (error) { toast('Gagal: ' + galat(error), true); return muatUlang(); }
      }
      ST.draf = null; ST.gagal = {}; d.bersih(); ST.bukaBahaya = true;
      toast(ids.length + ' pembagian mengajar ' + np + ' dihapus.'); muatUlang();
    }, 'Hapus semua pembagian');
  const hapusAkun = async () => {
    const { data, error } = await d.sb.rpc('ag_kurikulum_daftar_akun');
    if (error) return toast('Gagal memuat akun guru: ' + galat(error), true);
    const prog = d.programSaya() || c.prog;
    const akun = (data || []).filter(a => a.program === prog);
    if (!akun.length) return toast('Tidak ada akun guru yang tercatat di ' + np + '.', true);
    konfirmasiKetik('Hapus semua akun guru ' + np,
      h('span', null, akun.length + ' akun guru yang tercatat di ' + np + ' akan dihapus PERMANEN: ', h('b', null, akun.map(a => a.nama).join(', ').replace(/\.$/, '')),
        '. Guru tidak bisa masuk lagi, dan daftar hadir, nilai, RPS, serta pembagian mereka ikut terhapus. Guru yang masih mengajar di program lain dilewati. Akun admin, Bidang Kurikulum, dan guru program lain tidak tersentuh.'),
      np, async () => {
        const { data: r, error: e2 } = await d.sb.rpc('ag_kurikulum_hapus_akun', { p_ids: akun.map(a => a.id) });
        if (e2) {
          const belum = /PGRST202|42883|could not find|schema cache/i.test((e2.message || '') + ' ' + (e2.code || ''));
          return toast(belum ? 'Fitur ini butuh versi terbaru supabase/kurikulum-akun.sql. Jalankan ulang file itu di Supabase → SQL Editor.' : 'Gagal: ' + galat(e2), true);
        }
        ST.bukaBahaya = true;
        toast(r.dihapus + ' akun guru dihapus' + (r.dilewati ? '; ' + r.dilewati + ' dilewati karena masih mengajar di program lain' : '') + '.', !!r.dilewati);
        muatUlang();
      }, 'Hapus akun guru');
  };
  // Kartu: bila datanya sudah kosong, tampil "✓ Sudah kosong" (bukan tombol pudar)
  const isiKartu = (judul, ket, n, tombol, aksi, kosong) => [h('b', null, judul),
    ...(n ? [h('p', { class: 'ket' }, ket), h('button', { class: 'btn btn-merah btn-kecil', type: 'button', onclick: aksi }, tombol)] : [h('p', { class: 'kur-sudah' }, '✓ ' + kosong)])];
  const kartu = (judul, ket, n, tombol, aksi, kosong) => h('div', { class: n ? null : 'kur-bahaya-kosong' }, ...isiKartu(judul, ket, n, tombol, aksi, kosong));
  const kartuAkun = h('div', null, h('b', null, 'Akun guru'), h('p', { class: 'ket' }, 'Memeriksa…'));
  let jmlAkun = null;
  const langkah = h('div');
  function segarLangkah() {
    if (c.ajar.length) return langkah.replaceChildren();
    const semuaKosong = jmlAkun === 0;
    langkah.replaceChildren(h('div', { class: 'pesan sukses', style: 'margin-top:14px' },
      h('b', null, semuaKosong ? '✓ ' + np + ' sudah kosong. ' : '✓ Pembagian & jadwal ' + np + ' ' + per + ' sudah kosong. '), 'Langkah berikutnya:',
      h('ol', { style: 'margin:6px 0 0 18px' },
        semuaKosong ? h('li', null, h('a', { href: '#/mengajar/guru' }, 'Buat akun guru'), ' (tab Guru & Akun, bisa unggah Excel).') : null,
        h('li', null, 'Isi pembagian mengajar: klik "⬇ Unduh templat pembagian" di bagian atas halaman ini, isi di Excel, lalu "⬆ Unggah pembagian".'),
        h('li', null, 'Jadwal tersusun otomatis tanpa bentrok. Periksa di tab ', h('a', { href: '#/mengajar/jadwal' }, 'Jadwal'), '.'))));
  }
  (async () => {
    const { data, error } = await d.sb.rpc('ag_kurikulum_daftar_akun');
    const prog = d.programSaya() || c.prog;
    jmlAkun = error ? -1 : (data || []).filter(a => a.program === prog).length;
    kartuAkun.className = jmlAkun === 0 ? 'kur-bahaya-kosong' : '';
    kartuAkun.replaceChildren(...isiKartu('Akun guru', jmlAkun > 0 ? jmlAkun + ' akun guru tercatat di ' + np + '. Dihapus permanen beserta daftar hadir & nilainya.' : 'Akun guru yang tercatat di ' + np + ' dihapus permanen beserta datanya.',
      jmlAkun === 0 ? 0 : 1, 'Hapus akun guru…', hapusAkun, 'Tidak ada akun guru'));
    segarLangkah();
  })();
  segarLangkah();
  const terbuka = !c.ajar.length || ST.bukaBahaya;
  return h('details', { class: 'panel kur-bahaya', open: terbuka ? true : null, ontoggle: (e) => { ST.bukaBahaya = e.target.open; } }, h('summary', null, '⚠️ Kosongkan / mulai ulang data ' + np),
    h('p', { class: 'ket', style: 'margin:10px 0' }, 'Hanya berlaku untuk ' + np + '. Setiap tombol meminta Anda mengetik nama program sebagai konfirmasi.'),
    h('div', { class: 'kur-bahaya-isi' },
      kartu('Jadwal', terjadwal.length + ' pembagian sudah terjadwal (' + per + '). Jam pelajarannya dihapus; pembagian tetap, jadi bisa disusun ulang.', terjadwal.length, 'Kosongkan jadwal…', kosongkanJadwal, 'Jadwal sudah kosong'),
      kartu('Pembagian mengajar', c.ajar.length + ' pembagian (' + per + ') beserta jadwalnya akan dihapus.', c.ajar.length, 'Hapus pembagian…', hapusPembagian, 'Pembagian sudah kosong'),
      kartuAkun),
    langkah);
}

/* ---------- Pemeriksaan: kenapa pembagian belum dapat jam ---------- */
// Menghitung hal yang membuat jadwal MUSTAHIL lengkap (beban melebihi jam yang tersedia).
function diagnosaJadwal(c) {
  const NP = c.atur.jam.length;
  const slot = (x) => Math.min(NP, Number(c.atur.jml[x]) > 0 ? Number(c.atur.jml[x]) : NP);
  const hariTeks = (hs) => hs.map(x => HARI[x]).join(', ');
  const perAjar = {}, umum = [];
  const tambah = (a, t) => { (perAjar[a.id] = perAjar[a.id] || []).push(t); };
  const kapKelas = c.atur.hari.reduce((n, x) => n + slot(x), 0);
  c.kelas.forEach(k => {
    const aj = c.ajar.filter(a => a.kelas_id === k.id), butuh = aj.reduce((n, a) => n + (Number(a.jp) || 0), 0);
    if (butuh > kapKelas) {
      const nk = /^kelas\b/i.test(k.nama) ? k.nama : 'Kelas ' + k.nama;
      const t = nk + ' butuh ' + butuh + ' JP per pekan, padahal jam pelajaran hanya ' + kapKelas + ' JP. Kurangi JP mapel di kelas ini atau tambah jam/hari di tab Jam Pelajaran.';
      umum.push(t); aj.forEach(a => tambah(a, nk + ' kelebihan ' + (butuh - kapKelas) + ' JP.'));
    }
  });
  const guruIds = [...new Set(c.ajar.map(a => a.guru_id))];
  guruIds.forEach(gid => {
    const di = c.ajar.filter(a => a.guru_id === gid), luar = c.lain.filter(a => a.guru_id === gid);
    const hg = hariGuru(gid, c.atur), nama = namaGuru(gid);
    if (!hg.length) { umum.push(nama + ': hari mengajarnya tidak ada yang sama dengan hari sekolah program ini. Atur di tab Guru & Akun.'); di.forEach(a => tambah(a, 'Hari mengajar guru tidak cocok dengan hari sekolah.')); return; }
    const kap = hg.reduce((n, x) => n + slot(x), 0);
    const butuh = di.reduce((n, a) => n + (Number(a.jp) || 0), 0) + luar.reduce((n, a) => n + jpTerjadwal(a.jadwal, c.atur.jam), 0);
    if (butuh > kap) {
      umum.push(nama + ' mengajar ' + butuh + ' JP per pekan' + (luar.length ? ' (termasuk program lain)' : '') + ', padahal hari mengajarnya (' + hariTeks(hg) + ') hanya memuat ' + kap + ' JP. Tambah hari mengajarnya, kurangi bebannya, atau bagi ke guru lain.');
      di.forEach(a => tambah(a, nama + ' kelebihan beban ' + (butuh - kap) + ' JP.'));
      return;
    }
    // Blok panjang: misalnya 12 kelas × 3 JP berurutan butuh 12 blok, tetapi sehari hanya muat 2 blok
    for (let L = 4; L >= 2; L--) {
      const n = di.reduce((x, a) => { const b = Math.max(1, Math.min(Number(a.blok) || 2, NP)); const jp = Number(a.jp) || 0; return x + (b >= L ? Math.floor(jp / b) : 0); }, 0);
      const muat = hg.reduce((x, d) => x + Math.floor(slot(d) / L), 0);
      if (n > muat) {
        umum.push(nama + ' punya ' + n + ' blok ' + L + ' JP berurutan, padahal hari mengajarnya hanya muat ' + muat + ' blok sepanjang itu. Kecilkan "Maks JP berurutan" (tombol Ubah di Pembagian) atau tambah hari mengajarnya.');
        di.filter(a => (Number(a.blok) || 2) >= L).forEach(a => tambah(a, 'Blok ' + L + ' JP ' + nama + ' terlalu banyak.'));
        break;
      }
    }
  });
  return { umum, perAjar };
}

/* ---------- Kerangka halaman ---------- */
async function halaman(tab) {
  const d = D();
  if (tab && !TAB.some(t => t[0] === tab)) tab = '';
  ST.tab = tab || ST.tab || 'pembagian';
  const kunci = d.programSaya();
  ST.program = kunci || ST.program || baca('kur-program') || 'tahfizh';
  if (!d.PROGRAM_PPDB.some(([k]) => k === ST.program)) ST.program = d.PROGRAM_PPDB[0][0];
  d.kerangka(J, 'Memuat…');
  const awal = location.hash;
  try { ST.data = await muat(); } catch (e) {
    if (location.hash !== awal) return;
    const m = (e && (e.message || '')) + ' ' + (e && e.code || '');
    const belum = /PGRST20[0-9]|42P01|42703|does not exist|schema cache|could not find/i.test(m);
    return d.kerangka(J, null, h('div', { class: 'pesan ' + (belum ? 'peringatan' : 'galat') }, belum
      ? h('span', null, 'Fitur Bidang Kurikulum belum dipasang di database. Buka Supabase → SQL Editor → New query, tempel seluruh isi file ', h('b', null, 'supabase/kurikulum.sql'), ', lalu klik Run. Setelah itu muat ulang halaman ini.')
      : galat(e)));
  }
  if (location.hash !== awal) return;
  ST.draf = null; ST.gagal = {};
  gambar();
}
async function muatUlang() {
  try { ST.data = await muat(); } catch (e) { return toast('Gagal memuat ulang: ' + galat(e), true); }
  ST.draf = null; gambar();
}
function gambar() {
  const d = D(), c = ctx(), y = window.scrollY;
  const kunci = d.programSaya();
  const saklar = h('div', { class: 'saklar-program', role: 'group', 'aria-label': 'Program' },
    d.PROGRAM_PPDB.length < 2 ? [] : d.PROGRAM_PPDB.filter(([k]) => !kunci || k === kunci).map(([k, t]) => h('button', { type: 'button', class: k === c.prog ? 'aktif' : null, 'aria-pressed': String(k === c.prog),
      onclick: () => { if (ST.program === k) return; if (ST.draf && drafBerubah(ctx()).length && !confirm('Perubahan jadwal belum disimpan. Pindah program?')) return; ST.program = k; tulis('kur-program', k); ST.draf = null; ST.gagal = {}; d.bersih(); gambar(); } },
      h('span', null, t), h('span', { class: 'jml' }, ST.data.kelas.filter(x => x.program === k).length))));
  const y0 = new Date().getFullYear();
  const pTa = h('select', { onchange: () => { ST.periode = { ta: pTa.value, sem: pSem.value }; halaman(ST.tab); } }, [y0 - 1, y0, y0 + 1].map(t => t + '/' + (t + 1)).map(t => h('option', { value: t, selected: t === ST.periode.ta }, t)));
  const pSem = h('select', { onchange: () => { ST.periode = { ta: pTa.value, sem: pSem.value }; halaman(ST.tab); } }, ['Ganjil', 'Genap'].map(s => h('option', { value: s, selected: s === ST.periode.sem }, s)));
  const tanpaProgram = ST.data.kelas.filter(k => !k.program);
  const tab = h('nav', { class: 'tab-ppdb kur-tab' }, TAB.map(([k, ik, t]) => h('a', { href: '#/mengajar/' + k, class: k === ST.tab ? 'aktif' : null }, ik + ' ' + t)));
  const isi0 = { pembagian: tabPembagian, jadwal: tabJadwal, kelas: tabKelas, jam: tabJam, guru: tabGuru, bobot: tabBobot }[ST.tab](c);
  const isi = ST.tab === 'pembagian' ? [].concat(isi0, panelKosongkan(c)) : isi0;
  d.kerangka(J, 'Diatur oleh Bidang Kurikulum. Hasilnya langsung tampil di Portal Guru: jadwal mengajar, daftar hadir, dan komponen nilai.',
    h('div', { class: 'panel kur-atas' }, saklar,
      h('div', { class: 'kur-periode' }, h('div', null, h('label', null, 'Tahun ajaran'), pTa), h('div', null, h('label', null, 'Semester'), pSem),
        h('p', { class: 'ket' }, ST.data.guru.length + ' guru · ' + c.kelas.length + ' kelas · ' + c.ajar.length + ' pembagian di ' + d.namaProgram(c.prog) + '. ',
          d.adalahAdmin() ? h('a', { href: '#/pengguna' }, 'Tambah akun guru') : null))),
    tanpaProgram.length && (d.adalahAdmin() || !kunci) && ST.tab !== 'kelas' ? h('div', { class: 'pesan peringatan', style: 'margin-bottom:14px' }, tanpaProgram.length + ' kelas belum punya program (' + tanpaProgram.map(k => k.nama).join(', ') + '). ', h('a', { href: '#/mengajar/kelas' }, 'Tentukan programnya'), ' agar ikut terjadwal.') : null,
    !ST.data.guru.length ? h('div', { class: 'pesan peringatan', style: 'margin-bottom:14px' }, 'Belum ada akun guru aktif. Admin membuatnya di menu Pengguna (bisa banyak sekaligus).') : null,
    tab, ...[].concat(isi));
  window.scrollTo(0, y);
}

/* ---------- Dialog sederhana ---------- */
function dialog(judul, isi, aksi) {
  const kembali = document.activeElement;
  const kotak = h('div', { class: 'kur-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': judul }, h('h3', null, judul), h('div', { class: 'kur-dialog-isi' }, isi), h('div', { class: 'kur-dialog-aksi' }, aksi));
  const lapis = h('div', { class: 'kur-lapis', onclick: (e) => { if (e.target === lapis) tutup(); } }, kotak);
  const esc = (e) => { if (e.key === 'Escape') tutup(); };
  function tutup() { lapis.remove(); document.removeEventListener('keydown', esc); if (kembali && kembali.focus) kembali.focus({ preventScroll: true }); }
  document.addEventListener('keydown', esc);
  document.body.append(lapis);
  const f = kotak.querySelector('select,input,button'); if (f) f.focus();
  return tutup;
}

/* ---------- Penjadwalan ---------- */
function susun(c, daftar, aturTetap, waktu, jpUntuk) {
  const ajar = daftar.map(a => ({ id: a.id, guru_id: a.guru_id, kelas_id: a.kelas_id, jp: jpUntuk ? jpUntuk(a) : Number(a.jp) || 0, blok: Number(a.blok) || 2, tetap: aturTetap(a) }));
  return window.Penjadwal.susun({ hari: c.atur.hari, jam: c.atur.jam, jml: c.atur.jml, ajar, sibuk: sibukLain(c), tersedia: tersedia(), waktu: waktu || 1500 });
}
// Jadwalkan kelas ajar tertentu tanpa menggeser jadwal lain lalu simpan.
async function jadwalkanDanSimpan(c, ids, tetapAwal) {
  if (!c.atur.jam.length) return { pesan: 'Jam pelajaran belum diatur.' };
  // Kelas ajar lain tetap di tempatnya (JP-nya dianggap sebanyak yang sudah terjadwal)
  const r = susun(c, c.ajar, a => ids.has(a.id) ? (tetapAwal ? tetapAwal(a) : (a.jadwal || []).filter(e => e.kunci)) : (a.jadwal || []), 1200,
    a => ids.has(a.id) ? Number(a.jp) || 0 : jpTerjadwal(a.jadwal, c.atur.jam));
  const kirim = [...ids].map(id => ({ id, jadwal: r.jadwal[id] || [] }));
  const { error } = await D().sb.rpc('ag_simpan_jadwal', { p_data: kirim });
  if (error) return { error };
  return { r };
}
function drafBerubah(c) {
  if (!ST.draf) return [];
  return c.ajar.filter(a => JSON.stringify(ST.draf[a.id] || []) !== JSON.stringify(a.jadwal || [])).map(a => a.id);
}
function pastikanDraf(c) {
  if (!ST.draf) { ST.draf = {}; c.ajar.forEach(a => { ST.draf[a.id] = JSON.parse(JSON.stringify(a.jadwal || [])); }); }
}
function tandaiDraf() { const c = ctx(); if (drafBerubah(c).length) D().tandaiKotor(); else D().bersih(); }

/* ---------- Tab: Pembagian ---------- */
/* ---------- Templat & unggah pembagian mengajar ---------- */
const kunciGuru = (n) => String(n || '').toLowerCase().replace(/,.*$/, '').replace(/\./g, ' ')
  .replace(/^\s*((ustadz(ah)?|ustaz(ah)?|ust|ustz|bapak|ibu|pak|bu|dr|drs|dra|h|hj|kh|prof)\s+)+/g, '').replace(/\s+/g, ' ').trim();
function cariGuru(nama) {
  const L = window.Lembar, g = ST.data.guru;
  const persis = g.filter(x => L.rapi(x.nama) === L.rapi(nama));
  if (persis.length === 1) return { g: persis[0] };
  const k = kunciGuru(nama); if (!k) return { salah: 'Nama guru kosong' };
  const mirip = g.filter(x => kunciGuru(x.nama) === k);
  if (mirip.length === 1) return { g: mirip[0] };
  if (mirip.length > 1 || persis.length > 1) return { salah: 'Ada lebih dari satu guru bernama "' + nama + '"' };
  return { salah: 'Guru "' + nama + '" belum punya akun' };
}
function unduhTemplatPembagian(c, mapelAda) {
  const L = window.Lembar, guru = ST.data.guru.map(g => g.nama), kelas = c.kelas.map(k => k.nama);
  const n = Math.max(guru.length, kelas.length, mapelAda.length, 1);
  const ref = (kol, jml) => jml ? "'Daftar'!$" + kol + '$2:$' + kol + '$' + (jml + 1) : null;
  const blob = L.buatXlsx([
    { nama: 'Pembagian', batasBaris: 1000, kolom: [
      { judul: 'Nama Guru', lebar: 32, rujukan: ref('A', guru.length), bebas: 'Nama guru ini tidak ada di daftar akun. Klik Yes untuk tetap memakainya (baris akan dilewati bila akunnya belum ada).' },
      { judul: 'Mata Pelajaran', lebar: 28, rujukan: ref('C', mapelAda.length), bebas: true },
      { judul: 'Kelas', lebar: 26, rujukan: ref('B', kelas.length), bebas: 'Untuk beberapa kelas sekaligus, pisahkan dengan koma, misalnya: VII A, VII B. Klik Yes untuk tetap memakainya.' },
      { judul: 'JP per Pekan', lebar: 13 }, { judul: 'Maks JP Berurutan', lebar: 18, pilihan: ['1', '2', '3', '4'] }, { judul: 'Target Pertemuan', lebar: 17 }], baris: [] },
    { nama: 'Daftar', kolom: [{ judul: 'Guru', lebar: 32 }, { judul: 'Kelas', lebar: 22 }, { judul: 'Mata Pelajaran', lebar: 28 }],
      baris: Array.from({ length: n }, (_, i) => [guru[i] || '', kelas[i] || '', mapelAda[i] || '']) },
    { nama: 'Petunjuk', kolom: [{ judul: 'Petunjuk mengisi', lebar: 110 }], baris: [
      ['1. Satu baris = satu guru mengajar satu mata pelajaran di satu kelas (atau beberapa kelas, dipisah koma: VII A, VII B; atau tulis "Semua").'],
      ['2. Nama Guru dipilih dari daftar (lembar "Daftar"). Guru yang belum punya akun dibuat dulu oleh admin di menu Pengguna.'],
      ['3. Mata Pelajaran boleh dipilih dari daftar atau diketik sendiri.'],
      ['4. JP per Pekan wajib (contoh 4). Maks JP Berurutan bawaan 2. Target Pertemuan boleh kosong, dihitung otomatis.'],
      ['5. Simpan file (tetap .xlsx), lalu unggah di Kurikulum & Jadwal → Pembagian → "Unggah pembagian". Jadwal disusun otomatis tanpa bentrok.'],
      ['6. Pembagian yang sudah ada tidak digandakan. Mapel di kelas yang sudah dipegang guru lain dilewati (ubah lewat tombol Ubah).'],
      ['Program: ' + D().namaProgram(c.prog) + ' · ' + ST.periode.ta + ' ' + ST.periode.sem]] }]);
  L.unduh('templat-pembagian-' + amanFile(D().namaProgram(c.prog)) + '-' + amanFile(ST.periode.ta + ' ' + ST.periode.sem) + '.xlsx', blob);
}
function unggahPembagian(c, mapelAda) {
  const i = h('input', { type: 'file', accept: TERIMA_FILE, style: 'display:none', onchange: async () => {
    const f = i.files && i.files[0]; i.remove(); if (!f) return;
    let t;
    try {
      t = window.Lembar.tabel(await window.Lembar.baca(f), {
        guru: /^(nama )?(guru|pengajar|ustadz(ah)?)( pengampu)?$|^nama$/, mapel: /^(mata pelajaran|mapel|pelajaran|mata pelajaran yang diajar)$/,
        kelas: /^(kelas|rombel)( yang diajar)?$/, jp: /^(jp|jumlah jp|jp ?\/ ?(per )?(pekan|minggu)|jp per (pekan|minggu)|jam per (pekan|minggu))$/,
        blok: /^(maks\.? jp berurutan|blok|jp berurutan)$/, target: /^(target( pertemuan)?|jumlah pertemuan)$/ }, 'mapel', /pembagian/i);
    } catch (e) { return toast((e && e.message) || 'File tidak bisa dibaca.', true); }
    if (!t || !t.ada.guru || !t.ada.kelas) return toast('Kolom "Nama Guru", "Mata Pelajaran", dan "Kelas" tidak ditemukan. Pakai "Unduh templat pembagian".', true);
    if (!t.baris.length) return toast('Belum ada baris pembagian di ' + f.name + '. Isi di bawah judul kolom lalu unggah lagi.', true);
    dialogUnggahPembagian(c, t.baris, f.name, mapelAda);
  } });
  document.body.append(i); i.click();
}
function dialogUnggahPembagian(c, baris, namaFile, mapelAda) {
  const d = D(), L = window.Lembar;
  const resmi = new Map(mapelAda.map(m => [kunciMapel(m), m]));
  const pegang = new Map(); c.ajar.forEach(a => pegang.set(kunciMapel(a.mapel) + '|' + a.kelas_id, a.guru_id));
  const hasil = [];
  baris.forEach(b => {
    const o = { no: b._baris, guruTeks: b.guru, mapel: resmi.get(kunciMapel(b.mapel)) || b.mapel, kelasTeks: b.kelas, catatan: [] };
    const jpA = String(b.jp || '').replace(',', '.'), jp = Math.round(Number(jpA));
    o.jp = jpA === '' ? 2 : Math.max(1, Math.min(20, jp || 0));
    if (jpA !== '' && !(jp >= 1)) o.salah = 'JP "' + b.jp + '" bukan angka';
    if (jpA === '') o.catatan.push('JP kosong, dipakai 2');
    o.blok = Math.max(1, Math.min(4, Math.round(Number(b.blok)) || 2));
    o.target = Math.round(Number(b.target)) > 0 ? Math.min(120, Math.round(Number(b.target))) : targetAwal(o.jp, o.blok);
    if (!o.mapel) o.salah = 'Mata pelajaran kosong';
    const g = cariGuru(b.guru); if (g.g) o.guru = g.g; else o.salah = o.salah || g.salah;
    const potong = String(b.kelas || '').split(/[,;\n]+|\s+(?:dan|&)\s+/i).map(x => x.trim()).filter(Boolean);
    let kelas = [];
    if (potong.some(x => /^semua( kelas)?$/i.test(x))) kelas = c.kelas.slice();
    else {
      const tak = [];
      potong.forEach(x => { const k = c.kelas.find(y => L.santri.samaKelas(y.nama, x)); if (k) kelas.push(k); else tak.push(x); });
      if (tak.length) o.salah = o.salah || 'Kelas tidak ada di ' + d.namaProgram(c.prog) + ': ' + tak.join(', ');
    }
    if (!potong.length) o.salah = o.salah || 'Kelas kosong';
    if (o.salah) { hasil.push(o); return; }
    kelas.forEach(k => {
      const x = Object.assign({}, o, { kelas: k, catatan: o.catatan.slice() });
      const kunci = kunciMapel(x.mapel) + '|' + k.id, siapa = pegang.get(kunci);
      if (siapa === x.guru.id) x.lewat = 'Sudah ada';
      else if (siapa) x.lewat = 'Sudah dipegang ' + namaGuru(siapa);
      else pegang.set(kunci, x.guru.id);
      hasil.push(x);
    });
  });
  const baru = hasil.filter(x => !x.salah && !x.lewat);
  const salah = hasil.filter(x => x.salah), lewat = hasil.filter(x => x.lewat);
  const auto = h('input', { type: 'checkbox', checked: true });
  const tb = h('tbody', null, hasil.map(x => h('tr', { class: x.salah ? 'kur-baris-salah' : x.lewat ? 'kur-baris-lewat' : null },
    h('td', null, x.no), h('td', null, x.guru ? x.guru.nama : x.guruTeks || '-'), h('td', null, x.mapel || '-'), h('td', null, x.kelas ? x.kelas.nama : x.kelasTeks || '-'),
    h('td', null, x.salah ? '' : x.jp + ' JP'),
    h('td', null, x.salah ? '✗ ' + x.salah : x.lewat ? '– ' + x.lewat : '✓ Baru' + (x.catatan.length ? ' (' + x.catatan.join('; ') + ')' : '')))));
  const simpan = h('button', { class: 'btn btn-emas', type: 'button', disabled: !baru.length, onclick: async () => {
    const isi = baru.map(x => { const bobot = c.atur.bobot[kunciMapel(x.mapel)]; return { guru_id: x.guru.id, kelas_id: x.kelas.id, mapel: x.mapel, tahun_ajaran: ST.periode.ta, semester: ST.periode.sem,
      jp: x.jp, blok: x.blok, target: x.target, kkm: bobot ? Number(bobot.kkm) || 75 : 75, jadwal: [],
      komponen: bobot && bobot.komponen && bobot.komponen.length ? bobot.komponen : KOMPONEN_AWAL(), rencana: { link: '', materi: [] } }; });
    d.sibuk(simpan, true, 'Menyimpan…');
    const rows = [];
    for (let i = 0; i < isi.length; i += 300) {
      const { data, error } = await d.sb.from('ag_ajar').insert(isi.slice(i, i + 300)).select('*');
      if (error) { d.sibuk(simpan, false, 'Simpan ' + baru.length + ' pembagian'); if (rows.length) muatUlang(); return toast('Gagal: ' + galat(error) + (rows.length ? ' (' + rows.length + ' pembagian pertama sudah tersimpan)' : ''), true); }
      rows.push(...(data || []));
    }
    ST.data.ajar.push(...rows);
    let pesan = rows.length + ' pembagian disimpan.', buruk = false;
    if (auto.checked) {
      d.sibuk(simpan, true, 'Menyusun jadwal…');
      const r = await jadwalkanDanSimpan(ctx(), new Set(rows.map(x => x.id)));
      if (r.error || r.pesan) { pesan += ' Jadwal otomatis belum dibuat: ' + (r.pesan || galat(r.error)); buruk = true; }
      else {
        const kurang = r.r.gagal.reduce((n, g) => n + g.sisa, 0);
        r.r.gagal.forEach(g => { ST.gagal[g.id] = g; });
        pesan += kurang ? ' ' + kurang + ' JP belum dapat jam kosong; lihat tab Jadwal.' : ' Semua langsung terjadwal tanpa bentrok.'; buruk = !!kurang;
      }
    }
    tutup(); toast(pesan, buruk); muatUlang();
  } }, baru.length ? 'Simpan ' + baru.length + ' pembagian' : 'Tidak ada pembagian baru');
  const tutup = dialog('Unggah pembagian: ' + namaFile, [
    h('p', { style: 'margin:0 0 10px' }, h('b', null, baru.length + ' baru'), ' · ' + lewat.length + ' dilewati · ' + salah.length + ' bermasalah'),
    salah.some(x => /belum punya akun/.test(x.salah)) ? h('div', { class: 'pesan peringatan', style: 'margin-bottom:10px' }, 'Guru yang belum punya akun perlu dibuat dulu oleh admin di menu ',
      d.adalahAdmin() ? h('a', { href: '#/pengguna' }, 'Pengguna') : 'Pengguna', ' (bisa unggah Excel juga), lalu unggah file ini lagi. Baris lain tetap bisa disimpan sekarang.') : null,
    h('div', { class: 'tabel-wrap kur-tabel-unggah' }, h('table', null, h('thead', null, h('tr', null, ['Baris', 'Guru', 'Mapel', 'Kelas', 'JP', 'Status'].map(t => h('th', null, t)))), tb)),
    h('label', { class: 'kur-cek', style: 'margin-top:12px;display:flex;gap:8px;align-items:center' }, auto, 'Langsung susun jadwal otomatis tanpa bentrok')],
    [h('button', { class: 'btn btn-garis', type: 'button', onclick: () => tutup() }, 'Batal'), simpan]);
  const kotak = document.querySelector('.kur-dialog'); if (kotak) kotak.classList.add('kur-dialog-lebar');
}

function tabPembagian(c) {
  const d = D();
  const guru = ST.data.guru;
  const yatim = c.ajar.filter(a => !adaGuru(a.guru_id));
  const infoYatim = yatim.length ? h('div', { class: 'pesan peringatan', style: 'margin-bottom:14px' },
    h('b', null, yatim.length + ' pembagian dipegang akun yang bukan Guru'), ' (admin, Bidang Kurikulum, atau akun nonaktif). Admin dan Bidang Kurikulum tidak dihitung sebagai guru. ',
    'Pada baris bertanda ⚠ di daftar bawah, klik ', h('b', null, 'Ubah'), ' lalu pilih guru pengganti, atau hapus barisnya.') : null;
  const opsiGuru = (v) => [h('option', { value: '' }, '— pilih guru —'), ...guru.map(g => h('option', { value: g.id, selected: g.id === v }, g.nama))];
  const aGuru = h('select', { onchange: () => { ST.filterGuru = aGuru.value; } }, ...opsiGuru(ST.filterGuru));
  const mapelAda = [...new Set([...MAPEL_UMUM, ...ST.data.ajar.map(a => a.mapel), ...Object.values(c.atur.bobot).map(b => b.mapel)])].filter(Boolean).sort((a, b) => a.localeCompare(b, 'id'));
  const dl = h('datalist', { id: 'dl-mapel-kur' }, mapelAda.map(m => h('option', { value: m })));
  const aMapel = h('input', { type: 'text', list: 'dl-mapel-kur', placeholder: 'Contoh: Matematika' });
  const aJp = h('input', { type: 'number', min: 1, max: 20, value: 2 });
  const aBlok = h('select', null, [1, 2, 3, 4].map(n => h('option', { value: n, selected: n === 2 }, n + ' JP')));
  let targetManual = false;
  const aTarget = h('input', { type: 'number', min: 1, max: 120, value: 16, oninput: () => { targetManual = true; } });
  const segarTarget = () => { if (!targetManual) aTarget.value = targetAwal(aJp.value, aBlok.value); };
  aJp.addEventListener('input', segarTarget); aBlok.addEventListener('change', segarTarget); segarTarget();
  const jpKelas = {}; c.ajar.forEach(a => { jpKelas[a.kelas_id] = (jpKelas[a.kelas_id] || 0) + (Number(a.jp) || 0); });
  const kapasitas = c.atur.hari.reduce((n, x) => n + Math.min(c.atur.jam.length, Number(c.atur.jml[x]) > 0 ? Number(c.atur.jml[x]) : c.atur.jam.length), 0);
  const cek = c.kelas.map(k => ({ k, el: h('input', { type: 'checkbox', value: k.id }) }));
  const kotakKelas = h('div', { class: 'kur-pilih-kelas' }, cek.map(({ k, el }) => h('label', null, el, h('span', null, k.nama, h('small', null, (jpKelas[k.id] || 0) + '/' + kapasitas + ' JP terisi')))));
  const aBtn = h('button', { class: 'btn btn-emas', type: 'button', onclick: async () => {
    const dipilih = cek.filter(x => x.el.checked).map(x => x.k.id);
    if (!aGuru.value) return toast('Pilih guru.', true);
    const mapel = aMapel.value.trim();
    if (!mapel) return toast('Isi mata pelajaran.', true);
    if (!dipilih.length) return toast('Centang minimal satu kelas.', true);
    const jp = Math.max(1, Math.min(20, Number(aJp.value) || 2)), blok = Number(aBlok.value) || 2;
    const sama = c.ajar.filter(a => kunciMapel(a.mapel) === kunciMapel(mapel) && dipilih.includes(a.kelas_id));
    const sudahSaya = new Set(sama.filter(a => a.guru_id === aGuru.value).map(a => a.kelas_id));
    const guruLain = sama.filter(a => a.guru_id !== aGuru.value);
    if (guruLain.length && !confirm(mapel + ' di ' + guruLain.map(a => namaKelas(a.kelas_id) + ' (' + namaGuru(a.guru_id) + ')').join(', ') + ' sudah dipegang guru lain. Tetap tambahkan?')) return;
    const bobot = c.atur.bobot[kunciMapel(mapel)];
    const baru = dipilih.filter(id => !sudahSaya.has(id)).map(id => ({ guru_id: aGuru.value, kelas_id: id, mapel, tahun_ajaran: ST.periode.ta, semester: ST.periode.sem,
      jp, blok, target: Math.max(1, Number(aTarget.value) || targetAwal(jp, blok)), kkm: bobot ? Number(bobot.kkm) || 75 : 75,
      jadwal: [], komponen: bobot && bobot.komponen && bobot.komponen.length ? bobot.komponen : KOMPONEN_AWAL(), rencana: { link: '', materi: [] } }));
    if (!baru.length) return toast('Pembagian itu sudah ada.', true);
    d.sibuk(aBtn, true, 'Menyimpan & menjadwalkan…');
    const { data: rows, error } = await d.sb.from('ag_ajar').insert(baru).select('*');
    if (error) { d.sibuk(aBtn, false, 'Simpan & jadwalkan otomatis'); return toast('Gagal: ' + galat(error), true); }
    ST.filterGuru = aGuru.value;
    ST.data.ajar.push(...rows);
    const c2 = ctx();
    const ids = new Set(rows.map(r => r.id));
    const hasil = await jadwalkanDanSimpan(c2, ids);
    d.sibuk(aBtn, false, 'Simpan & jadwalkan otomatis');
    if (hasil.error || hasil.pesan) toast('Pembagian tersimpan, tetapi jadwal otomatis belum dibuat: ' + (hasil.pesan || galat(hasil.error)), true);
    else {
      const kurang = hasil.r.gagal.reduce((n, g) => n + g.sisa, 0);
      rows.forEach(r => { r.jadwal = hasil.r.jadwal[r.id] || []; });
      hasil.r.gagal.forEach(g => { ST.gagal[g.id] = g; });
      toast(kurang ? rows.length + ' pembagian disimpan. ' + kurang + ' JP belum dapat jam kosong; lihat tab Jadwal.' : rows.length + ' pembagian disimpan dan langsung terjadwal tanpa bentrok.', !!kurang);
    }
    muatUlang();
  } }, 'Simpan & jadwalkan otomatis');

  // Daftar pembagian
  const fGuru = h('select', { onchange: () => { ST.filterGuru = fGuru.value; gambarDaftar(); } }, h('option', { value: '' }, 'Semua guru'), ...guru.map(g => h('option', { value: g.id, selected: g.id === ST.filterGuru }, g.nama)));
  const tb = h('tbody');
  const urut = c.ajar.slice().sort((a, b) => (namaGuru(a.guru_id) + a.mapel + namaKelas(a.kelas_id)).localeCompare(namaGuru(b.guru_id) + b.mapel + namaKelas(b.kelas_id), 'id', { numeric: true }));
  function editor(a, tr) {
    const eGuru = h('select', null, ...opsiGuru(a.guru_id));
    const eMapel = h('input', { type: 'text', value: a.mapel, list: 'dl-mapel-kur' });
    const eJp = h('input', { type: 'number', min: 1, max: 20, value: a.jp || 2 });
    const eBlok = h('select', null, [1, 2, 3, 4].map(n => h('option', { value: n, selected: n === (Number(a.blok) || 2) }, n + ' JP')));
    const eTarget = h('input', { type: 'number', min: 1, max: 120, value: a.target || 16 });
    const simpan = h('button', { class: 'btn btn-kecil', type: 'button', onclick: async () => {
      if (!eGuru.value || !eMapel.value.trim()) return toast('Guru dan mapel wajib diisi.', true);
      const jp = Math.max(1, Number(eJp.value) || 2), blok = Number(eBlok.value) || 2;
      const ganti = eGuru.value !== a.guru_id;
      const terpakai = jpTerjadwal(a.jadwal, c.atur.jam);
      d.sibuk(simpan, true, 'Menyimpan…');
      const isian = { guru_id: eGuru.value, mapel: eMapel.value.trim(), jp, blok, target: Math.max(1, Number(eTarget.value) || 16) };
      if (ganti) isian.jadwal = [];
      const { error } = await d.sb.from('ag_ajar').update(isian).eq('id', a.id);
      if (error) { d.sibuk(simpan, false, 'Simpan'); return toast('Gagal: ' + galat(error), true); }
      Object.assign(a, isian);
      let pesan = 'Tersimpan.';
      if (ganti || terpakai !== jp || Number(a.blok) !== blok) {
        // Atur ulang jam kelas ajar ini saja; yang dikunci tetap bila guru sama
        const hasil = await jadwalkanDanSimpan(ctx(), new Set([a.id]), x => ganti ? [] : terpakai > jp ? (x.jadwal || []).filter(e => e.kunci) : (x.jadwal || []));
        if (hasil.error) pesan = 'Tersimpan, tetapi jadwal belum diperbarui: ' + galat(hasil.error);
        else if (hasil.r) { const g = hasil.r.gagal[0]; if (g) ST.gagal[g.id] = g; pesan = g ? 'Tersimpan. ' + g.sisa + ' JP belum dapat jam kosong.' : 'Tersimpan dan jadwal diperbarui otomatis.'; }
      }
      toast(pesan, /belum/.test(pesan)); muatUlang();
    } }, 'Simpan');
    const ed = h('tr', { class: 'kur-editor' }, h('td', { colspan: 6 },
      h('div', { class: 'form-tambah' }, h('div', null, h('label', null, 'Guru'), eGuru), h('div', null, h('label', null, 'Mapel'), eMapel),
        h('div', null, h('label', null, 'JP per pekan'), eJp), h('div', null, h('label', null, 'Maks. JP berurutan'), eBlok), h('div', null, h('label', null, 'Target pertemuan'), eTarget)),
      h('p', { class: 'ket', style: 'margin:8px 0' }, 'Ganti guru atau JP: jam pelajaran kelas ajar ini disusun ulang otomatis tanpa bentrok. Jam yang diatur manual bisa diubah di tab Jadwal.'),
      h('div', { style: 'display:flex;gap:8px' }, simpan, h('button', { class: 'btn btn-garis btn-kecil', type: 'button', onclick: () => ed.remove() }, 'Batal'))));
    tr.after(ed);
  }
  function gambarDaftar() {
    const daftar = urut.filter(a => !ST.filterGuru || a.guru_id === ST.filterGuru);
    tb.replaceChildren(...(daftar.length ? daftar.map(a => {
      const tj = jpTerjadwal(a.jadwal, c.atur.jam), jp = Number(a.jp) || 0;
      const yatim = !adaGuru(a.guru_id);
      const tr = h('tr', { class: yatim ? 'kur-yatim' : null }, h('td', null, yatim ? h('span', { style: 'color:var(--merah,#b42318)', title: 'Akun ini bukan Guru (admin, Bidang Kurikulum, atau tidak aktif). Klik Ubah lalu pilih guru.' }, '⚠ ' + namaGuru(a.guru_id)) : namaGuru(a.guru_id)), h('td', null, h('b', null, a.mapel)), h('td', null, namaKelas(a.kelas_id)),
        h('td', null, h('span', { class: 'kur-jp ' + (tj >= jp ? 'ok' : 'kurang'), title: (a.jadwal || []).map(teksEntri).join('\n') || 'Belum terjadwal' }, tj + '/' + jp + ' JP')),
        h('td', null, rpsLengkap(a) ? h('span', { class: 'kur-jp ok' }, '✓ Lengkap') : h('span', { class: 'kur-jp kurang', title: 'Guru belum bisa mengisi daftar hadir sampai RPS lengkap' }, rpsTerisi(a) + '/' + (a.target || 0))),
        h('td', { style: 'white-space:nowrap' },
          h('button', { class: 'btn btn-garis btn-kecil', onclick: () => { const n = tr.nextElementSibling; if (n && n.classList.contains('kur-editor')) n.remove(); else editor(a, tr); } }, 'Ubah'), ' ',
          h('button', { class: 'btn btn-merah btn-kecil', onclick: async () => {
            if (!confirm('Hapus pembagian ' + a.mapel + ' · ' + namaKelas(a.kelas_id) + ' dari ' + namaGuru(a.guru_id) + '? Jam pelajarannya dikosongkan. Daftar hadir & nilai yang sudah diisi ikut tersembunyi.')) return;
            const { error } = await d.sb.from('ag_ajar').update({ dihapus: true }).eq('id', a.id);
            if (error) return toast('Gagal: ' + galat(error), true);
            toast('Pembagian dihapus.'); muatUlang();
          } }, 'Hapus')));
      return tr;
    }) : [h('tr', null, h('td', { colspan: 6, class: 'kur-kosong' }, 'Belum ada pembagian mengajar di ' + D().namaProgram(c.prog) + ' ' + ST.periode.ta + ' ' + ST.periode.sem + '.'))]));
  }
  gambarDaftar();
  const salinBtn = h('button', { class: 'btn btn-garis btn-kecil', onclick: () => {
    const t = [['Guru', 'Mata pelajaran', 'Kelas', 'JP/pekan', 'Jadwal', 'RPS'], ...urut.map(a => [namaGuru(a.guru_id), a.mapel, namaKelas(a.kelas_id), a.jp, (a.jadwal || []).map(teksEntri).join('; '), rpsLengkap(a) ? 'Lengkap' : rpsTerisi(a) + '/' + a.target])].map(r => r.join('\t')).join('\n');
    navigator.clipboard.writeText(t).then(() => toast('Disalin. Tempel di Excel.'), () => toast('Gagal menyalin.', true));
  } }, 'Salin ke Excel');

  // Beban guru
  const sedia = ST.data.sedia;
  const beban = guru.map(g => {
    const di = c.ajar.filter(a => a.guru_id === g.id), luar = c.lain.filter(a => a.guru_id === g.id);
    return { g, n: di.length, jp: di.reduce((s, a) => s + (Number(a.jp) || 0), 0), luar: luar.reduce((s, a) => s + (Number(a.jp) || 0), 0), hari: sedia[g.id] };
  }).filter(b => b.n && (!ST.filterGuru || b.g.id === ST.filterGuru));
  const belumMengajar = guru.filter(g => !c.ajar.some(a => a.guru_id === g.id));

  return [dl, infoYatim,
    h('div', { class: 'panel' }, h('h2', null, 'Bagikan mata pelajaran ke guru'),
      c.kelas.length ? h('div', { class: 'kur-baris kur-unggah', style: 'gap:8px;margin-bottom:14px' },
        h('button', { class: 'btn btn-garis', type: 'button', onclick: () => unduhTemplatPembagian(c, mapelAda) }, '⬇ Unduh templat pembagian (Excel)'),
        h('button', { class: 'btn', type: 'button', onclick: () => unggahPembagian(c, mapelAda) }, '⬆ Unggah pembagian (Excel/CSV)'),
        h('span', { class: 'ket' }, 'Isi banyak guru & mapel sekaligus di Excel, lalu unggah. Jadwal langsung disusun otomatis.')) : null,
      c.kelas.length ? [
        h('div', { class: 'form-tambah' }, h('div', null, h('label', null, 'Nama guru'), aGuru), h('div', null, h('label', null, 'Mata pelajaran'), aMapel),
          h('div', null, h('label', null, 'JP per pekan'), aJp), h('div', null, h('label', null, 'Maks. JP berurutan'), aBlok), h('div', null, h('label', null, 'Target pertemuan/semester'), aTarget)),
        h('label', { style: 'margin-top:12px' }, 'Kelas yang diajar'), kotakKelas,
        h('div', { style: 'margin-top:12px;display:flex;gap:12px;align-items:center;flex-wrap:wrap' }, aBtn,
          h('span', { class: 'ket' }, 'Jam pelajaran dicarikan otomatis: tidak bentrok dengan jadwal guru itu (termasuk di program lain) maupun jadwal kelasnya, dan hanya di hari guru bisa mengajar.'))]
        : h('div', { class: 'pesan info' }, 'Belum ada kelas di ' + D().namaProgram(c.prog) + '. ', h('a', { href: '#/mengajar/kelas' }, 'Tambahkan kelas dulu'), '.')),
    h('div', { class: 'panel' }, h('div', { class: 'kur-baris' }, h('h2', null, 'Daftar pembagian ' + ST.periode.ta + ' ' + ST.periode.sem), fGuru, salinBtn),
      h('div', { class: 'tabel-wrap' }, h('table', null, h('thead', null, h('tr', null, ['Guru', 'Mapel', 'Kelas', 'Terjadwal', 'RPS', ''].map(t => h('th', null, t)))), tb)),
      h('p', { class: 'ket', style: 'margin-top:8px' }, 'Kolom RPS: guru baru bisa mengisi daftar hadir setelah materi semua pertemuan di RPS-nya terisi.')),
    h('div', { class: 'panel' }, h('h2', null, 'Beban mengajar'),
      beban.length ? h('div', { class: 'tabel-wrap' }, h('table', null,
        h('thead', null, h('tr', null, ['Guru', 'Kelas ajar', 'JP/pekan di program ini', 'JP di program lain', 'Hari mengajar'].map(t => h('th', null, t)))),
        h('tbody', null, beban.map(b => h('tr', null, h('td', null, b.g.nama), h('td', null, String(b.n)), h('td', null, String(b.jp)), h('td', null, String(b.luar || '-')),
          h('td', null, b.hari && b.hari.hari && b.hari.hari.length ? b.hari.hari.map(x => HARI[x].slice(0, 3)).join(', ') : h('small', { style: 'color:var(--abu)' }, 'Semua hari sekolah')))))))
        : h('p', { class: 'ket' }, 'Belum ada guru yang mengajar di ' + D().namaProgram(c.prog) + ' ' + ST.periode.ta + ' ' + ST.periode.sem + '.'),
      belumMengajar.length && !ST.filterGuru ? h('details', { style: 'margin-top:10px' }, h('summary', { class: 'ket', style: 'cursor:pointer' }, belumMengajar.length + ' akun belum mengajar di program ini'),
        h('p', { class: 'ket', style: 'margin-top:6px' }, belumMengajar.map(g => g.nama).join(', '))) : null)];
}

/* ---------- Tab: Jadwal ---------- */
/* ---------- Unduh jadwal sebagai Excel (per kelas / per guru) ---------- */
function unduhJadwalExcel(c, jenis) {
  const L = window.Lembar, d = D();
  const jam = c.atur.jam, NP = jam.length, hari = c.atur.hari;
  const maks = (x) => Math.min(NP, Number(c.atur.jml[x]) > 0 ? Number(c.atur.jml[x]) : NP);
  const jdw = (a) => (ST.draf && ST.draf[a.id]) || a.jadwal || [];
  const namaJeda = (m1, m2) => ((c.atur.istirahat || []).filter(b => menit(b.mulai) < menit(m2) && menit(m1) < menit(b.selesai)).map(b => b.nama).join(' / ')) || 'Istirahat';
  // Baris: JP dan istirahat di antaranya
  const baris = []; jam.forEach((p, i) => {
    baris.push({ p: i, label: 'JP ' + (i + 1) + '\n' + p.mulai + '–' + p.selesai });
    if (jam[i + 1] && menit(jam[i + 1].mulai) > menit(p.selesai)) baris.push({ jeda: true, label: namaJeda(p.selesai, jam[i + 1].mulai) + '\n' + p.selesai + '–' + jam[i + 1].mulai });
  });
  const tutup = (e, p) => menit(e.mulai) < menit(jam[p].selesai) && menit(jam[p].mulai) < menit(e.selesai);
  function lembarUntuk(nama, daftar, teks) { // daftar: [{a, e}]
    const isi = baris.map(b => [b.label, ...hari.map(x => {
      if (b.jeda) return '';
      if (b.p >= maks(x)) return '—';
      return daftar.filter(({ e }) => Number(e.hari) === x && tutup(e, b.p)).map(teks).join('\n');
    })]);
    return { nama, kolom: [{ judul: 'Jam', lebar: 16 }, ...hari.map(x => ({ judul: HARI[x], lebar: 24 }))], baris: isi, bungkus: true, tinggi: 34 };
  }
  const entri = (ajar) => ajar.flatMap(a => jdw(a).map(e => ({ a, e })));
  const np = d.namaProgram(c.prog), per = ST.periode.ta + ' ' + ST.periode.sem;
  const lembar = [];
  if (jenis === 'kelas') {
    // Jadwal induk: baris hari+jam, kolom kelas
    const induk = [];
    hari.forEach(x => baris.forEach(b => {
      if (b.p >= maks(x)) return;
      induk.push([HARI[x], b.label, ...c.kelas.map(k => b.jeda ? '' : c.ajar.filter(a => a.kelas_id === k.id).flatMap(a => jdw(a).filter(e => Number(e.hari) === x && tutup(e, b.p)).map(() => a.mapel + '\n' + singkat(namaGuru(a.guru_id)))).join('\n'))]);
    }));
    lembar.push({ nama: 'Jadwal Induk', kolom: [{ judul: 'Hari', lebar: 10 }, { judul: 'Jam', lebar: 16 }, ...c.kelas.map(k => ({ judul: k.nama, lebar: 20 }))], baris: induk, bungkus: true, tinggi: 34 });
    c.kelas.forEach(k => lembar.push(lembarUntuk(k.nama, entri(c.ajar.filter(a => a.kelas_id === k.id)), ({ a }) => a.mapel + '\n' + namaGuru(a.guru_id))));
  } else {
    const guruIds = [...new Set(c.ajar.map(a => a.guru_id))].sort((x, y) => namaGuru(x).localeCompare(namaGuru(y), 'id'));
    const rekap = guruIds.map(gid => {
      const di = c.ajar.filter(a => a.guru_id === gid), luar = c.lain.filter(a => a.guru_id === gid);
      const jp = di.reduce((n, a) => n + jpTerjadwal(jdw(a), jam), 0), harus = di.reduce((n, a) => n + (Number(a.jp) || 0), 0);
      return [namaGuru(gid), [...new Set(di.map(a => a.mapel))].join(', '), [...new Set(di.map(a => namaKelas(a.kelas_id)))].join(', '), jp + '/' + harus, luar.length ? luar.reduce((n, a) => n + jpTerjadwal(a.jadwal, jam), 0) : '', [...new Set(di.flatMap(a => jdw(a).map(e => Number(e.hari))))].sort().map(x => HARI[x]).join(', ')];
    });
    lembar.push({ nama: 'Rekap Guru', kolom: [{ judul: 'Guru', lebar: 32 }, { judul: 'Mata pelajaran', lebar: 30 }, { judul: 'Kelas', lebar: 34 }, { judul: 'JP terjadwal', lebar: 13 }, { judul: 'JP program lain', lebar: 15 }, { judul: 'Hari mengajar', lebar: 36 }], baris: rekap, bungkus: true, tinggi: 30 });
    guruIds.forEach(gid => lembar.push(lembarUntuk(namaGuru(gid), [...entri(c.ajar.filter(a => a.guru_id === gid)), ...entri(c.lain.filter(a => a.guru_id === gid)).map(x => Object.assign({}, x, { luar: true }))],
      ({ a, luar }) => a.mapel + '\n' + namaKelas(a.kelas_id) + (luar ? ' (program lain)' : ''))));
  }
  L.unduh('jadwal-' + (jenis === 'kelas' ? 'per-kelas' : 'per-guru') + '-' + amanFile(np) + '-' + amanFile(per) + '.xlsx', L.buatXlsx(lembar));
  if (ST.draf && drafBerubah(c).length) toast('Catatan: file berisi jadwal di layar, termasuk perubahan yang belum disimpan.');
}

function tabJadwal(c) {
  const d = D();
  pastikanDraf(c);
  const jam = c.atur.jam, NP = jam.length;
  if (!NP) return h('div', { class: 'pesan peringatan' }, 'Jam pelajaran belum diatur. ', h('a', { href: '#/mengajar/jam' }, 'Atur jam pelajaran'), '.');
  if (!c.ajar.length) return h('div', { class: 'pesan info' }, 'Belum ada pembagian mengajar. ', h('a', { href: '#/mengajar/pembagian' }, 'Bagikan mata pelajaran ke guru'), ' — jadwal langsung tersusun otomatis.');
  const maksJam = (x) => Math.min(NP, Number(c.atur.jml[x]) > 0 ? Number(c.atur.jml[x]) : NP);
  const namaJeda = (m1, m2) => ((c.atur.istirahat || []).filter(b => menit(b.mulai) < menit(m2) && menit(m1) < menit(b.selesai)).map(b => b.nama).join(' / ')) || 'Istirahat';
  const ubah = drafBerubah(c);
  const totalJp = c.ajar.reduce((n, a) => n + (Number(a.jp) || 0), 0);
  const terjadwal = c.ajar.reduce((n, a) => n + Math.min(Number(a.jp) || 0, jpTerjadwal(ST.draf[a.id], jam)), 0);
  const kurang = c.ajar.map(a => ({ a, sisa: (Number(a.jp) || 0) - jpTerjadwal(ST.draf[a.id], jam) })).filter(x => x.sisa > 0);
  const semuaDraf = () => [...c.ajar.map(a => ({ id: a.id, guru_id: a.guru_id, kelas_id: a.kelas_id, jadwal: ST.draf[a.id] || [], a })), ...c.lain.map(a => ({ id: a.id, guru_id: a.guru_id, kelas_id: a.kelas_id, jadwal: a.jadwal || [], a, luar: true }))];

  function jalankan(mode) {
    const btns = document.querySelectorAll('.kur-alat button'); btns.forEach(b => { b.disabled = true; });
    toast('Menyusun jadwal…');
    setTimeout(() => {
      const r = susun(c, c.ajar, a => mode === 'ulang' ? (ST.draf[a.id] || []).filter(e => e.kunci) : (ST.draf[a.id] || []), 2500);
      c.ajar.forEach(a => { ST.draf[a.id] = r.jadwal[a.id] || []; });
      ST.gagal = {}; r.gagal.forEach(g => { ST.gagal[g.id] = g; });
      const k = r.gagal.reduce((n, g) => n + g.sisa, 0);
      tandaiDraf(); gambar();
      toast(k ? 'Tersusun, tetapi ' + k + ' JP belum dapat jam kosong. Lihat daftar di atas jadwal. Belum disimpan.' : 'Jadwal tersusun tanpa bentrok. Periksa lalu klik "Simpan jadwal".', !!k);
    }, 30);
  }
  const btnSimpan = h('button', { class: 'btn', disabled: !ubah.length, onclick: async () => {
    const kirim = drafBerubah(c).map(id => ({ id, jadwal: ST.draf[id] }));
    d.sibuk(btnSimpan, true, 'Menyimpan…');
    const { error } = await d.sb.rpc('ag_simpan_jadwal', { p_data: kirim });
    if (error) { d.sibuk(btnSimpan, false, '💾 Simpan jadwal'); return toast('Gagal menyimpan: ' + galat(error), true); }
    d.bersih(); toast('Jadwal ' + kirim.length + ' kelas ajar tersimpan. Guru langsung melihatnya di Portal Guru.'); muatUlang();
  } }, '💾 Simpan jadwal' + (ubah.length ? ' (' + ubah.length + ')' : ''));
  const alat = h('div', { class: 'kur-alat' },
    h('button', { class: 'btn btn-emas', onclick: () => jalankan('lengkapi'), title: 'Isi JP yang belum terjadwal tanpa menggeser jadwal yang sudah ada' }, '⚡ Lengkapi otomatis'),
    h('button', { class: 'btn btn-garis', onclick: () => { if (confirm('Susun ulang semua jadwal ' + d.namaProgram(c.prog) + '? Jam yang dikunci 🔒 tetap di tempatnya; yang lain diatur ulang. Belum tersimpan sampai Anda klik Simpan.')) jalankan('ulang'); } }, '↻ Susun ulang semua'),
    btnSimpan,
    ubah.length ? h('button', { class: 'btn btn-garis', onclick: () => { ST.draf = null; ST.gagal = {}; d.bersih(); gambar(); } }, 'Batalkan perubahan') : null,
    h('button', { class: 'btn btn-garis', onclick: () => window.print() }, '🖨️ Cetak'),
    window.Lembar ? h('button', { class: 'btn btn-garis', onclick: () => unduhJadwalExcel(c, 'kelas'), title: 'Jadwal induk + satu lembar per kelas' }, '⬇ Excel per kelas') : null,
    window.Lembar ? h('button', { class: 'btn btn-garis', onclick: () => unduhJadwalExcel(c, 'guru'), title: 'Rekap beban + satu lembar per guru' }, '⬇ Excel per guru') : null);

  // Pilihan tampilan
  const tampil = h('div', { class: 'kur-seg', role: 'group', 'aria-label': 'Tampilan' }, [['kelas', 'Per kelas'], ['guru', 'Per guru'], ['induk', 'Jadwal induk']].map(([k, t]) =>
    h('button', { type: 'button', class: ST.tampil === k ? 'aktif' : null, 'aria-pressed': String(ST.tampil === k), onclick: () => { ST.tampil = k; ST.fokus = ''; gambar(); } }, t)));
  const guruAda = [...new Set(c.ajar.map(a => a.guru_id))].map(id => ({ id, nama: namaGuru(id) })).sort(urutNama);
  const fokus = ST.tampil === 'induk' ? null : h('select', { onchange: (e) => { ST.fokus = e.target.value; gambar(); } }, h('option', { value: '' }, ST.tampil === 'kelas' ? 'Semua kelas' : 'Semua guru'),
    (ST.tampil === 'kelas' ? c.kelas : guruAda).map(x => h('option', { value: x.id, selected: x.id === ST.fokus }, x.nama)));

  // Ringkasan & kekurangan
  const ringkas = h('div', { class: 'kur-ringkas' },
    h('div', null, h('b', null, terjadwal + '/' + totalJp), h('small', null, 'JP terjadwal')),
    h('div', null, h('b', null, String(kurang.length)), h('small', null, 'pembagian belum lengkap')),
    h('div', null, h('b', null, String(c.ajar.reduce((n, a) => n + (ST.draf[a.id] || []).filter(e => e.kunci).length, 0))), h('small', null, 'jam dikunci 🔒')),
    h('div', { class: ubah.length ? 'belum' : null }, h('b', null, String(ubah.length)), h('small', null, 'perubahan belum disimpan')));
  const dg = diagnosaJadwal(c);
  const tanpaBagian = ST.data.guru.filter(g => !c.ajar.some(a => a.guru_id === g.id) && !c.lain.some(a => a.guru_id === g.id));
  const daftarKurang = kurang.length ? h('div', { class: 'pesan peringatan kur-kurang' },
    h('b', null, kurang.length + ' pembagian belum mendapat jam lengkap (' + kurang.reduce((n, x) => n + x.sisa, 0) + ' JP).'),
    dg.umum.length ? [h('p', { style: 'margin:6px 0 2px' }, h('b', null, '🔎 Penyebab yang membuat jadwal tidak mungkin lengkap:')), h('ul', null, dg.umum.map(t => h('li', null, t)))]
      : h('p', { style: 'margin:6px 0 2px' }, 'Beban guru dan kelas masih muat. Klik "⚡ Lengkapi otomatis" (atau "↻ Susun ulang semua" untuk hasil terbaik), lalu "💾 Simpan jadwal".'),
    h('details', { open: kurang.length <= 8 ? true : null }, h('summary', null, 'Lihat daftar pembagian yang kurang'),
      h('ul', null, kurang.map(({ a, sisa }) => h('li', null, a.mapel + ' · ' + namaKelas(a.kelas_id) + ' (' + namaGuru(a.guru_id) + '): kurang ' + sisa + ' JP. ',
        h('small', null, (dg.perAjar[a.id] || []).join(' ') || (ST.gagal[a.id] && ST.gagal[a.id].alasan) || 'Klik "⚡ Lengkapi otomatis", atau klik sel kosong di jadwal kelasnya untuk mengatur manual.'))))))
    : null;
  const infoTanpa = tanpaBagian.length ? h('div', { class: 'pesan info', style: 'margin-bottom:10px' }, h('b', null, tanpaBagian.length + ' akun belum punya pembagian mengajar'),
    ' (jadi belum punya jadwal): ', tanpaBagian.map(g => g.nama).join(', ').replace(/\.?$/, '. '), h('a', { href: '#/mengajar/pembagian' }, 'Bagikan mata pelajaran'), ' (bisa lewat unggah Excel).') : null;

  // Grid
  function petakan(item) { // item: {a, e, i}
    const m1 = menit(item.e.mulai), m2 = menit(item.e.selesai);
    const ps = []; for (let p = 0; p < NP; p++) if (m1 < menit(jam[p].selesai) && menit(jam[p].mulai) < m2) ps.push(p);
    return ps;
  }
  function grid(judul, item, mode, kunci) {
    const sel = {}; // `${hari}:${p}` → {item, awal, span}
    item.forEach(it => { const ps = petakan(it); ps.forEach((p, ix) => { const k = it.e.hari + ':' + p; if (!sel[k]) sel[k] = { it, awal: ix === 0, span: ps.length, ganda: false }; else sel[k].ganda = true; }); });
    const tbody = h('tbody');
    for (let p = 0; p < NP; p++) {
      const tr = h('tr', null, h('th', { class: 'kur-jam' }, h('b', null, 'Jam ' + (p + 1)), h('small', null, jam[p].mulai + '–' + jam[p].selesai)));
      c.atur.hari.forEach(x => {
        const s = sel[x + ':' + p];
        if (s && !s.awal) return;
        if (s) {
          const { a, e } = s.it;
          const td = h('td', { rowspan: s.span > 1 ? s.span : null, class: 'kur-isi' + (e.kunci ? ' terkunci' : '') + (s.it.luar ? ' luar' : ''), style: 'background:' + (s.it.luar ? '#eef1ef' : warnaMapel(a.mapel)),
            tabindex: s.it.luar ? null : '0', title: s.it.luar ? 'Mengajar di program lain' : 'Klik untuk mengunci, memindahkan, atau menghapus',
            onclick: s.it.luar ? null : () => dialogEntri(a, s.it.i), onkeydown: s.it.luar ? null : (ev) => { if (ev.key === 'Enter') dialogEntri(a, s.it.i); } },
            h('b', null, a.mapel), h('small', null, mode === 'kelas' ? singkat(namaGuru(a.guru_id)) : namaKelas(a.kelas_id)), e.kunci ? h('span', { class: 'kur-gembok', 'aria-label': 'dikunci' }, '🔒') : null);
          tr.append(td);
        } else if (p >= maksJam(x)) tr.append(h('td', { class: 'kur-mati' }));
        else tr.append(h('td', { class: 'kur-kosong-sel', tabindex: '0', title: 'Atur manual', onclick: () => dialogTambah(mode, kunci, x, p), onkeydown: (ev) => { if (ev.key === 'Enter') dialogTambah(mode, kunci, x, p); } }, '+'));
      });
      tbody.append(tr);
      if (p < NP - 1 && menit(jam[p + 1].mulai) - menit(jam[p].selesai) > 0)
        tbody.append(h('tr', { class: 'kur-jeda' }, h('th', null, ''), h('td', { colspan: c.atur.hari.length }, namaJeda(jam[p].selesai, jam[p + 1].mulai) + ' ' + jam[p].selesai + '–' + jam[p + 1].mulai)));
    }
    return h('div', { class: 'panel kur-grid' }, h('h2', null, judul),
      h('div', { class: 'tabel-wrap' }, h('table', null, h('thead', null, h('tr', null, h('th', null, ''), c.atur.hari.map(x => h('th', null, HARI[x])))), tbody)));
  }
  const kotak = [];
  if (ST.tampil === 'kelas') {
    (ST.fokus ? c.kelas.filter(k => k.id === ST.fokus) : c.kelas).forEach(k => {
      const item = []; c.ajar.filter(a => a.kelas_id === k.id).forEach(a => (ST.draf[a.id] || []).forEach((e, i) => item.push({ a, e, i })));
      const wali = k.wali ? ' · Wali kelas: ' + namaGuru(k.wali) : '';
      kotak.push(grid('Kelas ' + k.nama + wali, item, 'kelas', k.id));
    });
  } else if (ST.tampil === 'guru') {
    (ST.fokus ? guruAda.filter(g => g.id === ST.fokus) : guruAda).forEach(g => {
      const item = []; c.ajar.filter(a => a.guru_id === g.id).forEach(a => (ST.draf[a.id] || []).forEach((e, i) => item.push({ a, e, i })));
      c.lain.filter(a => a.guru_id === g.id).forEach(a => (a.jadwal || []).forEach((e, i) => item.push({ a, e, i, luar: true })));
      const hg = hariGuru(g.id, c.atur);
      kotak.push(grid(g.nama + (hg.length < c.atur.hari.length ? ' · hanya ' + hg.map(x => HARI[x]).join(', ') : ''), item, 'guru', g.id));
    });
  } else kotak.push(induk());

  function induk() {
    const thead = h('thead', null, h('tr', null, h('th', null, 'Hari'), h('th', null, 'Jam'), c.kelas.map(k => h('th', null, k.nama))));
    const tbody = h('tbody');
    c.atur.hari.forEach(x => {
      for (let p = 0; p < maksJam(x); p++) {
        const tr = h('tr', { class: p === 0 ? 'kur-hari-baru' : null });
        if (p === 0) tr.append(h('th', { rowspan: maksJam(x), class: 'kur-hari' }, HARI[x]));
        tr.append(h('td', { class: 'kur-jam-kecil' }, (p + 1) + '. ' + jam[p].mulai));
        c.kelas.forEach(k => {
          let isi = null;
          for (const a of c.ajar) {
            if (a.kelas_id !== k.id) continue;
            const i = (ST.draf[a.id] || []).findIndex(e2 => Number(e2.hari) === x && menit(e2.mulai) < menit(jam[p].selesai) && menit(jam[p].mulai) < menit(e2.selesai));
            if (i >= 0) { isi = { a, e: ST.draf[a.id][i], i }; break; }
          }
          const buka = isi ? () => dialogEntri(isi.a, isi.i) : () => dialogTambah('kelas', k.id, x, p);
          tr.append(h('td', { class: isi ? 'kur-induk-isi' + (isi.e.kunci ? ' terkunci' : '') : 'kur-induk-kosong', style: isi ? 'background:' + warnaMapel(isi.a.mapel) : null, tabindex: '0',
            title: isi ? isi.a.mapel + ' · ' + namaGuru(isi.a.guru_id) + ' — klik untuk kunci/pindah/hapus' : 'Klik untuk mengisi manual: ' + k.nama + ', ' + HARI[x] + ' JP ' + (p + 1),
            onclick: buka, onkeydown: (ev) => { if (ev.key === 'Enter') buka(); } },
            isi ? [h('b', null, isi.a.mapel), h('small', null, singkat(namaGuru(isi.a.guru_id))), isi.e.kunci ? h('span', { class: 'kur-gembok' }, '🔒') : null] : '+'));
        });
        tbody.append(tr);
      }
    });
    return h('div', { class: 'panel kur-grid' }, h('h2', null, 'Jadwal induk ' + d.namaProgram(c.prog) + ' · ' + ST.periode.ta + ' ' + ST.periode.sem),
      h('div', { class: 'tabel-wrap' }, h('table', { class: 'kur-induk' }, thead, tbody)));
  }

  // --- Dialog atur manual
  function cekLetak(a, x, s, L, kecuali) {
    if (!c.atur.hari.includes(x)) return { pesan: HARI[x] + ' bukan hari sekolah.' };
    if (s + L > maksJam(x)) return { pesan: 'Melewati jam terakhir hari ' + HARI[x] + ' (jam ke-' + maksJam(x) + ').' };
    const e = { hari: x, mulai: jam[s].mulai, selesai: jam[s + L - 1].selesai };
    const b = window.Penjadwal.cariBentrok(semuaDraf(), a, e, kecuali);
    if (b.length) { const z = b[0]; return { pesan: 'Bentrok: ' + (z.jenis === 'guru' ? namaGuru(a.guru_id) + ' sudah mengajar ' + z.ajar.a.mapel + ' di ' + namaKelas(z.ajar.kelas_id) : 'kelas ' + namaKelas(a.kelas_id) + ' sudah ada ' + z.ajar.a.mapel) + ' pada ' + teksEntri(z.entri) + '.' }; }
    const hg = hariGuru(a.guru_id, c.atur);
    return { e, peringatan: !hg.includes(x) ? namaGuru(a.guru_id) + ' tercatat hanya bisa mengajar hari ' + hg.map(y => HARI[y]).join(', ') + '.' : null };
  }
  function pasangManual(a, x, s, L, kecuali) {
    const r = cekLetak(a, x, s, L, kecuali);
    if (r.pesan) { toast(r.pesan, true); return false; }
    if (r.peringatan && !confirm(r.peringatan + ' Tetap pasang di hari ' + HARI[x] + '?')) return false;
    const daftar = ST.draf[a.id] = (ST.draf[a.id] || []).slice();
    const entri = Object.assign({ ruang: '' }, kecuali != null ? daftar[kecuali] : {}, r.e, { jp: L, kunci: true });
    if (kecuali != null) daftar.splice(kecuali, 1, entri); else daftar.push(entri);
    daftar.sort((p1, p2) => p1.hari - p2.hari || menit(p1.mulai) - menit(p2.mulai));
    delete ST.gagal[a.id];
    tandaiDraf(); gambar();
    return true;
  }
  function opsiJam(x, pilih) { return Array.from({ length: maksJam(x) }, (_, p) => h('option', { value: p, selected: p === pilih }, 'Jam ' + (p + 1) + ' (' + jam[p].mulai + ')')); }
  function dialogEntri(a, i) {
    const e = (ST.draf[a.id] || [])[i]; if (!e) return;
    const L = jpE(e, jam);
    const awalP = Math.max(0, jam.findIndex(p => p.mulai === e.mulai));
    const pHari = h('select', { onchange: () => { pJam.replaceChildren(...opsiJam(Number(pHari.value), 0)); } }, c.atur.hari.map(x => h('option', { value: x, selected: x === Number(e.hari) }, HARI[x])));
    const pJam = h('select', null, ...opsiJam(Number(e.hari), awalP));
    const tutup = dialog(a.mapel + ' · ' + namaKelas(a.kelas_id), [
      h('p', null, h('b', null, namaGuru(a.guru_id))),
      h('p', null, teksEntri(e) + ' · ' + L + ' JP' + (e.kunci ? ' · 🔒 dikunci (tidak berubah saat susun ulang)' : '')),
      h('fieldset', { class: 'grup', style: 'margin-top:12px' }, h('legend', null, 'Pindahkan ke'), h('div', { class: 'form-tambah' }, h('div', null, h('label', null, 'Hari'), pHari), h('div', null, h('label', null, 'Mulai'), pJam),
        h('div', null, h('button', { class: 'btn btn-kecil', type: 'button', onclick: () => { if (pasangManual(a, Number(pHari.value), Number(pJam.value), L, i)) { tutup(); toast('Dipindah & dikunci. Jangan lupa Simpan jadwal.'); } } }, 'Pindahkan'))))],
      [h('button', { class: 'btn btn-garis', onclick: () => { const dft = ST.draf[a.id] = ST.draf[a.id].slice(); dft[i] = Object.assign({}, e, { kunci: !e.kunci }); if (!dft[i].kunci) delete dft[i].kunci; tutup(); tandaiDraf(); gambar(); } }, e.kunci ? '🔓 Buka kunci' : '🔒 Kunci di sini'),
        h('button', { class: 'btn btn-merah', onclick: () => { const dft = ST.draf[a.id] = ST.draf[a.id].slice(); dft.splice(i, 1); tutup(); tandaiDraf(); gambar(); toast('Dihapus dari jadwal. JP-nya bisa diisi lagi lewat Lengkapi otomatis.'); } }, 'Hapus dari jadwal'),
        h('button', { class: 'btn btn-garis', onclick: () => tutup() }, 'Tutup')]);
  }
  function dialogTambah(mode, kunci, x, p) {
    const calon = c.ajar.filter(a => mode === 'kelas' ? a.kelas_id === kunci : a.guru_id === kunci)
      .map(a => ({ a, sisa: (Number(a.jp) || 0) - jpTerjadwal(ST.draf[a.id], jam) })).sort((u, v) => v.sisa - u.sisa || u.a.mapel.localeCompare(v.a.mapel, 'id'));
    if (!calon.length) return toast(mode === 'kelas' ? 'Kelas ' + namaKelas(kunci) + ' belum punya pembagian mengajar. Bagikan dulu mapel & gurunya di tab Pembagian Mengajar, lalu isi jamnya di sini.' : 'Guru ini belum punya pembagian di program ini. Tambahkan dulu di tab Pembagian Mengajar.', true);
    const pA = h('select', null, calon.map(({ a, sisa }) => h('option', { value: a.id }, a.mapel + ' · ' + (mode === 'kelas' ? namaGuru(a.guru_id) : namaKelas(a.kelas_id)) + (sisa > 0 ? ' — sisa ' + sisa + ' JP' : ' — sudah lengkap'))));
    const pL = h('select', null, [1, 2, 3, 4].filter(n => p + n <= maksJam(x)).map(n => h('option', { value: n }, n + ' JP')));
    const setL = () => { const a = c.ajar.find(z => z.id === pA.value); const sisa = calon.find(z => z.a.id === pA.value).sisa; const mau = Math.max(1, Math.min(Number(a.blok) || 2, sisa > 0 ? sisa : Number(a.blok) || 2)); pL.value = String(Math.min(mau, pL.options.length)); };
    pA.addEventListener('change', setL); setL();
    const tutup = dialog('Atur manual · ' + HARI[x] + ' jam ' + (p + 1) + ' (' + jam[p].mulai + ')', [
      h('div', null, h('label', null, 'Pelajaran'), pA), h('div', { style: 'margin-top:10px' }, h('label', null, 'Lama'), pL),
      h('p', { class: 'ket', style: 'margin-top:10px' }, 'Jam yang diatur manual otomatis dikunci 🔒, jadi tidak berubah saat jadwal disusun ulang. Bentrok guru/kelas ditolak.')],
      [h('button', { class: 'btn', onclick: () => {
        const a = c.ajar.find(z => z.id === pA.value), sisa = calon.find(z => z.a.id === pA.value).sisa;
        if (sisa < Number(pL.value) && !confirm(a.mapel + ' sudah ' + (sisa <= 0 ? 'lengkap ' + a.jp + ' JP' : 'hanya kurang ' + sisa + ' JP') + ' per pekan. Tetap tambahkan sehingga melebihi JP-nya?')) return;
        if (pasangManual(a, x, p, Number(pL.value), null)) { tutup(); toast('Dipasang & dikunci. Jangan lupa Simpan jadwal.'); } } }, 'Pasang di sini'),
        h('button', { class: 'btn btn-garis', onclick: () => tutup() }, 'Batal')]);
  }

  return [h('div', { class: 'panel kur-panel-alat' }, alat, h('div', { class: 'kur-baris', style: 'margin-top:12px' }, tampil, fokus), ringkas,
      h('p', { class: 'ket kur-cara' }, h('b', null, 'Atur manual: '), 'klik sel "+" yang kosong untuk memasang pelajaran, atau klik pelajaran untuk mengunci 🔒, memindah, atau menghapusnya (bisa di semua tampilan). Setelah selesai, klik "💾 Simpan jadwal". Abu-abu = guru mengajar di program lain.')),
    infoTanpa, daftarKurang, ...kotak];
}

/* ---------- Daftar santri per kelas (tempel dari Excel) ---------- */
function uraiSantri(teks) {
  return String(teks || '').split(/\r?\n/).map(b => b.trim()).filter(Boolean).map(b => {
    const c = b.split(/\t|;|,(?=\s*\S)/).map(x => x.trim()).filter(x => x !== '');
    if (c.some(x => /^(nama( lengkap)?|nama santri|nama siswa|nis|nisn|no\.?|jk|l\/p)$/i.test(x)) && !c.some(x => /^\d{3,}$/.test(x))) return null;
    let nis = '', nama = '', jk = '';
    c.forEach(x => { if (/^\d[\d.\-/]*$/.test(x) && !nis) nis = x; else if (/^(L|P|Laki-laki|Perempuan)$/i.test(x) && !jk) jk = x[0].toUpperCase(); else if (!nama) nama = x; });
    return { nis, nama, jk };
  }).filter(x => x && x.nama);
}
const amanFile = (x) => String(x || '').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'kelas';
const TERIMA_FILE = '.xlsx,.csv,.txt,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv';
// Pilih file Excel/CSV lalu baca daftar santrinya
function unggahSantri(cb) {
  const i = h('input', { type: 'file', accept: TERIMA_FILE, style: 'display:none', onchange: async () => {
    const f = i.files && i.files[0]; i.remove(); if (!f) return;
    try { cb(window.Lembar.santri.urai(await window.Lembar.baca(f)), f.name); }
    catch (e) { toast((e && e.message) || 'File tidak bisa dibaca.', true); }
  } });
  document.body.append(i); i.click();
}
async function dialogSantri(k) {
  const d = D();
  const daftarEl = h('div', { class: 'kur-santri-daftar' }, 'Memuat…');
  const ta = h('textarea', { rows: 7, placeholder: 'Salin dari Excel lalu tempel di sini, satu santri per baris:\n2526001\tAhmad Fauzan\tL\n2526002\tMuhammad Hafiz\tL\n…atau cukup nama saja per baris' });
  const pratinjau = h('p', { class: 'ket', style: 'margin-top:6px' });
  let ada = [], dariFile = null;
  async function muatSantri() {
    const { data, error } = await d.sb.from('ag_siswa').select('id,nama,nis,jk').eq('kelas_id', k.id).eq('dihapus', false).order('nama');
    if (error) { daftarEl.replaceChildren(h('div', { class: 'pesan galat' }, galat(error))); return; }
    ada = data || [];
    ST.data.santri[k.id] = ada.length;
    daftarEl.replaceChildren(ada.length ? h('ol', null, ada.map(x => h('li', null, h('span', null, x.nama, x.nis || x.jk ? h('small', null, ' ' + [x.nis, x.jk].filter(Boolean).join(' · ')) : null),
      h('button', { class: 'ikon-btn', type: 'button', 'aria-label': 'Hapus ' + x.nama, title: 'Hapus dari kelas', onclick: async () => {
        if (!confirm('Hapus ' + x.nama + ' dari kelas ' + k.nama + '?')) return;
        const { error: e } = await d.sb.from('ag_siswa').update({ dihapus: true }).eq('id', x.id);
        if (e) return toast('Gagal: ' + galat(e), true);
        muatSantri();
      } }, '×')))) : h('p', { class: 'ket' }, 'Belum ada santri di kelas ini.'));
    judul.textContent = 'Santri kelas ' + k.nama + ' (' + ada.length + ')';
  }
  ta.addEventListener('input', () => { dariFile = null; const x = uraiSantri(ta.value); pratinjau.textContent = x.length ? x.length + ' santri terbaca. Contoh: ' + x.slice(0, 3).map(y => y.nama).join(', ') + (x.length > 3 ? ', …' : '') : ''; });
  const btn = h('button', { class: 'btn', type: 'button', onclick: async () => {
    const x = dariFile || uraiSantri(ta.value);
    if (!x.length) return toast('Tempel daftar nama santri atau unggah file dulu.', true);
    const sudah = new Set(ada.map(y => y.nama.toLowerCase()));
    const baru = x.filter(y => { const n = y.nama.toLowerCase(); if (sudah.has(n)) return false; sudah.add(n); return true; }).map(y => ({ kelas_id: k.id, nama: y.nama, nis: y.nis || null, jk: y.jk || null }));
    if (!baru.length) return toast('Semua nama itu sudah ada di kelas ini.', true);
    d.sibuk(btn, true, 'Menyimpan…');
    const { error } = await d.sb.from('ag_siswa').insert(baru);
    d.sibuk(btn, false, 'Tambahkan ke kelas');
    if (error) return toast('Gagal: ' + galat(error), true);
    toast(baru.length + ' santri ditambahkan ke ' + k.nama + (x.length > baru.length ? ' (' + (x.length - baru.length) + ' nama sudah ada)' : '') + '.');
    ta.value = ''; pratinjau.textContent = ''; dariFile = null; muatSantri();
  } }, 'Tambahkan ke kelas');
  const templatBtn = h('button', { class: 'btn btn-garis', type: 'button', title: 'File Excel berisi kolom NIS, Nama Lengkap, L/P (dan santri yang sudah ada)', onclick: () => {
    window.Lembar.unduh('templat-santri-' + amanFile(k.nama) + '.xlsx', window.Lembar.santri.templat({ isi: ada }));
  } }, '⬇ Unduh templat Excel');
  const unggahBtn = h('button', { class: 'btn btn-garis', type: 'button', onclick: () => unggahSantri((r, nama) => {
    let b = r.baris;
    if (r.adaKolomKelas) { const cocok = b.filter(y => !y.kelas || window.Lembar.santri.samaKelas(y.kelas, k.nama)); if (cocok.length) b = cocok; }
    if (!b.length) return toast('Tidak ada nama santri yang terbaca di ' + nama + '. Pastikan ada kolom "Nama Lengkap".', true);
    ta.value = b.map(y => [y.nis, y.nama, y.jk].join('\t')).join('\n');
    ta.dispatchEvent(new Event('input'));
    dariFile = b;
    const lain = r.baris.length - b.length;
    pratinjau.textContent = b.length + ' santri terbaca dari ' + nama + (lain ? ' (' + lain + ' baris untuk kelas lain dilewati)' : '') + '. Periksa daftarnya lalu klik "Tambahkan ke kelas".';
  }) }, '⬆ Unggah file Excel/CSV');
  const salinBtn = h('button', { class: 'btn btn-garis', type: 'button', onclick: () => {
    const t = [['No', 'NIS', 'Nama', 'L/P'], ...ada.map((y, i) => [i + 1, y.nis || '', y.nama, y.jk || ''])].map(r => r.join('\t')).join('\n');
    navigator.clipboard.writeText(t).then(() => toast('Daftar santri disalin. Tempel di Excel.'), () => toast('Gagal menyalin.', true));
  } }, 'Salin ke Excel');
  const tutup = dialog('Santri kelas ' + k.nama, [
    h('div', { class: 'kur-baris', style: 'gap:8px;margin-bottom:10px' }, templatBtn, unggahBtn),
    h('p', { class: 'ket', style: 'margin-bottom:8px' }, 'Cara cepat: unduh templat, isi di Excel, simpan, lalu unggah. Atau salin kolom NIS, Nama, L/P dari Excel dan tempel di bawah (boleh hanya Nama).'),
    ta, pratinjau, h('div', { style: 'margin:8px 0 14px' }, btn),
    daftarEl],
    [salinBtn, h('button', { class: 'btn btn-garis', onclick: () => { tutup(); gambar(); } }, 'Selesai')]);
  const judul = document.querySelector('.kur-dialog h3');
  muatSantri();
}

// Unggah satu file berisi santri banyak kelas (kolom Kelas)
async function dialogUnggahSemua(c, r, namaFile) {
  const d = D();
  if (!r.baris.length) return toast('Tidak ada nama santri yang terbaca di ' + namaFile + '. Pastikan ada kolom "Nama Lengkap".', true);
  if (!r.adaKolomKelas && c.kelas.length !== 1) return toast('File ini tidak punya kolom "Kelas". Pakai "Unduh templat semua kelas", atau unggah lewat tombol 👥 pada kelasnya.', true);
  const S = window.Lembar.santri;
  const per = new Map(c.kelas.map(k => [k.id, []])), asing = new Map(); let tanpa = 0;
  r.baris.forEach(y => {
    const k = r.adaKolomKelas ? c.kelas.find(x => S.samaKelas(x.nama, y.kelas)) : c.kelas[0];
    if (k) per.get(k.id).push(y);
    else if (!y.kelas) tanpa++;
    else asing.set(y.kelas, (asing.get(y.kelas) || 0) + 1);
  });
  const ids = [...per.keys()].filter(id => per.get(id).length);
  let sudah = [];
  if (ids.length) {
    const { data, error } = await d.sb.from('ag_siswa').select('kelas_id,nama').in('kelas_id', ids).eq('dihapus', false);
    if (error) return toast('Gagal memuat santri: ' + galat(error), true);
    sudah = data || [];
  }
  const baru = [], ringkas = [];
  ids.forEach(id => {
    const ada = new Set(sudah.filter(x => x.kelas_id === id).map(x => x.nama.toLowerCase()));
    const b = per.get(id).filter(y => { const n = y.nama.toLowerCase(); if (ada.has(n)) return false; ada.add(n); return true; });
    b.forEach(y => baru.push({ kelas_id: id, nama: y.nama, nis: y.nis || null, jk: y.jk || null }));
    ringkas.push([c.kelas.find(k => k.id === id).nama, per.get(id).length, b.length, per.get(id).length - b.length]);
  });
  const simpan = h('button', { class: 'btn', type: 'button', disabled: !baru.length, onclick: async () => {
    d.sibuk(simpan, true, 'Menyimpan…');
    for (let i = 0; i < baru.length; i += 500) {
      const { error } = await d.sb.from('ag_siswa').insert(baru.slice(i, i + 500));
      if (error) { d.sibuk(simpan, false, 'Simpan ' + baru.length + ' santri'); return toast('Gagal: ' + galat(error) + (i ? ' (' + i + ' santri pertama sudah tersimpan)' : ''), true); }
    }
    baru.forEach(y => { ST.data.santri[y.kelas_id] = (ST.data.santri[y.kelas_id] || 0) + 1; });
    tutup(); toast(baru.length + ' santri disimpan ke ' + ringkas.filter(x => x[2]).length + ' kelas.'); gambar();
  } }, baru.length ? 'Simpan ' + baru.length + ' santri' : 'Tidak ada santri baru');
  const tutup = dialog('Unggah santri: ' + namaFile, [
    ringkas.length ? h('div', { class: 'tabel-wrap' }, h('table', null, h('thead', null, h('tr', null, ['Kelas', 'Di file', 'Baru', 'Sudah ada'].map(t => h('th', null, t)))),
      h('tbody', null, ringkas.map(x => h('tr', null, h('td', null, h('b', null, x[0])), h('td', null, x[1]), h('td', null, x[2]), h('td', null, x[3])))))) : null,
    asing.size ? h('div', { class: 'pesan peringatan', style: 'margin-top:10px' }, h('b', null, 'Tidak disimpan, kelasnya tidak ada di ' + d.namaProgram(c.prog) + ': '),
      [...asing].map(([n, j]) => '"' + n + '" (' + j + ' santri)').join(', '), '. Tambahkan kelasnya dulu atau perbaiki nama kelas di file.') : null,
    tanpa ? h('div', { class: 'pesan peringatan', style: 'margin-top:10px' }, tanpa + ' baris tidak diisi kelasnya dan dilewati.') : null,
    h('p', { class: 'ket', style: 'margin-top:10px' }, 'Nama yang sudah ada di kelasnya tidak digandakan.')],
    [h('button', { class: 'btn btn-garis', type: 'button', onclick: () => tutup() }, 'Batal'), simpan]);
}

/* ---------- Tab: Kelas & wali ---------- */
function tabKelas(c) {
  const d = D();
  const kNama = h('input', { type: 'text', placeholder: 'Contoh: VII A Putra' });
  const kJenjang = h('select', null, h('option', { value: 'SMP' }, 'SMP'), h('option', { value: 'SMA' }, 'SMA'));
  const kBanyak = h('textarea', { rows: 3, placeholder: 'Atau tempel banyak kelas, satu per baris:\nVII A Putra\nVII B Putri' });
  const kBtn = h('button', { class: 'btn btn-garis', type: 'button', onclick: async () => {
    const nama = [kNama.value.trim(), ...kBanyak.value.split(/\r?\n/).map(x => x.trim())].filter(Boolean);
    if (!nama.length) return toast('Isi nama kelas.', true);
    const ada = new Set(c.kelas.map(k => k.nama.toLowerCase()));
    const baru = [...new Set(nama)].filter(n => !ada.has(n.toLowerCase())).map(n => ({ nama: n, jenjang: /^(X|XI|XII|10|11|12)\b/i.test(n) ? 'SMA' : kJenjang.value, tahun_ajaran: ST.periode.ta, program: c.prog }));
    if (!baru.length) return toast('Kelas itu sudah ada.', true);
    d.sibuk(kBtn, true, 'Menyimpan…');
    const { error } = await d.sb.from('ag_kelas').insert(baru);
    d.sibuk(kBtn, false, '+ Tambah kelas');
    if (error) return toast('Gagal: ' + galat(error), true);
    toast(baru.length + ' kelas ditambahkan ke ' + d.namaProgram(c.prog) + '.'); muatUlang();
  } }, '+ Tambah kelas');
  const baris = c.kelas.map(k => {
    const w = h('select', { onchange: async () => {
      const { error } = await d.sb.from('ag_kelas').update({ wali: w.value || null }).eq('id', k.id);
      if (error) return toast('Gagal: ' + galat(error), true);
      k.wali = w.value || null; toast('Wali kelas ' + k.nama + ' disimpan.');
    } }, h('option', { value: '' }, '— belum ada —'), ...ST.data.guru.map(g => h('option', { value: g.id, selected: g.id === k.wali }, g.nama)));
    const jp = c.ajar.filter(a => a.kelas_id === k.id).reduce((n, a) => n + (Number(a.jp) || 0), 0);
    return h('tr', null, h('td', null, h('b', null, k.nama)), h('td', null, k.jenjang),
      h('td', null, h('button', { class: 'btn btn-garis btn-kecil', onclick: () => dialogSantri(k) }, '👥 ' + (ST.data.santri[k.id] || 0) + ' santri · Isi/ubah')), h('td', null, jp + ' JP'), h('td', null, w),
      h('td', null, h('button', { class: 'btn btn-merah btn-kecil', onclick: async () => {
        if (!confirm('Hapus kelas ' + k.nama + '? Kelas hilang dari Portal Guru semua guru.')) return;
        const { error } = await d.sb.from('ag_kelas').update({ dihapus: true }).eq('id', k.id);
        if (error) return toast('Gagal: ' + galat(error), true);
        toast('Kelas dihapus.'); muatUlang();
      } }, 'Hapus')));
  });
  const tanpa = ST.data.kelas.filter(k => !k.program);
  const bisaSemua = d.adalahAdmin() || !d.programSaya();
  return [
    tanpa.length && bisaSemua ? h('div', { class: 'panel', style: 'border-color:#f3c77b' }, h('h2', null, 'Kelas yang belum punya program'),
      h('p', { class: 'ket', style: 'margin-bottom:10px' }, 'Kelas lama dibuat sebelum ada pembagian program. Tentukan programnya agar bisa diatur Bidang Kurikulum program itu.'),
      h('div', { class: 'tabel-wrap' }, h('table', null, h('tbody', null, tanpa.map(k => {
        const s = h('select', { onchange: async () => {
          if (!s.value) return;
          const { error } = await d.sb.from('ag_kelas').update({ program: s.value }).eq('id', k.id);
          if (error) return toast('Gagal: ' + galat(error), true);
          toast(k.nama + ' masuk ' + d.namaProgram(s.value) + '.'); muatUlang();
        } }, h('option', { value: '' }, '— pilih program —'), d.PROGRAM_PPDB.map(([kk, t]) => h('option', { value: kk }, t)));
        return h('tr', null, h('td', null, h('b', null, k.nama)), h('td', null, k.jenjang), h('td', null, s));
      }))))) : null,
    h('div', { class: 'panel' }, h('h2', null, 'Tambah kelas ' + d.namaProgram(c.prog)),
      h('div', { class: 'form-tambah' }, h('div', null, h('label', null, 'Nama kelas'), kNama), h('div', null, h('label', null, 'Jenjang'), kJenjang), h('div', null, kBtn)),
      h('div', { style: 'margin-top:10px' }, kBanyak)),
    h('div', { class: 'panel' }, h('h2', null, 'Kelas & wali kelas ' + d.namaProgram(c.prog)),
      c.kelas.length ? h('div', { class: 'kur-baris', style: 'gap:8px;margin-bottom:12px' },
        h('button', { class: 'btn btn-garis', type: 'button', onclick: () => window.Lembar.unduh('templat-santri-' + amanFile(d.namaProgram(c.prog)) + '.xlsx', window.Lembar.santri.templat({ daftarKelas: c.kelas.map(k => k.nama) })) }, '⬇ Unduh templat santri semua kelas'),
        h('button', { class: 'btn', type: 'button', onclick: () => unggahSantri((r, n) => dialogUnggahSemua(c, r, n)) }, '⬆ Unggah daftar santri (Excel/CSV)')) : null,
      c.kelas.length ? h('div', { class: 'tabel-wrap' }, h('table', null, h('thead', null, h('tr', null, ['Kelas', 'Jenjang', 'Santri', 'Beban', 'Wali kelas', ''].map(t => h('th', null, t)))), h('tbody', null, baris)))
        : h('p', { class: 'ket' }, 'Belum ada kelas.'),
      h('p', { class: 'ket', style: 'margin-top:10px' }, 'Paling cepat: unduh templat semua kelas, isi santri (pilih kelasnya di kolom Kelas), simpan, lalu unggah sekaligus. Bisa juga per kelas lewat tombol "👥 santri" (unggah file atau tempel dari Excel). Wali kelas juga bisa mengisinya di Portal Guru → Kelas & Santri.'))];
}

/* ---------- Tab: Jam pelajaran ---------- */
function tabJam(c) {
  const d = D();
  const f2 = (x) => String(x).padStart(2, '0');
  const keTeks = (m) => f2(Math.floor(m / 60) % 24) + ':' + f2(m % 60);
  // Susunan waktu: JP dan istirahat ditulis sendiri-sendiri (jam & menit)
  const slot = c.atur.jam.map(p => ({ jenis: 'jp', mulai: p.mulai, selesai: p.selesai }));
  const ist = Array.isArray(c.atur.istirahat) ? c.atur.istirahat : null;
  if (ist) ist.forEach(b => slot.push({ jenis: 'istirahat', mulai: b.mulai, selesai: b.selesai, nama: b.nama || 'Istirahat' }));
  else for (let i = 1; i < c.atur.jam.length; i++) if (menit(c.atur.jam[i].mulai) > menit(c.atur.jam[i - 1].selesai)) slot.push({ jenis: 'istirahat', mulai: c.atur.jam[i - 1].selesai, selesai: c.atur.jam[i].mulai, nama: 'Istirahat' });
  const kerja = { hari: c.atur.hari.slice(), jml: Object.assign({}, c.atur.jml), slot };
  const urut = () => kerja.slot.sort((a, b) => menit(a.mulai) - menit(b.mulai) || (a.jenis === 'jp' ? -1 : 1));
  const jpSaja = () => kerja.slot.filter(s => s.jenis === 'jp');
  const wadah = h('div'), wadahJml = h('div', { class: 'kur-jml' }), info = h('div', { 'aria-live': 'polite' });

  // Pilihan jam & menit (00–23 dan 00–59)
  function pilihWaktu(nilai, ubah, label) {
    const m = menit(nilai);
    const j = h('select', { 'aria-label': label + ' (jam)', class: 'kur-jam-pilih' }, Array.from({ length: 24 }, (_, i) => h('option', { value: i, selected: Math.floor(m / 60) === i }, f2(i))));
    const n = h('select', { 'aria-label': label + ' (menit)', class: 'kur-jam-pilih' }, Array.from({ length: 60 }, (_, i) => h('option', { value: i, selected: m % 60 === i }, f2(i))));
    const ganti = () => ubah(f2(j.value) + ':' + f2(n.value));
    j.addEventListener('change', ganti); n.addEventListener('change', ganti);
    return h('span', { class: 'kur-waktu' }, j, h('b', null, ':'), n);
  }
  function periksa() {
    const pesan = [];
    kerja.slot.forEach(s => { if (!(menit(s.mulai) < menit(s.selesai))) pesan.push((s.jenis === 'jp' ? 'Ada JP' : 'Ada istirahat') + ' (' + s.mulai + '–' + s.selesai + ') yang selesainya tidak setelah mulai.'); });
    for (let i = 1; i < kerja.slot.length; i++) {
      const a = kerja.slot[i - 1], b = kerja.slot[i];
      if (menit(b.mulai) < menit(a.selesai)) pesan.push(a.mulai + '–' + a.selesai + ' beririsan dengan ' + b.mulai + '–' + b.selesai + '.');
    }
    return pesan;
  }
  function gambar() {
    urut();
    let ke = 0;
    const baris = kerja.slot.map((s, i) => {
      const jp = s.jenis === 'jp'; if (jp) ke++;
      const lama = menit(s.selesai) - menit(s.mulai);
      const sebelum = kerja.slot[i - 1];
      const celah = sebelum && menit(s.mulai) > menit(sebelum.selesai) ? h('tr', { class: 'kur-celah' }, h('td', { colspan: 6 }, 'Jeda ' + sebelum.selesai + '–' + s.mulai + ' (tidak dipakai)')) : null;
      return [celah, h('tr', { class: jp ? null : 'kur-baris-ist' },
        h('td', null, jp ? h('b', null, 'JP ' + ke) : h('span', { class: 'kur-label-ist' }, '☕')),
        h('td', null, jp ? 'Jam pelajaran' : h('input', { type: 'text', value: s.nama || 'Istirahat', 'aria-label': 'Nama istirahat', placeholder: 'Istirahat / Sholat Dzuhur', oninput: (e) => { s.nama = e.target.value; } })),
        h('td', null, pilihWaktu(s.mulai, (v) => { const dur = menit(s.selesai) - menit(s.mulai); s.mulai = v; if (dur > 0 && menit(s.selesai) <= menit(v)) s.selesai = keTeks(menit(v) + dur); gambar(); }, 'Mulai')),
        h('td', null, pilihWaktu(s.selesai, (v) => { s.selesai = v; gambar(); }, 'Selesai')),
        h('td', { class: lama > 0 ? null : 'kur-salah' }, lama + ' menit'),
        h('td', null, h('button', { class: 'btn btn-merah btn-kecil', type: 'button', 'aria-label': 'Hapus', onclick: () => { kerja.slot.splice(kerja.slot.indexOf(s), 1); gambar(); } }, '×')))];
    }).flat();
    wadah.replaceChildren(h('div', { class: 'tabel-wrap' }, h('table', { class: 'kur-tabel-jam' },
      h('thead', null, h('tr', null, ['', 'Jenis', 'Mulai (jam : menit)', 'Selesai (jam : menit)', 'Lama', ''].map(t => h('th', null, t)))),
      h('tbody', null, baris.length ? baris : h('tr', null, h('td', { colspan: 6, class: 'kur-kosong' }, 'Belum ada jam. Klik "+ JP" atau pakai "Buat cepat" di bawah.'))))));
    const p = periksa();
    info.replaceChildren(...(p.length ? [h('div', { class: 'pesan galat', style: 'margin-top:10px' }, p.join(' '))] : []));
    gambarJml();
  }
  function tambah(jenis) {
    urut();
    const akhir = kerja.slot[kerja.slot.length - 1];
    const jpAkhir = jpSaja().slice(-1)[0];
    const dur = jenis === 'jp' ? (jpAkhir ? menit(jpAkhir.selesai) - menit(jpAkhir.mulai) : Number(lamaJp.value) || 40) : 15;
    const m = akhir ? menit(akhir.selesai) : 7 * 60 + 30;
    kerja.slot.push(jenis === 'jp' ? { jenis, mulai: keTeks(m), selesai: keTeks(m + dur) } : { jenis, mulai: keTeks(m), selesai: keTeks(m + dur), nama: 'Istirahat' });
    gambar();
  }
  function gambarJml() {
    const n = jpSaja().length;
    wadahJml.replaceChildren(...kerja.hari.map(x => h('div', null, h('label', null, HARI[x]), h('select', { onchange: (e) => { const v = Number(e.target.value); if (v >= n) delete kerja.jml[x]; else kerja.jml[x] = v; } },
      Array.from({ length: Math.max(1, n) }, (_, i) => i + 1).map(k => h('option', { value: k, selected: k === Math.min(n, Number(kerja.jml[x]) > 0 ? Number(kerja.jml[x]) : n) }, k + ' JP'))))));
  }
  const cbHari = [1, 2, 3, 4, 5, 6, 7].map(x => h('label', { class: 'kur-cek' }, h('input', { type: 'checkbox', checked: kerja.hari.includes(x), onchange: (e) => {
    kerja.hari = e.target.checked ? [...new Set([...kerja.hari, x])].sort() : kerja.hari.filter(y => y !== x); gambarJml();
  } }), HARI[x]));

  // Buat cepat: jam mulai, lama 1 JP, jumlah JP, istirahat setelah JP ke-…
  let mulaiCepat = '07:30';
  const lamaJp = h('input', { type: 'number', min: 10, max: 120, value: 40 });
  const jmlJp = h('input', { type: 'number', min: 1, max: 16, value: 8 });
  const istCepat = h('input', { type: 'text', value: '3:15, 6:75', placeholder: '3:15, 6:75' });
  const buatCepat = h('button', { class: 'btn btn-garis btn-kecil', type: 'button', onclick: () => {
    const L = Number(lamaJp.value) || 40, N = Math.max(1, Math.min(16, Number(jmlJp.value) || 8));
    const jeda = {}; String(istCepat.value).split(/[,;]/).forEach(t => { const m = /^\s*(\d+)\s*[:=]\s*(\d+)\s*$/.exec(t); if (m) jeda[Number(m[1])] = Number(m[2]); });
    if (kerja.slot.length && !confirm('Ganti susunan waktu yang ada dengan hasil "Buat cepat"?')) return;
    const baru = []; let m = menit(mulaiCepat);
    for (let i = 1; i <= N; i++) {
      baru.push({ jenis: 'jp', mulai: keTeks(m), selesai: keTeks(m + L) }); m += L;
      if (jeda[i] && i < N) { baru.push({ jenis: 'istirahat', mulai: keTeks(m), selesai: keTeks(m + jeda[i]), nama: jeda[i] >= 45 ? 'Ishoma' : 'Istirahat' }); m += jeda[i]; }
    }
    kerja.slot = baru; gambar(); toast('Susunan waktu dibuat. Ubah jam/menit tiap baris bila perlu, lalu simpan.');
  } }, 'Buat cepat');

  const simpan = h('button', { class: 'btn', type: 'button', onclick: async () => {
    urut();
    if (!kerja.hari.length) return toast('Pilih minimal satu hari sekolah.', true);
    if (!jpSaja().length) return toast('Tambahkan minimal satu JP.', true);
    const p = periksa(); if (p.length) return toast(p[0], true);
    const jam = jpSaja().map(s => ({ mulai: s.mulai, selesai: s.selesai }));
    const istirahat = kerja.slot.filter(s => s.jenis === 'istirahat').map(s => ({ mulai: s.mulai, selesai: s.selesai, nama: String(s.nama || 'Istirahat').trim() || 'Istirahat' }));
    const jml = {}; Object.entries(kerja.jml).forEach(([x, v]) => { if (Number(v) > 0 && Number(v) < jam.length) jml[x] = Number(v); });
    const data = Object.assign({}, ST.data.atur[c.prog] || {}, { hari: kerja.hari, jam, istirahat, jml });
    d.sibuk(simpan, true, 'Menyimpan…');
    const { error } = await d.sb.from('ag_pengaturan').upsert({ program: c.prog, data });
    d.sibuk(simpan, false, 'Simpan jam pelajaran');
    if (error) return toast('Gagal: ' + galat(error), true);
    toast('Jam pelajaran ' + d.namaProgram(c.prog) + ' disimpan. Jadwal yang sudah ada tidak berubah; klik "Susun ulang semua" di tab Jadwal bila jamnya ikut berubah.'); muatUlang();
  } }, 'Simpan jam pelajaran');
  gambar();
  return [!c.aturTersimpan ? h('div', { class: 'pesan info', style: 'margin-bottom:14px' }, 'Ini susunan waktu contoh (1 JP = 40 menit). Sesuaikan lalu simpan.') : null,
    h('div', { class: 'panel' }, h('h2', null, 'Hari sekolah'), h('div', { class: 'kur-hari-cek' }, cbHari)),
    h('div', { class: 'panel' }, h('h2', null, 'Susunan waktu: jam pelajaran (JP) & istirahat'),
      h('p', { class: 'ket', style: 'margin-bottom:10px' }, 'Isi jam dan menit mulai/selesai setiap JP dan setiap istirahat. Lama tiap JP boleh berbeda. Pelajaran berurutan diusahakan tidak terpotong istirahat.'),
      wadah, info,
      h('div', { class: 'kur-alat', style: 'margin-top:10px' }, h('button', { class: 'btn btn-garis btn-kecil', type: 'button', onclick: () => tambah('jp') }, '+ JP'), h('button', { class: 'btn btn-garis btn-kecil', type: 'button', onclick: () => tambah('istirahat') }, '+ Istirahat')),
      h('details', { class: 'kur-cepat' }, h('summary', null, 'Buat cepat (isi otomatis lalu ubah seperlunya)'),
        h('div', { class: 'form-tambah', style: 'margin-top:10px' },
          h('div', null, h('label', null, 'Mulai JP 1'), pilihWaktu(mulaiCepat, (v) => { mulaiCepat = v; }, 'Mulai JP 1')),
          h('div', null, h('label', null, 'Lama 1 JP (menit)'), lamaJp), h('div', null, h('label', null, 'Jumlah JP'), jmlJp),
          h('div', null, h('label', null, 'Istirahat setelah JP ke : menit'), istCepat), h('div', null, buatCepat)),
        h('p', { class: 'ket', style: 'margin-top:6px' }, 'Contoh "3:15, 6:75" = istirahat 15 menit setelah JP 3 dan 75 menit (ishoma) setelah JP 6.'))),
    h('div', { class: 'panel' }, h('h2', null, 'Jumlah JP per hari'), h('p', { class: 'ket', style: 'margin-bottom:10px' }, "Misalnya Jum'at hanya sampai JP ke-5."), wadahJml),
    h('div', null, simpan)];
}

/* ---------- Tab: Hari mengajar guru ---------- */
/* ---------- Akun guru (dibuat & dikelola Bidang Kurikulum programnya) ---------- */
const sandiAcak = () => { const k = 'abcdefghjkmnpqrstuvwxyz23456789'; let s = 'dm'; crypto.getRandomValues(new Uint32Array(6)).forEach(x => { s += k[x % k.length]; }); return s; };
function panelAkunGuru(c) {
  const d = D();
  const isi = h('div', null, h('p', { class: 'ket' }, 'Memuat akun guru…'));
  const lingkup = d.programSaya() ? d.namaProgram(d.programSaya()) : 'semua program';
  function gantiSandi(a) {
    const inp = h('input', { type: 'text', value: sandiAcak(), autocomplete: 'off' });
    const hasil = h('div');
    const btn = h('button', { class: 'btn', type: 'button', onclick: async () => {
      if (inp.value.length < 6) return toast('Password minimal 6 karakter.', true);
      d.sibuk(btn, true, 'Menyimpan…');
      const { error } = await d.sb.rpc('ag_kurikulum_atur_akun', { p_id: a.id, p_password: inp.value });
      d.sibuk(btn, false, 'Simpan password');
      if (error) return toast('Gagal: ' + galat(error), true);
      const teks = 'Akun Portal Guru\nNama: ' + a.nama + '\nEmail: ' + a.email + '\nPassword: ' + inp.value;
      hasil.replaceChildren(h('div', { class: 'pesan sukses', style: 'margin-top:10px' }, 'Password ' + a.nama + ' diganti. Bagikan ke guru tersebut: ', h('code', null, inp.value), ' ',
        h('button', { class: 'btn btn-garis btn-kecil', type: 'button', onclick: () => navigator.clipboard.writeText(teks).then(() => toast('Disalin.'), () => toast('Gagal menyalin.', true)) }, 'Salin')));
    } }, 'Simpan password');
    dialog('Ganti password ' + a.nama, [h('label', null, 'Password baru (minimal 6 karakter)'), inp, hasil], [h('button', { class: 'btn btn-garis', type: 'button', onclick: (e) => e.target.closest('.kur-lapis').remove() }, 'Tutup'), btn]);
  }
  (async () => {
    const { data, error } = await d.sb.rpc('ag_kurikulum_daftar_akun');
    if (error) {
      const belum = /PGRST202|42883|could not find|does not exist|schema cache/i.test((error.message || '') + ' ' + (error.code || ''));
      return isi.replaceChildren(h('div', { class: 'pesan ' + (belum ? 'peringatan' : 'galat') }, belum
        ? h('span', null, 'Pembuatan akun guru oleh Bidang Kurikulum belum dipasang. Admin: buka Supabase → SQL Editor → New query, tempel seluruh isi ', h('b', null, 'supabase/kurikulum-akun.sql'), ', klik Run, lalu muat ulang halaman ini.')
        : galat(error)));
    }
    const akun = data || [];
    isi.replaceChildren(akun.length ? h('div', { class: 'tabel-wrap' }, h('table', null,
      h('thead', null, h('tr', null, ['Nama', 'Email (untuk masuk)', 'Program', 'Aktif', ''].map(t => h('th', null, t)))),
      h('tbody', null, akun.map(a => h('tr', null, h('td', null, h('b', null, a.nama || '-')), h('td', null, a.email), h('td', null, a.program ? d.namaProgram(a.program) : 'Semua program'),
        h('td', null, h('input', { type: 'checkbox', checked: a.aktif, 'aria-label': 'Aktif ' + a.nama, onchange: async (e) => {
          const { error: e2 } = await d.sb.rpc('ag_kurikulum_atur_akun', { p_id: a.id, p_aktif: e.target.checked });
          if (e2) { e.target.checked = !e.target.checked; return toast('Gagal: ' + galat(e2), true); }
          toast(a.nama + (e.target.checked ? ' diaktifkan.' : ' dinonaktifkan; tidak bisa masuk Portal Guru.'));
        } })),
        h('td', null, h('button', { class: 'btn btn-garis btn-kecil', type: 'button', onclick: () => gantiSandi(a) }, 'Ganti password')))))))
      : h('p', { class: 'ket' }, 'Belum ada akun guru ' + lingkup + '. Buat di bawah.'));
  })();
  return [h('div', { class: 'panel' }, h('h2', null, 'Akun guru ' + lingkup),
      h('p', { class: 'ket', style: 'margin-bottom:10px' }, 'Akun yang dibuat di sini berperan Guru: hanya bisa membuka Portal Guru, tercatat di ' + (d.programSaya() ? d.namaProgram(d.programSaya()) : d.namaProgram(c.prog)) + '. Bidang Kurikulum hanya bisa mengganti password dan mengaktifkan/menonaktifkan akun guru programnya; peran lain tetap diatur admin.'),
      isi),
    d.panelBanyakAkun ? d.panelBanyakAkun({ kurikulum: true, program: c.prog, namaProgram: d.namaProgram(d.programSaya() || c.prog), judul: 'Buat akun guru ' + d.namaProgram(d.programSaya() || c.prog), selesai: () => muatUlang() }) : null];
}

function tabGuru(c) {
  const d = D();
  const sedia = ST.data.sedia;
  const guruProgram = new Set(c.ajar.map(a => a.guru_id));
  const daftar = ST.data.guru.slice().sort((a, b) => (guruProgram.has(b.id) - guruProgram.has(a.id)) || urutNama(a, b));
  const yatim = new Set(c.ajar.filter(a => !adaGuru(a.guru_id)).map(a => a.guru_id));
  const tbody = h('tbody', null, daftar.map(g => {
    const r = sedia[g.id];
    const hari = new Set(r && r.hari && r.hari.length ? r.hari.map(Number) : c.atur.hari);
    const jpSini = c.ajar.filter(a => a.guru_id === g.id).reduce((n, a) => n + (Number(a.jp) || 0), 0);
    const jpLain = c.lain.filter(a => a.guru_id === g.id).reduce((n, a) => n + (Number(a.jp) || 0), 0);
    const jp = jpSini + jpLain;
    const ket = jpSini && jpLain ? jpSini + ' JP di program ini + ' + jpLain + ' JP di program lain'
      : jpSini ? null : jpLain ? 'Mengajar ' + jpLain + ' JP di program lain' : 'Belum mengajar';
    const kap = () => [...hari].filter(x => c.atur.hari.includes(x)).reduce((n, x) => n + Math.min(c.atur.jam.length, Number(c.atur.jml[x]) > 0 ? Number(c.atur.jml[x]) : c.atur.jam.length), 0);
    const info = h('td', null);
    const segarInfo = () => { const k = kap(); info.replaceChildren(h('span', { class: 'kur-jp ' + (jp <= k ? 'ok' : 'kurang'), title: 'JP mengajar per pekan (semua program) / jam yang tersedia di hari-hari itu' + (jpLain ? '\n' + jpSini + ' JP di program ini, ' + jpLain + ' JP di program lain' : '') }, jp + ' / ' + k + ' JP')); };
    segarInfo();
    const cat = h('input', { type: 'text', value: (r && r.catatan) || '', placeholder: 'Contoh: mengajar di sekolah lain Kamis', style: 'min-width:200px' });
    let tTunda;
    const simpan = () => {
      clearTimeout(tTunda);
      tTunda = setTimeout(async () => {
        if (!hari.size) return toast('Pilih minimal satu hari untuk ' + g.nama + '.', true);
        const isian = { guru_id: g.id, hari: [...hari].sort(), catatan: cat.value.trim() || null };
        const { error } = await d.sb.from('ag_ketersediaan').upsert(isian);
        if (error) return toast('Gagal: ' + galat(error), true);
        sedia[g.id] = Object.assign({}, sedia[g.id] || {}, isian);
        toast('Hari mengajar ' + g.nama + ' disimpan.');
      }, 500);
    };
    cat.addEventListener('change', simpan);
    return h('tr', null, h('td', null, h('b', null, g.nama), ket ? h('small', { style: 'display:block;color:var(--abu)' }, ket) : null),
      [1, 2, 3, 4, 5, 6, 7].map(x => h('td', { class: 'tengah' + (c.atur.hari.includes(x) ? '' : ' kur-libur') }, h('input', { type: 'checkbox', 'aria-label': g.nama + ' ' + HARI[x], checked: hari.has(x), onchange: (e) => { if (e.target.checked) hari.add(x); else hari.delete(x); segarInfo(); simpan(); } }))),
      info, h('td', null, cat));
  }));
  return [...panelAkunGuru(c), h('h2', { style: 'margin:18px 0 10px' }, 'Hari mengajar guru'), h('div', { class: 'pesan info', style: 'margin-bottom:14px' }, 'Centang hari guru BISA mengajar. Penyusun jadwal otomatis hanya menaruh pelajaran di hari itu. Berlaku untuk semua program. Tersimpan otomatis. Hanya akun berperan Guru yang tampil; admin dan Bidang Kurikulum tidak termasuk.'),
    yatim.size ? h('div', { class: 'pesan peringatan', style: 'margin-bottom:14px' }, yatim.size + ' akun yang bukan Guru masih memegang pembagian di program ini. ', h('a', { href: '#/mengajar/pembagian' }, 'Pindahkan ke guru di tab Pembagian'), '.') : null,
    h('div', { class: 'panel' }, h('div', { class: 'tabel-wrap' }, h('table', { class: 'kur-tabel-hari' }, h('thead', null, h('tr', null, h('th', null, 'Guru'), [1, 2, 3, 4, 5, 6, 7].map(x => h('th', { class: 'tengah' }, HARI[x].slice(0, 3))), h('th', null, 'Beban'), h('th', null, 'Catatan'))), tbody)))];
}

/* ---------- Tab: Bobot nilai per mapel ---------- */
function tabBobot(c) {
  const d = D();
  const mapel = new Map();
  c.ajar.forEach(a => { const k = kunciMapel(a.mapel); if (!mapel.has(k)) mapel.set(k, a.mapel); });
  Object.entries(c.atur.bobot).forEach(([k, b]) => { if (!mapel.has(k)) mapel.set(k, b.mapel || k); });
  const kartu = [...mapel.entries()].sort((a, b) => a[1].localeCompare(b[1], 'id')).map(([k, nama]) => {
    const ajarM = c.ajar.filter(a => kunciMapel(a.mapel) === k);
    const tersimpan = c.atur.bobot[k];
    const contoh = ajarM.find(a => a.komponen && a.komponen.length);
    let ks = JSON.parse(JSON.stringify(tersimpan && tersimpan.komponen && tersimpan.komponen.length ? tersimpan.komponen : contoh ? contoh.komponen : KOMPONEN_AWAL()));
    const kkm = h('input', { type: 'number', min: 0, max: 100, value: tersimpan ? tersimpan.kkm : contoh ? contoh.kkm : 75, style: 'max-width:110px' });
    const beda = ajarM.filter(a => JSON.stringify((a.komponen || []).map(x => [x.id, x.nama, Number(x.bobot)])) !== JSON.stringify(ks.map(x => [x.id, x.nama, Number(x.bobot)])) || Number(a.kkm) !== Number(kkm.value)).length;
    const wadah = h('div'), jumlah = h('div', { class: 'kur-total' });
    const hitung = () => { const t = ks.reduce((n, x) => n + (Number(x.bobot) || 0), 0); const ok = Math.abs(t - 100) < 0.001; jumlah.className = 'kur-total ' + (ok ? 'ok' : 'salah'); jumlah.textContent = 'Total ' + t + '%' + (ok ? ' ✓' : ' (harus 100%)'); return ok; };
    function gambarK() {
      wadah.replaceChildren(...ks.map((x, i) => h('div', { class: 'kur-komponen' },
        h('input', { type: 'text', value: x.nama, placeholder: 'Nama komponen', oninput: (e) => { x.nama = e.target.value; } }),
        h('div', { class: 'kur-persen' }, h('input', { type: 'number', min: 0, max: 100, value: x.bobot, 'aria-label': 'Bobot ' + x.nama, oninput: (e) => { x.bobot = Number(e.target.value) || 0; hitung(); } }), '%'),
        h('button', { class: 'ikon-btn', type: 'button', 'aria-label': 'Hapus komponen', onclick: () => { ks.splice(i, 1); gambarK(); hitung(); } }, '×'))));
    }
    gambarK(); hitung();
    const btn = h('button', { class: 'btn btn-kecil', type: 'button', onclick: async () => {
      if (ks.some(x => !String(x.nama || '').trim())) return toast('Setiap komponen harus diberi nama.', true);
      if (!hitung()) return toast('Total bobot ' + nama + ' harus 100%.', true);
      const komponen = ks.map(x => ({ id: x.id, nama: x.nama.trim(), bobot: Number(x.bobot), ket: x.ket || '' }));
      const nilaiKkm = Number(kkm.value) || 0;
      d.sibuk(btn, true, 'Menyimpan…');
      const data = Object.assign({}, ST.data.atur[c.prog] || ATUR_AWAL());
      data.bobot = Object.assign({}, data.bobot || {}, { [k]: { mapel: nama, kkm: nilaiKkm, komponen } });
      const r1 = await d.sb.from('ag_pengaturan').upsert({ program: c.prog, data });
      const r2 = !r1.error && ajarM.length ? await d.sb.from('ag_ajar').update({ komponen, kkm: nilaiKkm }).in('id', ajarM.map(a => a.id)) : {};
      d.sibuk(btn, false, 'Simpan & terapkan');
      const e = r1.error || r2.error;
      if (e) return toast('Gagal: ' + galat(e), true);
      toast('Bobot ' + nama + ' diterapkan ke ' + ajarM.length + ' kelas ajar.'); muatUlang();
    } }, 'Simpan & terapkan');
    return h('div', { class: 'panel kur-bobot' },
      h('div', { class: 'kur-baris' }, h('h2', null, nama), h('span', { class: 'ket' }, ajarM.length + ' kelas ajar' + (beda ? ' · ' + beda + ' belum sesuai' : ''))),
      wadah, h('div', { class: 'kur-baris', style: 'margin-top:8px' },
        h('button', { class: 'btn btn-garis btn-kecil', type: 'button', onclick: () => { ks.push({ id: 'k' + Math.random().toString(36).slice(2, 8), nama: '', bobot: 0, ket: '' }); gambarK(); hitung(); } }, '+ Komponen'),
        jumlah, h('label', { class: 'kur-kkm' }, 'KKM ', kkm), btn));
  });
  return [h('div', { class: 'pesan info', style: 'margin-bottom:14px' }, 'Bobot persen komponen nilai diatur Bidang Kurikulum untuk tiap mata pelajaran di ' + d.namaProgram(c.prog) + ' dan berlaku untuk semua guru mapel itu. Guru hanya mengisi nilai; bobot tampil terkunci di Portal Guru. Pembagian baru otomatis memakai bobot yang tersimpan.'),
    kartu.length ? kartu : h('div', { class: 'pesan peringatan' }, 'Belum ada mata pelajaran. Bagikan mata pelajaran ke guru terlebih dahulu.')];
}

window.halamanKurikulum = halaman;
})();
