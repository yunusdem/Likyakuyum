/*
 * Likya garson / mutfak uygulaması servis çalışanı (docs/TICARI_ADISYON_YOL_HARITASI.md §14, TY6).
 * Yalnız /garson ve /mutfak kapsamında kaydedilir (index.html baş betiği). Chrome'un "Yükle" penceresi fetch işleyicili bir servis
 * çalışanı ister. Önbellek TUTMAZ: yalnız sayfa açılışlarına (navigate) bakar; ağ varsa sayfa olduğu gibi gelir (her deploy hemen görünür),
 * yoksa "Bağlantı yok" sayfası. API, canlı olay (SSE), resim / betik isteklerine dokunmaz.
 */
const BAGLANTI_YOK = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Bağlantı yok</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0f172a;color:#fff;
font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;text-align:center;padding:20px;box-sizing:border-box}
h1{font-size:22px;margin:0 0 8px}p{opacity:.85;margin:0 0 20px;font-size:16px}button{font-size:18px;font-weight:700;padding:12px 28px;border:0;
border-radius:12px;background:#22c55e;color:#04210f}</style></head><body><div><h1>Bağlantı yok</h1><p>İnternet / Wi-Fi bağlantısını kontrol edin.</p>
<button onclick="location.reload()">Yeniden dene</button></div><script>addEventListener("online",function(){location.reload()})</script></body></html>`;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate") return;
  e.respondWith(
    fetch(e.request).catch(
      () => new Response(BAGLANTI_YOK, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } })
    )
  );
});
