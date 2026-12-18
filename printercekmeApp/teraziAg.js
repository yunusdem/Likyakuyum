/**
 * Ağdaki terazi (docs/TERAZI_ENTEGRASYON_YOL_HARITASI.md K8): bağlantı denemesi. Ürün gönderimi markanın protokolü / SDK'sı gelince
 * buraya marka marka eklenecek; şimdilik yalnız terazinin IP:kapısına TCP bağlantısı açılıp kapatılır.
 * Yalnız yerel ağ adresleri (10.x, 172.16–31.x, 192.168.x) kabul edilir: ajan bir web sayfasının ağ taraması için kullanılamasın.
 */
const net = require("net");

const yerelAgMi = (ip) => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(ip || "").trim());
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if ([a, b, c, d].some((x) => x > 255)) return false;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
};

/** Ağ hatası kodunun kullanıcıya söylenişi */
const HATA = {
  ECONNREFUSED: "terazi bağlantıyı reddetti (kapı yanlış ya da terazinin ağ servisi kapalı)",
  EHOSTUNREACH: "bu IP ağda bulunamadı (terazi kapalı ya da başka ağda)",
  ENETUNREACH: "bu ağa ulaşılamıyor (bilgisayar terazinin ağında değil)",
  ETIMEDOUT: "yanıt gelmedi (terazi kapalı, IP ya da kapı yanlış)",
  ECONNRESET: "terazi bağlantıyı kapattı",
  EADDRNOTAVAIL: "bu adrese bağlanılamıyor",
};
const hataMetni = (e) => (e && e.code && HATA[e.code] ? HATA[e.code] : e && e.code ? `ağ hatası (${e.code})` : e && e.message ? e.message : "bilinmeyen hata");

/**
 * Denemeyi isteyen sayfanın adresi: yalnız programın kendi adresleri (likyaerp / likyakuyum alan adları, bu bilgisayar, dükkânın yerel ağı)
 * ya da TERAZI_AG_KAYNAKLAR ortam değişkenindeki adresler. Başka bir web sitesi ajan üzerinden dükkânın ağını yoklayamasın.
 * Origin başlığı yoksa (tarayıcı dışı çağrı) izin verilir: tarayıcı başka sitenin isteğinde Origin'i her zaman gönderir.
 */
function kaynakIzinli(origin) {
  if (!origin) return true;
  let u;
  try { u = new URL(String(origin)); } catch { return false; }
  const h = u.hostname.toLowerCase();
  const ek = String(process.env.TERAZI_AG_KAYNAKLAR || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (ek.includes(h) || ek.includes(String(origin).toLowerCase())) return true;
  if (h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h.endsWith(".localhost")) return true;
  if (yerelAgMi(h)) return true;
  return ["likyaerp.com", "likyakuyum.com"].some((d) => h === d || h.endsWith(`.${d}`));
}

function baglantiDene(sorgu) {
  const ip = String((sorgu && sorgu.ip) || "").trim();
  const kapi = Number(sorgu && sorgu.kapi);
  if (!yerelAgMi(ip)) return Promise.resolve({ success: false, message: "IP adresi yerel ağda olmalı (192.168.x.x, 10.x.x.x ya da 172.16–31.x.x)." });
  if (!Number.isInteger(kapi) || kapi < 1 || kapi > 65535) return Promise.resolve({ success: false, message: "Kapı 1 ile 65535 arasında olmalı." });
  return new Promise((resolve) => {
    const bas = Date.now();
    const s = net.createConnection({ host: ip, port: kapi });
    let bitti = false;
    const son = (r) => { if (bitti) return; bitti = true; s.destroy(); resolve(r); };
    s.setTimeout(3000);
    s.on("connect", () => son({ success: true, message: `${ip}:${kapi} bağlantısı açıldı (${Date.now() - bas} ms).` }));
    s.on("timeout", () => son({ success: false, message: `${ip}:${kapi} 3 saniyede yanıt vermedi (terazi kapalı, IP ya da kapı yanlış).` }));
    s.on("error", (e) => son({ success: false, message: `${ip}:${kapi} bağlanılamadı: ${hataMetni(e)}.` }));
  });
}

module.exports = { baglantiDene, yerelAgMi, kaynakIzinli, hataMetni };
