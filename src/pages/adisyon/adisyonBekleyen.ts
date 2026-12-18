/**
 * Gönderilmemiş sipariş (TA39): masa başına tarayıcıda saklanır; bağlantı koparsa kaybolmaz. Gönderimde istek kimliği önce
 * saklanır: cevap gelmezse (sonuç belirsiz) aynı kimlikle tekrar gönderilir, sunucu çift kalem yazmaz.
 */
export interface BekleyenKalem {
  anahtar: string;
  stokKartId: number;
  ad: string;
  miktar: number;
  birim: string;
  tartili: boolean;
  porsiyonId: number | null;
  porsiyonAd: string | null;
  secenekIdler: number[];
  secimMetni: string;
  notu: string;
  /** Önizleme fiyatı (KDV dahil); asıl fiyatı sunucu hesaplar */
  birimFiyat: number;
  /** Garson porsiyon çarpanı (§12); yoksa 1. Tartılı porsiyonlu üründe porsiyon sayısı = miktar × çarpan */
  carpan?: number | null;
  /** Okutulan terazi etiketi (docs/TERAZI_ENTEGRASYON_YOL_HARITASI.md K7): miktar / fiyat etiketten; kalem birleşmez, miktarı değişmez */
  teraziBarkodu?: string | null;
}
export interface BekleyenSepet {
  istekId: string | null;
  /** Gönderildi ama cevap gelmedi: liste kilitli, aynı kimlikle yeniden gönderilir */
  belirsiz: boolean;
  kalemler: BekleyenKalem[];
  /** İlk gönderim denemesinin zamanı (ms) ve o andaki adisyon: eski / başka adisyona ait belirsiz sepet kendiliğinden gönderilmez */
  zaman?: number | null;
  adisyonId?: number | null;
  /**
   * Yeni paket / gel-al (O12, 26.11.2026 denetimi): ilk gönderimin müşteri bilgisi sepetle saklanır. Belirsiz kalan yeni paket
   * yeniden gönderilirken o anki pencerenin müşterisi değil, ilk denemedeki müşteri kullanılır (aksi hâlde ilk istek ulaşmadıysa
   * sipariş başka müşteri adına açılırdı); ekranda kimin siparişi olduğu gösterilir.
   */
  paket?: { tur: 2 | 3; ad: string; tel: string | null; adres: string | null; not: string | null } | null;
  /** §15 RD6 "Göndermeden al": sonucu belirsiz kalıp yeniden gönderilirken de mutfağa gitmesin diye sepetle saklanır */
  mutfakYok?: boolean;
}

/** Sonucu belirsiz sepet bu süreden eskiyse kendiliğinden yeniden gönderilmez; kullanıcıya sorulur (26.11.2026 denetimi) */
export const BELIRSIZ_OTOMATIK_MS = 3 * 60 * 1000;
/**
 * Belirsiz sepet kendiliğinden yeniden gönderilsin mi (saf; test edilir): yalnız taze (3 dk) ve aynı adisyon içinse.
 * Dün gönderimi belirsiz kalan sipariş, bugün aynı masada oturan başka müşterinin adisyonuna sessizce yazılmasın.
 */
export function belirsizOtomatikMi(s: BekleyenSepet, simdi: number, adisyonId: number | null): boolean {
  if (!s.belirsiz || !s.kalemler.length) return false;
  if (!s.zaman || simdi - s.zaman > BELIRSIZ_OTOMATIK_MS || simdi < s.zaman) return false;
  return (s.adisyonId ?? null) === (adisyonId ?? null);
}
/** Yeniden deneme beklemesi (ms): 5 sn'den başlayıp ikiye katlanır, en çok 60 sn (sunucu hata verirken 5 sn'de bir yüklenmesin) */
export const belirsizBeklemesi = (deneme: number): number => Math.min(60000, 5000 * 2 ** Math.max(0, Math.min(deneme, 6)));

const dbAdi = () => localStorage.getItem("kuyumcu_erp_last_db") || localStorage.getItem("kuyumcu_erp_active_db") || "";
const anahtar = (masaId: number, onEk = "pc") => `likya_adisyon_bekleyen_${onEk}_${dbAdi()}_${masaId}`;
const BOS: BekleyenSepet = { istekId: null, belirsiz: false, kalemler: [] };

