/**
 * Masa planı (docs/TICARI_ADISYON_YOL_HARITASI.md §15 RD17–RD19). Saf: sunucu ve ön yüz ortak kullanır, test edilir.
 * Her alanın (bölge) kendi planı vardır; masa kutusunun yeri piksel (sol üst köşe), boyutu sabit (bugünkü kutu). Masa döndürülmez;
 * yapışık ya da aralıklı, sağa / sola / çapraz istenen yere konur; üst üste bırakılamaz (kenarların değmesi üst üste sayılmaz).
 * Yeri hiç kaydedilmemiş masa, alandaki ilk boş yere (bugünkü ızgara sırasıyla) kendiliğinden konur.
 */
export const MASA_PLAN = {
  /** Masa kutusu (bugünkü ızgaradaki en küçük kutu) */
  gen: 128,
  yuk: 104,
  /** Kendiliğinden yerleşimde kutular arası boşluk */
  aralik: 8,
  /**
   * Bırakılan yer bu adıma yuvarlanır (düzgün hizalama). 128 ve 104'ü böler: yapışık yer (x + 128) adımın üstündedir; 6 px adımda
   * tam yapışık konamıyordu (126 üst üste, 132 boşluklu) — F6 testinde yakalandı.
   */
  adim: 8,
  /** Plan alanının en büyük boyutu (koruma) */
  enBuyuk: 6000,
} as const;

export interface PlanYeri { x: number; y: number }
export interface PlanMasasi { masaId: number; ad?: string; planX: number | null; planY: number | null }

/** İki masa kutusu üst üste mi (alan kesişmesi; kenar / köşe değmesi üst üste değil) */
export function cakisir(a: PlanYeri, b: PlanYeri): boolean {
  return a.x < b.x + MASA_PLAN.gen && b.x < a.x + MASA_PLAN.gen && a.y < b.y + MASA_PLAN.yuk && b.y < a.y + MASA_PLAN.yuk;
}

/** Yer adıma yuvarlanır, alanın içinde tutulur */
export function yerYuvarla(x: number, y: number): PlanYeri {
  const a = MASA_PLAN.adim;
  const sinir = (v: number, ust: number) => Math.min(ust, Math.max(0, Math.round((Number.isFinite(v) ? v : 0) / a) * a));
  return { x: sinir(x, MASA_PLAN.enBuyuk - MASA_PLAN.gen), y: sinir(y, MASA_PLAN.enBuyuk - MASA_PLAN.yuk) };
}

/** Kaydedilmiş yer geçerli mi (tam sayı, alanın içinde) */
export const yerGecerli = (x: unknown, y: unknown): boolean =>
  Number.isInteger(x) && Number.isInteger(y) && (x as number) >= 0 && (y as number) >= 0 && (x as number) <= MASA_PLAN.enBuyuk - MASA_PLAN.gen && (y as number) <= MASA_PLAN.enBuyuk - MASA_PLAN.yuk;

/** Kendiliğinden yerleşimin sütun sayısı: verilen genişliğe sığan kutu sayısı (en az 1) */
export function sutunSayisi(genislik: number): number {
  return Math.max(1, Math.floor((Math.max(0, genislik) + MASA_PLAN.aralik) / (MASA_PLAN.gen + MASA_PLAN.aralik)));
}

/**
 * Alanın planı: kaydedilmiş yerler aynen; yeri olmayan (ya da bozuk / başka masayla üst üste kaydedilmiş) masalar sırayla ilk boş
 * ızgara yerine. masalar bugünkü sırayla (SIRA) gelir. genislik: ekrandaki alanın genişliği (kaç sütun sığdığı).
 */
