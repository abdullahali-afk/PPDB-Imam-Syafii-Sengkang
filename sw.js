// Service worker aplikasi Imam As-Syafi’i Sengkang.
// - Portal Guru (/guru/): tampilan disimpan di perangkat agar tetap terbuka saat offline
//   (data guru disimpan sendiri oleh aplikasinya lalu disinkron ke Supabase saat online).
// - Halaman lain: selalu dari internet; jika tidak ada koneksi tampil halaman "Tidak ada koneksi".
// Data Supabase tidak pernah disimpan di cache.
const CACHE = 'dm-aplikasi-v7';
const DASAR = self.registration.scope;
const OFFLINE = new URL('aplikasi/offline.html', DASAR).href;
const GURU = new URL('guru/', DASAR).href;
const SUPABASE_JS = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0/dist/umd/supabase.js';
const KONFIG = new URL('admin/konfigurasi.json', DASAR).href;
const LEMBAR = new URL('assets/lembar.js', DASAR).href; // baca/buat Excel untuk daftar santri
const SIMPAN_GURU = [GURU, GURU + 'guru.css?v=2', GURU + 'app.js?v=4', LEMBAR + '?v=3', GURU + 'manifest.webmanifest', new URL('assets/logo.png', DASAR).href, KONFIG];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(async (c) => {
    await c.add(new Request(OFFLINE, { cache: 'reload' }));
    // Cadangan Portal Guru: gagal satu tidak menggagalkan pemasangan.
    await Promise.all(SIMPAN_GURU.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => {})));
    await c.add(new Request(SUPABASE_JS, { mode: 'cors' })).catch(() => {});
  }).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Coba internet dulu (maks. 4 detik), simpan salinannya; jika gagal pakai salinan.
async function internetDulu(req, kunci) {
  const c = await caches.open(CACHE);
  try {
    const res = await Promise.race([fetch(req), new Promise((_, tolak) => setTimeout(() => tolak(new Error('lambat')), 4000))]);
    if (res && res.ok) c.put(kunci || req, res.clone());
    return res;
  } catch (err) {
    const simpanan = await c.match(kunci || req, { ignoreSearch: !kunci });
    if (simpanan) return simpanan;
    throw err;
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = req.url;
  if (url.startsWith(GURU)) {
    // Halaman Portal Guru (termasuk ?coba) memakai satu salinan halaman utama.
    const kunci = req.mode === 'navigate' ? GURU : undefined;
    e.respondWith(internetDulu(req, kunci).catch(() => caches.match(OFFLINE)));
    return;
  }
  if (url.split('?')[0] === LEMBAR) { e.respondWith(internetDulu(req)); return; }
  if (url === SUPABASE_JS || url.split('?')[0] === KONFIG) {
    e.respondWith(internetDulu(req, url.split('?')[0] === KONFIG ? KONFIG : undefined));
    return;
  }
  if (req.mode !== 'navigate') return; // selain halaman: biarkan browser seperti biasa
  e.respondWith(fetch(req).catch(() => caches.match(OFFLINE)));
});
