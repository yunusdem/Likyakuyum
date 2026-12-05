import sql from "mssql";

/**
 * Para ayrımı (kullanıcı kararı 05.11.2026, docs/SEKTORLU_RAPORLAR_YOL_HARITASI.md K11): para bazlı tablolarda paralar
 * "Döviz" / "Kuyum" / "Ticari" başlıkları altında gösterilir. Yalnız başlık eklenir; rakam, toplam ve formül değişmez.
 * Kullanım: docs/RAPOR_ESITLEME_UYGULAMA.md 1.6.
 */

export type ParaGrubu = "doviz" | "kuyum" | "ticari";
export const PARA_GRUP_ADI: Record<ParaGrubu, string> = { doviz: "Döviz", kuyum: "Kuyum", ticari: "Ticari" };
const SIRA: Record<ParaGrubu, number> = { doviz: 0, kuyum: 1, ticari: 2 };

/**
 * Para kuyum (altın / gümüş / ziynet) parası mı? Para kartındaki ürün tipi altın ayarlarında 0 kalabildiği için (22 / 14 / 18 ayar kartları)
 * has oranı, kod ve ad da okunur. Saf fonksiyon.
 */
export function kuyumParasiMi(x: { kod: string; ad: string; hasOrani?: number; urunTipi?: number | null }): boolean {
  const kod = String(x.kod || "").trim().toLocaleUpperCase("tr"), metin = `${kod} ${String(x.ad || "").toLocaleUpperCase("tr")}`;
  const ut = x.urunTipi == null ? 0 : Number(x.urunTipi);
  return ut === 1 || ut === 2 || ut === 3 || (Number(x.hasOrani) || 0) > 0 || kod === "HAS"
    || /ALTIN|AYAR|G[ÜU]M[ÜU][ŞS]|[ÇC]EYREK|YARIM|Z[İI]YNET|CUMHUR|RE[ŞS]AT|B[İI]LEZ[İI]K/.test(metin);
}

export function gumusParasiMi(x: { kod?: string; ad?: string; urunTipi?: number | null }): boolean {
  const ut = x.urunTipi == null ? 0 : Number(x.urunTipi);
  if (ut === 2) return true;
  const kod = String(x.kod || "").trim().toLocaleUpperCase("tr");
  const metin = `${kod} ${String(x.ad || "").trim().toLocaleUpperCase("tr")}`;
  return (
    kod === "XAG" ||
    kod === "AG" ||
    kod === "GMS" ||
    kod === "GUMUS" ||
    kod === "GÜMÜŞ" ||
    kod === "HGM" ||
    kod === "HGMS" ||
    kod === "HASGUMUS" ||
    /G[ÜU]M[ÜU][ŞS]|SILVER/.test(metin)
  );
}

export interface ParaGrupBilgisi {
  kuyumIdler: Set<number>;
  /** Büyük harfli, kırpılmış para kodları */
  kuyumKodlar: Set<string>;
  gumusIdler: Set<number>;
  gumusKodlar: Set<string>;
  /** Satırın para grubu: `paraId` ya da `paraKod` alanından (ticari satırlar için çağıran kendi kuralını uygular) */
  grup(x: { paraId?: any; paraKod?: any }): ParaGrubu;
  /** Satır gümüş mü? (URUN_TIPI=2, HAS_GUMUS_PARA_ID, bağlı para veya kod/ad) */
  gumusMu(x: { paraId?: any; paraKod?: any; paraAd?: any }): boolean;
}

/**
 * Kuyum paraları: para kartından (has oranı / ürün tipi / kod / ad) ve sarraf fişinde altın / gümüş / ziynet olarak işlem görmüş olanlar.
 * Yalnızca SELECT; eksik kolon / tablo (eski şema) sorun olmaz.
 */
