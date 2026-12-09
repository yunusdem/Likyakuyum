import sql from "mssql";
import { RAPOR_UST_SINIR, type RaporSonucVeri, type RaporTanim } from "./raporTanim.js";
import { VEZNE_HAREKET_KOLONLARI, belgeTablolari, vezneDevirAcilisi, vezneHareketleriSql } from "./kaynak.js";

/**
 * Rapor sorgularının ortak yardımcıları (parametre tipi, filtre parçaları, kur çözümü, vezne bakiyesi, üst sınır).
 * Alan dosyaları (veri/*.ts) ve raporVeri.ts buradan alır. Yalnızca SELECT.
 */

export interface RaporParametreler {
  tarih?: string; baslangic?: string; bitis?: string; baslangicSaat?: string; bitisSaat?: string;
  vezneId?: number; paraId?: number; cariKartId?: number; fisTipi?: number;
  /** Aralık ve çoklu seçim (yönetici kararı 12.09.2026): cari/vezne KOD aralığı, para listesi */
  cariBaslangic?: string; cariBitis?: string; vezneBaslangic?: string; vezneBitis?: string; paraIdler?: number[];
  /** Seçim listeleri (yönetici kararı 14.09.2026): boş = tümü. "İlk kod" listesi; "Son kod" seçilmişse ilk listedeki ilk kayıttan son kayda KOD aralığı */
  cariIdler?: number[]; vezneIdler?: number[];
  /** Kullanıcının cari sınırlaması (göç 031; 1 izinli cariler, 2 yasaklı cariler). Denetleyici koyar, istekten gelmez (ortak alan denetimi 19.11.2026, #16) */
  cariSinir?: { tip: number; idler: number[] };
  cariSonId?: number; vezneSonId?: number; paraSonId?: number;
  kurTuru?: number; kurTarihi?: string; kurAlani?: "alis" | "satis" | "ikisi";
  arama?: string; kmt?: string;
  /** Cari hareket tipi filtresi (0 nakit, 1 banka, 2 POS, 3 dekont, 4 virman, 5 devir); hareketTipleri: çoklu seçim (boş = tümü) */
  hareketTipi?: number; hareketTipleri?: number[];
  /** 2. dalga (docs/raporlar-faz2.md): genel seçim listeleri, sıralama/durum seçimleri, sayısal eşikler, ikinci tarih aralığı (vade) */
  hesapIdler?: number[]; istatistikIdler?: number[]; meslekIdler?: number[]; sektorIdler?: number[]; kullaniciIdler?: number[]; bankaIdler?: number[];
  siralama?: string; durum?: string; birlestir?: string; kasaTipi?: number;
  esik?: number; sapma?: number; adet?: number;
  /** MASAK yaş raporu: "yaşından küçük" / "yaşından büyük" sınırları (eski rapor parametreleri) */
  yasKucuk?: number; yasBuyuk?: number;
  vadeBaslangic?: string; vadeBitis?: string;
  /** Karşılıkların çevrileceği para (eski raporlardaki "seçilen para"); boş = TL */
  hedefParaId?: number;
  /** Barkodlu altın raporları (docs/BARKODLU_ALTIN_RAPORLARI.md): ürün kartındaki ayar / grup kodu / üretici firma / banko; boş = tümü */
  urunAyar?: string; urunGrup?: string; urunUretici?: string; urunBanko?: string;
  /**
   * Oturumun firmasına açık modül kodları (modul.middleware oturumModulleri); denetleyici doldurur, kullanıcıdan gelmez.
   * null / undefined = kısıt yok. Sektörlü raporlar bölümleri buna göre süzer (docs/SEKTORLU_RAPORLAR_YOL_HARITASI.md K10).
   */
  acikModuller?: string[] | null;
  /**
   * Ek parametreler (docs/RAPOR_ESITLEME_UYGULAMA.md 1.1): tanımda olup sabit şemada bulunmayan parametrelerin değerleri (metin).
   * `onay` → "1"; `metinAralik` → `<ad>Ilk` / `<ad>Son`; `sayiAralik` → `<ad>Alt` / `<ad>Ust`. Okumak için ek / ekOnay / ekSayi.
   */
  ek?: Record<string, string>;
}

/** Ek parametre değeri (metin; yoksa "") */
export const ek = (p: RaporParametreler, ad: string): string => String(p.ek?.[ad] ?? "").trim();
/** Ek onay kutusu işaretli mi ("1" / "true" / "evet") */
export const ekOnay = (p: RaporParametreler, ad: string): boolean => ["1", "true", "evet"].includes(ek(p, ad).toLowerCase());
/** Ek sayısal parametre (virgüllü yazım kabul edilir); boş / geçersizse undefined */
export const ekSayi = (p: RaporParametreler, ad: string): number | undefined => {
  const m = ek(p, ad).replace(",", ".");
  if (!m) return undefined;
  const n = Number(m);
  return Number.isFinite(n) ? n : undefined;
};

