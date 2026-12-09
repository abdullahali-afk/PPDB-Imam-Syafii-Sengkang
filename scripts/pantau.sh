#!/usr/bin/env bash
# Memantau database panel admin dan menerbitkan perubahan ke website.
# Berjalan 24 jam: memeriksa tiap ±45 detik selama ±50 menit, lalu menyambung dirinya
# sendiri (jadwal per jam hanya cadangan). Repo publik, jadi menit GitHub Actions gratis.
# Sebelumnya hanya 05.00–23.00 WITA, sehingga simpanan larut malam baru tampil 1–2 jam kemudian.
set -u
AKTIF=${AKTIF:-1}
AKHIR=$(( $(date +%s) + ${DURASI:-3000} ))

git config user.name "Panel Admin"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"

terbitkan() {
  git add -A _data _posts _artikel
  git commit -q -m "Perbarui isi dari panel admin"
  for coba in 1 2 3; do
    if git pull -q --rebase && git push -q; then
      gh api -X POST "repos/$GITHUB_REPOSITORY/pages/builds" > /dev/null 2>&1 || true
      echo "$(date -u +%T) Diterbitkan."
      return 0
    fi
    git rebase --abort 2>/dev/null || true
    sleep 5
  done
  echo "$(date -u +%T) Gagal mengirim; diulang pada pemeriksaan berikutnya."
  git reset -q --hard origin/main
}

while :; do
  git pull -q --rebase 2>/dev/null || { git rebase --abort 2>/dev/null; git reset -q --hard origin/main; }
  node scripts/sinkron.mjs | grep -v '^Konten:\|^Berita:\|^Artikel:\|tidak ada perubahan' || true
  if [ -n "$(git status --porcelain -- _data _posts _artikel)" ]; then terbitkan; fi
  [ "$AKTIF" = 1 ] && [ "$(date +%s)" -lt "$AKHIR" ] || break
  sleep 45
done

# Sambung pemantauan berikutnya (GitHub mengizinkan workflow_dispatch dari token bawaan)
if [ "$AKTIF" = 1 ] && [ "${SAMBUNG:-1}" = 1 ]; then
  gh api -X POST "repos/$GITHUB_REPOSITORY/actions/workflows/sinkron.yml/dispatches" -f ref=main > /dev/null \
    && echo "Pemantauan berikutnya dijadwalkan." || echo "Gagal menyambung; jadwal per jam tetap berjalan."
fi