export async function paraGrupBilgisi(pool: sql.ConnectionPool): Promise<ParaGrupBilgisi> {
  const k = (await pool.request().query(`SELECT
    CASE WHEN COL_LENGTH('dbo.TODVZ_PARA','HAS_ORANI') IS NULL THEN 0 ELSE 1 END hasOrani,
    CASE WHEN COL_LENGTH('dbo.TODVZ_PARA','URUN_TIPI') IS NULL THEN 0 ELSE 1 END urunTipi,
    CASE WHEN COL_LENGTH('dbo.TODVZ_PARA','BAGLI_PARA_KODU') IS NULL THEN 0 ELSE 1 END bagliPara,
    CASE WHEN COL_LENGTH('dbo.TODVZ_FIRMA_TANIM','HAS_GUMUS_PARA_ID') IS NULL THEN 0 ELSE 1 END hasGumus,
    CASE WHEN COL_LENGTH('dbo.TODVZ_SARRAF_FISI_SATIRI','URUN_TIPI') IS NULL OR COL_LENGTH('dbo.TODVZ_SARRAF_FISI_SATIRI','URUN_ID') IS NULL THEN 0 ELSE 1 END sarraf`)).recordset[0] || {};
  const kuyumIdler = new Set<number>(), kuyumKodlar = new Set<string>();
  const gumusIdler = new Set<number>(), gumusKodlar = new Set<string>();
  const kodlar = new Map<number, string>();
  const r = await pool.request().query(`SELECT PARA_ID id, RTRIM(ISNULL(KOD,'')) kod, RTRIM(ISNULL(AD,'')) ad,
    ${k.hasOrani ? "ISNULL(HAS_ORANI,0)" : "0"} hasOrani, ${k.urunTipi ? "URUN_TIPI" : "NULL"} urunTipi,
    ${k.bagliPara ? "RTRIM(ISNULL(BAGLI_PARA_KODU,''))" : "''"} bagliPara FROM dbo.TODVZ_PARA`);
  const satirlar = r.recordset || [];
  for (const x of satirlar) {
    const id = Number(x.id);
    const kod = String(x.kod).trim().toLocaleUpperCase("tr");
    kodlar.set(id, kod);
    if (kuyumParasiMi({ kod: String(x.kod), ad: String(x.ad), hasOrani: Number(x.hasOrani) || 0, urunTipi: x.urunTipi })) {
      kuyumIdler.add(id);
      kuyumKodlar.add(kod);
    }
    if (gumusParasiMi({ kod: String(x.kod), ad: String(x.ad), urunTipi: x.urunTipi })) {
      gumusIdler.add(id);
      gumusKodlar.add(kod);
    }
  }
  if (k.hasGumus) {
    const g = await pool.request().query(`SELECT TOP 1 HAS_GUMUS_PARA_ID id FROM dbo.TODVZ_FIRMA_TANIM WHERE HAS_GUMUS_PARA_ID IS NOT NULL`);
    const gid = Number(g.recordset?.[0]?.id || 0);
    if (gid > 0) {
      gumusIdler.add(gid);
      kuyumIdler.add(gid);
      const kod = kodlar.get(gid);
      if (kod) { gumusKodlar.add(kod); kuyumKodlar.add(kod); }
    }
  }
  if (k.sarraf) {
    const s = await pool.request().query(`SELECT DISTINCT URUN_ID id, URUN_TIPI tip FROM dbo.TODVZ_SARRAF_FISI_SATIRI WHERE URUN_TIPI IN (1,2,3) AND URUN_ID IS NOT NULL`);
    for (const x of s.recordset) {
      const id = Number(x.id);
      kuyumIdler.add(id);
      const kod = kodlar.get(id);
      if (kod) kuyumKodlar.add(kod);
      if (Number(x.tip) === 2) {
        gumusIdler.add(id);
        if (kod) gumusKodlar.add(kod);
      }
    }
  }
  // Bağlı para kodu gümüş olan paralar da gümüş grubuna girer
  for (const x of satirlar) {
    const bagli = String(x.bagliPara || "").trim().toLocaleUpperCase("tr");
    if (bagli && gumusKodlar.has(bagli)) {
      const id = Number(x.id);
      const kod = String(x.kod).trim().toLocaleUpperCase("tr");
      gumusIdler.add(id);
      if (kod) gumusKodlar.add(kod);
      kuyumIdler.add(id);
      if (kod) kuyumKodlar.add(kod);
    }
  }
  return paraGrupKur(kuyumIdler, kuyumKodlar, gumusIdler, gumusKodlar);
}

