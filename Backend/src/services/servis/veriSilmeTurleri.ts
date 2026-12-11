import sql from "mssql";
import { getDbPool } from "../../config/mssql.config.js";
import { EVRAK_TURU_DOVIZ, EVRAK_TURU_PERAKENDE, EVRAK_TURU_SARRAF, gibeGonderildiMi } from "../../models/ebelgeGonderimKilidi.js";
import { SarrafFisSqlRepository } from "../../models/sarrafFisSql.repository.js";
import { DovizFisSqlRepository } from "../../models/dovizFisSql.repository.js";
import { PerakendeSqlRepository } from "../../models/perakendeSql.repository.js";
import { TicariSatisSqlRepository } from "../../models/ticariSatisSql.repository.js";
import { TicariIadeSqlRepository } from "../../models/ticariIadeSql.repository.js";
import { TicariGirisSqlRepository } from "../../models/ticariGirisSql.repository.js";
import { TicariFireSqlRepository, TicariSayimSqlRepository } from "../../models/ticariSayimFireSql.repository.js";
import { TicariParcalamaSqlRepository } from "../../models/ticariParcalamaSql.repository.js";
import { TicariTedarikciIadeSqlRepository } from "../../models/ticariTedarikciIadeSql.repository.js";
import { BankaService } from "../banka.service.js";
import { KasaService } from "../kasa.service.js";
import { CariHareketService } from "../cariHareket.service.js";
import { CariDekontService } from "../cariDekont.service.js";
import { VezneTransferiService } from "../vezneTransferi.service.js";
import { CariService } from "../cari.service.js";
import { DonemKilidi } from "../ticari/donemKilidi.js";
import { logger } from "../../utils/logger.js";

/**
 * Seçerek veri silmenin türleri (docs/VERI_SILME_SERVIS_YOL_HARITASI.md V1–V5, V20, V23).
 * Her tür kendi silme yolundan silinir (vezne / stok / cari etkisi orada geri alınır). Kullanıcı yetki denetimleri (kayıt erişimi,
 * sayım dönemi, kapanmış vardiya) atlanır: servis yalnız firma yöneticisine ve admine açıktır.
 * GİB'e gitmiş fiş listede kilitli gelir ve silme anında yeniden denetlenir.
 * İptal edilmiş (vezne etkisi iptalde geri alınmış) Sarraf / Perakende / Döviz fişinde yordam çağrılmaz, yalnız satırları silinir:
 * silme yordamları IPTAL'e bakmadığından vezne ikinci kez geri alınırdı.
 */

export type SilmeTur =
  | "SARRAF"
  | "DOVIZ"
  | "PERAKENDE"
  | "TICARI_SATIS"
  | "TICARI_IADE"
  | "TICARI_GIRIS"
  | "TICARI_TED_IADE"
  | "TICARI_FIRE"
  | "TICARI_SAYIM"
  | "TICARI_PARCALAMA"
  | "CARI_DEKONT"
  | "VEZNE_TRANSFER"
  | "BANKA"
  | "KASA"
  | "CARI_HAREKET"
  | "CARI_KART";

/** Türde anlamlı süzgeçler (tarih ve no her türde); ekran yalnız bunları gösterir, sunucu ötekileri yok sayar (V28) */
export type SilmeSuzgeci = "CARI" | "ISTATISTIK" | "TIP" | "VEZNE" | "IPTAL";

export interface SilmeFiltre {
  baslangic?: string | null;
  bitis?: string | null;
  cariKartId?: number | null;
  /** Cari kodu / adında geçen metin */
  cariAra?: string | null;
  no?: string | null;
  /** İstatistik kodunun Fiş Dizayn Tipi (0–3; 1 = gayri resmi). İstatistiği olmayan fiş 0 sayılır. */
  dizaynTipi?: number | null;
  istatistikId?: number | null;
  tip?: "ALIS" | "SATIS" | null;
  vezneId?: number | null;
  iptal?: "IPTAL" | "IPTALSIZ" | null;
}

/** İstek (sorgu dizesi ya da gövde) → süzgeç; yalnız tanınan alanlar, sınırlı uzunlukta */
export const silmeFiltresiOku = (q: any): SilmeFiltre => {
  const tamsayi = (v: unknown, enKucuk = 1) => (Number.isInteger(Number(v)) && v !== "" && v != null && Number(v) >= enKucuk ? Number(v) : null);
  const tarih = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const dz = tamsayi(q?.dizaynTipi, 0);
  return {
    baslangic: tarih(q?.baslangic),
    bitis: tarih(q?.bitis),
    cariKartId: tamsayi(q?.cariKartId),
    cariAra: q?.cariAra ? String(q.cariAra).slice(0, 60) : null,
    no: q?.no ? String(q.no).slice(0, 50) : null,
    dizaynTipi: dz !== null && dz <= 3 ? dz : null,
    istatistikId: tamsayi(q?.istatistikId),
    tip: q?.tip === "ALIS" || q?.tip === "SATIS" ? q.tip : null,
    vezneId: tamsayi(q?.vezneId, 0),
    iptal: q?.iptal === "IPTAL" || q?.iptal === "IPTALSIZ" ? q.iptal : null,
  };
};

export interface SilmeSatiri {
  id: number;
  tarih: string | null;
  no: string;
  cari: string;
  tutar: string;
  aciklama: string;
  /** Doluysa silinemez; nedeni */
  kilit: string | null;
}

export interface SilmeIc {
  ctx: { dbServer: string; dbName: string };
  kullaniciId: number;
}

interface TurTanimi {
  ad: string;
  /** Cari filtresi bu türde anlamlı mı */
  cariVar: boolean;
  suzgecler: SilmeSuzgeci[];
  /** sinir: en çok kaç satır (ekran listesi LISTE_SINIRI; "süzgece uyan tümü" ve cari alt kayıtları TUMU_SINIRI) */
  liste(pool: sql.ConnectionPool, f: SilmeFiltre, gib: GibTablolari, sinir?: number): Promise<SilmeSatiri[]>;
  sil(id: number, ic: SilmeIc, pool: sql.ConnectionPool): Promise<void>;
}

/** Silme sırası: bağlı belgeler önce (iade → satış, tedarikçi iadesi → giriş), cari kart en sonda */
export const SILME_SIRASI: SilmeTur[] = [
  "TICARI_IADE",
  "TICARI_SATIS",
  "TICARI_TED_IADE",
  "TICARI_GIRIS",
  "TICARI_PARCALAMA",
  "TICARI_FIRE",
  "TICARI_SAYIM",
  "SARRAF",
  "DOVIZ",
  "PERAKENDE",
  "CARI_DEKONT",
  "VEZNE_TRANSFER",
  "BANKA",
  "KASA",
  "CARI_HAREKET",
  "CARI_KART",
];

export const LISTE_SINIRI = 2000;
/** "Süzgece uyan tümünü sil" (V29) ve cari kartla birlikte silinen kayıtlar için üst sınır */
export const TUMU_SINIRI = 100_000;

// ── Ortak yardımcılar ────────────────────────────────────────────────────────

export interface GibTablolari {
  giden: boolean;
  kaynak: boolean;
}

export const gibTablolari = async (pool: sql.ConnectionPool): Promise<GibTablolari> => {
  const r = await pool.request().query(`SELECT OBJECT_ID('dbo.TODVZ_EBELGE_GIDEN','U') AS G, OBJECT_ID('dbo.TODVZ_EBELGE_KAYNAK','U') AS K`);
  return { giden: r.recordset[0]?.G != null, kaynak: r.recordset[0]?.K != null };
};

