/**
 * Fiş dizaynı seçimi (docs/FIS_DIZAYN_MASA_OTURUM_ALAN_YOL_HARITASI.md FD3–FD4). Saf: ön yüz de içe aktarır (npm bağımlılığı yok).
 *
 * Döviz ve sarraf fişinin 4 dizaynı vardır (İstatistik Kodu kartındaki Fiş Dizayn Tipi 0–3). Basılacak dizayn şu sırayla bulunur:
 *  1. Yazdırma / önizleme penceresinde seçilen (o baskı için; "son seçilen" ayarında istemci son seçimi de bu yolla gönderir),
 *  2. Kullanıcı kartındaki sabit dizayn (TODVZ_KULLANICI.DOVIZ_FIS_DIZAYN / SARRAF_FIS_DIZAYN = 0–3),
 *  3. Fişin istatistiğinin Fiş Dizayn Tipi,
 *  4. Hiçbiri yoksa 0.
 * Kart ayarı NULL = istatistiğe göre, 9 = son seçilen (istemci son seçimi göndermediyse istatistiğe göre).
 */

export type FisDizayni = 0 | 1 | 2 | 3;
export type DizaynKaynagi = "PENCERE" | "KULLANICI" | "ISTATISTIK" | "VARSAYILAN";

/** Kullanıcı kartı ayarı: NULL istatistiğe göre, 0–3 sabit, 9 yazdırırken son seçilen */
export const DIZAYN_SON_SECILEN = 9;
export type KartDizaynAyari = FisDizayni | typeof DIZAYN_SON_SECILEN | null;

export const DIZAYN_AYAR_SECENEKLERI: { deger: KartDizaynAyari; ad: string }[] = [
  { deger: null, ad: "İstatistiğe göre" },
  { deger: 0, ad: "Dizayn 0" },
  { deger: 1, ad: "Dizayn 1" },
  { deger: 2, ad: "Dizayn 2" },
  { deger: 3, ad: "Dizayn 3" },
  { deger: DIZAYN_SON_SECILEN, ad: "Yazdırırken son seçilen" },
];

/** 0–3 tamsayıysa dizayn, değilse null (metin "2" de kabul) */
export const dizaynOku = (v: unknown): FisDizayni | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 3 ? (n as FisDizayni) : null;
};

/** Kart ayarını okur (veritabanından ya da formdan): 0–3, 9 ya da null */
export const kartAyariOku = (v: unknown): KartDizaynAyari => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (n === DIZAYN_SON_SECILEN) return DIZAYN_SON_SECILEN;
  return dizaynOku(n);
};

export function dizaynSec(g: { acik?: unknown; kart?: unknown; istatistik?: unknown }): { dizayn: FisDizayni; kaynak: DizaynKaynagi } {
  const acik = dizaynOku(g.acik);
  if (acik !== null) return { dizayn: acik, kaynak: "PENCERE" };
  // Seçilen istatistik kodunun Fiş Dizayn Tipi (0, 1, 2, 3) doğrudan Belge Tasarımı'ndaki ilgili tasarımı seçer
  const ist = dizaynOku(g.istatistik);
  if (ist !== null) return { dizayn: ist, kaynak: "ISTATISTIK" };
  const kart = kartAyariOku(g.kart);
  if (kart !== null && kart !== DIZAYN_SON_SECILEN) return { dizayn: kart, kaynak: "KULLANICI" };
  return { dizayn: 0, kaynak: "VARSAYILAN" };
}