/** Seçim listesi filtresi: `kolon IN (…)`; liste boşsa boş metin. `onek` parametre adlarının çakışmaması içindir. */
export function idFiltre(req: sql.Request, idler: number[] | undefined, kolon: string, onek: string): string {
  const ids = (idler || []).filter(n => Number.isInteger(n) && n > 0);
  if (!ids.length) return "";
  ids.forEach((id, i) => req.input(`${onek}${i}`, sql.Int, id));
  return ` AND ${kolon} IN (${ids.map((_, i) => `@${onek}${i}`).join(",")})`;
}
/** Filtre özetine eklenecek "· 3 hesap" parçası */
export const adetOzeti = (idler: number[] | undefined, ad: string) => (idler?.length ? ` · ${idler.length} ${ad}` : "");

export const tarihTr = (v?: string) => (v ? v.split("-").reverse().join(".") : "");
export const HAREKET_TIPI: Record<number, string> = { 0: "Nakit", 1: "Banka / Havale", 2: "POS / Kredi Kartı", 3: "Dekont", 4: "Virman", 5: "Devir" };
/** KISILIK_TIPI kodları — eski programın kodlaması (canlıda doğrulandı 19.09.2026: eski kart listesi 0 → "Ş", 1 → "ŞF", 2 → "F" basıyor). */
export const KISILIK: Record<number, string> = { 0: "Şahıs", 1: "Şahıs firması", 2: "Tüzel kişi", 3: "Yetkili Müessese", 4: "Banka" };

/** TL para kaydı: KOD 'TL' / 'TRY'; yoksa fiş SP'sinin kullandığı PARA_ID=1. */
export const TL_PARA_SQL = `ISNULL((SELECT TOP 1 PARA_ID FROM dbo.TODVZ_PARA WHERE RTRIM(UPPER(KOD)) IN ('TL','TRY') ORDER BY PARA_ID), 1)`;

/** USD para kaydı (KOD 'USD'); yoksa NULL → karşılıklar 0 çıkar. */
export const USD_PARA_SQL = `(SELECT TOP 1 PARA_ID FROM dbo.TODVZ_PARA WHERE RTRIM(UPPER(KOD))='USD' ORDER BY PARA_ID)`;
/**
 * Fişin USD kuru (F = TODVZ_FIS takma adı) — "USD karşılığı" hesabının böleni. Fiş kaydı GISE_USD_KURU'na gerçek kur yazmadığında (0 / 1) sırayla:
 * 1) fişteki USD satırının kuru (fiş o kurla kesilmiştir), 2) fiş tarihine eşit/önceki en yakın kur tablosundaki USD kuru (alışta alış, satışta satış; efektif yoksa döviz kuru). Bulunamazsa 0.
 */
export const FIS_USD_KURU_SQL = `(CASE WHEN ISNULL(F.GISE_USD_KURU,0) NOT IN (0,1) THEN F.GISE_USD_KURU ELSE ISNULL(COALESCE(
    (SELECT TOP 1 US.KUR FROM dbo.TODVZ_FIS_SATIRI US WHERE US.FIS_ID=F.FIS_ID AND US.PARA_ID=${USD_PARA_SQL} AND ISNULL(US.KUR,0)>0 ORDER BY US.SATIR_NO),
    (SELECT TOP 1 CASE WHEN F.TIP=0 THEN COALESCE(NULLIF(UK.EFEKTIF_ALIS,0),UK.DOVIZ_ALIS) ELSE COALESCE(NULLIF(UK.EFEKTIF_SATIS,0),UK.DOVIZ_SATIS) END
      FROM dbo.TODVZ_KUR UK JOIN dbo.TODVZ_KUR_TABLOSU UT ON UT.KUR_TABLOSU_ID=UK.KUR_TABLOSU_ID
      WHERE UK.PARA_ID=${USD_PARA_SQL} AND CAST(UT.TARIH AS date)<=CAST(F.TARIH AS date)
        AND (CASE WHEN F.TIP=0 THEN COALESCE(NULLIF(UK.EFEKTIF_ALIS,0),UK.DOVIZ_ALIS) ELSE COALESCE(NULLIF(UK.EFEKTIF_SATIS,0),UK.DOVIZ_SATIS) END)>0
      ORDER BY UT.TARIH DESC, UT.KUR_TABLOSU_ID DESC)),0) END)`;

