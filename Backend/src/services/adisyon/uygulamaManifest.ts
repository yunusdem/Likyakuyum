/**
 * Garson / mutfak uygulaması manifesti, açılış adresinde müşteri no ile (docs/TICARI_ADISYON_YOL_HARITASI.md §17 İ5 S9-c).
 * iPhone / iPad ana ekran simgesine ayrı bellek verir: simge `/garson`'u müşteri nosuz açınca müşteri no yeniden soruluyordu. Bu uç
 * `public/manifest-{garson,mutfak}.json` ile aynı manifesti, `start_url`'ü `/garson?m=<no>` olarak verir (`id` sabit: aynı uygulama).
 * Saf; tmp/restoran-0712/i5_saf.mts statik dosyalarla birebir karşılaştırır.
 */

export type UygulamaTuru = "garson" | "mutfak";

/**
 * Adresteki müşteri no kuralı (ön yüz `adrestekiMusteriNo` ile aynı): boşluk atılır; harf / rakam / _ . - ve en çok 64. Adreste birden
 * çok m varsa ilki (tarayıcının URLSearchParams.get'i gibi).
 */
export function manifestMusteriNo(deger: unknown): string | null {
  if (Array.isArray(deger)) deger = deger[0];
  if (typeof deger !== "string") return null;
  const t = deger.replace(/\s+/g, "");
  return /^[\p{L}\p{N}_.-]{1,64}$/u.test(t) ? t : null;
}

const simgeler = (tur: UygulamaTuru) => [
  { src: `/images/uygulama/${tur}-192.png`, sizes: "192x192", type: "image/png", purpose: "any" },
  { src: `/images/uygulama/${tur}-512.png`, sizes: "512x512", type: "image/png", purpose: "any" },
  { src: `/images/uygulama/${tur}-maskable-512.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
];

const TEMEL: Record<UygulamaTuru, Record<string, unknown>> = {
  garson: {
    id: "/garson", name: "Likya Garson", short_name: "Garson", description: "Likya Restorant garson ekranı: masalar ve sipariş",
    lang: "tr", dir: "ltr", start_url: "/garson", scope: "/garson", display: "standalone", orientation: "portrait",
    background_color: "#0f172a", theme_color: "#0f172a", categories: ["business", "food"], prefer_related_applications: false,
  },
  mutfak: {
    id: "/mutfak", name: "Likya Mutfak", short_name: "Mutfak", description: "Likya Restorant mutfak ekranı: gelen siparişler",
    lang: "tr", dir: "ltr", start_url: "/mutfak", scope: "/mutfak", display: "standalone", orientation: "any",
    background_color: "#0f172a", theme_color: "#7c2d12", categories: ["business", "food"], prefer_related_applications: false,
  },
};

/** Bu uygulamanın manifest adresi (ön yüz `manifestAdresi` ile aynı) */
export const manifestYolu = (tur: UygulamaTuru, musteriNo: string | null) =>
  musteriNo ? `/api/v1/${tur}/manifest?m=${encodeURIComponent(musteriNo)}` : `/manifest-${tur}.json`;

/**
 * Manifest. `related_applications` (webapp): Chrome'un `getInstalledRelatedApps` ile "Garson simgesi bu telefonda yüklü mü" sorusu için
 * (S9-d: garson sayfası eski Likya uygulamasının içinde açıldıysa uyarı). Adresler manifest adresine göre çözülür; simge statik ya da bu
 * uçtan yüklenmiş olabilir → ikisi de.
 */
export function uygulamaManifesti(tur: UygulamaTuru, musteriNo: string | null): Record<string, unknown> {
  const m = manifestMusteriNo(musteriNo);
  const ilgili = [...new Set([manifestYolu(tur, null), manifestYolu(tur, m)])].map((url) => ({ platform: "webapp", url }));
  return { ...TEMEL[tur], start_url: m ? `/${tur}?m=${encodeURIComponent(m)}` : `/${tur}`, icons: simgeler(tur), related_applications: ilgili };
}
