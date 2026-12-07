import { telefonNormal } from "../adisyon/adisyonHesap.js";

/**
 * Ödemede kısa yoldan cari (docs/TICARI_ADISYON_YOL_HARITASI.md §17 İ2, S15–S18) — saf kurallar.
 * Yalnız ad + telefon girilir, kod kayıt yordamının numaratöründen gelir; ayrıntılar sonra Cari Kart ekranından tamamlanır.
 * Aynı telefonla ikinci cari açılmaz (S16): kartlardaki TELEFON serbest biçimli ("0258-242 10 04", "0258_251 33 63",
 * "0532 123 45 67 / 0258 …"), eşleşme her parçanın 10 haneli hâliyle yapılır.
 */

export const AD_EN_AZ = 2;
/** TODVZ_CARI_KART.AD (TANIM_ADI) 200 karakter */
export const AD_EN_COK = 200;

export type Denetim = { deger: string; hata?: undefined } | { deger?: undefined; hata: string };

/** Telefon kutusu: boş ya da 10 haneye inmeyen numara hata; "0532 123 45 67", "+90 532…", "5321234567" → "5321234567" */
export function telefonDenetle(v: unknown): Denetim {
  const ham = String(v ?? "").trim();
  if (!ham) return { hata: "Telefon yazın." };
  const t = telefonNormal(ham);
  if (!t) return { hata: "Telefon 10 haneli olmalı (ör. 0532 123 45 67)." };
  return { deger: t };
}

/** Ad Soyad kutusu: boşluklar sadeleşir; en az 2, en çok 200 karakter */
export function adDenetle(v: unknown): Denetim {
  const ad = String(v ?? "").replace(/\s+/g, " ").trim();
  if (!ad) return { hata: "Ad soyad yazın." };
  if (ad.length < AD_EN_AZ) return { hata: `Ad soyad en az ${AD_EN_AZ} karakter olmalı.` };
  if (ad.length > AD_EN_COK) return { hata: `Ad soyad en çok ${AD_EN_COK} karakter olabilir.` };
  return { deger: ad };
}

/** Kartın TELEFON alanındaki 10 haneli numaralar ("/", ",", ";", "|" ile ayrılmış birden çok numara olabilir) */
export function kartTelefonlari(alan: unknown): string[] {
  const s = String(alan ?? "");
  if (!s.trim()) return [];
  const out = new Set<string>();
  for (const p of [s, ...s.split(/[\/,;|]+/)]) {
    const t = telefonNormal(p);
    if (t) out.add(t);
  }
  return [...out];
}

export const telefonEslesir = (alan: unknown, tel10: string): boolean => kartTelefonlari(alan).includes(tel10);

/**
 * SQL ön süzgeci: 10 hanenin arasına % konur ("%5%3%2…%"); ayraç ne olursa olsun numarayı taşıyan her kart gelir,
 * kesin eşleşmeye telefonEslesir karar verir. Yalnız rakam taşır (LIKE özel karakteri yok).
 */
export function telefonLikeDeseni(tel10: string): string {
  if (!/^\d{10}$/.test(tel10)) throw new Error("telefonLikeDeseni: 10 hane bekleniyor");
  return `%${tel10.split("").join("%")}%`;
}

/** Cari sınırlaması (göç 031; cari.controller ile aynı kural): 1 = yalnız atanmış cariler, 2 = atanmış cariler hariç; yönetici muaf */
export function cariErisilir(
  yetki: { yonetici?: boolean; cariSinirlamaTipi?: number | null; atananCariIdler?: number[] | null },
  cariId: number
): boolean {
  if (yetki.yonetici || !yetki.cariSinirlamaTipi || yetki.cariSinirlamaTipi <= 0) return true;
  const iceriyor = (yetki.atananCariIdler || []).includes(cariId);
  if (yetki.cariSinirlamaTipi === 1) return iceriyor;
  if (yetki.cariSinirlamaTipi === 2) return !iceriyor;
  return true;
}

export interface TelefonAdayi { id: number; kod: string; ad: string; telefon: string | null }

/** Telefonla bul / aç uçlarının cevabı */
export interface HizliCariSonuc {
  cari: TelefonAdayi | null;
  /** Telefon zaten bir kartta kayıtlı, yeni cari açılmadı (S16) */
  varolan: boolean;
  mesaj: string;
}

/**
 * Telefonla bulunan kartlardan seçilecek olan: kesin eşleşenler arasında kullanıcının erişebildiği en eski kart.
 * Eşleşen var ama hepsi kullanıcıya kapalıysa "kapali" (ad gösterilmez, ikinci kart da açılmaz).
 */
export function telefonSecimi(
  adaylar: TelefonAdayi[],
  tel10: string,
  erisir: (id: number) => boolean
): { cari: TelefonAdayi | null; kapali: boolean } {
  const eslesen = adaylar.filter((a) => telefonEslesir(a.telefon, tel10)).sort((a, b) => a.id - b.id);
  const acik = eslesen.find((a) => erisir(a.id)) ?? null;
  return { cari: acik, kapali: !acik && eslesen.length > 0 };
}

export const KAPALI_MESAJI = "Bu telefon size kapalı bir cari kartta kayıtlı; aynı telefonla yeni cari açılamaz.";
export const varolanMesaji = (ad: string) => `Bu telefon ${ad} adına kayıtlı; o cari seçildi.`;

const kucuk = (s: unknown) => String(s ?? "").toLocaleLowerCase("tr-TR");
const rakam = (s: unknown) => String(s ?? "").replace(/\D/g, "");

/**
 * Cari seç listesinde arama (S15 "listede telefonla da arama"): kod / ad / VKN içerir; yazılanın rakamları (baştaki 0 / 90
 * atılmış, en az 3 hane) kartın telefon rakamları içinde geçiyorsa da eşleşir ("0532 123" → "532-123-45-67" bulunur).
 */
export function cariListeEslesir(
  item: { kod?: string | null; ad?: string | null; telefon?: string | null; vergiKimlikNo?: string | null },
  terim: string
): boolean {
  const t = kucuk(terim).trim();
  if (!t) return true;
  if (kucuk(item.kod).includes(t) || kucuk(item.ad).includes(t)) return true;
  const r = rakam(t);
  if (r.length >= 3 && rakam(item.vergiKimlikNo).includes(r)) return true;
  const tr = r.replace(/^(90|0)/, "");
  return tr.length >= 3 && rakam(item.telefon).includes(tr);
}