/** FIS_USD_KURU_SQL'in kur tablosu adımı (F: TIP, TARIH); usdKuruCozucu az sayıda gün için bunu gün başına bir kez çalıştırır. */
const USD_TABLO_KURU_SQL = `(SELECT TOP 1 CASE WHEN F.TIP=0 THEN COALESCE(NULLIF(UK.EFEKTIF_ALIS,0),UK.DOVIZ_ALIS) ELSE COALESCE(NULLIF(UK.EFEKTIF_SATIS,0),UK.DOVIZ_SATIS) END
      FROM dbo.TODVZ_KUR UK JOIN dbo.TODVZ_KUR_TABLOSU UT ON UT.KUR_TABLOSU_ID=UK.KUR_TABLOSU_ID
      WHERE UK.PARA_ID=${USD_PARA_SQL} AND CAST(UT.TARIH AS date)<=CAST(F.TARIH AS date)
        AND (CASE WHEN F.TIP=0 THEN COALESCE(NULLIF(UK.EFEKTIF_ALIS,0),UK.DOVIZ_ALIS) ELSE COALESCE(NULLIF(UK.EFEKTIF_SATIS,0),UK.DOVIZ_SATIS) END)>0
      ORDER BY UT.TARIH DESC, UT.KUR_TABLOSU_ID DESC)`;
/**
 * FIS_USD_KURU_SQL'in hızlı karşılığı: SQL yalnızca fişin kendi alanlarını getirir (aşağıdaki kolonlar, F = TODVZ_FIS), kur tablosu adımı
 * `usdKuruCozucu` ile fiş satırı başına değil, (alış/satış, gün) çifti başına bir kez çözülür. Sonuç FIS_USD_KURU_SQL ile birebir aynıdır.
 */
export const FIS_USD_KOLON_SQL = `F.GISE_USD_KURU usdGise, F.TIP usdTip, CONVERT(char(10), CAST(F.TARIH AS date), 23) usdGun,
    (SELECT TOP 1 US.KUR FROM dbo.TODVZ_FIS_SATIRI US WHERE US.FIS_ID=F.FIS_ID AND US.PARA_ID=${USD_PARA_SQL} AND ISNULL(US.KUR,0)>0 ORDER BY US.SATIR_NO) usdSatirKur`;
/** Bu kadar (alış/satış, gün) çiftine kadar kur tablosu adımı çift başına SQL'de; fazlasında USD kur geçmişi bir kez okunup ikili aramayla eşlenir. */
const USD_GUN_SINIRI = 60;
/** FIS_USD_KOLON_SQL kolonlarından fişin USD kurunu bulan fonksiyon; yardımcı kolonları silip eski sorgudaki `usdKuru` alanını yazar. */
export async function usdKuruCozucu(pool: sql.ConnectionPool, satirlar: any[]) {
  // F.TIP=0 → alış (0), diğer her şey (NULL dahil) → satış (1): FIS_USD_KURU_SQL'deki CASE ile aynı
  const tur = (r: any) => (r.usdTip != null && Number(r.usdTip) === 0 ? 0 : 1);
  const giseOf = (r: any) => (r.usdGise == null ? 0 : Number(r.usdGise));
  const ciftler = new Map<string, { tur: number; gun: string }>();
  for (const r of satirlar) { const g = giseOf(r); if ((g === 0 || g === 1) && r.usdSatirKur == null && r.usdGun != null) ciftler.set(`${tur(r)}|${r.usdGun}`, { tur: tur(r), gun: String(r.usdGun) }); }
  const tabloKuru = new Map<string, number>();
  if (ciftler.size && ciftler.size <= USD_GUN_SINIRI) {
    const liste = [...ciftler.values()], req = pool.request();
    liste.forEach((c, i) => req.input(`ut${i}`, sql.TinyInt, c.tur).input(`ug${i}`, sql.Date, c.gun));
    const r = await req.query(`SELECT F.N n, ${USD_TABLO_KURU_SQL} kur FROM (VALUES ${liste.map((_, i) => `(${i},@ut${i},@ug${i})`).join(",")}) F(N, TIP, TARIH)`);
    for (const x of r.recordset) tabloKuru.set(`${liste[Number(x.n)].tur}|${liste[Number(x.n)].gun}`, x.kur == null ? 0 : Number(x.kur));
  } else if (ciftler.size) {
    // Sıra FIS_USD_KURU_SQL'deki TOP 1 sırasıyla aynı: TARIH DESC, KUR_TABLOSU_ID DESC; kuru > 0 olmayanlar o tür için atlanır
    const r = await pool.request().query(`
      SELECT CONVERT(char(10), CAST(UT.TARIH AS date), 23) gun, COALESCE(NULLIF(UK.EFEKTIF_ALIS,0),UK.DOVIZ_ALIS) alis, COALESCE(NULLIF(UK.EFEKTIF_SATIS,0),UK.DOVIZ_SATIS) satis
      FROM dbo.TODVZ_KUR UK JOIN dbo.TODVZ_KUR_TABLOSU UT ON UT.KUR_TABLOSU_ID=UK.KUR_TABLOSU_ID
      WHERE UK.PARA_ID=${USD_PARA_SQL}
      ORDER BY UT.TARIH DESC, UT.KUR_TABLOSU_ID DESC`);
    const listeler = (["alis", "satis"] as const).map(a => r.recordset.filter((x: any) => x[a] != null && Number(x[a]) > 0).map((x: any) => ({ gun: String(x.gun), kur: Number(x[a]) })));
    for (const [k, c] of ciftler) {
      // Gün azalan sırada: "gün <= fiş günü" olan ilk kayıt ikili aramayla
      const l = listeler[c.tur]; let a = 0, b = l.length;
      while (a < b) { const o = (a + b) >> 1; if (l[o].gun > c.gun) a = o + 1; else b = o; }
      tabloKuru.set(k, a < l.length ? l[a].kur : 0);
    }
  }
  return (r: any): number => {
    const g = giseOf(r);
    const k = g !== 0 && g !== 1 ? g : r.usdSatirKur != null ? Number(r.usdSatirKur) : r.usdGun == null ? 0 : tabloKuru.get(`${tur(r)}|${r.usdGun}`) ?? 0;
    delete r.usdGise; delete r.usdSatirKur; delete r.usdTip; delete r.usdGun;
    r.usdKuru = k;
    return k;
  };
}

