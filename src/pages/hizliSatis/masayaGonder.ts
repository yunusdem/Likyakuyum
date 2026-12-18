import type { SepetSatiri } from "../../../Backend/src/services/hizliSatis/hizliSatisHesap";

/**
 * Tezgah → masa (docs/TICARI_ADISYON_YOL_HARITASI.md, TA33, D9; §15 RD28): Hızlı Satış (Ticari) sepeti masaya sipariş olur. Saf: test edilir.
 * Yalnız stok kartlı satırlar gider (serbest ürünün kartı yok); miktar ana birimde (koli → adet, tartılı → kg) aynen gider, "tezgah"
 * işaretiyle: sunucu kartın porsiyon ölçüsüne göre porsiyona çevirir (0,500 kg şaşlık / 250 gr = 2 porsiyon) ve kartın MASA fiyatını
 * uygular (kasap fiyatı değil). Masada satılmayan ürün ("Masada satılır" işaretsiz) gönderilmez. Elle fiyat, kampanya ve indirim masaya
 * taşınmaz; kullanıcı uyarılır. Ödeme girilmiş sepet gönderilmez (tahsilat masada).
 *
 * Tezgah → paket / gel-al (§19 HP1–HP2): aynı kurallar, yalnız iletiler "pakete aktarılır" der; tahsilat paket ekranında.
 */
export interface MasaKalemi { stokKartId: number; miktar: number; notu: string | null; tezgah: true }
export type TezgahHedefi = "masa" | "paket";

const YAZI: Record<TezgahHedefi, { gonder: string; gonderilmez: string; tahsilat: string; fiyat: string; tasinmaz: string }> = {
  masa: { gonder: "masaya gönderilir", gonderilmez: "masaya gönderilmez", tahsilat: "masada", fiyat: "Masada", tasinmaz: "masaya taşınmaz" },
  paket: { gonder: "pakete aktarılır", gonderilmez: "pakete aktarılmaz", tahsilat: "paket ekranında", fiyat: "Pakette", tasinmaz: "pakete taşınmaz" },
};

export function masayaGonderilecekler(sepet: SepetSatiri[], g: { odemeVar?: boolean; indirimVar?: boolean; masadaSatilirMi?: (stokKartId: number) => boolean | undefined; hedef?: TezgahHedefi } = {}):
  { kalemler: MasaKalemi[]; uyari: string | null } | { hata: string } {
  const y = YAZI[g.hedef ?? "masa"];
  if (!sepet.length) return { hata: "Sepet boş." };
  if (g.odemeVar) return { hata: `Ödeme girilmiş sepet ${y.gonderilmez}; önce ödemeleri kaldırın (tahsilat ${y.tahsilat} yapılır).` };
  const kartsiz = sepet.filter((s) => s.tur !== "stok" || !(Number(s.urunId) > 0));
  if (kartsiz.length) return { hata: `Yalnız stok kartlı ürünler ${y.gonder}: ${kartsiz.map((s) => s.ad).join(", ")}.` };
  const sifir = sepet.find((s) => !(Number(s.miktar) > 0));
  if (sifir) return { hata: `${sifir.ad}: miktar sıfır.` };
  if (sepet.length > 100) return { hata: `Bir seferde en çok 100 kalem ${y.gonder}.` };
  // RD28: masada satılmayan ürün (bilinmiyorsa sunucu karar verir); paket de masa menüsünden satılır
  const masadaYok = g.masadaSatilirMi ? sepet.filter((s) => g.masadaSatilirMi!(Number(s.urunId)) === false).map((s) => s.ad) : [];
  if (masadaYok.length) return { hata: `Masada satılmayan ürün ${y.gonderilmez}: ${[...new Set(masadaYok)].join(", ")}. Sepetten çıkarın ya da stok kartında "Masada satılır"ı işaretleyin.` };
  const farkli = sepet.filter((s) => s.fiyatElle || s.ek?.kampanya).map((s) => s.ad);
  const uyarilar: string[] = [];
  if (farkli.length) uyarilar.push(`${y.fiyat} masa fiyatı geçer; elle fiyat / kampanya uygulanmaz: ${farkli.join(", ")}.`);
  if (g.indirimVar) uyarilar.push(`Sepet indirimi ${y.tasinmaz}.`);
  return {
    kalemler: sepet.map((s) => ({ stokKartId: Number(s.urunId), miktar: Math.round(Number(s.miktar) * 10000) / 10000, notu: null, tezgah: true as const })),
    uyari: uyarilar.length ? uyarilar.join(" ") : null,
  };
}

/** Hızlı Satış → paket / gel-al (§19 HP2): masaya göndermeyle aynı süzgeç, paket iletileriyle */
export const paketeAktarilacaklar = (sepet: SepetSatiri[], g: { odemeVar?: boolean; indirimVar?: boolean; masadaSatilirMi?: (stokKartId: number) => boolean | undefined } = {}) =>
  masayaGonderilecekler(sepet, { ...g, hedef: "paket" });

/** Paket / gel-al bildirimi (§19 HP4, saf) */
export const paketAktarimYazisi = (tur: 2 | 3, adisyonNo: string, kalem: number, tekrar: boolean) =>
  `${tur === 3 ? "Gel-al" : "Paket"} siparişi açıldı (adisyon ${adisyonNo}): ${kalem} kalem aktarıldı${tekrar ? " (daha önce ulaşmış)" : ""}. Masalar › Paket / Gel-al'da görünür.`;
