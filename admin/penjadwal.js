/* Penyusun jadwal pelajaran otomatis — Imam As-Syafi’i Sengkang
 * Aturan wajib (tidak pernah dilanggar):
 *   • satu guru tidak mengajar dua kelas pada jam yang sama (termasuk jadwalnya di program lain)
 *   • satu kelas tidak diisi dua pelajaran pada jam yang sama
 *   • guru hanya dijadwalkan pada hari ia bisa mengajar
 *   • satu blok = beberapa jam pelajaran berurutan pada hari yang sama
 *   • jadwal yang dikunci (diatur manual) tidak diubah
 * Aturan anjuran (diusahakan): satu mapel tidak dua kali sehari di kelas yang sama,
 *   beban harian kelas & guru merata, blok tidak terpotong istirahat.
 * Dipakai di Panel Admin (window.Penjadwal) dan bisa diuji di Node (module.exports).
 */
(function (root) {
  'use strict';
  const menit = (t) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(t || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; };
  const iris = (a1, a2, b1, b2) => a1 < b2 && b1 < a2;

  // Jumlah JP satu entri jadwal = jumlah jam pelajaran yang tercakup
  function jpEntri(e, jam) {
    if (e && Number(e.jp) > 0) return Number(e.jp);
    const m1 = menit(e.mulai), m2 = menit(e.selesai);
    const n = (jam || []).filter(p => iris(m1, m2, menit(p.mulai), menit(p.selesai))).length;
    return n || 1;
  }

  // Generator acak sederhana (agar hasil bisa diulang dengan seed yang sama)
  function acakDari(seed) { let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

  function susun(o) {
    const mulaiWaktu = Date.now();
    const P = (o.jam || []).map(p => ({ mulai: p.mulai, selesai: p.selesai, m1: menit(p.mulai), m2: menit(p.selesai) }))
      .filter(p => p.m1 < p.m2).sort((a, b) => a.m1 - b.m1);
    const NP = P.length;
    const HARI = [...new Set((o.hari || [1, 2, 3, 4, 5, 6]).map(Number))].filter(d => d >= 1 && d <= 7).sort();
    const maksJam = d => Math.min(NP, Number((o.jml || {})[d]) > 0 ? Number(o.jml[d]) : NP);
    const jeda = []; for (let p = 0; p < NP - 1; p++) jeda[p] = P[p + 1].m1 - P[p].m2 > 0; // ada istirahat setelah jam p
    const tersedia = o.tersedia || {};
    const hariGuru = g => { const t = tersedia[g]; return t && t.length ? HARI.filter(d => t.map(Number).includes(d)) : HARI; };
    const ajar = (o.ajar || []).map(a => Object.assign({}, a, { tetap: (a.tetap || []).filter(e => e && e.hari && e.mulai && e.selesai) }));

    // Jam yang sudah terisi (tetap/dikunci & jadwal program lain) → kode -1
    const dasarG = {}, dasarK = {};
    const grid = (peta, kunci) => (peta[kunci] = peta[kunci] || HARI.reduce((x, d) => { x[d] = new Int32Array(NP); return x; }, {}));
    const tandai = (peta, kunci, e) => {
      const g = grid(peta, kunci), d = Number(e.hari); if (!g[d]) return;
      const m1 = menit(e.mulai), m2 = menit(e.selesai);
      for (let p = 0; p < NP; p++) if (iris(m1, m2, P[p].m1, P[p].m2)) g[d][p] = -1;
    };
    (o.sibuk || []).forEach(e => { if (e.guru_id) tandai(dasarG, e.guru_id, e); if (e.kelas_id) tandai(dasarK, e.kelas_id, e); });
    ajar.forEach(a => { grid(dasarG, a.guru_id); grid(dasarK, a.kelas_id); a.tetap.forEach(e => { tandai(dasarG, a.guru_id, e); tandai(dasarK, a.kelas_id, e); }); });

    // Satuan yang harus ditempatkan: sisa JP dipecah per blok
    const unit = [];
    ajar.forEach((a, ai) => {
      const pakai = a.tetap.reduce((n, e) => n + jpEntri(e, P), 0);
      let sisa = Math.max(0, (Number(a.jp) || 0) - pakai);
      const b = Math.max(1, Math.min(Number(a.blok) || 2, NP || 1));
      const potong = [];
      while (sisa > 0) { const L = Math.min(b, sisa); potong.push(L); sisa -= L; }
      // 3 JP dengan blok 2 → 2 + 1 (bukan 1 + 2), sudah urut dari besar
      const hariDipakai = new Set(a.tetap.map(e => Number(e.hari)));
      const bisaBeda = hariGuru(a.guru_id).filter(d => !hariDipakai.has(d)).length >= potong.length;
      potong.forEach(L => unit.push({ ai, L, bedaHari: bisaBeda }));
    });
    const bebanGuru = {}; unit.forEach(u => { const g = ajar[u.ai].guru_id; bebanGuru[g] = (bebanGuru[g] || 0) + u.L; });
    const kapasitasGuru = g => hariGuru(g).reduce((n, d) => n + maksJam(d), 0) || 1;

    function satuPercobaan(acak, nomor) {
      const G = {}, K = {};
      Object.keys(dasarG).forEach(g => { G[g] = {}; HARI.forEach(d => { G[g][d] = Int32Array.from(dasarG[g][d]); }); });
      Object.keys(dasarK).forEach(k => { K[k] = {}; HARI.forEach(d => { K[k][d] = Int32Array.from(dasarK[k][d]); }); });
      const letak = new Array(unit.length).fill(null);
      const hariAjar = ajar.map(a => { const m = {}; a.tetap.forEach(e => { m[e.hari] = (m[e.hari] || 0) + 1; }); return m; });
      const beban = (arr) => { let n = 0; for (let p = 0; p < NP; p++) if (arr[p]) n++; return n; };

      function skor(ui, d, s) {
        const u = unit[ui], a = ajar[u.ai];
        let x = 0;
        for (let p = s; p < s + u.L - 1; p++) if (jeda[p]) x += 3;
        const sama = hariAjar[u.ai][d] || 0;
        if (sama) x += 25 * sama;
        if (hariAjar[u.ai][d - 1] || hariAjar[u.ai][d + 1]) x += 1;
        x += beban(K[a.kelas_id][d]) * 0.6 + beban(G[a.guru_id][d]) * 0.35 + s * 0.04;
        return x + acak() * (nomor ? 2.5 : 0.01);
      }
      function muat(ui, d, s, abaikan) {
        const u = unit[ui], a = ajar[u.ai];
        if (s + u.L > maksJam(d)) return false;
        const g = G[a.guru_id][d], k = K[a.kelas_id][d];
        if (!g || !k) return false;
        for (let p = s; p < s + u.L; p++) {
          if (g[p] && g[p] !== abaikan) return false;
          if (k[p] && k[p] !== abaikan) return false;
        }
        if (u.bedaHari && hariAjar[u.ai][d]) return false;
        return true;
      }
      function pasang(ui, d, s) {
        const u = unit[ui], a = ajar[u.ai];
        for (let p = s; p < s + u.L; p++) { G[a.guru_id][d][p] = ui + 1; K[a.kelas_id][d][p] = ui + 1; }
        hariAjar[u.ai][d] = (hariAjar[u.ai][d] || 0) + 1; letak[ui] = { d, s };
      }
      function lepas(ui) {
        const u = unit[ui], a = ajar[u.ai], l = letak[ui]; if (!l) return;
        for (let p = l.s; p < l.s + u.L; p++) { G[a.guru_id][l.d][p] = 0; K[a.kelas_id][l.d][p] = 0; }
        hariAjar[u.ai][l.d]--; letak[ui] = null;
      }
      function terbaik(ui, abaikan) {
        const a = ajar[unit[ui].ai];
        let best = null, bs = Infinity;
        for (const d of hariGuru(a.guru_id)) for (let s = 0; s < NP; s++) {
          if (!muat(ui, d, s, abaikan)) continue;
          const x = skor(ui, d, s); if (x < bs) { bs = x; best = { d, s }; }
        }
        return best;
      }
      // Urutan: blok panjang & guru paling padat dulu (paling sulit), sedikit diacak tiap percobaan
      const urut = unit.map((u, i) => i).sort((i, j) => {
        const ui = unit[i], uj = unit[j];
        const ki = bebanGuru[ajar[ui.ai].guru_id] / kapasitasGuru(ajar[ui.ai].guru_id) + ui.L * 0.15 + (nomor ? acak() * 0.35 : 0);
        const kj = bebanGuru[ajar[uj.ai].guru_id] / kapasitasGuru(ajar[uj.ai].guru_id) + uj.L * 0.15 + (nomor ? acak() * 0.35 : 0);
        return kj - ki;
      });
      const gagal = [];
      for (const ui of urut) {
        const t = terbaik(ui);
        if (t) { pasang(ui, t.d, t.s); continue; }
        // Perbaikan: geser satu blok lain yang menghalangi
        let beres = false;
        const a = ajar[unit[ui].ai];
        outer:
        for (const d of hariGuru(a.guru_id)) for (let s = 0; s + unit[ui].L <= maksJam(d); s++) {
          const hal = new Set();
          let mungkin = true;
          for (let p = s; p < s + unit[ui].L; p++) {
            for (const v of [G[a.guru_id][d][p], K[a.kelas_id][d][p]]) { if (v === -1) { mungkin = false; break; } if (v > 0) hal.add(v); }
            if (!mungkin) break;
          }
          if (!mungkin || hal.size !== 1) continue;
          const lain = [...hal][0] - 1, lamaLain = letak[lain];
          lepas(lain);
          if (!muat(ui, d, s)) { pasang(lain, lamaLain.d, lamaLain.s); continue; }
          pasang(ui, d, s);
          const baru = terbaik(lain);
          if (baru) { pasang(lain, baru.d, baru.s); beres = true; break outer; }
          lepas(ui); pasang(lain, lamaLain.d, lamaLain.s);
        }
        if (!beres) gagal.push(ui);
      }
      // Tahap 2 — perbaikan "min-konflik": blok yang belum dapat jam dipaksa masuk ke slot
      // dengan halangan paling sedikit; blok yang menghalangi dicabut lalu dicarikan tempat lagi.
      // Aturan wajib tetap: tidak bentrok, hari guru, jam terakhir per hari, jadwal dikunci.
      if (gagal.length && batasPerbaikan > 0) perbaiki(gagal);
      function perbaiki(antre) {
        const tenggat = Math.min(mulaiWaktu + batasWaktu, Date.now() + batasPerbaikan);
        const jpAntre = () => antre.reduce((x, ui) => x + unit[ui].L, 0);
        let terbaikJp = jpAntre(), terbaikLetak = letak.slice();
        const tabu = new Map();
        for (let it = 0; it < 60000 && antre.length; it++) {
          if ((it & 31) === 0 && Date.now() > tenggat) break;
          const qi = Math.floor(acak() * antre.length), ui = antre[qi], u = unit[ui], a = ajar[u.ai];
          let pilih = null, biaya = Infinity;
          for (const d of hariGuru(a.guru_id)) {
            const g = G[a.guru_id][d], k = K[a.kelas_id][d]; if (!g || !k) continue;
            for (let s = 0; s + u.L <= maksJam(d); s++) {
              const hal = new Set(); let boleh = true;
              for (let p = s; p < s + u.L && boleh; p++) for (const v of [g[p], k[p]]) { if (v === -1) { boleh = false; break; } if (v > 0) hal.add(v - 1); }
              if (!boleh) continue;
              if (hal.size && (tabu.get(ui + ':' + d + ':' + s) || 0) > it) continue;
              let x = hal.size * 1.0;
              hal.forEach(h2 => { x += unit[h2].L * 0.15; });
              if (hariAjar[u.ai][d]) x += u.bedaHari ? 0.9 : 0.3;
              x += acak() * 0.6;
              if (x < biaya) { biaya = x; pilih = { d, s, hal }; }
            }
          }
          if (!pilih) continue;
          antre.splice(qi, 1);
          pilih.hal.forEach(h2 => { const l = letak[h2]; tabu.set(h2 + ':' + l.d + ':' + l.s, it + 6 + Math.floor(acak() * 12)); lepas(h2); antre.push(h2); });
          pasang(ui, pilih.d, pilih.s);
          const jp = jpAntre();
          if (jp < terbaikJp) { terbaikJp = jp; terbaikLetak = letak.slice(); }
        }
        // Kembalikan ke keadaan terbaik yang pernah dicapai
        const sekarang = letak.slice();
        sekarang.forEach((l, ui) => { if (l) lepas(ui); });
        terbaikLetak.forEach((l, ui) => { if (l) pasang(ui, l.d, l.s); });
        gagal.length = 0;
        letak.forEach((l, ui) => { if (!l) gagal.push(ui); });
      }
      let total = 0;
      letak.forEach((l, ui) => { if (l) total += skor(ui, l.d, l.s) - 0; });
      return { letak, gagal, total };
    }

    const batasWaktu = o.waktu == null ? 1500 : o.waktu, batasCoba = o.percobaan || 400;
    const batasPerbaikan = o.perbaikan === false ? 0 : Math.max(150, batasWaktu * 0.35);
    const acak = acakDari(o.seed || 20261208);
    let best = null, tanpaPerbaikan = 0;
    for (let n = 0; n < batasCoba; n++) {
      const r = satuPercobaan(acak, n);
      const nilai = r.gagal.reduce((x, ui) => x + unit[ui].L, 0) * 10000 + r.total;
      if (!best || nilai < best.nilai) { best = Object.assign(r, { nilai }); tanpaPerbaikan = 0; } else tanpaPerbaikan++;
      if (Date.now() - mulaiWaktu > batasWaktu) break;
      if (!best.gagal.length && tanpaPerbaikan > 25) break;
    }

    // Susun hasil
    const jadwal = {};
    ajar.forEach(a => { jadwal[a.id] = a.tetap.map(e => Object.assign({}, e)); });
    if (best) best.letak.forEach((l, ui) => {
      if (!l) return;
      const u = unit[ui], a = ajar[u.ai];
      jadwal[a.id].push({ hari: l.d, mulai: P[l.s].mulai, selesai: P[l.s + u.L - 1].selesai, ruang: a.ruang || '', jp: u.L });
    });
    Object.keys(jadwal).forEach(id => jadwal[id].sort((x, y) => x.hari - y.hari || menit(x.mulai) - menit(y.mulai)));
    const sisa = {};
    if (best) best.gagal.forEach(ui => { const id = ajar[unit[ui].ai].id; sisa[id] = (sisa[id] || 0) + unit[ui].L; });
    const gagal = Object.keys(sisa).map(id => {
      const a = ajar.find(x => x.id === id);
      return { id, sisa: sisa[id], alasan: alasan(a) };
    });
    function alasan(a) {
      const hg = hariGuru(a.guru_id);
      if (!NP) return 'Jam pelajaran belum diatur.';
      if (!hg.length) return 'Hari mengajar guru tidak ada yang cocok dengan hari sekolah.';
      return 'Jam kosong guru & kelas pada hari ' + hg.map(d => NAMA_HARI[d]).join(', ') + ' tidak cukup. Tambah hari mengajar guru, kecilkan "JP berurutan", atau geser jadwal yang dikunci.';
    }
    return { jadwal, gagal, unit: unit.length, ditempatkan: best ? best.letak.filter(Boolean).length : 0, ms: Date.now() - mulaiWaktu };
  }

  // Bentrokan satu entri dengan semua jadwal lain (untuk atur manual). semua = [{id, guru_id, kelas_id, jadwal:[...]}]
  function cariBentrok(semua, calon, e, kecualiIndex) {
    const m1 = menit(e.mulai), m2 = menit(e.selesai), hasil = [];
    for (const a of semua) {
      if (a.guru_id !== calon.guru_id && a.kelas_id !== calon.kelas_id) continue;
      (a.jadwal || []).forEach((x, i) => {
        if (a.id === calon.id && i === kecualiIndex) return;
        if (Number(x.hari) === Number(e.hari) && iris(m1, m2, menit(x.mulai), menit(x.selesai)))
          hasil.push({ ajar: a, entri: x, jenis: a.guru_id === calon.guru_id ? 'guru' : 'kelas' });
      });
    }
    return hasil;
  }

  const NAMA_HARI = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', "Jum'at", 'Sabtu', 'Ahad'];
  const api = { susun, jpEntri, cariBentrok, menit, NAMA_HARI };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Penjadwal = api;
})(typeof window !== 'undefined' ? window : this);