/**
 * Kur tablosu seçen alt sorgu (KUR_TABLOSU_ID): `t` gününe eşit / önceki en yakın tablo; `sonraki` ise o gün tablo yoksa SONRAKİ ilk tablonun günü, sonrası da yoksa
 * önceki en yakın gün (aynı günde birden çok tablo varsa en son girilen). `tur` verilirse yalnız o türdeki tablolar. `t` SQL ifadesidir (ör. "@t").
 * "Sonraki" kuralı eski yönetici raporlarının (FİRMA VARLIKLARI, KÂR / ZARAR, LONG / SHORT) günün / kapanışın kurudur: Pazar ya da tatil günü tablo yoksa
 * pazartesinin kuru kullanılır (kullanıcı kararı 24.11.2026; eski yordamlarla doğrulandı). Devir kuru her zaman önceki en yakın tablodur.
 */
export const kurTablosuSql = (t: string, o: { sonraki?: boolean; tur?: string } = {}) => {
  const tx = (a: string) => (o.tur ? ` AND ${a}.TUR=${o.tur}` : "");
  if (!o.sonraki) return `(SELECT TOP 1 T.KUR_TABLOSU_ID FROM dbo.TODVZ_KUR_TABLOSU T WHERE CAST(T.TARIH AS date)<=${t}${tx("T")} ORDER BY T.TARIH DESC, T.KUR_TABLOSU_ID DESC)`;
  const gun = `ISNULL((SELECT MIN(CAST(X.TARIH AS date)) FROM dbo.TODVZ_KUR_TABLOSU X WHERE CAST(X.TARIH AS date)>=${t}${tx("X")}),
      (SELECT MAX(CAST(X.TARIH AS date)) FROM dbo.TODVZ_KUR_TABLOSU X WHERE CAST(X.TARIH AS date)<=${t}${tx("X")}))`;
  return `(SELECT TOP 1 T.KUR_TABLOSU_ID FROM dbo.TODVZ_KUR_TABLOSU T WHERE CAST(T.TARIH AS date)=${gun}${tx("T")} ORDER BY T.TARIH DESC, T.KUR_TABLOSU_ID DESC)`;
};

/**
 * Kur tablosu: kurTuru 0 = anlık gişe (en son), 2 = saklanan (kurTarihi'ne eşit/önceki en yakın gün; `secenek.sonraki` ile o gün tablo yoksa sonraki ilk
 * tablo — kurTablosuSql). Anlık gişe kuru seçimi değişmez.
 */
