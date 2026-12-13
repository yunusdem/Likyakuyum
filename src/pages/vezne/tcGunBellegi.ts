import { trGunu } from "../../../Backend/src/services/yetki/kullaniciYetkiKural";

/**
 * Sarraf fişi TC / VKN günlük belleği (docs/SARRAF_GERI_BILDIRIM_1312.md K1): aynı numara gün içinde bir kez GİB'e / e-Fatura
 * listesine ve MASAK'a sorulur; sonraki fişlerde o günün sonucu kullanılır. Tarayıcı sekmesinde (sessionStorage) tutulur,
 * gün ve firma veritabanı değişince kendiliğinden boşalır. Elle basılan GİB / MASAK düğmeleri belleğe bakmaz, onu tazeler.
 */

export interface TcMusteriBilgisi {
  /** GİB'den / e-Fatura listesinden gelen ad; boş: GİB'de bulunamadı */
  ad: string;
  mukellef?: boolean;
  eposta?: string;
  adres?: string;
  telefon?: string;
  vd?: string;
  il?: string;
  ilce?: string;
}

interface Bellek {
  gun: string;
  db: string;
  musteri: Record<string, TcMusteriBilgisi>;
  masak: Record<string, unknown[]>;
}

const ANAHTAR = "lky.sarrafTcGunBellegi";
/** Bir günde tutulan en çok numara / MASAK sorgusu; aşılınca en eskiler düşer */
const SINIR = 400;

const aktifDb = (): string => {
  try {
    return localStorage.getItem("kuyumcu_erp_active_db") || "";
  } catch {
    return "";
  }
};

const oku = (): Bellek => {
  const bos: Bellek = { gun: trGunu(), db: aktifDb(), musteri: {}, masak: {} };
  try {
    const ham = sessionStorage.getItem(ANAHTAR);
    if (!ham) return bos;
    const b = JSON.parse(ham);
    if (!b || b.gun !== bos.gun || b.db !== bos.db) return bos;
    return { ...bos, musteri: b.musteri && typeof b.musteri === "object" ? b.musteri : {}, masak: b.masak && typeof b.masak === "object" ? b.masak : {} };
  } catch {
    return bos;
  }
};

const yaz = (b: Bellek): void => {
  for (const tablo of [b.musteri, b.masak] as Record<string, unknown>[]) {
    const anahtarlar = Object.keys(tablo);
    for (let i = 0; i < anahtarlar.length - SINIR; i++) delete tablo[anahtarlar[i]];
  }
  try {
    sessionStorage.setItem(ANAHTAR, JSON.stringify(b));
  } catch {
    /* depolama kapalı / dolu: bellek tutulmaz, sorgular her seferinde yapılır */
  }
};

const temizNo = (no: string): string => String(no || "").replace(/\D/g, "");

export const tcMusteriOku = (no: string): TcMusteriBilgisi | null => {
  const n = temizNo(no);
  return n ? oku().musteri[n] ?? null : null;
};

export const tcMusteriYaz = (no: string, bilgi: TcMusteriBilgisi): void => {
  const n = temizNo(no);
  if (!n) return;
  const b = oku();
  delete b.musteri[n]; // sona taşınsın (en yeni)
  b.musteri[n] = bilgi;
  yaz(b);
};

/**
 * MASAK sorgusunun girdisi: anonim ad ("İsim beyan edilmemiştir") isim olarak sorulmaz. Karşılaştırma SarrafFisiPage
 * isAnonymousCustomerName gibi tr-TR büyük harf + Türkçe harf sadeleştirmesiyle; eski `toUpperCase()` karşılaştırması
 * "İsim…" yazımında "İSIM…" verip anonim adı MASAK'a isim olarak gönderiyordu.
 */
const sade = (s: string): string =>
  s.trim().toLocaleUpperCase("tr-TR").replace(/İ/g, "I").replace(/Ğ/g, "G").replace(/Ü/g, "U").replace(/Ş/g, "S").replace(/Ö/g, "O").replace(/Ç/g, "C");
export const masakGirdisi = (rawName: string | undefined | null, rawId: string | undefined | null): { ad: string; no: string } => {
  const isim = String(rawName ?? "");
  const anonim = !isim.trim() || sade(isim) === "ISIM BEYAN EDILMEMISTIR";
  return { ad: anonim ? "" : isim.trim(), no: String(rawId ?? "").trim() };
};

const masakAnahtari = (ad: string, no: string): string => `${no}|${ad.toLocaleUpperCase("tr-TR")}`;

/** O gün aynı ad + numarayla yapılmış MASAK sorgusunun eşleşmeleri; sorulmadıysa null */
export const masakOku = (ad: string, no: string): unknown[] | null => {
  if (!ad && !no) return null;
  const m = oku().masak[masakAnahtari(ad, no)];
  return Array.isArray(m) ? m : null;
};

export const masakYaz = (ad: string, no: string, eslesmeler: unknown[]): void => {
  if (!ad && !no) return;
  const b = oku();
  const a = masakAnahtari(ad, no);
  delete b.masak[a];
  b.masak[a] = Array.isArray(eslesmeler) ? eslesmeler : [];
  yaz(b);
};
