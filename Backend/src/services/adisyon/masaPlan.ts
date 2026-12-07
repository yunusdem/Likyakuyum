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

/**
 * Düz kipte plan ölçeği (§17 İ8): plan bulunduğu kutuya (genişlik + yükseklik) sığacak kadar küçültülür, büyütülmez. Önceden yerler
 * sabit pikseldi; geniş ekranda dizilen plan tablette / dar pencerede açılınca sağdaki ve alttaki masalar kaydırma alanında kalıyor,
 * dokunmatikte kaydırma çubuğu görünmediği için "kayboldu" sanılıyordu. Masa kutusu okunur kalsın diye en çok enAz'a kadar küçülür;
 * daha büyük planda kaydırma kalır (ekranda "kaydırın" uyarısı).
 */
export const PLAN_EN_AZ_OLCEK = 0.5;
export function planOlcegi(icerik: { gen: number; yuk: number }, alan: { gen: number; yuk: number }, enAz = PLAN_EN_AZ_OLCEK): number {
  if (!(icerik.gen > 0) || !(icerik.yuk > 0)) return 1;
  const sg = alan.gen > 0 ? alan.gen / icerik.gen : 1;
  const sy = alan.yuk > 0 ? alan.yuk / icerik.yuk : 1;
  const o = Math.min(1, sg, sy);
  if (!Number.isFinite(o)) return 1;
  return Math.max(enAz, Math.floor(o * 1000) / 1000);
}

/**
 * Düzenle açıldığında ekranda görülen yerler (§17 İ8, iki cihazda aynı anda düzenleme): istemci Kaydet'te gönderir; verilmezse (eski
 * istemci) denetim yapılmaz. Bozuk girdi de denetimsiz sayılır (yalnız yönetici kaydeder; bozuk girdi kimseye zarar vermez).
 */
export function planOncekiOku(v: unknown): Map<number, PlanYeri | null> | null {
  if (!Array.isArray(v) || v.length > 500) return null;
  const m = new Map<number, PlanYeri | null>();
  for (const o of v as any[]) {
    const id = Number(o?.masaId);
    if (!Number.isInteger(id) || id <= 0 || m.has(id)) return null;
    const bos = o?.x === null || o?.x === undefined || o?.y === null || o?.y === undefined;
    if (bos) { m.set(id, null); continue; }
    const x = Number(o.x), y = Number(o.y);
    if (!yerGecerli(x, y)) return null;
    m.set(id, { x, y });
  }
  return m;
}

/**
 * Sunucudaki güncel yerler Düzenle açıldığındakinden farklı mı: ekranda yeri olan bir masanın yeri değişmiş ya da ekranda yeri olmayan
 * (ya da hiç görünmeyen) bir masaya bu arada yer kaydedilmiş. Bu arada eklenmiş, yeri olmayan masa değişiklik sayılmaz (ilk boş yere konur).
 */
export function planDegistiMi(guncel: { masaId: number; x: number | null; y: number | null }[], onceki: Map<number, PlanYeri | null>): boolean {
  for (const g of guncel) {
    const o = onceki.get(g.masaId);
    const gYer = g.x !== null && g.y !== null;
    if (o === undefined || o === null) { if (gYer) return true; continue; }
    if (!gYer || g.x !== o.x || g.y !== o.y) return true;
  }
  return false;
}

/** Sunucu denetimi: kaydedilecek yerler (alanın son hâli) geçerli mi; değilse kullanıcıya gösterilecek hata */
export function planDenetle(masalar: { masaId: number; ad: string; x: number; y: number }[]): string | null {
  for (const m of masalar) if (!yerGecerli(m.x, m.y)) return `Masa ${m.ad}: yer geçersiz.`;
  for (let i = 0; i < masalar.length; i++) for (let j = i + 1; j < masalar.length; j++)
    if (cakisir(masalar[i], masalar[j])) return `Masa ${masalar[i].ad} ile Masa ${masalar[j].ad} üst üste; birini başka yere taşıyın.`;
  return null;
}