export async function kurCoz(pool: sql.ConnectionPool, p: RaporParametreler, secenek: { sonraki?: boolean } = {}) {
  const tur = p.kurTuru === 2 ? 2 : 0;
  const ikisi = p.kurAlani === "ikisi";
  // Eski raporlar efektif kuru kullanır (SODVZCR_* yordamları EFEKTIF_ALIS / EFEKTIF_SATIS döndürür); efektif girilmemişse döviz kuruna düşülür
  const alan = p.kurAlani === "satis" ? "COALESCE(NULLIF(EFEKTIF_SATIS,0),DOVIZ_SATIS)" : "COALESCE(NULLIF(EFEKTIF_ALIS,0),DOVIZ_ALIS)";
  const req = pool.request().input("tur", sql.TinyInt, tur).input("t", sql.Date, p.kurTarihi || p.tarih || null);
  const sonraki = !!secenek.sonraki && tur === 2 && !!(p.kurTarihi || p.tarih);
  const res = await req.query(sonraki
    ? `SELECT T.KUR_TABLOSU_ID id, T.TARIH tarih FROM dbo.TODVZ_KUR_TABLOSU T WHERE T.KUR_TABLOSU_ID=${kurTablosuSql("@t", { sonraki: true, tur: "2" })};`
    : `
    SELECT TOP 1 T.KUR_TABLOSU_ID id, T.TARIH tarih FROM dbo.TODVZ_KUR_TABLOSU T
    WHERE T.TUR=@tur AND (@tur=0 OR @t IS NULL OR CAST(T.TARIH AS date)<=@t)
    ORDER BY T.TARIH DESC, T.KUR_TABLOSU_ID DESC;`);
  const tablo = res.recordset[0];
  const kurlar = new Map<number, number>(), satisKurlari = new Map<number, number>();
  if (tablo) {
    const k = await pool.request().input("id", sql.Int, tablo.id).query(`SELECT PARA_ID, ${alan} kur, COALESCE(NULLIF(EFEKTIF_SATIS,0),DOVIZ_SATIS) satis, PARITE FROM dbo.TODVZ_KUR WHERE KUR_TABLOSU_ID=@id`);
    for (const r of k.recordset) { kurlar.set(Number(r.PARA_ID), Number(r.kur) || 0); satisKurlari.set(Number(r.PARA_ID), Number(r.satis) || 0); }
  }
  const tlId = Number((await pool.request().query(`SELECT ${TL_PARA_SQL} id`)).recordset[0]?.id || 1);
  kurlar.set(tlId, 1); satisKurlari.set(tlId, 1);
  const aciklama = tablo
    ? `Kur: ${tur === 0 ? "anlık gişe kuru" : "saklanan kur"} (${ikisi ? "efektif alış + satış" : p.kurAlani === "satis" ? "efektif satış" : "efektif alış"}, tablo tarihi ${new Date(tablo.tarih).toLocaleDateString("tr-TR")})`
    : "Kur tablosu bulunamadı; TL karşılıkları 0 gösterildi.";
  /** kurlar: seçilen alan (ikisi → alış); satisKurlari: satış kuru (ikisi seçilince ek kolonlar) */
  return { kurlar, satisKurlari, ikisi, tlId, aciklama };
}

