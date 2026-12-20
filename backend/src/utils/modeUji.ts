// MODE_UJI=true (.env): log backend memuat waktu komputasi inferensi dan event pewaktu dari
// firmware ber-MODE_UJI (sinila/test/<node>/uji dan /log), supaya uji meja dan demo cukup
// dibaca dari `docker compose logs -f backend`. Bawaan mati: perilaku produksi tidak berubah.
export const MODE_UJI = process.env.MODE_UJI === 'true';