/** Hazır kümelerden bilgi nesnesi (test ve sorgu içi kullanım) */
export function paraGrupKur(
  kuyumIdler: Set<number>,
  kuyumKodlar: Set<string> = new Set(),
  gumusIdler: Set<number> = new Set(),
  gumusKodlar: Set<string> = new Set()
): ParaGrupBilgisi {
  return {
    kuyumIdler,
    kuyumKodlar,
    gumusIdler,
    gumusKodlar,
    grup: x => (x.paraId != null && kuyumIdler.has(Number(x.paraId))) || (x.paraKod != null && kuyumKodlar.has(String(x.paraKod).trim().toLocaleUpperCase("tr"))) ? "kuyum" : "doviz",
    gumusMu: x =>
      (x.paraId != null && gumusIdler.has(Number(x.paraId))) ||
      (x.paraKod != null && gumusKodlar.has(String(x.paraKod).trim().toLocaleUpperCase("tr"))) ||
      gumusParasiMi({ kod: x.paraKod != null ? String(x.paraKod) : "", ad: x.paraAd != null ? String(x.paraAd) : "" }),
  };
}

/**
 * Satırları para grubuna göre dizer ve her grubun başına başlık satırı koyar (`_stil: "baslik"`; motor kalın / bantlı basar, toplamlara katmaz).
 * `bolumle`: bu alanların değeri aynı olan ardışık satırlar bir parçadır (grup anahtarları: vezne, cari …); sıralama ve başlıklar parça içinde kalır.
 * Parça içinde özgün sıra korunur (kararlı sıralama). Saf fonksiyon.
 */
export function paraBasliklariEkle<T extends Record<string, any>>(satirlar: T[], o: { grupla: (s: T) => ParaGrubu; alan: string; bolumle?: string[] }): Record<string, any>[] {
  const cikti: Record<string, any>[] = [];
  const anahtar = (s: T) => (o.bolumle || []).map(a => String(s[a] ?? "")).join("\u0001");
  let i = 0;
  while (i < satirlar.length) {
    const a = anahtar(satirlar[i]);
    const parca: T[] = [];
    while (i < satirlar.length && anahtar(satirlar[i]) === a) parca.push(satirlar[i++]);
    const sirali = parca.map((s, n) => ({ s, n, g: o.grupla(s) })).sort((x, y) => SIRA[x.g] - SIRA[y.g] || x.n - y.n);
    let acik: ParaGrubu | null = null;
    for (const x of sirali) {
      if (x.g !== acik) {
        acik = x.g;
        const b: Record<string, any> = { [o.alan]: PARA_GRUP_ADI[x.g], _baslik: PARA_GRUP_ADI[x.g], _stil: "baslik" };
        for (const al of o.bolumle || []) b[al] = x.s[al];
        cikti.push(b);
      }
      cikti.push(x.s);
    }
  }
  return cikti;
}

/**
 * Her paranın ayrı grup olduğu raporlar için (grup anahtarı = para): satırlara `paraGrupAd` yazar ve satırları Döviz → Kuyum → Ticari sırasına dizer
 * (kendi içinde sıra korunur). Tanımda `bolum: { anahtar: "paraGrupAd", baslik: "{{paraGrupAd}}", altToplam: false, herZaman: true }` kullanılır. Saf fonksiyon.
 */
export function paraGrubunaGoreSirala<T extends Record<string, any>>(satirlar: T[], grupla: (s: T) => ParaGrubu): (T & { paraGrupAd: string })[] {
  return satirlar.map((s, n) => ({ s, n, g: grupla(s) })).sort((x, y) => SIRA[x.g] - SIRA[y.g] || x.n - y.n).map(x => ({ ...x.s, paraGrupAd: PARA_GRUP_ADI[x.g] }));
}
