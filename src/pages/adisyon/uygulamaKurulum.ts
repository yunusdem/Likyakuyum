/**
 * Garson / mutfak ekranını telefona-tablete simge olarak yükleme (docs/TICARI_ADISYON_YOL_HARITASI.md §14, TY1–TY7).
 * Saf yardımcılar (test edilir: tmp/telefon-yukle/ty_saf.mts) + tarayıcı köprüsü. index.html baş betiği manifesti, iPhone simgesini seçer,
 * servis çalışanını kaydeder ve Chrome'un yükleme olayını `window.__likyaYukleme` olarak saklar; bu dosya onu okur.
 */

export type UygulamaTuru = "garson" | "mutfak";
export type Platform = "ios" | "android" | "masaustu";
/** yuklu: uygulama penceresinde açık; hazir: Chrome yükleme penceresi açılabilir; android / ios: tarif; uygulamaIci: WhatsApp vb. içinde */
export type YuklemeDurumu = "yuklu" | "masaustu" | "hazir" | "android" | "ios" | "uygulamaIci";

export const UYGULAMA: Record<UygulamaTuru, { ad: string; uzunAd: string; dugme: string; cihaz: string; tema: string }> = {
  garson: { ad: "Garson", uzunAd: "Likya Garson", dugme: "Telefona yükle", cihaz: "telefon", tema: "#0f172a" },
  mutfak: { ad: "Mutfak", uzunAd: "Likya Mutfak", dugme: "Tablete yükle", cihaz: "tablet", tema: "#7c2d12" },
};

/** Adresin hangi uygulamaya ait olduğu (index.html baş betiğiyle aynı kural) */
export function uygulamaTuru(yol: string): UygulamaTuru | null {
  if (/^\/garson(\/|$)/i.test(yol)) return "garson";
  if (/^\/mutfak(\/|$)/i.test(yol)) return "mutfak";
  return null;
}

/** iPad masaüstü kipinde "Macintosh" der ama dokunmatiktir */
export function platformBul(ua: string, dokunmaNoktasi = 0): Platform {
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && dokunmaNoktasi > 1)) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "masaustu";
}

/**
 * Uygulama içi tarayıcı (buradan ana ekrana yüklenemez): adı ya da null. Android'de "; wv)" genel WebView işaretidir; iPhone'da Safari
 * kimliği ("Safari/") olmayan ve Chrome / Firefox / Edge olmayan görünüm uygulama içidir.
 */
