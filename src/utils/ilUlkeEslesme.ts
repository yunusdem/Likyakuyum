import { normalizeTr as trKatla } from "../components/common/CountryStateCitySelect";
import { ilPlakaKodu } from "./ilPlaka";

type Satir = { id: number; ad: string; kod?: string | null };

/**
 * Karşılaştırma anahtarı: Türkçe harfler katlanır (İ/I/ı → i, ş → s, ğ → g, ü → u, ö → o, ç → c), boşluk / tire / alt çizgi atılır.
 * country-state-city "Istanbul" yazar, il listesi "İSTANBUL"; yalnız toLocaleLowerCase("tr-TR") ile ikisi eşleşmez ("ıstanbul").
 */
export const trAnahtar = (s?: string | null): string => trKatla(s).replace(/[\s\-_]/g, "");

/**
 * Seçilen ile (country-state-city adı + plaka) karşılık gelen il satırı (TODVZ_TABLO_MADDESI TUR=3): önce ad, sonra plaka
 * (KOD ya da il adından, ilPlaka.ts). Bulunamazsa undefined: plaka hiçbir zaman kayıt numarası (IL_ID) yerine kullanılmaz;
 * şablon veritabanlarında 34 numaralı satır TAVAS vergi dairesidir.
 */
export const ilKaydiBul = <T extends Satir>(ilList: T[], ad?: string | null, plaka?: string | null, ulkeIso?: string | null): T | undefined => {
  const a = trAnahtar(ad);
  if (a) {
    const m = ilList.find((il) => trAnahtar(il.ad) === a);
    if (m) return m;
  }
  const p = String(plaka ?? "").trim();
  if (String(ulkeIso ?? "TR").trim().toUpperCase() !== "TR" || !/^\d{1,2}$/.test(p)) return undefined;
  const pp = p.padStart(2, "0");
  return ilList.find((il) => ilPlakaKodu(il.ad, il.kod) === pp);
};

/**
 * Türkiye satırı (TODVZ_ULKE). Kodu "TR" olan tek satır o değil: serbest bölgeler de ("Ahl Serbest Bölge", "Ege Serbest Bölge" …)
 * TR kodludur ve ada göre sıralı listede Türkiye'den önce gelir. Bu yüzden ada bakılır; ad yoksa şablondaki 218.
 */
export const turkiyeKaydi = <T extends Satir>(ulkeList: T[]): T | undefined =>
  ulkeList.find((u) => ["turkiye", "turkey", "turkiyecumhuriyeti"].includes(trAnahtar(u.ad))) ||
  ulkeList.find((u) => trAnahtar(u.ad).startsWith("turkiye")) ||
  ulkeList.find((u) => Number(u.id) === 218 && String(u.kod ?? "").trim().toUpperCase() === "TR");

/** ISO koduna (country-state-city) karşılık ülke satırı; TR için Türkiye satırı, diğerlerinde önce kod sonra ad. */
export const ulkeKaydiBul = <T extends Satir>(ulkeList: T[], iso?: string | null, ad?: string | null): T | undefined => {
  const k = String(iso ?? "").trim().toUpperCase();
  if (k === "TR") return turkiyeKaydi(ulkeList);
  const kodla = k ? ulkeList.find((u) => String(u.kod ?? "").trim().toUpperCase() === k) : undefined;
  if (kodla) return kodla;
  const a = trAnahtar(ad);
  return a ? ulkeList.find((u) => trAnahtar(u.ad) === a) : undefined;
};