/** gibeGonderildiMi'nin küme hâli (aynı durum listeleri): satır başına 1/0 */
const gibSql = (g: GibTablolari, evrak: number, idIfade: string): string => {
  const anahtar = `'${evrak}:' + CAST(${idIfade} AS VARCHAR(20)) + ':%'`;
  const parca: string[] = [];
  if (g.giden) {
    parca.push(`EXISTS (SELECT 1 FROM dbo.TODVZ_EBELGE_GIDEN EG WITH (NOLOCK) WHERE EG.KAYNAK_FIS_ID LIKE ${anahtar}
      AND EG.GONDERIM_DURUMU IN ('GONDERILDI','KUYRUKTA','GONDERILIYOR','BELIRSIZ','ONAYLANIYOR','IPTAL_EDILIYOR','IPTAL_BELIRSIZ','IPTAL'))`);
  }
  if (g.kaynak) {
    parca.push(`EXISTS (SELECT 1 FROM dbo.TODVZ_EBELGE_KAYNAK EK WITH (NOLOCK) WHERE EK.ANAHTAR LIKE ${anahtar}
      AND EK.DURUM NOT IN ('GONDERILMEDI','HATA','ESKI_DONEM'))`);
  }
  return parca.length ? `CASE WHEN ${parca.join(" OR ")} THEN 1 ELSE 0 END` : "0";
};

const GIB_KILIDI = "GİB'e gönderilmiş; silinemez (iptali e-Belge ekranından).";

/** Tarih / cari / numara / istatistik / alış-satış / vezne / iptal süzgeci; kolon adları türe göre (verilmeyen kolonun süzgeci uygulanmaz) */
const suzgec = (
  req: sql.Request,
  f: SilmeFiltre,
  k: {
    tarih: string;
    cari?: string | string[];
    no?: string[];
    cariMetin?: string[];
    /** Ekranda no yerine kimlik gösteriliyorsa */ idKolon?: string;
    /** ISTATISTIK_ID ifadesi (kolon yoksa "NULL": dizayn tipi 0 sayılır, istatistik kodu hiçbir kayda uymaz) */ istatistik?: string;
    /** TIP kolonu (1 = satış) */ tip?: string;
    vezne?: string | string[];
    /** 0 / 1 iptal ifadesi */ iptal?: string;
  }
): string => {
  const w: string[] = ["1 = 1"];
  if (k.istatistik && f.istatistikId) {
    req.input("IST", sql.Int, f.istatistikId);
    w.push(`${k.istatistik} = @IST`);
  }
  if (k.istatistik && f.dizaynTipi != null) {
    req.input("DZ", sql.Int, f.dizaynTipi);
    w.push(`ISNULL((SELECT DZI.FIS_DIZAYN_TIPI FROM dbo.TODVZ_ISTATISTIK DZI WITH (NOLOCK) WHERE DZI.ISTATISTIK_ID = ${k.istatistik}), 0) = @DZ`);
  }
  if (k.tip && f.tip) w.push(f.tip === "SATIS" ? `ISNULL(${k.tip}, 0) = 1` : `ISNULL(${k.tip}, 0) <> 1`);
  if (k.vezne && f.vezneId != null) {
    req.input("VZ", sql.Int, f.vezneId);
    const kolonlar = Array.isArray(k.vezne) ? k.vezne : [k.vezne];
    w.push(`(${kolonlar.map((c) => `${c} = @VZ`).join(" OR ")})`);
  }
  if (k.iptal && f.iptal) w.push(`${k.iptal} = ${f.iptal === "IPTAL" ? 1 : 0}`);
  if (f.baslangic) {
    req.input("BAS", sql.Date, f.baslangic);
    w.push(`${k.tarih} >= @BAS`);
  }
  if (f.bitis) {
    req.input("BIT", sql.Date, f.bitis);
    w.push(`${k.tarih} < DATEADD(DAY, 1, CAST(@BIT AS DATETIME))`);
  }
  if (f.cariKartId && k.cari) {
    req.input("CARI", sql.Int, f.cariKartId);
    const kolonlar = Array.isArray(k.cari) ? k.cari : [k.cari];
    w.push(`(${kolonlar.map((c) => `${c} = @CARI`).join(" OR ")})`);
  }
  if (f.cariAra && k.cari) {
    req.input("CARA", sql.NVarChar(80), `%${f.cariAra.trim()}%`);
    const kolonlar = Array.isArray(k.cari) ? k.cari : [k.cari];
    // Kayıtsız müşteri: fişin üstündeki ünvan (cari kart bağı yok)
    const parcalar = [
      ...kolonlar.map((c) => `${c} IN (SELECT CK.CARI_KART_ID FROM dbo.TODVZ_CARI_KART CK WITH (NOLOCK) WHERE CK.KOD LIKE @CARA OR CK.AD LIKE @CARA)`),
      ...(k.cariMetin || []).map((c) => `${c} LIKE @CARA`),
    ];
    w.push(`(${parcalar.join(" OR ")})`);
  }
  if (f.no && (k.no?.length || k.idKolon)) {
    req.input("NO", sql.NVarChar(60), `%${f.no.trim()}%`);
    const parcalar = (k.no || []).map((c) => `${c} LIKE @NO`);
    if (k.idKolon && /^\d{1,9}$/.test(f.no.trim())) {
      req.input("NOID", sql.Int, Number(f.no.trim()));
      parcalar.push(`${k.idKolon} = @NOID`);
    }
    w.push(`(${parcalar.join(" OR ")})`);
  }
  return w.join(" AND ");
};

