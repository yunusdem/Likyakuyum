import type { MutfakGrubu, MutfakKalemi, MutfakSiparisleri } from "../../services/adisyonService";

/**
 * Mutfak ekranı karar kuralları (docs/TICARI_ADISYON_YOL_HARITASI.md §17 İ7). Saf; tmp/restoran-0712/i7_saf.mts sınar.
 */

const aktifMi = (k: MutfakKalemi) => !k.iptal;

/**
 * Kalemin içerik imzası (M10): gönderim zamanı + yer + ürün + porsiyon + seçim + not. Masa taşıma / birleştirme ve kısmi ödeme / taşıma
 * (kalem bölünür, yeni kimlik alır) gönderim zamanını korur → imza aynı kalır, "yeni sipariş" sesi çalmaz. Gerçek yeni gönderimin zamanı yenidir.
 */
export function kalemImzasi(g: MutfakGrubu, k: MutfakKalemi): string {
  const zaman = String(g.anahtar || "").split("|")[1] || "";
  return `${zaman}|${g.yerId}|${k.ad}|${k.porsiyon || ""}|${k.secim || ""}|${k.notu || ""}`;
}

/** Ekrandaki (iptal olmayan) kalemlerin imzaları */
export function kalemImzalari(v: MutfakSiparisleri | null | undefined): Set<string> {
  const s = new Set<string>();
  if (!v) return s;
  for (const g of [...v.bekleyen, ...v.hazir]) for (const k of g.kalemler) if (aktifMi(k)) s.add(kalemImzasi(g, k));
  return s;
}

/** Yeni sipariş sesi: önceki okumada olmayan, hazırlanan bir kalem geldiyse. İlk okumada (önceki yok) ses yok. */
export function yeniSiparisVar(onceki: Set<string> | null, v: MutfakSiparisleri): boolean {
  if (!onceki) return false;
  for (const g of v.bekleyen) for (const k of g.kalemler) if (aktifMi(k) && k.durum === 1 && !onceki.has(kalemImzasi(g, k))) return true;
  return false;
}

/** İptal kalemlerinin kimlikleri (S7) */
export function iptalKimlikleri(v: MutfakSiparisleri | null | undefined): Set<number> {
  const s = new Set<number>();
  if (!v) return s;
  for (const g of [...v.bekleyen, ...v.hazir]) for (const k of g.kalemler) if (k.iptal) s.add(k.kalemId);
  return s;
}

/** Yeni iptal (alarm): önceki okumada görülmemiş iptal kalemi. İlk okumada alarm yok. */
export function yeniIptalVar(onceki: Set<number> | null, v: MutfakSiparisleri): boolean {
  if (!onceki) return false;
  for (const id of iptalKimlikleri(v)) if (!onceki.has(id)) return true;
  return false;
}

/** Bekleyen (hazırlanan kalemi olan) sipariş sayısı; yalnız iptal kalemi kalan kart sayılmaz */
export function bekleyenSayisi(v: MutfakSiparisleri | null | undefined): number {
  return v ? v.bekleyen.filter((g) => g.kalemler.some((k) => aktifMi(k) && k.durum === 1)).length : 0;
}

/** Yalnız iptal kalemi kalan kart (başlık kırmızı "İPTAL") */
export const tamamenIptal = (g: MutfakGrubu) => g.kalemler.length > 0 && g.kalemler.every((k) => !!k.iptal);

/** Kart düzeninin imzası (M8): kart eklenince / çıkınca / bölüm değiştirince değişir → ızgara kaymıştır */
export function duzenImzasi(v: MutfakSiparisleri | null | undefined): string {
  if (!v) return "";
  return `${v.bekleyen.map((g) => `${g.anahtar}:${g.kalemler.length}`).join(",")}#${v.hazir.map((g) => `${g.anahtar}:${g.kalemler.length}`).join(",")}`;
}

/**
 * Dokunuş koruması (M8): eskiden her dokunuştan sonra 450 ms bütün dokunuşlar düşüyordu (farklı kaleme art arda dokunuşun ikincisi
 * kayboluyordu). Şimdi yalnız ızgara kaydıktan hemen sonra (kart kayboldu / eklendi) gelen dokunuş yok sayılır: o an parmak altındaki
 * kart başka masanın olabilir.
 */
export const KAYMA_KORUMA_MS = 600;
export function dokunusKabul(simdi: number, sonDuzenDegisimi: number): boolean {
  return simdi - sonDuzenDegisimi >= KAYMA_KORUMA_MS;
}

/** Sıralı okuma (M11): yalnız son başlatılan okumanın yanıtı uygulanır */
export function siraliOkuyucu() {
  let sira = 0;
  return { basla: () => ++sira, gecerli: (n: number) => n === sira };
}

/** Açılış hatasında yeniden deneme beklemesi (sn, M3): 5, 10, 20, 40, 60, 60 … */
export const acilisBeklemesi = (deneme: number) => Math.min(60, 5 * 2 ** Math.max(0, deneme - 1));