export function planYerleri(masalar: PlanMasasi[], genislik: number): Map<number, PlanYeri> {
  const yer = new Map<number, PlanYeri>();
  const dolu: PlanYeri[] = [];
  const bekleyen: PlanMasasi[] = [];
  for (const m of masalar) {
    const p = { x: Number(m.planX), y: Number(m.planY) };
    if (m.planX !== null && m.planY !== null && yerGecerli(p.x, p.y) && !dolu.some((d) => cakisir(d, p))) { yer.set(m.masaId, p); dolu.push(p); }
    else bekleyen.push(m);
  }
  const sutun = sutunSayisi(genislik);
  let i = 0;
  for (const m of bekleyen) {
    for (;; i++) {
      const p = { x: (i % sutun) * (MASA_PLAN.gen + MASA_PLAN.aralik), y: Math.floor(i / sutun) * (MASA_PLAN.yuk + MASA_PLAN.aralik) };
      if (p.y > MASA_PLAN.enBuyuk - MASA_PLAN.yuk) { yer.set(m.masaId, p); i++; break; } // koruma (olmaz: 6000 px'te ~50 satır)
      if (!dolu.some((d) => cakisir(d, p))) { yer.set(m.masaId, p); dolu.push(p); i++; break; }
    }
  }
  return yer;
}

/** Komşu masaya en çok bu kadar binen masa, komşunun kenarına yapıştırılır (tam yapışık bırakmak parmakla zor) */
export const MIKNATIS = 32;

/**
 * Sürüklenen masa bırakıldı: yer yuvarlanır. Başka masaya az bindiyse (her yönde ≤ MIKNATIS) en yakın yapışık yere kayar;
 * daha çok bindiyse null: masa eski yerine döner (RD17).
 */
export function birak(yerler: Map<number, PlanYeri>, masaId: number, x: number, y: number): PlanYeri | null {
  const p = yerYuvarla(x, y);
  const digerleri = [...yerler].filter(([id]) => id !== masaId).map(([, d]) => d);
  const serbest = (q: PlanYeri) => !digerleri.some((d) => cakisir(d, q));
  if (serbest(p)) return p;
  // Bindiği masaların kenarları aday: sola / sağa / üste / alta (köşede ikisi birden)
  const xs = new Set([p.x]), ys = new Set([p.y]);
  for (const d of digerleri) if (cakisir(d, p)) { xs.add(d.x - MASA_PLAN.gen); xs.add(d.x + MASA_PLAN.gen); ys.add(d.y - MASA_PLAN.yuk); ys.add(d.y + MASA_PLAN.yuk); }
  let en: PlanYeri | null = null, enUzak = Infinity;
  for (const cx of xs) for (const cy of ys) {
    const q = { x: cx, y: cy }, dx = Math.abs(cx - p.x), dy = Math.abs(cy - p.y);
    if (dx > MIKNATIS || dy > MIKNATIS || !yerGecerli(cx, cy) || dx + dy >= enUzak || !serbest(q)) continue;
    en = q; enUzak = dx + dy;
  }
  return en;
}

/** Plan alanının boyutu (en sağdaki / en alttaki masaya göre); düzenlerken ek boşluk bırakılır ki masa daha öteye taşınabilsin */
export function planBoyutu(yerler: Iterable<PlanYeri>, ek = 0): { gen: number; yuk: number } {
  let gen = 0, yuk = 0;
  for (const p of yerler) { gen = Math.max(gen, p.x + MASA_PLAN.gen); yuk = Math.max(yuk, p.y + MASA_PLAN.yuk); }
  return { gen: Math.min(MASA_PLAN.enBuyuk, gen + ek), yuk: Math.min(MASA_PLAN.enBuyuk, yuk + ek) };
}

/** Sunucu denetimi: kaydedilecek yerler (alanın son hâli) geçerli mi; değilse kullanıcıya gösterilecek hata */
export function planDenetle(masalar: { masaId: number; ad: string; x: number; y: number }[]): string | null {
  for (const m of masalar) if (!yerGecerli(m.x, m.y)) return `Masa ${m.ad}: yer geçersiz.`;
  for (let i = 0; i < masalar.length; i++) for (let j = i + 1; j < masalar.length; j++)
    if (cakisir(masalar[i], masalar[j])) return `Masa ${masalar[i].ad} ile Masa ${masalar[j].ad} üst üste; birini başka yere taşıyın.`;
  return null;
}
