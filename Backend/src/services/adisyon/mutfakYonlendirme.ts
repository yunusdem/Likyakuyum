/**
 * Mutfak ekranı yönlendirme kuralları (docs/TICARI_ADISYON_YOL_HARITASI.md §17 İ7). Saf işlevler: sipariş, iptal ve KDS okuması
 * kullanır; tmp/restoran-0712/i7_sql.mts sınar.
 */

/** "GRUP_YER_YOK:<grup>" satırlarından grup kimlikleri (LIKE'taki "_" her karakteri tuttuğu için önek ayrıca denetlenir) */
export const GRUP_YER_YOK_ONEKI_SAF = "GRUP_YER_YOK:";
export function ekranYokGruplari(satirlar: { ANAHTAR?: unknown }[]): Set<number> {
  const s = new Set<number>();
  for (const x of satirlar || []) {
    const a = String(x?.ANAHTAR ?? "").trim();
    if (!a.startsWith(GRUP_YER_YOK_ONEKI_SAF)) continue;
    const n = Number(a.slice(GRUP_YER_YOK_ONEKI_SAF.length));
    if (Number.isInteger(n) && n > 0) s.add(n);
  }
  return s;
}

/**
 * Kalemin hazırlık yeri (S6): kartın grubunun etkin yeri → yoksa varsayılan mutfak ekranı (grup "hiçbir ekrana gitmez" değilse) → yok.
 * Göndermeden alınan (mutfakYok) kalemin yeri olmaz. Grupsuz kart da varsayılana düşer.
 */
export function kalemYeri(g: { kartYeri: number | null | undefined; stokGrupId: number | null | undefined; varsayilan: number | null; ekranYok: Set<number>; mutfakYok: boolean }): number | null {
  if (g.mutfakYok) return null;
  if (g.kartYeri) return Number(g.kartYeri);
  if (!g.varsayilan) return null;
  if (g.stokGrupId && g.ekranYok.has(Number(g.stokGrupId))) return null;
  return g.varsayilan;
}

/**
 * Yazıcı kuralı için kalemin yeri: varsayılan mutfak ekranına düşen kalem (grubunun etkin yeri yok) fişte eskisi gibi yersiz sayılır
 * (grup yazıcısı → varsayılan sipariş yazıcısı); yalnız mutfak ekranı olayı gerçek yerine gider. Grubu bir yere bağlıysa o yer.
 */
export function yaziciYeri(kalemYerId: number | null | undefined, grupYerId: number | null | undefined): number {
  const y = Number(kalemYerId) || 0;
  if (!y) return 0;
  return Number(grupYerId) === y ? y : 0;
}

/**
 * İptal olayının kalem kimlikleri (S7): olay VERI'si 1000 karakterle sınırlı (taşan JSON bozulur) → kimlikler parçalara bölünür,
 * her parça `{tur, kalem, k:[...]}` olarak ≤ sinir karakter.
 */
export function kimlikParcalari(idler: number[], sinir = 900): number[][] {
  const parcalar: number[][] = [];
  let p: number[] = [];
  let uzunluk = 40; // {"tur":2,"kalem":NNN,"k":[]} payı
  for (const id of idler) {
    const ek = String(id).length + 1;
    if (p.length && uzunluk + ek > sinir) { parcalar.push(p); p = []; uzunluk = 40; }
    p.push(id); uzunluk += ek;
  }
  if (p.length) parcalar.push(p);
  return parcalar;
}

/** Son İPTAL olaylarından kalem → iptalden bu yana geçen saniye (aynı kalem birden çok olayda: en yenisi) */
export function iptalKalemleri(olaylar: { VERI?: unknown; SANIYE?: unknown }[], iptalTuru = 2): Map<number, number> {
  const m = new Map<number, number>();
  for (const o of olaylar || []) {
    let v: any = null;
    try { v = JSON.parse(String(o?.VERI ?? "")); } catch { continue; }
    if (!v || Number(v.tur) !== iptalTuru || !Array.isArray(v.k)) continue;
    const sn = Math.max(0, Number(o?.SANIYE) || 0);
    for (const id of v.k) {
      const n = Number(id);
      if (!Number.isInteger(n) || n <= 0) continue;
      const eski = m.get(n);
      if (eski === undefined || sn < eski) m.set(n, sn);
    }
  }
  return m;
}

/** KDS'de iptal kaleminin görüneceği süre (S7) */
export const IPTAL_GORUNME_DK = 5;
/** Kapanmış masa adisyonunun (Nakit al / POS ile al ile hemen ödenen) hazırlanan kalemleri kapanıştan sonra bu kadar saat görünür (M1) */
export const KAPANMIS_MASA_SAAT = 2;

/**
 * Ekranı olmayan / eşlenmemiş ürün grupları uyarısı (S6): varsayılan mutfak ekranı geçerliyse uyarı yok. Masada satılan ürünü olan,
 * etkin bir yere bağlı olmayan ve "hiçbir ekrana gitmez" seçilmemiş gruplar (grupsuz ürünler ayrıca sayılır).
 */
export function mutfakUyarisi(g: { varsayilanGecerli: boolean; gruplar: { stokGrupId: number | null; ad: string; urun: number; yerVar: boolean }[]; ekranYok: Set<number> }): { gruplar: string[]; grupsuzUrun: number } | null {
  if (g.varsayilanGecerli) return null;
  const adlar: string[] = [];
  let grupsuz = 0;
  for (const x of g.gruplar) {
    if (x.yerVar || !(Number(x.urun) > 0)) continue;
    if (!x.stokGrupId) { grupsuz += Number(x.urun); continue; }
    if (g.ekranYok.has(Number(x.stokGrupId))) continue;
    adlar.push(String(x.ad || "").trim() || `#${x.stokGrupId}`);
  }
  return adlar.length || grupsuz ? { gruplar: adlar, grupsuzUrun: grupsuz } : null;
}

/**
 * Eşlenmemiş grup uyarısı önbelleği (veritabanı başına 60 sn; mutfak ekranı her okumada sorgulamasın). Bu süreçteki Ayarlar / Tanımlar
 * yazımı temizler (uyarı hemen kalkar); başka süreçte en geç 60 sn.
 */
export const uyariOnbellegi = new Map<string, { zaman: number; deger: { gruplar: string[]; grupsuzUrun: number } | null }>();
export function mutfakUyarisiTemizle(): void { uyariOnbellegi.clear(); }

/** Kodla bağlama (iPhone / iPad'de yüklü simgenin ayrı belleği): 8 hane, 15 dk geçerli */
export const EKRAN_KODU_DK = 15;
export const EKRAN_KODU_ONEKI = "KDS_KOD:";
export const ekranKoduGecerli = (kod: unknown) => /^\d{8}$/.test(String(kod ?? "").replace(/\s+/g, ""));
export const ekranKoduTemizle = (kod: unknown) => String(kod ?? "").replace(/\s+/g, "");