export function uygulamaIciTarayici(ua: string, dokunmaNoktasi = 0): string | null {
  const adlar: [RegExp, string][] = [
    [/WhatsApp/i, "WhatsApp"], [/Instagram/i, "Instagram"], [/FBAN|FBAV|FB_IAB|FBIOS|Messenger/i, "Facebook"],
    [/LinkedInApp/i, "LinkedIn"], [/\bLine\//i, "LINE"], [/musical_ly|BytedanceWebview|TikTok/i, "TikTok"],
    [/Snapchat/i, "Snapchat"], [/Telegram/i, "Telegram"], [/GSA\//i, "Google uygulaması"],
  ];
  for (const [d, ad] of adlar) if (d.test(ua)) return ad;
  const p = platformBul(ua, dokunmaNoktasi);
  if (p === "android" && /;\s*wv\)/i.test(ua)) return "uygulama içi tarayıcı";
  if (p === "ios" && !/Safari\//i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua)) return "uygulama içi tarayıcı";
  return null;
}

/** Ekranda ne gösterileceği (saf) */
export function yuklemeDurumu(g: { ua: string; dokunmaNoktasi?: number; yuklu: boolean; olayVar: boolean }): YuklemeDurumu {
  if (g.yuklu) return "yuklu";
  const p = platformBul(g.ua, g.dokunmaNoktasi || 0);
  if (p === "masaustu") return "masaustu";
  if (uygulamaIciTarayici(g.ua, g.dokunmaNoktasi || 0)) return "uygulamaIci";
  if (g.olayVar) return "hazir";
  return p;
}

/** Android'de sayfayı Chrome'da açan intent adresi (uygulama içi tarayıcıdan çıkış). Adresin # kısmı taşınmaz. */
export function chromeIntentAdresi(adres: string): string | null {
  try {
    const u = new URL(adres);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=${u.protocol.replace(":", "")};package=com.android.chrome;end`;
  } catch { return null; }
}

/** Garson uygulaması adresi (QR'ın içindeki; TY4) */
export function garsonAdresi(koken: string, musteriNo: string): string {
  const no = String(musteriNo || "").trim();
  return `${koken.replace(/\/+$/, "")}/garson${no ? `?m=${encodeURIComponent(no)}` : ""}`;
}

/**
 * Adresteki ?m= müşteri no'su (boşluk atılır; harf büyüklüğüne dokunulmaz, sunucu `bilgi` ucu asıl yazımı döndürür; geçersiz karakterli /
 * çok uzunsa yok sayılır)
 */
export function adrestekiMusteriNo(arama: string): string | null {
  const m = new URLSearchParams(arama).get("m");
  if (!m) return null;
  const t = m.replace(/\s+/g, "");
  return /^[\p{L}\p{N}_.-]{1,64}$/u.test(t) ? t : null;
}

/** Müşteri no biçimi (adres / bellek; sunucudaki `manifestMusteriNo` ile aynı) */
export const musteriNoGecerli = (t: string) => /^[\p{L}\p{N}_.-]{1,64}$/u.test(t);

/**
 * Sabit canlı adres (§17 İ5 S9-b): likyaerp.com, likyakuyum.com ve www adresleri aynı canlı sistemi verir ama telefonda her biri ayrı
 * uygulama + ayrı bellek demek (simge bazen öbür adreste açılıp müşteri no / oturum soruyordu). QR ve bağlantılar canlıda hep buradan.
 * Test (developer.likyakuyum.com), kurulum ve yerel adresler kendi adresini kullanır.
 */
export const KANONIK_KOKEN = "https://likyaerp.com";
export const CANLI_DIGER_ALANLAR = ["likyakuyum.com", "www.likyakuyum.com", "www.likyaerp.com"];
/** Bellekteki müşteri no / jeton anahtarları (GarsonPage, mutfakService ile aynı) */
export const BELLEK = { garsonNo: "likya_garson_musteri_no", mutfakNo: "likya_mutfak_musteri", mutfakJeton: "likya_mutfak_jeton" } as const;

export function kanonikKoken(koken: string): string {
  try {
    const h = new URL(koken).hostname.toLowerCase();
    if (h === "likyaerp.com" || CANLI_DIGER_ALANLAR.includes(h)) return KANONIK_KOKEN;
  } catch { /* geçersiz */ }
  return String(koken || "").replace(/\/+$/, "");
}

/**
 * Öbür canlı adreslerden açılan garson / mutfak sayfası likyaerp.com'a geçer (index.html baş betiğiyle aynı kural): yalnız tarayıcı
 * sekmesinde (yüklü simge penceresi kendi adresinde kalır, yoksa uygulamanın dışına çıkardı); bağlı mutfak tableti (bu adreste jetonu var)
 * geçmez (yeniden bağlamak gerekirdi). Adreste müşteri no yoksa bu adreste saklı olan taşınır (öbür adreste yeniden sorulmasın).
 */
export function kanonikYonlendirme(g: { host: string; yol: string; arama: string; karma: string; pencere: boolean; mutfakJetonu: boolean; kayitliNo: string | null }): string | null {
  const tur = uygulamaTuru(g.yol);
  if (!tur || g.pencere || !CANLI_DIGER_ALANLAR.includes(String(g.host || "").toLowerCase())) return null;
  if (tur === "mutfak" && g.mutfakJetonu) return null;
  let arama = g.arama || "";
  const no = String(g.kayitliNo || "").replace(/\s+/g, "");
  if (!adrestekiMusteriNo(arama) && no && musteriNoGecerli(no)) {
    const p = new URLSearchParams(arama);
    p.set("m", no);
    arama = `?${p.toString()}`;
  }
  return `${KANONIK_KOKEN}${g.yol}${arama}${g.karma || ""}`;
}

/**
 * Manifest adresi (§17 İ5 S9-c): müşteri no biliniyorsa sunucu manifesti açılış adresini `/garson?m=<no>` yapar (iPhone simgesi ayrı
 * bellekle açılınca müşteri no sorulmasın); bilinmiyorsa statik dosya. Sunucudaki `manifestYolu` ile aynı.
 */
export function manifestAdresi(tur: UygulamaTuru, musteriNo: string | null | undefined): string {
  const no = String(musteriNo || "").replace(/\s+/g, "");
  return no && musteriNoGecerli(no) ? `/api/v1/${tur}/manifest?m=${encodeURIComponent(no)}` : `/manifest-${tur}.json`;
}

/** 10 dk kuralı (TY3, G4): son hareketten bu yana süre doldu mu (kayıt yoksa dolmamış sayılır) */
export function kilitDoldu(sonHareket: number | null, simdi: number, dakika: number): boolean {
  if (sonHareket == null || !Number.isFinite(sonHareket)) return false;
  return simdi - sonHareket >= dakika * 60_000;
}

// ───────────── Tarayıcı köprüsü ─────────────

type YuklemeOlayi = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
type Pencere = Window & { __likyaYukleme?: YuklemeOlayi | null; __likyaYuklendi?: boolean };

export function yukluAcik(): boolean {
  try {
    return ["standalone", "fullscreen", "minimal-ui", "window-controls-overlay"].some((m) => window.matchMedia?.(`(display-mode: ${m})`).matches)
      || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  } catch { return false; }
}

export function tarayiciDurumu(): { durum: YuklemeDurumu; uygulamaIci: string | null; platform: Platform; yuklendi: boolean } {
  const ua = navigator.userAgent || "";
  const dn = navigator.maxTouchPoints || 0;
  const w = window as Pencere;
  return {
    durum: yuklemeDurumu({ ua, dokunmaNoktasi: dn, yuklu: yukluAcik(), olayVar: !!w.__likyaYukleme }),
    uygulamaIci: uygulamaIciTarayici(ua, dn),
    platform: platformBul(ua, dn),
    yuklendi: !!w.__likyaYuklendi,
  };
}

/** Bu cihazda saklı müşteri no (garson girişi / mutfak bağlama formu) */
export function kayitliMusteriNo(tur: UygulamaTuru): string | null {
  try {
    const t = String(localStorage.getItem(tur === "garson" ? BELLEK.garsonNo : BELLEK.mutfakNo) || "").replace(/\s+/g, "");
    return t && musteriNoGecerli(t) ? t : null;
  } catch { return null; }
}

/**
 * Simge bu cihazda yüklü mü (Chrome Android `getInstalledRelatedApps`, manifestteki `related_applications` webapp kayıtlarıyla):
 * true / false; tarayıcı sormayı desteklemiyorsa (iPhone, Samsung İnternet, masaüstü) null.
 */
export async function simgeYukluMu(): Promise<boolean | null> {
  const n = navigator as Navigator & { getInstalledRelatedApps?: () => Promise<{ platform: string }[]> };
  if (typeof n.getInstalledRelatedApps !== "function") return null;
  try { return (await n.getInstalledRelatedApps()).some((a) => a.platform === "webapp"); } catch { return null; }
}

/**
 * Eski Likya uygulamasının içinde açılma uyarısı (§17 İ5 S9-d): uygulama penceresindeyiz ama Chrome garson simgesinin bu telefonda
 * yüklü olmadığını söylüyor → sayfa başka bir uygulamanın (ana Likya simgesi, kapsamı "/") içinde açılmış. Bilinmiyorsa uyarı yok.
 */
export const eskiUygulamaIcinde = (g: { pencere: boolean; platform: Platform; simgeYuklu: boolean | null }) =>
  g.pencere && g.platform === "android" && g.simgeYuklu === false;

/** Chrome yükleme penceresini açar: "kabul" / "ret" / "yok" (olay yok ya da kullanıldı) */
export async function yuklemePenceresi(): Promise<"kabul" | "ret" | "yok"> {
  const w = window as Pencere;
  const e = w.__likyaYukleme;
  if (!e) return "yok";
  w.__likyaYukleme = null; // olay bir kez kullanılır
  try {
    await e.prompt();
    const c = await e.userChoice;
    window.dispatchEvent(new Event("likya-yukleme"));
    return c.outcome === "accepted" ? "kabul" : "ret";
  } catch { return "yok"; }
}

/**
 * Sayfa içinden (SPA geçişi) açılınca da manifest / iPhone simgesi / ad doğru olsun ve servis çalışanı kayıtlı olsun; geri dönerken
 * eski değerler konur. Doğrudan açılışta baş betiği zaten yapmıştır (aynı değerleri yeniden yazmak zararsız).
 * musteriNo: verilmezse baş betiğindeki gibi adresteki (?m=) ya da bu cihazda saklı müşteri no; null ise müşteri nosuz (statik) manifest
 * (§17 İ5 S9-c).
 */
export function uygulamaKimligiKur(tur: UygulamaTuru, musteriNo?: string | null): () => void {
  const u = UYGULAMA[tur];
  const eski: (() => void)[] = [];
  const link = (rel: string, href: string) => {
    let l = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
    const yeni = !l;
    if (!l) { l = document.createElement("link"); l.rel = rel; document.head.appendChild(l); }
    const once = l.getAttribute("href");
    l.setAttribute("href", href);
    eski.push(() => { if (yeni) l!.remove(); else if (once) l!.setAttribute("href", once); });
  };
  const meta = (ad: string, deger: string) => {
    let m = document.head.querySelector<HTMLMetaElement>(`meta[name="${ad}"]`);
    const yeni = !m;
    if (!m) { m = document.createElement("meta"); m.name = ad; document.head.appendChild(m); }
    const once = m.getAttribute("content");
    m.setAttribute("content", deger);
    eski.push(() => { if (yeni) m!.remove(); else if (once != null) m!.setAttribute("content", once); });
  };
  link("manifest", manifestAdresi(tur, musteriNo === undefined ? (adrestekiMusteriNo(window.location.search) ?? kayitliMusteriNo(tur)) : musteriNo));
  link("apple-touch-icon", `/images/uygulama/${tur}-apple-180.png`);
  meta("apple-mobile-web-app-title", u.ad);
  meta("application-name", u.ad);
  meta("theme-color", u.tema);
  const baslik = document.title;
  document.title = u.uzunAd;
  try { navigator.serviceWorker?.register("/uygulama-sw.js", { scope: `/${tur}` }).catch(() => undefined); } catch { /* yok */ }
  return () => { document.title = baslik; eski.reverse().forEach((f) => f()); };
}
