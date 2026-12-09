/* Lembar: baca & buat file Excel (.xlsx) dan CSV tanpa pustaka luar.
   Dipakai Panel Admin (Kurikulum → Kelas & Wali) dan Portal Guru (Kelas & Santri)
   untuk templat dan unggah daftar santri.
   - Lembar.buatXlsx([{nama, kolom:[{judul, lebar, teks, pilihan, rujukan}], baris:[[...]]}]) → Blob
   - Lembar.baca(file) → Promise<[{nama, baris:[[teks,...]]}]>  (.xlsx, .csv, .txt)
   - Lembar.unduh(namaFile, blob)
   - Lembar.santri.templat(...) / Lembar.santri.urai(lembar, {kelas}) */
(function (akar) {
  'use strict';
  const enc = new TextEncoder();

  /* ---------- CRC32 + ZIP (tanpa kompresi) ---------- */
  const TABEL = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = TABEL[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zip(berkas) {
    const bag = [], pusat = []; let pos = 0;
    const d = new Date(), tgl = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(), jam = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    berkas.forEach(([nama, isi]) => {
      const n = enc.encode(nama), data = typeof isi === 'string' ? enc.encode(isi) : isi, crc = crc32(data);
      const lok = new DataView(new ArrayBuffer(30));
      lok.setUint32(0, 0x04034b50, true); lok.setUint16(4, 20, true); lok.setUint16(6, 0x0800, true); lok.setUint16(8, 0, true);
      lok.setUint16(10, jam, true); lok.setUint16(12, tgl, true); lok.setUint32(14, crc, true);
      lok.setUint32(18, data.length, true); lok.setUint32(22, data.length, true); lok.setUint16(26, n.length, true); lok.setUint16(28, 0, true);
      const cd = new DataView(new ArrayBuffer(46));
      cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true); cd.setUint16(10, 0, true);
      cd.setUint16(12, jam, true); cd.setUint16(14, tgl, true); cd.setUint32(16, crc, true); cd.setUint32(20, data.length, true); cd.setUint32(24, data.length, true);
      cd.setUint16(28, n.length, true); cd.setUint32(42, pos, true);
      bag.push(new Uint8Array(lok.buffer), n, data); pusat.push(new Uint8Array(cd.buffer), n);
      pos += 30 + n.length + data.length;
    });
    const besar = pusat.reduce((s, x) => s + x.length, 0);
    const akhir = new DataView(new ArrayBuffer(22));
    akhir.setUint32(0, 0x06054b50, true); akhir.setUint16(8, berkas.length, true); akhir.setUint16(10, berkas.length, true);
    akhir.setUint32(12, besar, true); akhir.setUint32(16, pos, true);
    return new Blob([...bag, ...pusat, new Uint8Array(akhir.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  async function bukaZip(buf) {
    const u = new Uint8Array(buf), v = new DataView(buf);
    let e = -1; for (let i = u.length - 22; i >= Math.max(0, u.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('File bukan .xlsx yang sah.');
    const jml = v.getUint16(e + 10, true); let p = v.getUint32(e + 16, true);
    const hasil = {}, dek = new TextDecoder();
    for (let k = 0; k < jml; k++) {
      if (v.getUint32(p, true) !== 0x02014b50) break;
      const cara = v.getUint16(p + 10, true), ukur = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), kl = v.getUint16(p + 32, true), lok = v.getUint32(p + 42, true);
      const nama = dek.decode(u.subarray(p + 46, p + 46 + nl));
      hasil[nama.replace(/^\//, '')] = { cara, ukur, lok };
      p += 46 + nl + xl + kl;
    }
    return async function ambil(nama) {
      const f = hasil[nama]; if (!f) return null;
      const awal = f.lok + 30 + v.getUint16(f.lok + 26, true) + v.getUint16(f.lok + 28, true);
      const data = u.subarray(awal, awal + f.ukur);
      if (f.cara === 0) return dek.decode(data);
      if (f.cara !== 8) throw new Error('Kompresi file tidak dikenal.');
      if (typeof DecompressionStream === 'undefined') throw new Error('Peramban terlalu lama untuk membaca .xlsx. Simpan sebagai CSV lalu unggah, atau perbarui peramban.');
      const s = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return dek.decode(await new Response(s).arrayBuffer());
    };
  }

  /* ---------- Tulis .xlsx ---------- */
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  const hurufKol = (i) => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - m - 1) / 26; } return s; };
  const amanNama = (s) => String(s).replace(/[\[\]:*?/\\]/g, ' ').slice(0, 31) || 'Lembar';
  function xmlLembar(l) {
    const kol = l.kolom || [], baris = [kol.map((k) => k.judul), ...(l.baris || [])];
    const sel = (x, r, c, gaya) => {
      if (x === null || x === undefined || x === '') return gaya ? `<c r="${hurufKol(c)}${r}" s="${gaya}"/>` : '';
      if (typeof x === 'number' && isFinite(x)) return `<c r="${hurufKol(c)}${r}"${gaya ? ` s="${gaya}"` : ''}><v>${x}</v></c>`;
      return `<c r="${hurufKol(c)}${r}" t="inlineStr"${gaya ? ` s="${gaya}"` : ''}><is><t xml:space="preserve">${esc(x)}</t></is></c>`;
    };
    const tinggi = (i) => (i > 0 && l.tinggi ? ` ht="${l.tinggi}" customHeight="1"` : '');
    const gayaSel = (i, c) => i === 0 ? 1 : l.bungkus ? (c === 0 ? 4 : 3) : (kol[c] && kol[c].teks ? 2 : 0);
    const rows = baris.map((b, i) => `<row r="${i + 1}"${tinggi(i)}>${b.map((x, c) => sel(x, i + 1, c, gayaSel(i, c))).join('')}</row>`).join('');
    const cols = kol.length ? `<cols>${kol.map((k, i) => `<col min="${i + 1}" max="${i + 1}" width="${k.lebar || 14}" customWidth="1"${k.teks ? ' style="2"' : ''}/>`).join('')}</cols>` : '';
    const batas = l.batasBaris || 1000;
    const val = kol.map((k, i) => {
      const s = `${hurufKol(i)}2:${hurufKol(i)}${batas}`;
      if (k.pilihan) return `<dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="Pilihan tidak sah" error="Pilih dari daftar." sqref="${s}"><formula1>"${esc(k.pilihan.join(','))}"</formula1></dataValidation>`;
      if (k.rujukan) return k.bebas
        ? `<dataValidation type="list" errorStyle="warning" allowBlank="1" showErrorMessage="1" errorTitle="Tidak ada di daftar" error="${esc(k.bebas === true ? 'Isian ini tidak ada di daftar. Klik Yes untuk tetap memakainya.' : k.bebas)}" sqref="${s}"><formula1>${esc(k.rujukan)}</formula1></dataValidation>`
        : `<dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="Pilihan tidak sah" error="Pilih dari daftar." sqref="${s}"><formula1>${esc(k.rujukan)}</formula1></dataValidation>`;
      return '';
    }).filter(Boolean);
    const beku = kol.length ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : '';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${beku}${cols}<sheetData>${rows}</sheetData>${val.length ? `<dataValidations count="${val.length}">${val.join('')}</dataValidations>` : ''}</worksheet>`;
  }
  function buatXlsx(lembar) {
    const pakai = new Set();
    lembar = lembar.map((l) => {
      let n = amanNama(l.nama), k = 2;
      while (pakai.has(n.toLowerCase())) { const ek = ' (' + k++ + ')'; n = amanNama(l.nama).slice(0, 31 - ek.length) + ek; }
      pakai.add(n.toLowerCase()); return Object.assign({}, l, { nama: n });
    });
    const ns = 'http://schemas.openxmlformats.org/';
    const gaya = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="${ns}spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0F5132"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFBFBFBF"/></left><right style="thin"><color rgb="FFBFBFBF"/></right><top style="thin"><color rgb="FFBFBFBF"/></top><bottom style="thin"><color rgb="FFBFBFBF"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1"><alignment wrapText="1" vertical="center"/></xf><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment wrapText="1" vertical="center" horizontal="center"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
    const f = [
      ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="${ns}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${lembar.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
      ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${ns}package/2006/relationships"><Relationship Id="rId1" Type="${ns}officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="${ns}spreadsheetml/2006/main" xmlns:r="${ns}officeDocument/2006/relationships"><sheets>${lembar.map((l, i) => `<sheet name="${esc(amanNama(l.nama))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${ns}package/2006/relationships">${lembar.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${ns}officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${lembar.length + 1}" Type="${ns}officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', gaya],
      ...lembar.map((l, i) => [`xl/worksheets/sheet${i + 1}.xml`, xmlLembar(l)])
    ];
    return zip(f);
  }

  /* ---------- Baca .xlsx / CSV ---------- */
  const xml = (t) => new DOMParser().parseFromString(t, 'application/xml');
  const tag = (el, n) => Array.from(el.getElementsByTagNameNS('*', n));
  const indeksKol = (ref) => { const m = /^([A-Z]+)/.exec(ref || ''); if (!m) return -1; let n = 0; for (const ch of m[1]) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  async function bacaXlsx(buf) {
    const ambil = await bukaZip(buf);
    const wb = await ambil('xl/workbook.xml'); if (!wb) throw new Error('File bukan .xlsx yang sah.');
    const rels = xml(await ambil('xl/_rels/workbook.xml.rels') || '<r/>');
    const target = {}; tag(rels, 'Relationship').forEach((r) => { target[r.getAttribute('Id')] = r.getAttribute('Target'); });
    const ssTeks = await ambil('xl/sharedStrings.xml');
    const ss = ssTeks ? tag(xml(ssTeks), 'si').map((si) => tag(si, 't').filter((t) => !t.parentNode || t.parentNode.localName !== 'rPh').map((t) => t.textContent).join('')) : [];
    const hasil = [];
    for (const s of tag(xml(wb), 'sheet')) {
      const rid = s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') || s.getAttribute('r:id');
      let t = target[rid] || ''; t = t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '');
      const isi = await ambil(t); if (!isi) continue;
      const baris = [];
      tag(xml(isi), 'row').forEach((r) => {
        const b = []; let c = 0;
        tag(r, 'c').forEach((sel) => {
          const k = indeksKol(sel.getAttribute('r')); if (k >= 0) c = k;
          const jenis = sel.getAttribute('t'); const v = tag(sel, 'v')[0]; let x = '';
          if (jenis === 's') x = ss[+(v ? v.textContent : -1)] || '';
          else if (jenis === 'inlineStr') x = tag(sel, 't').map((y) => y.textContent).join('');
          else if (jenis === 'b') x = v && v.textContent === '1' ? 'TRUE' : 'FALSE';
          else if (v) { x = v.textContent; if (!jenis || jenis === 'n') { const n = Number(x); if (isFinite(n) && Number.isInteger(n) && Math.abs(n) < 1e15) x = String(n); } }
          b[c++] = String(x).trim();
        });
        const ri = +r.getAttribute('r'); baris[ri > 0 ? ri - 1 : baris.length] = Array.from(b, (x) => x || '');
      });
      hasil.push({ nama: s.getAttribute('name') || '', baris: Array.from(baris, (x) => x || []) });
    }
    return hasil;
  }
  function bacaCsv(teks) {
    teks = teks.replace(/^﻿/, '');
    const awal = teks.split(/\r?\n/, 1)[0] || '';
    const pem = ['\t', ';', ','].map((p) => [p, awal.split(p).length]).sort((a, b) => b[1] - a[1])[0][0];
    const baris = []; let b = [], sel = '', kutip = false;
    for (let i = 0; i < teks.length; i++) {
      const ch = teks[i];
      if (kutip) { if (ch === '"') { if (teks[i + 1] === '"') { sel += '"'; i++; } else kutip = false; } else sel += ch; continue; }
      if (ch === '"' && sel === '') kutip = true;
      else if (ch === pem) { b.push(sel.trim()); sel = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && teks[i + 1] === '\n') i++; b.push(sel.trim()); baris.push(b); b = []; sel = ''; }
      else sel += ch;
    }
    if (sel !== '' || b.length) { b.push(sel.trim()); baris.push(b); }
    return [{ nama: 'CSV', baris }];
  }
  async function baca(file) {
    const n = (file.name || '').toLowerCase();
    if (/\.(xls|ods|numbers)$/.test(n)) throw new Error('Format ' + n.split('.').pop().toUpperCase() + ' belum didukung. Di Excel pilih File → Save As → "Excel Workbook (.xlsx)" atau CSV, lalu unggah lagi.');
    const buf = await file.arrayBuffer();
    const u = new Uint8Array(buf);
    if (u[0] === 0x50 && u[1] === 0x4B) return bacaXlsx(buf);
    if (u[0] === 0xD0 && u[1] === 0xCF) throw new Error('Ini file Excel lama (.xls). Simpan ulang sebagai .xlsx atau CSV, lalu unggah lagi.');
    let teks = new TextDecoder('utf-8').decode(u);
    if (teks.includes('�')) teks = new TextDecoder('windows-1252').decode(u);
    return bacaCsv(teks);
  }
  function unduh(nama, blob) {
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = nama; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  /* ---------- Tabel umum: cari baris judul lalu ambil kolom ----------
     kolom: {kunci: RegExp untuk judul kolom}; wajib: kunci yang harus ada.
     Hasil: {baris:[{kunci: teks, _baris: nomor baris di file}], ada:{kunci: true}} atau null bila judul tidak ketemu. */
  function tabel(lembar, kolom, wajib, polaLembar) {
    const urutan = lembar.slice().sort((a, b) => (polaLembar && polaLembar.test(b.nama) ? 1 : 0) - (polaLembar && polaLembar.test(a.nama) ? 1 : 0));
    for (const l of urutan) {
      const rows = l.baris;
      for (let i = 0; i < Math.min(rows.length, 8); i++) {
        const peta = {};
        (rows[i] || []).forEach((x, c) => { const t = rapi(x).replace(/[*:]+$/, '').trim(); for (const k in kolom) if (peta[k] === undefined && kolom[k].test(t)) { peta[k] = c; break; } });
        if (peta[wajib] === undefined) continue;
        const baris = [];
        rows.slice(i + 1).forEach((b, j) => {
          if (!b || !b.some((x) => String(x || '').trim())) return;
          const o = { _baris: i + j + 2 };
          for (const k in peta) o[k] = String(b[peta[k]] == null ? '' : b[peta[k]]).replace(/\s+/g, ' ').trim();
          baris.push(o);
        });
        const ada = {}; for (const k in peta) ada[k] = true;
        return { baris, ada, lembar: l.nama };
      }
    }
    return null;
  }

  /* ---------- Khusus daftar santri ---------- */
  const rapi = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const jkDari = (x) => { const t = rapi(x); if (/^(l|lk|laki|laki-laki|laki laki|putra|ikhwan)$/.test(t)) return 'L'; if (/^(p|pr|perempuan|putri|akhwat|wanita)$/.test(t)) return 'P'; return ''; };
  const santri = {
    /* kelas: [] → templat satu kelas; ['VII A', ...] → templat banyak kelas (kolom Kelas berpilihan) */
    templat(opsi) {
      const banyak = !!(opsi.daftarKelas && opsi.daftarKelas.length);
      const kolom = [
        ...(banyak ? [{ judul: 'Kelas', lebar: 20, rujukan: "'Daftar Kelas'!$A$2:$A$" + (opsi.daftarKelas.length + 1) }] : []),
        { judul: 'NIS', lebar: 16, teks: true }, { judul: 'Nama Lengkap', lebar: 36 }, { judul: 'L/P', lebar: 7, pilihan: ['L', 'P'] }];
      const isi = (opsi.isi || []).map((s) => [...(banyak ? [s.kelas || ''] : []), s.nis || '', s.nama, s.jk || '']);
      const lembar = [{ nama: 'Santri', kolom, baris: isi, batasBaris: 2000 }];
      const petunjuk = [
        ['Petunjuk mengisi'],
        [banyak ? '1. Isi satu santri per baris di lembar "Santri". Pilih kelasnya dari daftar di kolom Kelas.' : '1. Isi satu santri per baris di lembar "Santri".'],
        ['2. Kolom Nama Lengkap wajib. NIS dan L/P boleh dikosongkan.'],
        ['3. L/P diisi L (laki-laki/putra) atau P (perempuan/putri).'],
        ['4. Simpan file (tetap .xlsx), lalu unggah lewat tombol "Unggah file".'],
        ['5. Nama yang sudah ada di kelas tidak akan digandakan.']];
      if (banyak) lembar.push({ nama: 'Daftar Kelas', kolom: [{ judul: 'Kelas', lebar: 24 }, { judul: '', lebar: 4 }, { judul: 'Petunjuk', lebar: 90 }], baris: opsi.daftarKelas.map((k, i) => [k, '', (petunjuk[i + 1] || [''])[0]]).concat(petunjuk.slice(opsi.daftarKelas.length + 1).map((p) => ['', '', p[0]])) });
      else lembar.push({ nama: 'Petunjuk', kolom: [{ judul: 'Petunjuk', lebar: 90 }], baris: petunjuk.slice(1) });
      return buatXlsx(lembar);
    },
    /* lembar: hasil baca(). Hasil: {baris:[{kelas,nis,nama,jk}], adaKolomKelas} */
    urai(lembar) {
      const l = lembar.find((x) => /santri|siswa|murid/i.test(x.nama) && x.baris.length) || lembar.find((x) => x.baris.some((b) => b.some(Boolean))) || { baris: [] };
      const rows = l.baris.filter((b) => b.some((x) => String(x || '').trim()));
      let hi = -1, peta = null;
      for (let i = 0; i < Math.min(rows.length, 6) && hi < 0; i++) {
        const p = { kelas: -1, nis: -1, nama: -1, jk: -1 };
        rows[i].forEach((x, c) => {
          const t = rapi(x);
          if (p.nama < 0 && /^nama( lengkap| santri| siswa| murid| peserta didik)?$/.test(t)) p.nama = c;
          else if (p.kelas < 0 && /^(kelas|rombel|rombongan belajar)$/.test(t)) p.kelas = c;
          else if (/^(nis|no\.? ?induk|nomor induk|nipd)$/.test(t)) p.nis = c;
          else if (p.nis < 0 && /^nisn$/.test(t)) p.nis = c;
          else if (p.jk < 0 && /^(l\/p|jk|jenis kelamin|gender|l \/ p|kelamin)$/.test(t)) p.jk = c;
        });
        if (p.nama >= 0) { hi = i; peta = p; }
      }
      const hasil = [];
      if (peta) {
        rows.slice(hi + 1).forEach((b) => {
          const nama = String(b[peta.nama] || '').replace(/\s+/g, ' ').trim(); if (!nama) return;
          hasil.push({ kelas: peta.kelas >= 0 ? String(b[peta.kelas] || '').trim() : '', nis: peta.nis >= 0 ? String(b[peta.nis] || '').trim() : '', nama, jk: peta.jk >= 0 ? jkDari(b[peta.jk]) : '' });
        });
      } else {
        rows.forEach((b) => {
          let nis = '', nama = '', jk = '';
          b.map((x) => String(x || '').trim()).filter(Boolean).forEach((x) => { if (/^\d[\d.\-/]*$/.test(x)) { if (!nis && x.length >= 3) nis = x; } else if (!jk && jkDari(x)) jk = jkDari(x); else if (!nama) nama = x.replace(/\s+/g, ' '); });
          if (nama) hasil.push({ kelas: '', nis, nama, jk });
        });
      }
      return { baris: hasil, adaKolomKelas: !!(peta && peta.kelas >= 0) };
    },
    samaKelas: (a, b) => rapi(a) === rapi(b)
  };

  akar.Lembar = { buatXlsx, baca, bacaCsv, unduh, santri, rapi, tabel };
})(typeof window !== 'undefined' ? window : globalThis);
