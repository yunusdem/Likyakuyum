/**
 * Ürünün masa fiyatı ve porsiyon ölçüsü (docs/TICARI_ADISYON_YOL_HARITASI.md §15 RD20–RD23). Saf: sunucu (menü, sipariş, kart kaydı)
 * ve ön yüz (stok kartı penceresi) aynı hesabı kullanır.
 *
 *  - Masa fiyatı üç yolla: doğrudan fiyat (KDV dahil, porsiyon başına) / kasa (satış) fiyatı + % / kasa fiyatı + TL. % ve TL kasa fiyatına
 *    bağlıdır: kasa fiyatı değişince masa fiyatı da değişir (hesap her okumada yeniden yapılır).
 *  - Kasa fiyatı kartın satış fiyatıdır (KDV dahil; kartta KDV hariç yazılıysa kartın KDV'siyle dahil edilir).
 *  - Porsiyon ölçüsü kartın biriminden gelir: Kg / Gr kartında gramaj (kartın biriminde: Kg 0,25 / Gr 250), Adet kartında
 *    "1 porsiyon = N adet". % / TL hesabı porsiyonun kasa değeri üstünden: kg fiyatı × gramaj × (1 + %), adet fiyatı × N × (1 + %).
 */
export const MASA_FIYAT = { DOGRUDAN: 1, YUZDE: 2, TUTAR: 3 } as const;
export const PORSIYON_OLCU = { GRAM: 1, ADET: 2 } as const;
export const MASA_FIYAT_ADI: Record<number, string> = { 1: "Doğrudan fiyat", 2: "Satış fiyatı + %", 3: "Satış fiyatı + TL" };

const y2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const y4 = (n: number) => Math.round(n * 10000) / 10000;
const sayi = (v: unknown): number | null => {
  if (v === null || v === undefined || String(v).trim() === "") return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
};
const tartiliMi = (birim: unknown) => /^(kg|gr|g)$/i.test(String(birim ?? "").trim());

/** Kartın kasa (satış) fiyatı KDV dahil, kartın birimi başına; fiyat yoksa null */
export function kasaFiyatiKdvDahil(satisFiyati: unknown, fiyatKdvDahil: boolean, kdvOrani: unknown): number | null {
  const f = sayi(satisFiyati);
  if (f === null || !(f > 0)) return null;
  return fiyatKdvDahil ? y4(f) : y4(f * (1 + (Number(kdvOrani) || 0) / 100));
}

export interface KartMasaAlanlari { fiyatTuru: number | null; fiyatDegeri: number | null; porsiyonMiktari: number | null }

/** Porsiyonun kasa değeri: kasa fiyatı × porsiyon miktarı (miktar yoksa 1) */
export const porsiyonKasaDegeri = (kasaFiyati: number | null, porsiyonMiktari: number | null): number | null =>
  kasaFiyati === null ? null : y4(kasaFiyati * (porsiyonMiktari && porsiyonMiktari > 0 ? porsiyonMiktari : 1));

/** Masa porsiyon fiyatı (KDV dahil, 2 hane); hesaplanamıyorsa (tür yok, % / TL'de kasa fiyatı yok, sonuç ≤ 0) null */
export function masaPorsiyonFiyati(kasaFiyati: number | null, m: KartMasaAlanlari): number | null {
  const d = m.fiyatDegeri;
  if (!m.fiyatTuru || d === null || d === undefined || !Number.isFinite(Number(d))) return null;
  let f: number | null = null;
  if (m.fiyatTuru === MASA_FIYAT.DOGRUDAN) f = y2(Number(d));
  else {
    const taban = porsiyonKasaDegeri(kasaFiyati, m.porsiyonMiktari);
    if (taban === null) return null;
    f = m.fiyatTuru === MASA_FIYAT.YUZDE ? y2(taban * (1 + Number(d) / 100)) : m.fiyatTuru === MASA_FIYAT.TUTAR ? y2(taban + Number(d)) : null;
  }
  return f !== null && f > 0 ? f : null;
}

/** Porsiyon ölçüsü kartın biriminden: Kg / Gr → gram, öbürleri adet */
export const porsiyonOlcusu = (birim: unknown): number => (tartiliMi(birim) ? PORSIYON_OLCU.GRAM : PORSIYON_OLCU.ADET);

export interface MasaGirdisi { satilir?: unknown; fiyatTuru?: unknown; fiyatDegeri?: unknown; porsiyonMiktari?: unknown }
export interface MasaKaydi { satilir: boolean; fiyatTuru: number | null; fiyatDegeri: number | null; porsiyonOlcu: number | null; porsiyonMiktari: number | null }