/** Saklı paket müşterisi (O12, §16 PK10): bozuk / eksik kayıt yok sayılır */
export function paketBilgisiOku(p: any): BekleyenSepet["paket"] {
  if (!p || (p.tur !== 2 && p.tur !== 3) || typeof p.ad !== "string" || !p.ad.trim()) return null;
  const y = (x: any) => (typeof x === "string" && x.trim() ? x : null);
  return { tur: p.tur, ad: p.ad, tel: y(p.tel), adres: y(p.adres), not: y(p.not) };
}
export function bekleyenOku(masaId: number, onEk?: string): BekleyenSepet {
  try {
    const s = JSON.parse(localStorage.getItem(anahtar(masaId, onEk)) || "null");
    // Paket müşterisi ve "mutfağa gitmez" işareti de okunur: sayfa yenilenince belirsiz sepet ilk denemedeki müşteriyle / mutfaksız gider (O12, RD6)
    if (s && Array.isArray(s.kalemler)) return { istekId: typeof s.istekId === "string" ? s.istekId : null, belirsiz: !!s.belirsiz, kalemler: s.kalemler,
      zaman: Number(s.zaman) > 0 ? Number(s.zaman) : null, adisyonId: Number(s.adisyonId) > 0 ? Number(s.adisyonId) : null,
      paket: paketBilgisiOku(s.paket), ...(s.mutfakYok === true ? { mutfakYok: true } : {}) };
  } catch { /* bozuk kayıt */ }
  return { ...BOS, kalemler: [] };
}
/**
 * Bu cihazda saklı, henüz açılmamış yeni paket / gel-al siparişi (§16 PK10; masa kimliği 0): kalem sayısı, tutar, müşteri.
 * Müşterisi olmayan (eski sürümden kalan) sepet de sayılır; müşteri yoksa paket ekranı yeniden müşteri sorar.
 */
export function bekleyenYeniPaket(onEk: string): { kalem: number; tutar: number; belirsiz: boolean; paket: BekleyenSepet["paket"] } | null {
  const s = bekleyenOku(0, onEk);
  if (!s.kalemler.length) return null;
  const tutar = Math.round(s.kalemler.reduce((t, k) => t + Math.round((Number(k.miktar) || 0) * (Number(k.birimFiyat) || 0) * 100) / 100, 0) * 100) / 100;
  return { kalem: s.kalemler.length, tutar, belirsiz: s.belirsiz, paket: s.paket ?? null };
}
/**
 * Bu cihazda saklı gönderilmemiş siparişler (§12 PC10): önek başına (garson) masa kimliği → kalem sayısı, tutar, gönderim bekliyor mu.
 * Masa kutusundaki "gönderilmemiş" işareti ve çıkış / kilit uyarısı için; boş sepet sayılmaz.
 */
export function bekleyenMasalar(onEk = "pc"): Map<number, { kalem: number; tutar: number; belirsiz: boolean }> {
  const on = `likya_adisyon_bekleyen_${onEk}_${dbAdi()}_`;
  const m = new Map<number, { kalem: number; tutar: number; belirsiz: boolean }>();
  for (let i = 0; i < localStorage.length; i++) {
    const a = localStorage.key(i);
    if (!a || !a.startsWith(on)) continue;
    const masaId = Number(a.slice(on.length));
    if (!(masaId > 0) || !/^\d+$/.test(a.slice(on.length))) continue;
    const s = bekleyenOku(masaId, onEk);
    if (!s.kalemler.length) continue;
    const tutar = Math.round(s.kalemler.reduce((t, k) => t + Math.round((Number(k.miktar) || 0) * (Number(k.birimFiyat) || 0) * 100) / 100, 0) * 100) / 100;
    m.set(masaId, { kalem: s.kalemler.length, tutar, belirsiz: s.belirsiz });
  }
  return m;
}
export function bekleyenYaz(masaId: number, s: BekleyenSepet, onEk?: string) {
  if (!s.kalemler.length && !s.istekId) localStorage.removeItem(anahtar(masaId, onEk));
  else localStorage.setItem(anahtar(masaId, onEk), JSON.stringify(s));
}

export const yeniIstekId = (): string => {
  const c: any = typeof crypto !== "undefined" ? crypto : null;
  if (c?.randomUUID) return c.randomUUID();
  return `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
};

/** Aynı ürün + porsiyon + çarpan + seçenek + not tartısız satırda miktar artar; tartılı ürün her tartım / porsiyon ayrı satır */
export function bekleyeneEkle(liste: BekleyenKalem[], k: Omit<BekleyenKalem, "anahtar">): BekleyenKalem[] {
  const imza = (x: Omit<BekleyenKalem, "anahtar">) => `${x.stokKartId}|${x.porsiyonId ?? ""}|${Number(x.carpan) || 1}|${[...x.secenekIdler].sort((a, b) => a - b).join(",")}|${x.notu.trim()}`;
  if (!k.tartili && !k.teraziBarkodu) {
    const i = liste.findIndex((x) => !x.tartili && !x.teraziBarkodu && imza(x) === imza(k));
    if (i >= 0) return liste.map((x, j) => (j === i ? { ...x, miktar: Math.min(999, x.miktar + k.miktar) } : x));
  }
  return [...liste, { ...k, anahtar: yeniIstekId() }];
}

/** Gönderim hatası kesin ret mi (sunucu cevap verdi, kayıt yok) yoksa sonuç belirsiz mi (ağ / zaman aşımı / 5xx) */
export const kesinRetMi = (e: any): boolean => [400, 401, 403, 404, 409, 422, 423].includes(Number(e?.status));