/** Bir önceki gün (YYYY-AA-GG) — "devir" = dönem başından önceki günün kapanışı */
export const gunOnce = (gun: string) => { const d = new Date(`${gun}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };
/**
 * Verilen tarihe eşit/önceki en yakın kur tablosundaki efektif alış kurları (efektif yoksa döviz alış); TL = 1. Devir / kapanış değerlemeleri için (eski yordamlardaki
 * DEVIR_* / MEVCUT_* / KAPANIS kurları). `secenek.sonraki`: o gün tablo yoksa sonraki ilk tablo (yönetici raporlarında kapanış / mevcut günü — kurTablosuSql).
 */
export async function kurTarihte(pool: sql.ConnectionPool, tarih: string, secenek: { sonraki?: boolean } = {}) {
  const r = await pool.request().input("t", sql.Date, tarih).query(`
    SELECT K.PARA_ID id, COALESCE(NULLIF(K.EFEKTIF_ALIS,0),K.DOVIZ_ALIS) kur FROM dbo.TODVZ_KUR K
    WHERE K.KUR_TABLOSU_ID=${kurTablosuSql("@t", secenek)}`);
  const m = new Map<number, number>(r.recordset.map((x: any) => [Number(x.id), Number(x.kur) || 0]));
  m.set(Number((await pool.request().query(`SELECT ${TL_PARA_SQL} id`)).recordset[0]?.id || 1), 1);
  return m;
}

/** kurTarihte'nin çok günlük hali: her gün için aynı harita, ama gün başına sorgu yerine tek sorgu (1000 günlük parçalar). YYYY-AA-GG olmayan gün kurTarihte'ye düşer. */
export async function kurTarihlerde(pool: sql.ConnectionPool, gunler: Iterable<string>) {
  const sonuc = new Map<string, Map<number, number>>();
  const tumu = [...new Set(gunler)];
  const gecerli = tumu.filter(g => /^\d{4}-\d{2}-\d{2}$/.test(g));
  for (const g of tumu) if (!gecerli.includes(g)) sonuc.set(g, await kurTarihte(pool, g));
  if (!gecerli.length) return sonuc;
  const tlId = Number((await pool.request().query(`SELECT ${TL_PARA_SQL} id`)).recordset[0]?.id || 1);
  for (let i = 0; i < gecerli.length; i += 1000) {
    const parca = gecerli.slice(i, i + 1000);
    const req = pool.request();
    parca.forEach((g, j) => req.input(`g${j}`, sql.Date, g));
    const r = await req.query(`
      SELECT G.n, K.PARA_ID id, COALESCE(NULLIF(K.EFEKTIF_ALIS,0),K.DOVIZ_ALIS) kur
      FROM (VALUES ${parca.map((_, j) => `(${j},@g${j})`).join(",")}) G(n, t)
      CROSS APPLY (SELECT TOP 1 T.KUR_TABLOSU_ID FROM dbo.TODVZ_KUR_TABLOSU T WHERE CAST(T.TARIH AS date)<=G.t ORDER BY T.TARIH DESC, T.KUR_TABLOSU_ID DESC) X
      JOIN dbo.TODVZ_KUR K ON K.KUR_TABLOSU_ID=X.KUR_TABLOSU_ID`);
    const haritalar = parca.map(() => new Map<number, number>());
    for (const x of r.recordset) haritalar[Number(x.n)].set(Number(x.id), Number(x.kur) || 0);
    parca.forEach((g, j) => { haritalar[j].set(tlId, 1); sonuc.set(g, haritalar[j]); });
  }
  return sonuc;
}

/** Seçilen (hedef) paraya çevrim: TL karşılığı ÷ hedef paranın kuru; hedef boş ya da TL ise TL karşılığının kendisi. Eski raporlardaki SECILEN_* alanlarının karşılığı. */
export async function hedefPara(pool: sql.ConnectionPool, p: RaporParametreler, kur: { kurlar: Map<number, number>; tlId: number }) {
  const id = p.hedefParaId && p.hedefParaId !== kur.tlId ? p.hedefParaId : kur.tlId;
  const kod = String((await pool.request().input("id", sql.Int, id).query(`SELECT RTRIM(KOD) kod FROM dbo.TODVZ_PARA WHERE PARA_ID=@id`)).recordset[0]?.kod || "TL");
  const bolen = id === kur.tlId ? 1 : kur.kurlar.get(id) ?? 0;
  return { id, kod, cevir: (tl: number) => (bolen > 0 ? tl / bolen : 0), aciklama: `Karşılık parası: ${kod}` };
}

export function sinirla(satirlar: any[], tanim: RaporTanim, filtreOzeti: string, ekDipnot?: string, ozetSatirlar?: Record<string, any>[]): RaporSonucVeri {
  const sinir = tanim.ustSinir || RAPOR_UST_SINIR;
  // Kayıt sayısı ve üst sınır yalnız veri satırlarıyla (Döviz / Kuyum alt başlık satırları sayılmaz)
  const kayit = satirlar.filter(s => s?._stil !== "baslik").length;
  if (kayit > sinir) return { satirlar: [], filtreOzeti, ekDipnot, sinirAsildi: true, toplamKayit: kayit };
  // Hesap açıklamaları basılmaz (kullanıcı kararı 19.09.2026: eski raporlardaki gibi sade çıktı); not yalnızca rapor boşken, nedenini söylemek için gösterilir
  return { satirlar, filtreOzeti, ekDipnot: kayit ? undefined : ekDipnot, toplamKayit: kayit, ...(ozetSatirlar?.length ? { ozetSatirlar } : {}) };
}

export const aralikOzeti = (p: RaporParametreler) => `${tarihTr(p.baslangic)} – ${tarihTr(p.bitis)}`;

/** Ortak filtre parçaları: cari kod aralığı, vezne kod aralığı, para listesi. Parametreler request'e eklenir, SQL parçası döner. */
export function filtreler(req: sql.Request, p: RaporParametreler, alias: { cari?: string; vezne?: string; para?: string }) {
  const parcalar: string[] = [];
  if (alias.cari) {
    req.input("cbas", sql.VarChar(50), p.cariBaslangic?.trim() || null).input("cbit", sql.VarChar(50), p.cariBitis?.trim() || null).input("cari", sql.Int, p.cariKartId || null);
    parcalar.push(`(@cari IS NULL OR ${alias.cari}.CARI_KART_ID=@cari)`, `(@cbas IS NULL OR RTRIM(${alias.cari}.KOD)>=@cbas)`, `(@cbit IS NULL OR RTRIM(${alias.cari}.KOD)<=@cbit)`);
    const cids = (p.cariIdler || []).filter(n => Number.isInteger(n) && n > 0);
    if (p.cariSonId) {
      // Son kod seçili: ilk koddaki seçimin en küçük kodundan son koda kadar aralık; ilk kod boşsa baştan son koda kadar
      req.input("cson", sql.Int, p.cariSonId);
      cids.forEach((id, i) => req.input(`ci${i}`, sql.Int, id));
      const ilkKod = cids.length ? `(SELECT MIN(RTRIM(KOD)) FROM dbo.TODVZ_CARI_KART WHERE CARI_KART_ID IN (${cids.map((_, i) => `@ci${i}`).join(",")}))` : "''";
      parcalar.push(`RTRIM(${alias.cari}.KOD) BETWEEN ${ilkKod} AND (SELECT RTRIM(KOD) FROM dbo.TODVZ_CARI_KART WHERE CARI_KART_ID=@cson)`);
    } else {
      cids.forEach((id, i) => req.input(`cl${i}`, sql.Int, id));
      if (cids.length) parcalar.push(`${alias.cari}.CARI_KART_ID IN (${cids.map((_, i) => `@cl${i}`).join(",")})`);
    }
    // Cari sınırlaması: kullanıcı yalnız izinli carileri görür / yasaklı carileri göremez — Cari Kart ve Cari Hareket ekranlarıyla aynı kural (#16).
    // Carisi olmayan satır (perakende / döviz müşteri fişi; cari LEFT JOIN ile bağlı raporlar: Fiş Listeleme, Barkodlu Altın Satış, POS ekstresi)
    // sınırlamanın konusu değildir, gizlenmez: NULL IN / NOT IN bilinmez döndüğü için önceden bu satırlar da düşüyordu. Cariyle INNER JOIN
    // kuran cari raporlarında NULL satır olmadığından etkisi yoktur.
    if (p.cariSinir && (p.cariSinir.tip === 1 || p.cariSinir.tip === 2)) {
      const sids = (p.cariSinir.idler || []).filter(n => Number.isInteger(n) && n > 0);
      const kolon = `${alias.cari}.CARI_KART_ID`;
      if (p.cariSinir.tip === 1) parcalar.push(sids.length ? `(${kolon} IS NULL OR ${kolon} IN (${sids.join(",")}))` : `${kolon} IS NULL`);
      else if (sids.length) parcalar.push(`(${kolon} IS NULL OR ${kolon} NOT IN (${sids.join(",")}))`);
    }
  }
  if (alias.vezne) {
    req.input("vbas", sql.VarChar(50), p.vezneBaslangic?.trim() || null).input("vbit", sql.VarChar(50), p.vezneBitis?.trim() || null).input("v", sql.Int, p.vezneId || null);
    parcalar.push(`(@v IS NULL OR ${alias.vezne}.VEZNE_ID=@v)`, `(@vbas IS NULL OR RTRIM(${alias.vezne}.KOD)>=@vbas)`, `(@vbit IS NULL OR RTRIM(${alias.vezne}.KOD)<=@vbit)`);
    const vids = (p.vezneIdler || []).filter(n => Number.isInteger(n) && n > 0);
    if (vids.length && p.vezneSonId) {
      req.input("vilk", sql.Int, vids[0]).input("vson", sql.Int, p.vezneSonId);
      parcalar.push(`RTRIM(${alias.vezne}.KOD) BETWEEN (SELECT RTRIM(KOD) FROM dbo.TODVZ_VEZNE WHERE VEZNE_ID=@vilk) AND (SELECT RTRIM(KOD) FROM dbo.TODVZ_VEZNE WHERE VEZNE_ID=@vson)`);
    } else {
      vids.forEach((id, i) => req.input(`vl${i}`, sql.Int, id));
      if (vids.length) parcalar.push(`${alias.vezne}.VEZNE_ID IN (${vids.map((_, i) => `@vl${i}`).join(",")})`);
    }
  }
  if (alias.para) {
    req.input("para", sql.Int, p.paraId || null);
    const ids = (p.paraIdler || []).filter(n => Number.isInteger(n) && n > 0);
    parcalar.push(`(@para IS NULL OR ${alias.para}=@para)`);
    if (ids.length && p.paraSonId) {
      req.input("pilk", sql.Int, ids[0]).input("pson", sql.Int, p.paraSonId);
      parcalar.push(`${alias.para} IN (SELECT PARA_ID FROM dbo.TODVZ_PARA WHERE RTRIM(KOD) BETWEEN (SELECT RTRIM(KOD) FROM dbo.TODVZ_PARA WHERE PARA_ID=@pilk) AND (SELECT RTRIM(KOD) FROM dbo.TODVZ_PARA WHERE PARA_ID=@pson))`);
    } else {
      ids.forEach((id, i) => req.input(`pl${i}`, sql.Int, id));
      if (ids.length) parcalar.push(`${alias.para} IN (${ids.map((_, i) => `@pl${i}`).join(",")})`);
    }
  }
  return parcalar.length ? " AND " + parcalar.join(" AND ") : "";
}
/** Para seçimi kümesi (paraIdler; paraSonId varsa ilk → son KOD aralığı). null = tümü. FIRVAR1/VEZBAK1 JS süzmesi için. */
export async function paraKumesi(pool: sql.ConnectionPool, p: RaporParametreler): Promise<Set<number> | null> {
  const ids = (p.paraIdler || []).filter(n => Number.isInteger(n) && n > 0);
  if (!ids.length) return null;
  if (!p.paraSonId) return new Set(ids);
  const r = await pool.request().input("pilk", sql.Int, ids[0]).input("pson", sql.Int, p.paraSonId).query(
    `SELECT PARA_ID FROM dbo.TODVZ_PARA WHERE RTRIM(KOD) BETWEEN (SELECT RTRIM(KOD) FROM dbo.TODVZ_PARA WHERE PARA_ID=@pilk) AND (SELECT RTRIM(KOD) FROM dbo.TODVZ_PARA WHERE PARA_ID=@pson)`);
  return new Set(r.recordset.map((x: any) => Number(x.PARA_ID)));
}
export const ozetEk = (p: RaporParametreler) => [
  p.cariKartId ? "Seçili cari" : p.cariIdler?.length ? (p.cariSonId ? "Cari aralığı" : `${p.cariIdler.length} cari`) : p.cariBaslangic || p.cariBitis ? `Cari ${p.cariBaslangic || "…"} → ${p.cariBitis || "…"}` : "",
  p.vezneId ? "Seçili vezne" : p.vezneIdler?.length ? (p.vezneSonId ? "Vezne aralığı" : `${p.vezneIdler.length} vezne`) : p.vezneBaslangic || p.vezneBitis ? `Vezne ${p.vezneBaslangic || "…"} → ${p.vezneBitis || "…"}` : "",
  p.paraId ? "Seçili para" : p.paraIdler?.length ? (p.paraSonId ? "Para aralığı" : `${p.paraIdler.length} para`) : "",
].filter(Boolean).map(x => " · " + x).join("");

/**
 * Vezne bakiyeleri (tarih dahil) — Vezne Hareket Listesi ile aynı kaynak (`kaynak.ts` vezneHareketleriSql): döviz fişi, sarraf fişi, vezne transferi,
 * nakit cari hareket, kasa hesap hareketi (+ KDV), emanet dekontu. Eski SODVZCR_VEZNE_BAKIYE_TARIH_BAZLI ile aynı kapsam (bkz. docs/rapor-denetim.md).
 * `acilisSonu` verilirse yıl sonu devrinin bu güne kadar (dahil) tarihli açılış kayıtları da sayılır: dönem başı pozisyonu (Kâr / Zarar devri) 01.01
 * tarihli açılışı, dönem 01.01'de başlasa da devir sayar (docs/DEVIR_YOL_HARITASI.md S29).
 */
export async function vezneBakiyeleri(pool: sql.ConnectionPool, tarih: string, p?: RaporParametreler, acilisSonu?: string) {
  const d = await belgeTablolari(pool);
  const req = pool.request().input("t", sql.Date, tarih);
  const acilis = acilisSonu && d.devirAcilis ? (req.input("as", sql.Date, acilisSonu), ` OR (${vezneDevirAcilisi(d)} AND CAST(H.tarih AS date)<=@as)`) : "";
  const f = p ? filtreler(req, p, { vezne: "V" }) : "";
  const res = await req.query(`
    ;WITH H (${VEZNE_HAREKET_KOLONLARI}) AS (
     ${vezneHareketleriSql(d)}
    )
    SELECT H.vezneId, RTRIM(ISNULL(V.KOD,'')) vezneKod, RTRIM(ISNULL(V.AD,'')) vezneAd, H.paraId,
      RTRIM(ISNULL(P.KOD,'')) paraKod, RTRIM(ISNULL(P.AD,'')) paraAd, ISNULL(P.SIRA_NO,99) siraNo, SUM(ISNULL(H.giris,0)-ISNULL(H.cikis,0)) miktar
    FROM H LEFT JOIN dbo.TODVZ_VEZNE V ON V.VEZNE_ID=H.vezneId LEFT JOIN dbo.TODVZ_PARA P ON P.PARA_ID=H.paraId
    WHERE (CAST(H.tarih AS date)<=@t${acilis}) ${f}
    GROUP BY H.vezneId, V.KOD, V.AD, H.paraId, P.KOD, P.AD, P.SIRA_NO
    ORDER BY V.KOD, ISNULL(P.SIRA_NO,99), P.KOD;`);
  return res.recordset as { vezneId: number; vezneKod: string; vezneAd: string; paraId: number; paraKod: string; paraAd: string; siraNo: number; miktar: number }[];
}
export const VEZNE_BAKIYE_DIPNOT = "Bakiye hesabı: seçilen tarihe kadar vezneyi etkileyen tüm hareketler toplanır — döviz fişleri (bankadan ödenen TL ödemesi ve satırlar hariç), sarraf fişleri (ürün satırları ve vezneden yapılan ödemeler), perakende fişleri (barkodsuz satırlar ve vezneden tahsilat), barkodlu ürün tanımları (ayar stoğundan düşüş), vezne transferleri (alan +, veren −), nakit cari hareketler (alacak giriş, borç çıkış), kasa hesap hareketleri (KDV TL'ye; fişlerin işçilik kayıtları hariç), emanet dekontları (alma giriş, verme çıkış) ve bakiye düzeltmeleri (Vezne İzleme'den elle yapılan değişiklikler ve açılış farkı).";