const metin = (v: unknown): string => String(v ?? "").trim();
const tarihMetni = (v: unknown): string | null => {
  if (!v) return null;
  const d = new Date(v as any);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const para = (v: unknown, kod = "TL"): string => {
  const n = Number(v);
  if (!Number.isFinite(n) || n === 0) return "";
  return `${n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${kod}`;
};
const kolonVar = async (pool: sql.ConnectionPool, tablo: string, kolon: string): Promise<boolean> => {
  const r = await pool.request().input("t", sql.NVarChar(128), `dbo.${tablo}`).input("k", sql.NVarChar(128), kolon).query(`SELECT COL_LENGTH(@t, @k) AS L`);
  return r.recordset[0]?.L != null;
};
const tabloVar = async (pool: sql.ConnectionPool, tablo: string): Promise<boolean> => {
  const r = await pool.request().input("t", sql.NVarChar(128), `dbo.${tablo}`).query(`SELECT OBJECT_ID(@t, 'U') AS O`);
  return r.recordset[0]?.O != null;
};

const CARI_ADI = (alias: string) => `LTRIM(RTRIM(ISNULL(${alias}.KOD, ''))) + CASE WHEN ${alias}.AD IS NULL THEN '' ELSE ' ' + LTRIM(RTRIM(${alias}.AD)) END`;

/** Mobil emirden açılan fişin bağı çözülür (emrin kendisi kalır, fiş no geçmiş için durur) */
const mobilEmirBaginiCoz = async (pool: sql.ConnectionPool, fisTuru: string, id: number): Promise<void> => {
  await pool
    .request()
    .input("T", sql.VarChar(20), fisTuru)
    .input("ID", sql.Int, id)
    .query(`IF OBJECT_ID('dbo.LKY_MOBIL_EMIR','U') IS NOT NULL UPDATE dbo.LKY_MOBIL_EMIR SET FIS_ID = NULL WHERE FIS_TURU = @T AND FIS_ID = @ID`)
    .catch((e: any) => logger.warn(`[SERVIS] Mobil emir bağı çözülemedi (${fisTuru} ${id}): ${e?.message}`));
};

const iptalMi = async (pool: sql.ConnectionPool, tablo: string, pk: string, id: number): Promise<boolean | null> => {
  if (!(await kolonVar(pool, tablo, "IPTAL"))) {
    const r = await pool.request().input("ID", sql.Int, id).query(`SELECT 1 AS V FROM dbo.${tablo} WHERE ${pk} = @ID`);
    return r.recordset.length ? false : null;
  }
  const r = await pool.request().input("ID", sql.Int, id).query(`SELECT CAST(ISNULL(IPTAL, 0) AS INT) AS I FROM dbo.${tablo} WHERE ${pk} = @ID`);
  return r.recordset.length ? Number(r.recordset[0].I) === 1 : null;
};

const gibDenetle = async (pool: sql.ConnectionPool, evrak: number, id: number): Promise<void> => {
  if (await gibeGonderildiMi(pool, evrak, id)) throw new Error(GIB_KILIDI);
};

/** Satırlarıyla doğrudan silme (iptal edilmiş fiş: etkiler iptalde geri alındı) */
const satirlariylaSil = async (pool: sql.ConnectionPool, id: number, adimlar: string[]): Promise<void> => {
  await pool.request().input("ID", sql.Int, id).query(`
    SET XACT_ABORT ON;
    BEGIN TRAN;
    ${adimlar.join("\n")}
    COMMIT;`);
};

const iptalSutunu = async (pool: sql.ConnectionPool, tablo: string, alias: string): Promise<string> =>
  (await kolonVar(pool, tablo, "IPTAL")) ? `CAST(ISNULL(${alias}.IPTAL, 0) AS INT)` : "0";

// ── Türler ───────────────────────────────────────────────────────────────────

const SARRAF: TurTanimi = {
  ad: "Sarraf fişleri",
  cariVar: true,
  suzgecler: ["CARI", "ISTATISTIK", "TIP", "VEZNE", "IPTAL"],
  async liste(pool, f, gib, sinir = LISTE_SINIRI) {
    const req = pool.request();
    const iptal = await iptalSutunu(pool, "TODVZ_SARRAF_FISI", "F");
    const w = suzgec(req, f, {
      tarih: "F.TARIH",
      cari: "F.CARI_KART_ID",
      no: ["F.FIS_NO", "F.IRSALIYE_NO"],
      cariMetin: ["F.UNVAN"],
      istatistik: "F.ISTATISTIK_ID",
      tip: "F.TIP",
      vezne: "F.VEZNE_ID",
      iptal,
    });
    const r = await req.query(`
      SELECT TOP (${sinir}) F.SARRAF_FISI_ID AS ID, F.TARIH, RTRIM(ISNULL(F.FIS_NO, '')) AS NO, F.TIP,
        COALESCE(NULLIF(${CARI_ADI("C")}, ''), RTRIM(ISNULL(F.UNVAN, ''))) AS CARI,
        (SELECT SUM(S.TUTAR) FROM dbo.TODVZ_SARRAF_FISI_SATIRI S WITH (NOLOCK) WHERE S.SARRAF_FISI_ID = F.SARRAF_FISI_ID) AS TUTAR,
        ${iptal} AS IPTAL, ${gibSql(gib, EVRAK_TURU_SARRAF, "F.SARRAF_FISI_ID")} AS GIB
      FROM dbo.TODVZ_SARRAF_FISI F WITH (NOLOCK)
        LEFT JOIN dbo.TODVZ_CARI_KART C WITH (NOLOCK) ON C.CARI_KART_ID = F.CARI_KART_ID
      WHERE ${w} ORDER BY F.TARIH DESC, F.SARRAF_FISI_ID DESC`);
    return r.recordset.map((x: any) => ({
      id: x.ID,
      tarih: tarihMetni(x.TARIH),
      no: metin(x.NO),
      cari: metin(x.CARI),
      tutar: para(x.TUTAR),
      aciklama: `${Number(x.TIP) === 1 ? "Satış" : "Alış"}${Number(x.IPTAL) ? " · iptal edilmiş" : ""}`,
      kilit: Number(x.GIB) ? GIB_KILIDI : null,
    }));
  },
  async sil(id, ic, pool) {
    await gibDenetle(pool, EVRAK_TURU_SARRAF, id);
    const iptal = await iptalMi(pool, "TODVZ_SARRAF_FISI", "SARRAF_FISI_ID", id);
    if (iptal === null) throw new Error("Fiş bulunamadı (başka yerden silinmiş olabilir).");
    if (iptal) {
      await satirlariylaSil(pool, id, [
        `IF OBJECT_ID('dbo.TODVZ_URUN_OGESI_ISLEMI','U') IS NOT NULL DELETE OG FROM dbo.TODVZ_SARRAF_FISI_SATIRI S JOIN dbo.TODVZ_URUN_OGESI_ISLEMI OG ON OG.SARRAF_FISI_SATIRI_ID = S.SARRAF_FISI_SATIRI_ID WHERE S.SARRAF_FISI_ID = @ID;`,
        `DELETE FROM dbo.TODVZ_ODEME_SATIRI WHERE SARRAF_FISI_ID = @ID;`,
        `DELETE FROM dbo.TODVZ_SARRAF_FISI_SATIRI WHERE SARRAF_FISI_ID = @ID;`,
        `DELETE FROM dbo.TODVZ_SARRAF_FISI WHERE SARRAF_FISI_ID = @ID;`,
      ]);
    } else {
      await SarrafFisSqlRepository.deleteFis(id, ic.kullaniciId, ic.ctx);
    }
    await mobilEmirBaginiCoz(pool, "SARRAF", id);
  },
};

const DOVIZ: TurTanimi = {
  ad: "Döviz fişleri",
  cariVar: true,
  suzgecler: ["CARI", "ISTATISTIK", "TIP", "VEZNE", "IPTAL"],
  async liste(pool, f, gib, sinir = LISTE_SINIRI) {
    const req = pool.request();
    const iptal = await iptalSutunu(pool, "TODVZ_FIS", "F");
    const w = suzgec(req, f, {
      tarih: "F.TARIH",
      cari: "F.CARI_KART_ID",
      no: ["F.SERI_NO", "F.BELGE_NO"],
      cariMetin: ["F.UNVAN"],
      istatistik: "F.ISTATISTIK_ID",
      tip: "F.TIP",
      vezne: "F.VEZNE_ID",
      iptal,
    });
    const r = await req.query(`
      SELECT TOP (${sinir}) F.FIS_ID AS ID, F.TARIH, RTRIM(ISNULL(F.SERI_NO, '')) AS NO, RTRIM(ISNULL(F.BELGE_NO, '')) AS BELGE, F.TIP,
        COALESCE(NULLIF(${CARI_ADI("C")}, ''), RTRIM(ISNULL(F.UNVAN, ''))) AS CARI, F.TOPLAM_TUTAR AS TUTAR,
        ${iptal} AS IPTAL, ${gibSql(gib, EVRAK_TURU_DOVIZ, "F.FIS_ID")} AS GIB
      FROM dbo.TODVZ_FIS F WITH (NOLOCK)
        LEFT JOIN dbo.TODVZ_CARI_KART C WITH (NOLOCK) ON C.CARI_KART_ID = F.CARI_KART_ID
      WHERE ${w} ORDER BY F.TARIH DESC, F.FIS_ID DESC`);
    return r.recordset.map((x: any) => ({
      id: x.ID,
      tarih: tarihMetni(x.TARIH),
      no: metin(x.NO) || metin(x.BELGE),
      cari: metin(x.CARI),
      tutar: para(x.TUTAR),
      aciklama: `${Number(x.TIP) === 1 ? "Satış" : "Alış"}${Number(x.IPTAL) ? " · iptal edilmiş" : ""}`,
      kilit: Number(x.GIB) ? GIB_KILIDI : null,
    }));
  },
  async sil(id, ic, pool) {
    await gibDenetle(pool, EVRAK_TURU_DOVIZ, id);
    const iptal = await iptalMi(pool, "TODVZ_FIS", "FIS_ID", id);
    if (iptal === null) throw new Error("Fiş bulunamadı (başka yerden silinmiş olabilir).");
    // Kalıcı silme (Gayri Resmi fişteki yol, her dizayn tipinde): önce iptal etkileri (vezne, arbitraj bacakları, işçilik kaydı), sonra satırlar
    if (!iptal) await DovizFisSqlRepository.iptalEt(id, ic.ctx, ic.kullaniciId);
    await satirlariylaSil(pool, id, [
      `IF OBJECT_ID('dbo.TODVZ_FIS_ARBITRAJ','U') IS NOT NULL DELETE FROM dbo.TODVZ_FIS_ARBITRAJ WHERE FIS_ID = @ID;`,
      `IF OBJECT_ID('dbo.TODVZ_FIS_MUSTERI_RESIM','U') IS NOT NULL DELETE FROM dbo.TODVZ_FIS_MUSTERI_RESIM WHERE FIS_ID = @ID;`,
      `DELETE FROM dbo.TODVZ_FIS_SATIRI WHERE FIS_ID = @ID;`,
      `DELETE FROM dbo.TODVZ_FIS WHERE FIS_ID = @ID;`,
    ]);
    await mobilEmirBaginiCoz(pool, "DOVIZ", id);
  },
};

/** TODVZ_FATURA listesi: Perakende (FIS_KAYNAGI ≠ 1), Ticari satış (1, tip 1), Ticari iade (1, tip 2) */
const faturaListesi = async (pool: sql.ConnectionPool, f: SilmeFiltre, gib: GibTablolari, kosul: string, sinir: number): Promise<SilmeSatiri[]> => {
  const req = pool.request();
  const iptal = await iptalSutunu(pool, "TODVZ_FATURA", "F");
  // Eski veritabanlarında TODVZ_FATURA'da istatistik yok: dizayn tipi 0 sayılır
  const istatistik = (await kolonVar(pool, "TODVZ_FATURA", "ISTATISTIK_ID")) ? "F.ISTATISTIK_ID" : "NULL";
  const w = suzgec(req, f, {
    tarih: "F.TARIH",
    cari: "F.CARI_KART_ID",
    no: ["F.FATURA_NO"],
    cariMetin: ["F.ALICI_UNVAN"],
    istatistik,
    vezne: "F.VEZNE_ID",
    iptal,
  });
  const kaynak = (await kolonVar(pool, "TODVZ_FATURA", "FIS_KAYNAGI")) ? "ISNULL(F.FIS_KAYNAGI, 0)" : "0";
  const adisyon = (await tabloVar(pool, "TODVZ_ADISYON_FIS"))
    ? `CASE WHEN EXISTS (SELECT 1 FROM dbo.TODVZ_ADISYON_FIS A WITH (NOLOCK) WHERE A.FATURA_ID = F.FATURA_ID) THEN 1 ELSE 0 END`
    : "0";
  const r = await req.query(`
    SELECT TOP (${sinir}) F.FATURA_ID AS ID, F.TARIH, RTRIM(ISNULL(F.FATURA_NO, '')) AS NO,
      COALESCE(NULLIF(${CARI_ADI("C")}, ''), RTRIM(ISNULL(F.ALICI_UNVAN, ''))) AS CARI, F.GENEL_TOPLAM AS TUTAR,
      ISNULL(F.E_BELGE_DURUMU, 0) AS EBD, ${iptal} AS IPTAL, ${adisyon} AS ADISYON, ${gibSql(gib, EVRAK_TURU_PERAKENDE, "F.FATURA_ID")} AS GIB
    FROM dbo.TODVZ_FATURA F WITH (NOLOCK)
      LEFT JOIN dbo.TODVZ_CARI_KART C WITH (NOLOCK) ON C.CARI_KART_ID = F.CARI_KART_ID
    WHERE ${w} AND ${kosul.replace(/@KAYNAK/g, kaynak)} ORDER BY F.TARIH DESC, F.FATURA_ID DESC`);
  return r.recordset.map((x: any) => ({
    id: x.ID,
    tarih: tarihMetni(x.TARIH),
    no: metin(x.NO),
    cari: metin(x.CARI),
    tutar: para(x.TUTAR),
    aciklama: `${Number(x.ADISYON) ? "Adisyon fişi" : ""}${Number(x.IPTAL) ? " · iptal edilmiş" : ""}`.replace(/^ · /, ""),
    kilit: Number(x.GIB) || [1, 2].includes(Number(x.EBD)) ? GIB_KILIDI : Number(x.ADISYON) ? "Adisyon fişi; Restoran ekranından yönetilir." : null,
  }));
};

const PERAKENDE: TurTanimi = {
  ad: "Perakende fişleri",
  cariVar: true,
  suzgecler: ["CARI", "ISTATISTIK", "VEZNE", "IPTAL"],
  liste: (pool, f, gib, sinir = LISTE_SINIRI) => faturaListesi(pool, f, gib, "@KAYNAK <> 1", sinir),
  async sil(id, ic, pool) {
    await gibDenetle(pool, EVRAK_TURU_PERAKENDE, id);
    const iptal = await iptalMi(pool, "TODVZ_FATURA", "FATURA_ID", id);
    if (iptal === null) throw new Error("Fiş bulunamadı (başka yerden silinmiş olabilir).");
    if (iptal) {
      await PerakendeSqlRepository.ticariFisiDegil(pool, id);
      await satirlariylaSil(pool, id, [
        `IF OBJECT_ID('dbo.TODVZ_FATURA_ODEME','U') IS NOT NULL DELETE FROM dbo.TODVZ_FATURA_ODEME WHERE FATURA_ID = @ID;`,
        `DELETE FROM dbo.TODVZ_FATURA_SATIRI WHERE FATURA_ID = @ID;`,
        `DELETE FROM dbo.TODVZ_FATURA WHERE FATURA_ID = @ID;`,
      ]);
    } else {
      await PerakendeSqlRepository.deleteInvoice(id, ic.ctx);
    }
  },
};

/** Ticari satış / iade: kapanmış vardiyanın fişiyse vardiyaya düzeltme yazılır (Ticari ekranındaki silmeyle aynı) */
const ticariFaturaSil = async (id: number, ic: SilmeIc, pool: sql.ConnectionPool, iade: boolean): Promise<void> => {
  await gibDenetle(pool, EVRAK_TURU_PERAKENDE, id);
  const vd = await DonemKilidi.fisVardiyasi(ic.ctx, id);
  if (iade) await TicariIadeSqlRepository.sil(id, ic.ctx);
  else await TicariSatisSqlRepository.sil(id, ic.ctx);
  if (vd.kapali) {
    await DonemKilidi.vardiyaDuzeltmesiYaz(ic.ctx, {
      vezneId: vd.vezneId,
      eskiNakit: vd.nakit,
      yeniNakit: 0,
      aciklama: `${iade ? "İade " : ""}${vd.no} silindi (Servis)`,
      kullaniciId: ic.kullaniciId,
    });
  }
  await mobilEmirBaginiCoz(pool, "TICARI", id);
};

const TICARI_SATIS: TurTanimi = {
  ad: "Ticari satış fişleri",
  cariVar: true,
  suzgecler: ["CARI", "ISTATISTIK", "VEZNE", "IPTAL"],
  liste: (pool, f, gib, sinir = LISTE_SINIRI) => faturaListesi(pool, f, gib, "@KAYNAK = 1 AND ISNULL(F.FATURA_TIPI, 1) <> 2", sinir),
  sil: (id, ic, pool) => ticariFaturaSil(id, ic, pool, false),
};

const TICARI_IADE: TurTanimi = {
  ad: "Ticari iade fişleri",
  cariVar: true,
  suzgecler: ["CARI", "ISTATISTIK", "VEZNE", "IPTAL"],
  liste: (pool, f, gib, sinir = LISTE_SINIRI) => faturaListesi(pool, f, gib, "@KAYNAK = 1 AND F.FATURA_TIPI = 2", sinir),
  sil: (id, ic, pool) => ticariFaturaSil(id, ic, pool, true),
};

/** Stok belgeleri (giriş, tedarikçi iadesi, fire, sayım, parçalama): tablo yoksa liste boş */
const stokListesi = async (
  pool: sql.ConnectionPool,
  f: SilmeFiltre,
  d: { tablo: string; pk: string; no: string[]; cari?: string; tutar?: string; aciklama?: string; kilit?: string },
  sinir: number
): Promise<SilmeSatiri[]> => {
  if (!(await tabloVar(pool, d.tablo))) return [];
  const req = pool.request();
  const w = suzgec(req, f, { tarih: "T.TARIH", cari: d.cari ? `T.${d.cari}` : undefined, no: d.no.map((n) => `T.${n}`) });
  if ((f.cariKartId || f.cariAra) && !d.cari) return [];
  const r = await req.query(`
    SELECT TOP (${sinir}) T.${d.pk} AS ID, T.TARIH, RTRIM(ISNULL(T.${d.no[0]}, '')) AS NO,
      ${d.cari ? `${CARI_ADI("C")}` : "''"} AS CARI, ${d.tutar ?? "NULL"} AS TUTAR, ${d.aciklama ?? "''"} AS ACIKLAMA, ${d.kilit ?? "NULL"} AS KILIT
    FROM dbo.${d.tablo} T WITH (NOLOCK)
      ${d.cari ? `LEFT JOIN dbo.TODVZ_CARI_KART C WITH (NOLOCK) ON C.CARI_KART_ID = T.${d.cari}` : ""}
    WHERE ${w} ORDER BY T.TARIH DESC, T.${d.pk} DESC`);
  return r.recordset.map((x: any) => ({
    id: x.ID,
    tarih: tarihMetni(x.TARIH),
    no: metin(x.NO),
    cari: metin(x.CARI),
    tutar: para(x.TUTAR),
    aciklama: metin(x.ACIKLAMA),
    kilit: x.KILIT ? metin(x.KILIT) : null,
  }));
};

const TICARI_GIRIS: TurTanimi = {
  ad: "Ticari stok girişleri",
  cariVar: true,
  suzgecler: ["CARI"],
  liste: (pool, f, _gib, sinir = LISTE_SINIRI) =>
    stokListesi(pool, f, {
      tablo: "TODVZ_STOK_GIRIS",
      pk: "STOK_GIRIS_ID",
      no: ["FIS_NO", "BELGE_NO"],
      cari: "CARI_KART_ID",
      tutar: "T.GENEL_TOPLAM",
      aciklama: "RTRIM(ISNULL(T.BELGE_NO, ''))",
    }, sinir),
  // Silinince stok eksiye düşebilir; kullanıcı silmeyi seçtiği için onaylı sayılır (V6: hesaplar değişebilir)
  sil: async (id, ic) => {
    await TicariGirisSqlRepository.sil(id, true, ic.ctx);
  },
};

const TICARI_TED_IADE: TurTanimi = {
  ad: "Tedarikçiye iadeler",
  cariVar: true,
  suzgecler: ["CARI"],
  liste: (pool, f, _gib, sinir = LISTE_SINIRI) =>
    stokListesi(pool, f, { tablo: "TODVZ_STOK_TEDARIKCI_IADE", pk: "IADE_ID", no: ["IADE_NO", "BELGE_NO"], cari: "CARI_KART_ID", tutar: "T.GENEL_TOPLAM" }, sinir),
  sil: async (id, ic) => {
    await TicariTedarikciIadeSqlRepository.sil(id, ic.ctx);
  },
};

const TICARI_FIRE: TurTanimi = {
  ad: "Fire kayıtları",
  cariVar: false,
  suzgecler: [],
  liste: (pool, f, _gib, sinir = LISTE_SINIRI) =>
    stokListesi(pool, f, { tablo: "TODVZ_STOK_FIRE", pk: "FIRE_ID", no: ["FIRE_NO"], aciklama: "RTRIM(ISNULL(T.ACIKLAMA, ''))" }, sinir),
  sil: async (id, ic) => {
    await TicariFireSqlRepository.sil(id, ic.ctx);
  },
};

const TICARI_SAYIM: TurTanimi = {
  ad: "Stok sayımları",
  cariVar: false,
  suzgecler: [],
  liste: (pool, f, _gib, sinir = LISTE_SINIRI) =>
    stokListesi(pool, f, {
      tablo: "TODVZ_STOK_SAYIM",
      pk: "SAYIM_ID",
      no: ["SAYIM_NO"],
      aciklama: "CASE WHEN T.DURUM = 1 THEN 'Onaylı' ELSE 'Taslak' END",
      kilit: "CASE WHEN T.DURUM = 1 THEN 'Onaylı sayım; önce Ticari › Sayım ekranından onayı geri alın.' END",
    }, sinir),
  sil: async (id, ic) => {
    await TicariSayimSqlRepository.sil(id, ic.ctx);
  },
};

const TICARI_PARCALAMA: TurTanimi = {
  ad: "Parçalama kayıtları",
  cariVar: false,
  suzgecler: [],
  liste: (pool, f, _gib, sinir = LISTE_SINIRI) => stokListesi(pool, f, { tablo: "TODVZ_STOK_PARCALAMA", pk: "PARCALAMA_ID", no: ["PARCALAMA_NO"] }, sinir),
  sil: async (id, ic) => {
    await TicariParcalamaSqlRepository.sil(id, true, ic.ctx);
  },
};

const CARI_DEKONT: TurTanimi = {
  ad: "Cari dekontlar",
  cariVar: true,
  suzgecler: ["CARI", "VEZNE"],
  async liste(pool, f, _gib, sinir = LISTE_SINIRI) {
    const req = pool.request();
    const w = suzgec(req, f, { tarih: "D.TARIH", cari: ["D.BORCLU_ID", "D.ALACAKLI_ID"], no: ["D.ACIKLAMA"], idKolon: "D.CARI_DEKONT_ID", vezne: "D.VEZNE_ID" });
    const r = await req.query(`
      SELECT TOP (${sinir}) D.CARI_DEKONT_ID AS ID, D.TARIH, RTRIM(ISNULL(D.ACIKLAMA, '')) AS ACIKLAMA,
        ${CARI_ADI("B")} AS BORCLU, ${CARI_ADI("A")} AS ALACAKLI,
        STUFF((SELECT ';' + CONVERT(VARCHAR(40), CAST(S.MEBLAG AS DECIMAL(19, 4))) + '|' + RTRIM(ISNULL(P.KOD, ''))
          FROM dbo.TODVZ_CARI_DEKONT_SATIRI S WITH (NOLOCK) LEFT JOIN dbo.TODVZ_PARA P WITH (NOLOCK) ON P.PARA_ID = S.PARA_ID
          WHERE S.CARI_DEKONT_ID = D.CARI_DEKONT_ID ORDER BY S.TIP, S.SATIR_NO FOR XML PATH('')), 1, 1, '') AS SATIRLAR
      FROM dbo.TODVZ_CARI_DEKONT D WITH (NOLOCK)
        LEFT JOIN dbo.TODVZ_CARI_KART B WITH (NOLOCK) ON B.CARI_KART_ID = D.BORCLU_ID
        LEFT JOIN dbo.TODVZ_CARI_KART A WITH (NOLOCK) ON A.CARI_KART_ID = D.ALACAKLI_ID
      WHERE ${w} ORDER BY D.TARIH DESC, D.CARI_DEKONT_ID DESC`);
    return r.recordset.map((x: any) => ({
      id: x.ID,
      tarih: tarihMetni(x.TARIH),
      no: String(x.ID),
      cari: [metin(x.BORCLU), metin(x.ALACAKLI)].filter(Boolean).join(" → "),
      tutar: String(x.SATIRLAR || "")
        .split(";")
        .map((p) => p.split("|"))
        .map(([m, k]) => para(m, k || ""))
        .filter(Boolean)
        .slice(0, 3)
        .join(", "),
      aciklama: metin(x.ACIKLAMA),
      kilit: null,
    }));
  },
  sil: async (id, ic) => {
    await CariDekontService.deleteDekont(id, ic.kullaniciId, true, ic.ctx);
  },
};

const VEZNE_TRANSFER: TurTanimi = {
  ad: "Vezne transferleri",
  cariVar: false,
  suzgecler: ["VEZNE"],
  async liste(pool, f, _gib, sinir = LISTE_SINIRI) {
    if (f.cariKartId || f.cariAra) return [];
    const req = pool.request();
    const w = suzgec(req, f, { tarih: "T.TARIH", no: ["T.REF_NO"], vezne: ["T.ALAN_VEZNE_ID", "T.VEREN_VEZNE_ID"] });
    const r = await req.query(`
      SELECT TOP (${sinir}) T.VEZNE_TRANSFERI_ID AS ID, T.TARIH, RTRIM(ISNULL(CAST(T.REF_NO AS NVARCHAR(40)), '')) AS NO,
        RTRIM(ISNULL(VV.AD, '')) + ' → ' + RTRIM(ISNULL(VA.AD, '')) AS YON, RTRIM(ISNULL(T.ACIKLAMA, '')) AS ACIKLAMA
      FROM dbo.TODVZ_VEZNE_TRANSFERI T WITH (NOLOCK)
        LEFT JOIN dbo.TODVZ_VEZNE VA WITH (NOLOCK) ON VA.VEZNE_ID = T.ALAN_VEZNE_ID
        LEFT JOIN dbo.TODVZ_VEZNE VV WITH (NOLOCK) ON VV.VEZNE_ID = T.VEREN_VEZNE_ID
      WHERE ${w} ORDER BY T.TARIH DESC, T.VEZNE_TRANSFERI_ID DESC`);
    return r.recordset.map((x: any) => ({
      id: x.ID,
      tarih: tarihMetni(x.TARIH),
      no: metin(x.NO),
      cari: metin(x.YON),
      tutar: "",
      aciklama: metin(x.ACIKLAMA),
      kilit: null,
    }));
  },
  sil: async (id, ic) => {
    await VezneTransferiService.deleteTransfer(id, ic.kullaniciId, true, ic.ctx);
  },
};

const BANKA: TurTanimi = {
  ad: "Banka hareketleri",
  cariVar: true,
  suzgecler: ["CARI", "VEZNE"],
  async liste(pool, f, _gib, sinir = LISTE_SINIRI) {
    const req = pool.request();
    const w = suzgec(req, f, { tarih: "H.TARIH", cari: "H.CARI_KART_ID", no: ["H.BELGE_NO"], vezne: "H.VEZNE_ID" });
    const ebanka = (await tabloVar(pool, "TODVZ_EBANKA_HAREKET"))
      ? `CASE WHEN EXISTS (SELECT 1 FROM dbo.TODVZ_EBANKA_HAREKET E WITH (NOLOCK) WHERE E.BANKA_HAREKET_ID = H.BANKA_HAREKET_ID) THEN 1 ELSE 0 END`
      : "0";
    const r = await req.query(`
      SELECT TOP (${sinir}) H.BANKA_HAREKET_ID AS ID, H.TARIH, RTRIM(ISNULL(H.BELGE_NO, '')) AS NO, ${CARI_ADI("C")} AS CARI,
        RTRIM(ISNULL(B.HESAP_ADI, '')) AS BANKA, (SELECT SUM(S.TUTAR_TL) FROM dbo.TODVZ_BANKA_HAREKET_SATIRI S WITH (NOLOCK) WHERE S.BANKA_HAREKET_ID = H.BANKA_HAREKET_ID) AS TUTAR,
        ${ebanka} AS EBANKA
      FROM dbo.TODVZ_BANKA_HAREKET H WITH (NOLOCK)
        LEFT JOIN dbo.TODVZ_CARI_KART C WITH (NOLOCK) ON C.CARI_KART_ID = H.CARI_KART_ID
        LEFT JOIN dbo.TODVZ_BANKA B WITH (NOLOCK) ON B.BANKA_ID = H.BANKA_ID
      WHERE ${w} ORDER BY H.TARIH DESC, H.BANKA_HAREKET_ID DESC`);
    return r.recordset.map((x: any) => ({
      id: x.ID,
      tarih: tarihMetni(x.TARIH),
      no: metin(x.NO),
      cari: metin(x.CARI),
      tutar: para(x.TUTAR),
      aciklama: [metin(x.BANKA), Number(x.EBANKA) ? "e-Banka'dan aktarıldı (silinince yeniden aktarılır)" : ""].filter(Boolean).join(" · "),
      kilit: null,
    }));
  },
  async sil(id, ic, pool) {
    // e-Banka'dan aktarılmış hareket: silmede "aktarılmayacak" (2) işaretlenir; servis silmesinde yeniden aktarılsın diye bekliyor (0) yapılır (V22)
    const ebanka = await tabloVar(pool, "TODVZ_EBANKA_HAREKET");
    const bagli: string[] = ebanka
      ? (await pool.request().input("ID", sql.Int, id).query(`SELECT CAST(VOMSIS_ID AS VARCHAR(30)) AS V FROM dbo.TODVZ_EBANKA_HAREKET WHERE BANKA_HAREKET_ID = @ID`)).recordset.map((x: any) => x.V)
      : [];
    await BankaService.deleteHareket(id, ic.kullaniciId, ic.ctx);
    if (bagli.length) {
      await pool.request().query(`UPDATE dbo.TODVZ_EBANKA_HAREKET SET AKTARIM_DURUMU = 0, BANKA_HAREKET_ID = NULL WHERE VOMSIS_ID IN (${bagli.map((v) => Number(v)).filter(Number.isFinite).join(",")})`);
    }
  },
};

const KASA: TurTanimi = {
  ad: "Kasa (hesap) hareketleri",
  cariVar: false,
  suzgecler: ["VEZNE"],
  async liste(pool, f, _gib, sinir = LISTE_SINIRI) {
    if (f.cariKartId || f.cariAra) return [];
    const req = pool.request();
    const w = suzgec(req, f, { tarih: "H.TARIH", no: ["H.ACIKLAMA"], idKolon: "H.HESAP_HAREKETI_ID", vezne: "H.VEZNE_ID" });
    const r = await req.query(`
      SELECT TOP (${sinir}) H.HESAP_HAREKETI_ID AS ID, H.TARIH, RTRIM(ISNULL(HS.AD, '')) AS HESAP, H.MEBLAG AS TUTAR, RTRIM(ISNULL(P.KOD, '')) AS PARA,
        RTRIM(ISNULL(H.ACIKLAMA, '')) AS ACIKLAMA
      FROM dbo.TODVZ_HESAP_HAREKETI H WITH (NOLOCK)
        LEFT JOIN dbo.TODVZ_HESAP HS WITH (NOLOCK) ON HS.HESAP_ID = H.HESAP_ID
        LEFT JOIN dbo.TODVZ_PARA P WITH (NOLOCK) ON P.PARA_ID = H.PARA_ID
      WHERE ${w} ORDER BY H.TARIH DESC, H.HESAP_HAREKETI_ID DESC`);
    return r.recordset.map((x: any) => {
      const a = metin(x.ACIKLAMA);
      const fistenMi = /(Sarraf|D[öo]viz|Perakende) Fi[şs]i (İ|I)[şs][çc]ilik|Sarraf Fi[şs]i [ÖO]deme/i.test(a);
      return {
        id: x.ID,
        tarih: tarihMetni(x.TARIH),
        no: String(x.ID),
        cari: metin(x.HESAP),
        tutar: para(x.TUTAR, metin(x.PARA) || "TL"),
        aciklama: a,
        kilit: fistenMi ? "Fişten oluşan kayıt; fişiyle birlikte silinir." : null,
      };
    });
  },
  sil: async (id, ic) => {
    await KasaService.deleteHareket(id, ic.kullaniciId, true, ic.ctx);
  },
};

const CARI_HAREKET_GIRIS = "Stok girişinden oluştu; Ticari stok girişiyle birlikte silinir.";
const CARI_HAREKET_TED_IADE = "Tedarikçiye iadeden oluştu; iade kaydıyla birlikte silinir.";
const CARI_HAREKET_TIPI: Record<number, string> = { 0: "Nakit", 1: "Banka / Havale", 2: "POS", 3: "Dekont", 4: "Virman", 5: "Devir", 6: "Stok girişi", 7: "Tedarikçiye iade" };

const CARI_HAREKET: TurTanimi = {
  ad: "Cari hareketler",
  cariVar: true,
  suzgecler: ["CARI", "VEZNE"],
  async liste(pool, f, _gib, sinir = LISTE_SINIRI) {
    const req = pool.request();
    const w = suzgec(req, f, { tarih: "H.TARIH", cari: "H.CARI_KART_ID", no: ["H.ACIKLAMA"], idKolon: "H.CARI_HAREKET_ID", vezne: "H.VEZNE_ID" });
    const r = await req.query(`
      SELECT TOP (${sinir}) H.CARI_HAREKET_ID AS ID, H.TARIH, ISNULL(H.HAREKET_TIPI, 0) AS HT, ${CARI_ADI("C")} AS CARI, RTRIM(ISNULL(H.ACIKLAMA, '')) AS ACIKLAMA,
        (SELECT SUM(S.MEBLAG) FROM dbo.TODVZ_CARI_HAREKET_SATIRI S WITH (NOLOCK) WHERE S.CARI_HAREKET_ID = H.CARI_HAREKET_ID AND ISNULL(S.PARA_ID, 1) = 1) AS TUTAR
      FROM dbo.TODVZ_CARI_HAREKET H WITH (NOLOCK)
        LEFT JOIN dbo.TODVZ_CARI_KART C WITH (NOLOCK) ON C.CARI_KART_ID = H.CARI_KART_ID
      WHERE ${w} ORDER BY H.TARIH DESC, H.CARI_HAREKET_ID DESC`);
    return r.recordset.map((x: any) => {
      const ht = Number(x.HT);
      return {
        id: x.ID,
        tarih: tarihMetni(x.TARIH),
        no: String(x.ID),
        cari: metin(x.CARI),
        tutar: para(x.TUTAR),
        aciklama: [CARI_HAREKET_TIPI[ht] || "", metin(x.ACIKLAMA)].filter(Boolean).join(" · "),
        kilit:
          ht === 6 ? CARI_HAREKET_GIRIS
          : ht === 7 ? CARI_HAREKET_TED_IADE
          : ht === 5 ? "Devir açılışı; Devri Yenile ile yeniden yazılır."
          : null,
      };
    });
  },
  async sil(id, ic, pool) {
    const r = await pool.request().input("ID", sql.Int, id).query(`SELECT ISNULL(HAREKET_TIPI, 0) AS HT FROM dbo.TODVZ_CARI_HAREKET WHERE CARI_HAREKET_ID = @ID`);
    const ht = Number(r.recordset[0]?.HT);
    if (ht === 7) throw new Error(CARI_HAREKET_TED_IADE);
    if (ht === 5) throw new Error("Devir açılışı; Devri Yenile ile yeniden yazılır.");
    await CariHareketService.delete(id, ic.ctx);
  },
};

// ── Cari kart ────────────────────────────────────────────────────────────────

/** Carinin silinmesini engelleyen, bu servisin silemediği bağlar (cari silinmez; hiçbir kaydına dokunulmaz) */
const SERVISIN_TEMIZLEDIGI = new Set([
  "TODVZ_CARI_HAREKET",
  "TODVZ_CARI_HAREKET_SATIRI",
  "TODVZ_SARRAF_FISI",
  "TODVZ_SARRAF_FISI_SATIRI",
  "TODVZ_ODEME_SATIRI",
  "TODVZ_FATURA",
  "TODVZ_FATURA_SATIRI",
  "TODVZ_FATURA_ODEME",
  "TODVZ_FIS",
  "TODVZ_FIS_SATIRI",
  "TODVZ_CARI_DEKONT",
  "TODVZ_CARI_DEKONT_SATIRI",
  "TODVZ_BANKA_HAREKET",
  "TODVZ_STOK_HAREKET",
  "TODVZ_STOK_GIRIS",
  "TODVZ_STOK_TEDARIKCI_IADE",
  "TODVZ_EBANKA_HAREKET",
]);

const BAG_ADI: Record<string, string> = {
  TODVZ_CEK_SENET: "çek / senet",
  TODVZ_EMANET: "emanet",
  TODVZ_POS_CIHAZI: "POS cihazı tanımı",
  TODVZ_KULLANICI: "kullanıcı tanımı",
  TODVZ_KULLANICI_CARI: "kullanıcı tanımı (bağlı cari)",
  TODVZ_ADISYON_ODEME: "adisyon ödemesi",
  TODVZ_ADISYON_ODEME_SILINEN: "silinmiş adisyon ödemesi kaydı",
  TODVZ_ONLINE_HAKEDIS_CARI: "online sipariş hakediş tanımı",
  TODVZ_STOK_EFATURA_ALIM: "e-Fatura alım kaydı",
  TODVZ_URUN_STOK: "ürün stok kaydı",
  TODVZ_VERESIYE: "veresiye",
  TODVZ_SIPARIS: "sipariş",
  TODVZ_TEKLIF: "teklif",
  TODVZ_TANIM: "firma tanımı (varsayılan sistem hesabı)",
  TODVZ_CARI_KART_GRUBU: "cari grubu",
  TODVZ_STOK_CARI_FIYAT_LISTESI: "özel fiyat listesi",
  LKY_MOBIL_EMIR: "mobil emir",
  LKY_MOBIL_CARI_AYAR: "mobil erişim ayarı",
  LKY_MOBIL_CARI_MAKAS: "mobil makas tanımı",
};

/** Cariye bağlı kayıtların sayımı (CariSqlRepository.getCariKartDependencies ile aynı tarama, tablo → adet) */
const cariBaglari = async (pool: sql.ConnectionPool, cariId: number): Promise<Map<string, number>> => {
  const kolonlar = await pool.request().query(`
    SELECT DISTINCT t.name AS T, c.name AS K FROM sys.tables t JOIN sys.columns c ON c.object_id = t.object_id
    WHERE c.name IN ('CARI_KART_ID', 'BORCLU_ID', 'ALACAKLI_ID') AND t.name NOT IN ('TODVZ_CARI_KART', 'TODVZ_FOTOGRAF', 'TODVZ_CARI_FOTOGRAF') AND t.is_ms_shipped = 0`);
  const sonuc = new Map<string, number>();
  for (const k of kolonlar.recordset as { T: string; K: string }[]) {
    const r = await pool.request().input("id", sql.Int, cariId).query(`SELECT COUNT(1) AS N FROM dbo.[${k.T.replace(/]/g, "")}] WITH (NOLOCK) WHERE [${k.K.replace(/]/g, "")}] = @id`);
    const n = Number(r.recordset[0]?.N) || 0;
    if (n) sonuc.set(k.T, (sonuc.get(k.T) || 0) + n);
  }
  return sonuc;
};

/** Başka carinin fişindeki ödeme / satır (carinin kendi fişi silinse de kalır) */
const yabanciSatirlar = async (pool: sql.ConnectionPool, cariId: number): Promise<string[]> => {
  const sorgular: [string, string][] = [
    ["başka carinin sarraf fişinde ödeme satırı", `SELECT COUNT(1) AS N FROM dbo.TODVZ_ODEME_SATIRI O JOIN dbo.TODVZ_SARRAF_FISI F ON F.SARRAF_FISI_ID = O.SARRAF_FISI_ID WHERE O.CARI_KART_ID = @id AND ISNULL(F.CARI_KART_ID, 0) <> @id`],
    ["başka carinin perakende / ticari fişinde ödeme satırı", `SELECT COUNT(1) AS N FROM dbo.TODVZ_FATURA_ODEME O JOIN dbo.TODVZ_FATURA F ON F.FATURA_ID = O.FATURA_ID WHERE O.CARI_KART_ID = @id AND ISNULL(F.CARI_KART_ID, 0) <> @id`],
    ["başka carinin döviz fişinde satır", `SELECT COUNT(1) AS N FROM dbo.TODVZ_FIS_SATIRI S JOIN dbo.TODVZ_FIS F ON F.FIS_ID = S.FIS_ID WHERE S.CARI_KART_ID = @id AND ISNULL(F.CARI_KART_ID, 0) <> @id`],
  ];
  const sonuc: string[] = [];
  for (const [ad, q] of sorgular) {
    try {
      const n = Number((await pool.request().input("id", sql.Int, cariId).query(q)).recordset[0]?.N) || 0;
      if (n) sonuc.push(`${n} ${ad}`);
    } catch {
      /* kolon / tablo yok: bağ da yok */
    }
  }
  return sonuc;
};

export interface CariAlti {
  tur: SilmeTur;
  satir: SilmeSatiri;
}

/** Cari kartla birlikte silinecek kayıtları (gönderilmemiş fişler, hareketler) türleriyle toplar */
export const cariAltKayitlari = async (pool: sql.ConnectionPool, cariId: number, gib: GibTablolari): Promise<CariAlti[]> => {
  const f: SilmeFiltre = { cariKartId: cariId };
  const sonuc: CariAlti[] = [];
  for (const tur of SILME_SIRASI) {
    if (tur === "CARI_KART" || !TURLER[tur].cariVar) continue;
    // Ekran sınırı (2000) burada olmaz: kartla birlikte bütün kayıtları silinmeli, yoksa kart bağlı kayıt yüzünden yarıda kalır
    for (const satir of await TURLER[tur].liste(pool, f, gib, TUMU_SINIRI)) sonuc.push({ tur, satir });
  }
  // Stok girişinin / tedarikçiye iadenin cari hareketi kaynağıyla birlikte silinir: kaynak da carinin kaydıysa ayrıca sayılmaz
  const girisVar = sonuc.some((a) => a.tur === "TICARI_GIRIS");
  const iadeVar = sonuc.some((a) => a.tur === "TICARI_TED_IADE");
  return sonuc.filter((a) => !(a.tur === "CARI_HAREKET" && ((a.satir.kilit === CARI_HAREKET_GIRIS && girisVar) || (a.satir.kilit === CARI_HAREKET_TED_IADE && iadeVar))));
};

/** Cari silinemezse nedeni (silmeden önce, hiçbir kaydına dokunmadan) */
export const cariSilinemezNedeni = async (pool: sql.ConnectionPool, cariId: number, alt: CariAlti[]): Promise<string | null> => {
  const gib = alt.filter((a) => a.satir.kilit === GIB_KILIDI);
  if (gib.length) return `GİB'e gönderilmiş ${gib.length} belgesi var (${gib.slice(0, 3).map((a) => a.satir.no).join(", ")}${gib.length > 3 ? "…" : ""}); cari silinmez.`;
  const kilitli = alt.filter((a) => a.satir.kilit);
  if (kilitli.length) return `${kilitli.length} kaydı silinemiyor: ${kilitli[0].satir.kilit}`;
  const baglar = await cariBaglari(pool, cariId);
  const engel = [...baglar.entries()].filter(([t]) => !SERVISIN_TEMIZLEDIGI.has(t)).map(([t, n]) => `${n} ${BAG_ADI[t] || t}`);
  if (engel.length) return `Bağlı kayıtlar var: ${engel.join(", ")}.`;
  const yabanci = await yabanciSatirlar(pool, cariId);
  if (yabanci.length) return `Bağlı kayıtlar var: ${yabanci.join(", ")}.`;
  return null;
};

const CARI_KART: TurTanimi = {
  ad: "Cari kartlar",
  cariVar: true,
  suzgecler: ["CARI"],
  async liste(pool, f, _gib, sinir = LISTE_SINIRI) {
    const req = pool.request();
    const w: string[] = ["1 = 1"];
    if (f.cariKartId) {
      req.input("CARI", sql.Int, f.cariKartId);
      w.push("C.CARI_KART_ID = @CARI");
    }
    for (const [ad, v] of [["NO", f.no], ["CARA", f.cariAra]] as const) {
      if (!v) continue;
      req.input(ad, sql.NVarChar(80), `%${v.trim()}%`);
      w.push(`(C.KOD LIKE @${ad} OR C.AD LIKE @${ad})`);
    }
    const r = await req.query(`
      SELECT TOP (${sinir}) C.CARI_KART_ID AS ID, RTRIM(ISNULL(C.KOD, '')) AS KOD, RTRIM(ISNULL(C.AD, '')) AS AD,
        CASE WHEN EXISTS (SELECT 1 FROM dbo.TODVZ_TANIM T WHERE T.CARI_KART_ID = C.CARI_KART_ID) THEN 1 ELSE 0 END AS SISTEM
      FROM dbo.TODVZ_CARI_KART C WITH (NOLOCK)
      WHERE ${w.join(" AND ")} ORDER BY C.AD`).catch(async () =>
      // TODVZ_TANIM'de CARI_KART_ID yoksa
      req.query(`SELECT TOP (${sinir}) C.CARI_KART_ID AS ID, RTRIM(ISNULL(C.KOD, '')) AS KOD, RTRIM(ISNULL(C.AD, '')) AS AD, 0 AS SISTEM
        FROM dbo.TODVZ_CARI_KART C WITH (NOLOCK) WHERE ${w.join(" AND ")} ORDER BY C.AD`)
    );
    return r.recordset.map((x: any) => ({
      id: x.ID,
      tarih: null,
      no: metin(x.KOD),
      cari: metin(x.AD),
      tutar: "",
      aciklama: "Gönderilmemiş fişleri ve hareketleriyle birlikte silinir",
      kilit: Number(x.SISTEM) ? "Firma tanımındaki varsayılan sistem hesabı; silinemez." : null,
    }));
  },
  async sil(id, ic, pool) {
    // e-Banka aynasındaki eşleşme bağı (ayna kaydı silinmez)
    if (await kolonVar(pool, "TODVZ_EBANKA_HAREKET", "CARI_KART_ID")) {
      await pool.request().input("ID", sql.Int, id).query(`UPDATE dbo.TODVZ_EBANKA_HAREKET SET CARI_KART_ID = NULL WHERE CARI_KART_ID = @ID`);
    }
    await CariService.deleteCariKart(id, ic.ctx);
  },
};

export const TURLER: Record<SilmeTur, TurTanimi> = {
  SARRAF,
  DOVIZ,
  PERAKENDE,
  TICARI_SATIS,
  TICARI_IADE,
  TICARI_GIRIS,
  TICARI_TED_IADE,
  TICARI_FIRE,
  TICARI_SAYIM,
  TICARI_PARCALAMA,
  CARI_DEKONT,
  VEZNE_TRANSFER,
  BANKA,
  KASA,
  CARI_HAREKET,
  CARI_KART,
};

export const turGecerliMi = (t: unknown): t is SilmeTur => typeof t === "string" && Object.prototype.hasOwnProperty.call(TURLER, t);

/** Türde anlamı olmayan süzgeç atılır (ekranda başka türden kalan değer listeyi boşaltmasın) */
export const tureGoreFiltre = (tur: SilmeTur, f: SilmeFiltre): SilmeFiltre => {
  const s = new Set(TURLER[tur].suzgecler);
  return {
    baslangic: f.baslangic ?? null,
    bitis: f.bitis ?? null,
    no: f.no ?? null,
    cariKartId: s.has("CARI") ? f.cariKartId ?? null : null,
    cariAra: s.has("CARI") ? f.cariAra ?? null : null,
    dizaynTipi: s.has("ISTATISTIK") ? f.dizaynTipi ?? null : null,
    istatistikId: s.has("ISTATISTIK") ? f.istatistikId ?? null : null,
    tip: s.has("TIP") ? f.tip ?? null : null,
    vezneId: s.has("VEZNE") ? f.vezneId ?? null : null,
    iptal: s.has("IPTAL") ? f.iptal ?? null : null,
  };
};

export interface SuzgecSecenekleri {
  istatistikler: { id: number; kod: string; ad: string; dizaynTipi: number }[];
  vezneler: { id: number; kod: string; ad: string }[];
}

/** Ekrandaki istatistik kodu ve vezne seçimleri */
export const suzgecSecenekleri = async (pool: sql.ConnectionPool): Promise<SuzgecSecenekleri> => {
  const ist = await pool
    .request()
    .query(`SELECT ISTATISTIK_ID AS ID, RTRIM(ISNULL(KOD, '')) AS KOD, RTRIM(ISNULL(ACIKLAMA, '')) AS AD, ISNULL(FIS_DIZAYN_TIPI, 0) AS DZ
      FROM dbo.TODVZ_ISTATISTIK WITH (NOLOCK) ORDER BY KOD`)
    .catch(() => ({ recordset: [] as any[] }));
  const vz = await pool
    .request()
    .query(`SELECT VEZNE_ID AS ID, RTRIM(ISNULL(CAST(KOD AS NVARCHAR(20)), '')) AS KOD, RTRIM(ISNULL(AD, '')) AS AD FROM dbo.TODVZ_VEZNE WITH (NOLOCK) ORDER BY KOD, VEZNE_ID`)
    .catch(() => pool.request().query(`SELECT VEZNE_ID AS ID, '' AS KOD, RTRIM(ISNULL(AD, '')) AS AD FROM dbo.TODVZ_VEZNE WITH (NOLOCK) ORDER BY VEZNE_ID`))
    .catch(() => ({ recordset: [] as any[] }));
  return {
    istatistikler: ist.recordset.map((x: any) => ({ id: Number(x.ID), kod: metin(x.KOD), ad: metin(x.AD), dizaynTipi: Number(x.DZ) || 0 })),
    vezneler: vz.recordset.map((x: any) => ({ id: Number(x.ID), kod: metin(x.KOD), ad: metin(x.AD) })),
  };
};

export const havuz = (ctx: { dbServer: string; dbName: string }) => getDbPool(ctx.dbServer, ctx.dbName);