/**
 * Kart kaydındaki masa alanlarının denetimi. "Masada satılır" işaretliyse fiyat türü + değer + porsiyon ölçüsü zorunlu ve masa fiyatı
 * hesaplanabilmeli (> 0). İşaretsizse girilen değerler (geçerliyse) saklanır, zorunluluk yok. Porsiyon miktarı: Kg kartında 0 < m ≤ 50,
 * Gr kartında 0 < m ≤ 50.000 (en çok 4 ondalık); Adet kartında 1–100 tam sayı. Yüzde −90 ile 1000 arası.
 * cokPorsiyon: ürünün Tanımlar'da birden çok porsiyonu var (fiyatlar oradan; kart alanları zorunlu değil).
 */
export function masaAlanlariDenetle(g: MasaGirdisi, k: { birim: unknown; satisFiyati: unknown; fiyatKdvDahil: boolean; kdvOrani: unknown }, cokPorsiyon = false): { hata: string } | MasaKaydi {
  const satilir = g.satilir === true || g.satilir === 1 || g.satilir === "1" || g.satilir === "true";
  const tur = sayi(g.fiyatTuru);
  const deger = sayi(g.fiyatDegeri);
  const pm = sayi(g.porsiyonMiktari);
  const tartili = tartiliMi(k.birim);
  const kg = /^kg$/i.test(String(k.birim ?? "").trim());
  if (tur !== null && ![1, 2, 3].includes(tur)) return { hata: "Masa fiyatı türü geçersiz." };
  if (deger !== null) {
    if (Math.abs(y4(deger) - deger) > 1e-9) return { hata: "Masa fiyatı değeri en çok 4 ondalık olmalı." };
    if (tur === MASA_FIYAT.DOGRUDAN && !(deger > 0 && deger <= 9_999_999)) return { hata: "Masa fiyatı 0'dan büyük olmalı." };
    if (tur === MASA_FIYAT.YUZDE && !(deger >= -90 && deger <= 1000)) return { hata: "Masa fiyatı yüzdesi −90 ile 1000 arasında olmalı." };
    if (tur === MASA_FIYAT.TUTAR && !(Math.abs(deger) <= 9_999_999)) return { hata: "Masa fiyatı farkı çok büyük." };
  }
  if (pm !== null) {
    if (tartili) {
      if (!(pm > 0) || pm > (kg ? 50 : 50000) || Math.abs(y4(pm) - pm) > 1e-9) return { hata: kg ? "Porsiyon gramajı 1 gr ile 50 kg arasında olmalı." : "Porsiyon gramajı 0 ile 50.000 gr arasında olmalı." };
    } else if (!Number.isInteger(pm) || pm < 1 || pm > 100) return { hata: "1 porsiyondaki adet 1 ile 100 arasında tam sayı olmalı." };
  }
  const kayit: MasaKaydi = { satilir, fiyatTuru: tur, fiyatDegeri: deger === null ? null : y4(deger), porsiyonOlcu: pm === null ? null : porsiyonOlcusu(k.birim), porsiyonMiktari: pm === null ? null : y4(pm) };
  if (!satilir || cokPorsiyon) return kayit;
  if (!tur || deger === null) return { hata: "Masada satılan üründe masa fiyatı girilmeli." };
  if (pm === null) return { hata: tartili ? "Masada satılan tartılı üründe porsiyon gramajı girilmeli." : "Masada satılan üründe 1 porsiyondaki adet girilmeli." };
  const f = masaPorsiyonFiyati(kasaFiyatiKdvDahil(k.satisFiyati, k.fiyatKdvDahil, k.kdvOrani), { fiyatTuru: tur, fiyatDegeri: deger, porsiyonMiktari: pm });
  if (f === null) return { hata: tur === MASA_FIYAT.DOGRUDAN ? "Masa fiyatı 0'dan büyük olmalı." : "Masa fiyatı hesaplanamadı: kartın satış fiyatı yok ya da sonuç 0'dan küçük." };
  return kayit;
}

/** Kart okumasından masa alanları (kolonlar boşsa null) */
export const kartMasaAlanlari = (r: { MASADA_SATILIR?: unknown; MASA_FIYAT_TURU?: unknown; MASA_FIYAT_DEGERI?: unknown; PORSIYON_OLCU?: unknown; PORSIYON_MIKTARI?: unknown }): MasaKaydi => ({
  satilir: r.MASADA_SATILIR === true || Number(r.MASADA_SATILIR) === 1,
  fiyatTuru: sayi(r.MASA_FIYAT_TURU), fiyatDegeri: sayi(r.MASA_FIYAT_DEGERI), porsiyonOlcu: sayi(r.PORSIYON_OLCU), porsiyonMiktari: sayi(r.PORSIYON_MIKTARI),
});
