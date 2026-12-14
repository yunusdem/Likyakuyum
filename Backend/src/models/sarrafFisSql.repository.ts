import sql from "mssql";
import { EVRAK_TURU_SARRAF, gibeGonderildiMi } from "./ebelgeGonderimKilidi.js";
import { getDbPool } from "../config/mssql.config.js";
import { logger } from "../utils/logger.js";
import { ApiError } from "../utils/ApiError.js";
import { ensureSarrafStoredProcedures } from "./sarrafProcsSql.js";
import { EBankaMutabakatSqlRepository } from "./ebankaMutabakatSql.repository.js";
import { FisDurbunFiltre, FisDurbunKolonlari, durbunFiltresiVar, durbunParametreleriniBagla, fisDurbunKosullari } from "../utils/fisDurbunFiltre.js";

/** Sarraf fişi dürbünü: ürün = altın / para cinsi (fiş satırı URUN_ID = TODVZ_PARA.PARA_ID), tutar = satır tutarları toplamı */
export const SARRAF_DURBUN_KOLONLARI: FisDurbunKolonlari = {
  tarih: "SF.TARIH",
  vezne: ["SF.VEZNE_ID"],
  urunExists: "EXISTS (SELECT 1 FROM [dbo].[TODVZ_SARRAF_FISI_SATIRI] DS WHERE DS.SARRAF_FISI_ID = SF.SARRAF_FISI_ID AND DS.URUN_ID = @DRB_URUN)",
  tip: "SF.TIP",
  cari: [
    "SF.UNVAN",
    "SF.VERGI_KIMLIK_NO",
    "SF.PASAPORT_NO",
    "(SELECT TOP 1 DC.KOD FROM [dbo].[TODVZ_CARI_KART] DC WHERE DC.CARI_KART_ID = SF.CARI_KART_ID)",
  ],
  tutar: "(SELECT ISNULL(SUM(DS.TUTAR), 0) FROM [dbo].[TODVZ_SARRAF_FISI_SATIRI] DS WHERE DS.SARRAF_FISI_ID = SF.SARRAF_FISI_ID)",
  belgeNo: ["SF.IRSALIYE_NO", "SF.FIS_NO", "CAST(SF.SARRAF_FISI_ID AS varchar(20))"],
};

export interface SarrafFisSatiriDto {
  satirId?: number | null;
  satirNo: number;
  urunId: number;
  miktar: number;
  milyem: number;
  hasGram: number;
  adet: number;
  iscilikiMiktari: number;
  iscilikHasGram: number;
  iscilikTutari?: number | string | null;
  aciklama?: string | null;
  iscilikHesaplamaSekli?: number | null;
  kur: number;
  tutar: number;
  urunTipi: number;
  urunOgesiParaId?: number | null;
  karat?: number | null;
}

export interface OdemeSatiriDto {
  satirNo: number;
  islemeYeri: number;
  odemeAraciTuru: number;
  cariKartId?: number | null;
  cariKod?: string | null;
  cariUnvan?: string | null;
  paraId?: number | null;
  paraKodu?: string | null;
  paraAdi?: string | null;
  iskontoId?: number | null;
  posCihaziId?: number | null;
  bankaId?: number | null;
  adet?: number | null;
  miktar: number;
  milyem: number;
  hasGram: number;
  kur: number;
  tutar: number;
  aciklama?: string | null;
  degistirildi?: boolean;
}

export interface SaveSarrafFisDto {
  sarrafFisiId?: number | null;
  vezneId: number;
  cariKartId?: number | null;
  tarih: string;
  saat?: string | null;
  fisNo?: string | null;
  seriNo?: string | null;
  seri?: string | null;
  belgeNo?: string | null;
  tip: number;
  altinHasKuru: number;
  kdvOrani?: number | null;
  kdv?: number | null;
  /** e-Belge GİB kodu (805, 808, 230 …; docs/EBANKA_FATURALANDIRMA_YOL_HARITASI.md EF29) */
  istisnaKodu?: string | null;
  eFaturaPosta?: string | null;
  eIrsaliyePosta?: string | null;
  irsaliyeNo?: string | null;
  irsaliyeZamani?: string | null;
  kisilikTipi?: number | null;
  uyrukId?: number | null;
  ulkeId?: number | null;
  pasaportNo?: string | null;
  hukukiYapiId?: number | null;
  vergiDairesiId?: number | null;
  vergiKimlikNo?: string | null;
  babaAdi?: string | null;
  adres?: string | null;
  ilceId?: number | null;
  postaKoduId?: number | null;
  ilId?: number | null;
  vekilTuru?: number | null;
  vekilKisilikTipi?: number | null;
  vekilAdi?: string | null;
  vekilKimlikNo?: string | null;
  eposta?: string | null;
  telefonNo?: string | null;
  meslekId?: number | null;
  dogumTarihi?: string | null;
  dogumYeri?: string | null;
  kimlikSeriNo?: string | null;
  anneAdi?: string | null;
  masakListesindeVar?: boolean;
  supheliIslemlerYetkiliId?: number | null;
  yetkiliKisiId?: number | null;
  sirketTuru?: number | null;
  kimlikGecerlilikTarihi?: string | null;
  kimlikBelgeTuru?: number | null;
  kimlikDegistirmeNedeni?: string | null;
  kimlikBelgeData?: string | null;
  kimlikBelgeMime?: string | null;
  kimlikBelgeDosyaAdi?: string | null;
  dernekAmaci?: string | null;
  yetkiliKisi?: string | null;
  cinsiyet?: string | null;
  kimlikKaynagi?: string | null;
  meslekUnvani?: string | null;
  calistigiKurum?: string | null;
  vekilTipi?: string | null;
  bankaHesabiId?: number | null;
  eBelgeNot?: string | null;
  belgeTuru?: number;
  soforId?: number | null;
  unvan?: string | null;
  favoriParaId?: number | null;
  alisKuru?: number;
  satisKuru?: number;
  gumusHasKuru?: number;
  kullaniciId: number;
  guid?: string | null;
  degisiklikTakipVar?: boolean;
  yazdirilanBelgeTipi?: number | null;
  bankaAciklama?: string | null;
  istatistikId?: number | null;
  istatistikKodu?: string | null;
  resetNumbers?: boolean;
  /** Sarraf F10 (services/sarrafF10Belge.ts) kurar; istekten alınmaz. Kesin belge no */
  belgeNoKesin?: string | null;
  /** Belge no üretilmez, boş kalır (alışta mükellef müşteri, sorgu yapılamadı) */
  belgeNoBos?: boolean;
  /** Gayri resmi fiş: belge no e-Belge serilerinden değil, Alış / Satış belge no (8 / 9) satırından */
  gayriResmiNumara?: boolean;
  satirlar: SarrafFisSatiriDto[];
  odemeSatirlari: OdemeSatiriDto[];
}

export interface SaveSarrafFisDetayDto {
  sarrafFisiId: number;
  unvan?: string | null;
  kisilikTipi?: number | null;
  uyrukId?: number | null;
  ulkeId?: number | null;
  pasaportNo?: string | null;
  hukukiYapiId?: number | null;
  vergiDairesiId?: number | null;
  vergiKimlikNo?: string | null;
  babaAdi?: string | null;
  adres?: string | null;
  ilceId?: number | null;
  postaKoduId?: number | null;
  ilId?: number | null;
  vekilTuru?: number | null;
  vekilKisilikTipi?: number | null;
  vekilAdi?: string | null;
  vekilKimlikNo?: string | null;
  eposta?: string | null;
  telefonNo?: string | null;
  meslekId?: number | null;
  dogumTarihi?: string | null;
  dogumYeri?: string | null;
  kimlikSeriNo?: string | null;
  anneAdi?: string | null;
  sirketTuru?: number | null;
  kimlikBelgeTuru?: number | null;
  dernekAmaci?: string | null;
  yetkiliKisiId?: number | null;
  yetkiliKisi?: string | null;
  kimlikGecerlilikTarihi?: string | null;
  kimlikDegistirmeNedeni?: string | null;
  kimlikBelgeData?: string | null;
  kimlikBelgeMime?: string | null;
  kimlikBelgeDosyaAdi?: string | null;
  cinsiyet?: string | null;
  kimlikKaynagi?: string | null;
  meslekUnvani?: string | null;
  calistigiKurum?: string | null;
  vekilTipi?: string | null;
  bankaHesabiId?: number | null;
  eBelgeNot?: string | null;
  kullaniciId: number;
}

export interface SarrafFisListItem {
  sarrafFisiId: number;
  fisNo: string;
  seriNo?: string;
  belgeNo?: string;
  tarih: string;
  tip: number;
  tipLabel: string;
  unvan: string;
  altinHasKuru: number;
  vezneId: number;
  vezneKod?: string;
  eklemeZamani?: string;
  /** Fiş iptal edildi (göç 056; docs/EBELGE_IPTAL_YOL_HARITASI.md K8) */
  iptal?: boolean;
}

export interface VezneBakiyeItem {
  paraId: number;
  paraKodu: string;
  miktar: number;
}

export interface UrunItem {
  paraId: number;
  id?: number;
  kod: string;
  ad: string;
  gramaj?: number;
  hasOrani?: number;
  alisMilyem?: number;
  satisMilyem?: number;
  iscilik?: number;
  birim?: number;
  urunTipi?: number;
}

export class SarrafFisSqlRepository {
  public static async getUserVezneId(kullaniciId: number, dbContext?: { dbServer?: string; dbName?: string }): Promise<number | null> {
    try {
      const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
      const result = await pool
        .request()
        .input("kullaniciId", sql.Int, kullaniciId)
        .query("SELECT VEZNE_ID FROM [dbo].[TODVZ_KULLANICI] WHERE KULLANICI_ID = @kullaniciId");
      if (result.recordset && result.recordset.length > 0) {
        return result.recordset[0].VEZNE_ID ?? null;
      }
      return null;
    } catch (err) {
      logger.warn("getUserVezneId error:", err);
      return null;
    }
  }

  public static async getUrunler(dbContext?: { dbServer?: string; dbName?: string }): Promise<UrunItem[]> {
    try {
      const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
      const result = await pool.request().query(`
        SELECT PARA_ID AS paraId, RTRIM(KOD) AS kod, AD AS ad,
               ISNULL(GRAMAJ,0) AS gramaj, ISNULL(HAS_ORANI,0) AS hasOrani,
               ISNULL(HAS_ALIS_KATSAYISI,0) AS hasAlisKatsayisi,
               ISNULL(HAS_SATIS_KATSAYISI,0) AS hasSatisKatsayisi,
               ISNULL(ISCILIK,0) AS iscilik, ISNULL(BIRIM,0) AS birim,
               ISNULL(URUN_TIPI,0) AS urunTipi
        FROM [dbo].[TODVZ_PARA] WITH (NOLOCK)
        ORDER BY PARA_ID ASC
      `);
      return (result.recordset || []).map((r: any) => ({
        paraId: Number(r.paraId),
        id: Number(r.paraId),
        kod: (r.kod || "").trim(),
        ad: (r.ad || "").trim(),
        gramaj: Number(r.gramaj) || 0,
        hasOrani: Number(r.hasOrani) || 0,
        hasAlisKatsayisi: Number(r.hasAlisKatsayisi) || 0,
        hasSatisKatsayisi: Number(r.hasSatisKatsayisi) || 0,
        alisMilyem: Number(r.hasAlisKatsayisi) > 0 ? Number(r.hasAlisKatsayisi) : 0,
        satisMilyem: Number(r.hasSatisKatsayisi) > 0 ? Number(r.hasSatisKatsayisi) : 0,
        iscilik: Number(r.iscilik) || 0,
        birim: Number(r.birim) || 0,
        urunTipi: Number(r.urunTipi) || 0,
      }));
    } catch (err) {
      logger.error("getUrunler error:", err);
      return [];
    }
  }

  public static async getVezneBakiye(vezneId: number, dbContext?: { dbServer?: string; dbName?: string }): Promise<VezneBakiyeItem[]> {
    try {
      const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
      const result = await pool.request()
        .input("vezneId", sql.Int, vezneId)
        .query(`
          SELECT B.PARA_ID AS paraId, RTRIM(P.KOD) AS paraKodu, B.MIKTAR AS miktar
          FROM [dbo].[TODVZ_VEZNE_BAKIYE] B WITH (NOLOCK)
            INNER JOIN [dbo].[TODVZ_PARA] P WITH (NOLOCK) ON P.PARA_ID = B.PARA_ID
          WHERE B.VEZNE_ID = @vezneId ORDER BY P.SIRA_NO
        `);
      return (result.recordset || []).map((r: any) => ({
        paraId: Number(r.paraId), paraKodu: (r.paraKodu || "").trim(), miktar: Number(r.miktar) || 0,
      }));
    } catch (err) {
      logger.warn("getVezneBakiye error:", err);
      return [];
    }
  }

  public static async getFisList(filters: { search?: string; tip?: number; vezneId?: number; limit?: number; baslangic?: string | null; onlyOwnRecords?: boolean; userId?: number; userVezneId?: number; durbun?: FisDurbunFiltre }, dbContext?: { dbServer?: string; dbName?: string }): Promise<SarrafFisListItem[]> {
    try {
      const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
      await this.ensureSchema(pool); // IPTAL kolonu (göç 056)
      let query = `
        SELECT TOP (@limit)
          SF.SARRAF_FISI_ID AS sarrafFisiId,
          ISNULL(RTRIM(SF.FIS_NO),'') AS fisNo,
          ISNULL(RTRIM(SF.FIS_NO),'') AS seriNo,
          ISNULL(RTRIM(SF.IRSALIYE_NO),'') AS belgeNo,
          CAST(ISNULL(SF.IPTAL,0) AS int) AS iptal,
          CONVERT(varchar(10),SF.TARIH,120) AS tarih, SF.TIP AS tip,
          CASE SF.TIP WHEN 0 THEN N'Alış' ELSE N'Satış' END AS tipLabel,
          ISNULL(SF.UNVAN,N'İsim beyan edilmemiştir') AS unvan,
          SF.ALTIN_HAS_KURU AS altinHasKuru, SF.VEZNE_ID AS vezneId,
          ISNULL(RTRIM(V.KOD),'') AS vezneKod, SF.EKLEME_ZAMANI AS eklemeZamani,
          ISNULL(SF.EKLEYEN_ID, 0) AS kullaniciId,
          ISNULL(SF.EKLEYEN_ID, 0) AS ekleyenId
        FROM [dbo].[TODVZ_SARRAF_FISI] SF WITH (NOLOCK)
          LEFT JOIN [dbo].[TODVZ_VEZNE] V WITH (NOLOCK) ON V.VEZNE_ID = SF.VEZNE_ID
        WHERE 1=1`;
      const req = pool.request().input("limit", sql.Int, filters.limit || 200);
      if (filters.vezneId && filters.vezneId > 0) { query += " AND SF.VEZNE_ID = @vezneId"; req.input("vezneId", sql.Int, filters.vezneId); }
      if (filters.tip !== undefined && filters.tip !== null) { query += " AND SF.TIP = @tip"; req.input("tip", sql.TinyInt, filters.tip); }
      if (filters.search) { query += " AND (SF.FIS_NO LIKE @search OR SF.IRSALIYE_NO LIKE @search OR SF.UNVAN LIKE @search)"; req.input("search", sql.VarChar(200), `%${filters.search}%`); }
      // Kullanıcının işlem gösterme sınırı (docs/YETKI_VE_VEZNE_YOL_HARITASI.md §4.2)
      if (filters.baslangic) { query += " AND SF.TARIH >= CAST(@bas AS date)"; req.input("bas", sql.VarChar(10), filters.baslangic); }
      if (filters.onlyOwnRecords && filters.userId) {
        query += " AND (SF.EKLEYEN_ID = @userId OR (@userVezneId > 0 AND SF.VEZNE_ID = @userVezneId))";
        req.input("userId", sql.Int, filters.userId);
        req.input("userVezneId", sql.Int, filters.userVezneId || 0);
      }
      // Dürbün gelişmiş filtresi (docs/FIS_TARIH_VE_DURBUN_YOL_HARITASI.md D1–D4, §5)
      if (durbunFiltresiVar(filters.durbun)) {
        const k = fisDurbunKosullari(filters.durbun, SARRAF_DURBUN_KOLONLARI);
        query += k.sql;
        durbunParametreleriniBagla(req, k.parametreler);
      }
      query += " ORDER BY SF.TARIH DESC, SF.SARRAF_FISI_ID DESC";
      const result = await req.query(query);
      return (result.recordset || []).map((r: any) => ({
        sarrafFisiId: r.sarrafFisiId,
        fisNo: (r.fisNo || "").trim(),
        seriNo: (r.seriNo || r.fisNo || "").trim(),
        belgeNo: (r.belgeNo || "").trim(),
        tarih: r.tarih || "",
        tip: r.tip, tipLabel: r.tipLabel || "", unvan: r.unvan || "",
        altinHasKuru: Number(r.altinHasKuru) || 0, vezneId: r.vezneId,
        vezneKod: (r.vezneKod || "").trim(), eklemeZamani: r.eklemeZamani ? String(r.eklemeZamani) : undefined,
        kullaniciId: Number(r.kullaniciId) || 0,
        ekleyenId: Number(r.ekleyenId) || 0,
        iptal: Number(r.iptal) === 1,
      }));
    } catch (err) {
      logger.error("getFisList error:", err);
      return [];
    }
  }

  public static async ensureSchema(pool: sql.ConnectionPool): Promise<void> {
    try {
      await pool.request().query(`
        IF COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'ISTATISTIK_ID') IS NULL ALTER TABLE dbo.TODVZ_SARRAF_FISI ADD [ISTATISTIK_ID] INT NULL;
        IF COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'BANKA_ACIKLAMA') IS NULL ALTER TABLE dbo.TODVZ_SARRAF_FISI ADD [BANKA_ACIKLAMA] VARCHAR(250) NULL;
        IF COL_LENGTH('dbo.TODVZ_SARRAF_FISI_SATIRI', 'ISCILIK_TUTARI') IS NULL ALTER TABLE dbo.TODVZ_SARRAF_FISI_SATIRI ADD [ISCILIK_TUTARI] FLOAT NOT NULL CONSTRAINT DF_TODVZ_SARRAF_FISI_SATIRI_ISCILIK_TUTARI DEFAULT 0;
        IF COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'E_BELGE_ISTISNA_KODU') IS NULL ALTER TABLE dbo.TODVZ_SARRAF_FISI ADD [E_BELGE_ISTISNA_KODU] VARCHAR(10) NULL;
        IF COL_LENGTH('dbo.TODVZ_ODEME_SATIRI', 'ISKONTO_ID') IS NULL ALTER TABLE dbo.TODVZ_ODEME_SATIRI ADD [ISKONTO_ID] INT NULL;
        IF COL_LENGTH('dbo.TODVZ_ODEME_SATIRI', 'ACIKLAMA') IS NULL ALTER TABLE dbo.TODVZ_ODEME_SATIRI ADD [ACIKLAMA] VARCHAR(250) NULL;
        IF COL_LENGTH('dbo.TODVZ_ODEME_SATIRI', 'BANKA_ACIKLAMA') IS NULL ALTER TABLE dbo.TODVZ_ODEME_SATIRI ADD [BANKA_ACIKLAMA] VARCHAR(250) NULL;
        IF COL_LENGTH('dbo.TODVZ_ODEME_SATIRI', 'PARA_KODU') IS NULL ALTER TABLE dbo.TODVZ_ODEME_SATIRI ADD [PARA_KODU] VARCHAR(50) NULL;
        IF COL_LENGTH('dbo.TODVZ_ODEME_SATIRI', 'PARA_ADI') IS NULL ALTER TABLE dbo.TODVZ_ODEME_SATIRI ADD [PARA_ADI] VARCHAR(100) NULL;
        -- Kayıt ödeme satırına ADET / BANKA_ID, kaydet yordamı (göç 021) CARI_KART_ID yazar; göç 034 çalışmamış veritabanında
        -- kayıt "Invalid column name" ile düşmesin (ortak alan denetimi 19.11.2026, #1)
        IF COL_LENGTH('dbo.TODVZ_ODEME_SATIRI', 'ADET') IS NULL ALTER TABLE dbo.TODVZ_ODEME_SATIRI ADD [ADET] FLOAT NULL;
        IF COL_LENGTH('dbo.TODVZ_ODEME_SATIRI', 'BANKA_ID') IS NULL ALTER TABLE dbo.TODVZ_ODEME_SATIRI ADD [BANKA_ID] INT NULL;
        IF COL_LENGTH('dbo.TODVZ_ODEME_SATIRI', 'CARI_KART_ID') IS NULL ALTER TABLE dbo.TODVZ_ODEME_SATIRI ADD [CARI_KART_ID] INT NULL;
        -- Fiş iptali (göç 056; docs/EBELGE_IPTAL_YOL_HARITASI.md K8): fiş silinmez, iptal işaretli kalır
        IF COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'IPTAL') IS NULL ALTER TABLE dbo.TODVZ_SARRAF_FISI ADD [IPTAL] BIT NOT NULL CONSTRAINT DF_TODVZ_SARRAF_FISI_IPTAL DEFAULT (0);
        IF COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'IPTAL_TARIHI') IS NULL ALTER TABLE dbo.TODVZ_SARRAF_FISI ADD [IPTAL_TARIHI] DATETIME NULL;
        IF COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'IPTAL_EDEN_ID') IS NULL ALTER TABLE dbo.TODVZ_SARRAF_FISI ADD [IPTAL_EDEN_ID] INT NULL;
        IF COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'CINSIYET') IS NULL ALTER TABLE dbo.TODVZ_SARRAF_FISI ADD [CINSIYET] NVARCHAR(20) NULL;
        IF COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'KIMLIK_KAYNAGI') IS NULL ALTER TABLE dbo.TODVZ_SARRAF_FISI ADD [KIMLIK_KAYNAGI] NVARCHAR(100) NULL;
        IF COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'MESLEK_UNVANI') IS NULL ALTER TABLE dbo.TODVZ_SARRAF_FISI ADD [MESLEK_UNVANI] NVARCHAR(150) NULL;
        IF COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'CALISTIGI_KURUM') IS NULL ALTER TABLE dbo.TODVZ_SARRAF_FISI ADD [CALISTIGI_KURUM] NVARCHAR(200) NULL;
        IF COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'YETKILI_KISI') IS NULL ALTER TABLE dbo.TODVZ_SARRAF_FISI ADD [YETKILI_KISI] NVARCHAR(200) NULL;
        IF COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'VEKIL_TIPI') IS NULL ALTER TABLE dbo.TODVZ_SARRAF_FISI ADD [VEKIL_TIPI] NVARCHAR(50) NULL;
        IF COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'BANKA_HESABI_ID') IS NULL ALTER TABLE dbo.TODVZ_SARRAF_FISI ADD [BANKA_HESABI_ID] INT NULL;
        IF COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'E_BELGE_NOT') IS NULL ALTER TABLE dbo.TODVZ_SARRAF_FISI ADD [E_BELGE_NOT] NVARCHAR(500) NULL;
      `).catch(() => {});
      await ensureSarrafStoredProcedures(pool).catch(() => {});
    } catch {}
  }

  public static async getFisById(sarrafFisiId: number, dbContext?: { dbServer?: string; dbName?: string }): Promise<any | null> {
    try {
      const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
      await this.ensureSchema(pool);

      const h = (await pool.request().input("id", sql.Int, sarrafFisiId)
        .query(`SELECT SF.*, 
                       IST.KOD AS LOADED_ISTATISTIK_KODU,
                       LTRIM(RTRIM(ISNULL(C.KOD, ''))) AS LOADED_CARI_KODU,
                       LTRIM(RTRIM(ISNULL(C.AD, ''))) AS LOADED_CARI_UNVAN
                FROM [dbo].[TODVZ_SARRAF_FISI] SF WITH (NOLOCK)
                  LEFT JOIN [dbo].[TODVZ_ISTATISTIK] IST WITH (NOLOCK) ON IST.ISTATISTIK_ID = SF.ISTATISTIK_ID
                  LEFT JOIN [dbo].[TODVZ_CARI_KART] C WITH (NOLOCK) ON C.CARI_KART_ID = SF.CARI_KART_ID
                WHERE SF.SARRAF_FISI_ID = @id`)).recordset[0];
      if (!h) return null;
      const satirlar = (await pool.request().input("id2", sql.Int, sarrafFisiId)
        .query(`SELECT SFS.*, ISNULL(RTRIM(P.KOD),'') AS URUN_KODU, ISNULL(P.AD,'') AS URUN_ADI, ISNULL(P.HAS_ORANI, 0) AS PARA_HAS_ORANI
                FROM [dbo].[TODVZ_SARRAF_FISI_SATIRI] SFS WITH (NOLOCK)
                  LEFT JOIN [dbo].[TODVZ_PARA] P WITH (NOLOCK) ON P.PARA_ID = SFS.URUN_ID
                WHERE SFS.SARRAF_FISI_ID = @id2 ORDER BY SFS.SATIR_NO`)).recordset;
      const odemeler = (await pool.request().input("id3", sql.Int, sarrafFisiId)
        .query(`SELECT OS.*, 
                       ISNULL(RTRIM(P.KOD),'') AS P_PARA_KODU, 
                       ISNULL(P.AD,'') AS P_PARA_ADI, 
                       ISNULL(P.HAS_ORANI, 0) AS PARA_HAS_ORANI,
                       ISNULL(RTRIM(C.KOD),'') AS CARI_KOD,
                       ISNULL(C.AD,'') AS CARI_UNVAN,
                       ISNULL(RTRIM(POS.KOD),'') AS POS_KODU,
                       ISNULL(POS.AD,'') AS POS_ADI,
                       ISNULL(RTRIM(B.HESAP_NO), ISNULL(RTRIM(B.IBAN), '')) AS BANKA_HESAP_NO,
                       ISNULL(B.HESAP_ADI, ISNULL(B.SUBE_ADI, '')) AS BANKA_HESAP_ADI
                FROM [dbo].[TODVZ_ODEME_SATIRI] OS WITH (NOLOCK)
                  LEFT JOIN [dbo].[TODVZ_PARA] P WITH (NOLOCK) ON P.PARA_ID = OS.PARA_ID
                  LEFT JOIN [dbo].[TODVZ_CARI_KART] C WITH (NOLOCK) ON C.CARI_KART_ID = OS.CARI_KART_ID
                  LEFT JOIN [dbo].[TODVZ_POS_CIHAZI] POS WITH (NOLOCK) ON POS.POS_CIHAZI_ID = OS.POS_CIHAZI_ID
                  LEFT JOIN [dbo].[TODVZ_BANKA] B WITH (NOLOCK) ON (B.BANKA_ID = OS.CARI_KART_ID OR B.BANKA_ID = OS.POS_CIHAZI_ID)
                WHERE OS.SARRAF_FISI_ID = @id3 ORDER BY OS.SATIR_NO`)).recordset;
      const rawFisNo = (h.FIS_NO || "").trim();
      const rawIrsaliyeNo = (h.IRSALIYE_NO || "").trim();
      const seriNo = rawFisNo;
      const belgeNo = rawIrsaliyeNo;

      const iskontolar = (await pool.request().query(`SELECT ISKONTO_ID, RTRIM(KOD) AS KOD, TANIM FROM dbo.TODVZ_ISKONTO WITH (NOLOCK)`).catch(() => ({ recordset: [] }))).recordset || [];
      // e-Banka hareketine eşli fiş: düzeltme ekranı toplamı banka tutarına sabitler (docs/EBANKA_MUHASEBELESTIRME_YOL_HARITASI.md M32)
      const ebanka = await EBankaMutabakatSqlRepository.fisBagi(pool, "sarraf", Number(h.SARRAF_FISI_ID)).catch((e) => {
        logger.warn("Sarraf fişinin e-Banka bağı okunamadı:", e?.message || e);
        return null;
      });

      return {
        sarrafFisiId: h.SARRAF_FISI_ID,
        kullaniciId: Number(h.KULLANICI_ID || h.EKLEYEN_ID || 0),
        ekleyenId: Number(h.EKLEYEN_ID || h.KULLANICI_ID || 0),
        ebanka,
        fisNo: rawFisNo,
        seriNo: seriNo,
        belgeNo: belgeNo,
        istatistikId: h.ISTATISTIK_ID ?? null,
        istatistikKodu: (h.LOADED_ISTATISTIK_KODU || "").trim(),
        tarih: h.TARIH ? h.TARIH.toISOString().split("T")[0] : "",
        saat: h.SAAT ? h.SAAT.toISOString() : null,
        tip: h.TIP, altinHasKuru: Number(h.ALTIN_HAS_KURU) || 0,
        alisKuru: Number(h.ALIS_KURU) || 0, satisKuru: Number(h.SATIS_KURU) || 0,
        gumusHasKuru: Number(h.GUMUS_HAS_KURU) || 0, kdvOrani: h.KDV_ORANI ?? null, kdv: h.KDV ?? null,
        istisnaKodu: h.E_BELGE_ISTISNA_KODU ? String(h.E_BELGE_ISTISNA_KODU).trim() : null,
        unvan: h.UNVAN || h.LOADED_CARI_UNVAN || "",
        cariKartId: h.CARI_KART_ID ?? null,
        cariKodu: (h.LOADED_CARI_KODU || "").trim(),
        cariKod: (h.LOADED_CARI_KODU || "").trim(),
        cariUnvan: (h.LOADED_CARI_UNVAN || h.UNVAN || "").trim(),
        vezneId: h.VEZNE_ID ?? null,
        belgeTuru: h.BELGE_TURU ?? 0, kisilikTipi: h.KISILIK_TIPI ?? null,
        uyrukId: h.UYRUK_ID ?? null, ulkeId: h.ULKE_ID ?? null,
        pasaportNo: h.PASAPORT_NO ? (h.PASAPORT_NO as string).trim() : null,
        hukukiYapiId: h.HUKUKI_YAPI_ID ?? null, vergiDairesiId: h.VERGI_DAIRESI_ID ?? null,
        vergiKimlikNo: h.VERGI_KIMLIK_NO ? (h.VERGI_KIMLIK_NO as string).trim() : null,
        babaAdi: h.BABA_ADI || null, adres: h.ADRES || null,
        ilceId: h.ILCE_ID ?? null, postaKoduId: h.POSTA_KODU_ID ?? null, ilId: h.IL_ID ?? null,
        vekilTuru: h.VEKIL_TURU ?? null, vekilKisilikTipi: h.VEKIL_KISILIK_TIPI ?? null,
        vekilAdi: h.VEKIL_ADI || null, vekilKimlikNo: h.VEKIL_KIMLIK_NO ? (h.VEKIL_KIMLIK_NO as string).trim() : null,
        eposta: h.EPOSTA || null, telefonNo: h.TELEFON_NO || null, meslekId: h.MESLEK_ID ?? null,
        dogumTarihi: h.DOGUM_TARIHI ? h.DOGUM_TARIHI.toISOString().split("T")[0] : null,
        dogumYeri: h.DOGUM_YERI || null, kimlikSeriNo: h.KIMLIK_SERI_NO ? (h.KIMLIK_SERI_NO as string).trim() : null,
        anneAdi: h.ANNE_ADI || null, sirketTuru: h.SIRKET_TURU ?? null,
        kimlikBelgeTuru: h.KIMLIK_BELGE_TURU ?? null,
        kimlikDegistirmeNedeni: h.KIMLIK_DEGISTIRME_NEDENI || null,
        kimlikBelgeData: h.KIMLIK_BELGE_DATA
          ? `data:${h.KIMLIK_BELGE_MIME || "application/octet-stream"};base64,${
              Buffer.isBuffer(h.KIMLIK_BELGE_DATA)
                ? h.KIMLIK_BELGE_DATA.toString("base64")
                : Buffer.from(h.KIMLIK_BELGE_DATA).toString("base64")
            }`
          : null,
        kimlikBelgeMime: h.KIMLIK_BELGE_MIME || null,
        kimlikBelgeDosyaAdi: h.KIMLIK_BELGE_DOSYA_ADI || null,
        dernekAmaci: h.DERNEK_AMACI || null,
        yetkiliKisiId: h.YETKILI_KISI_ID ?? null,
        yetkiliKisi: h.YETKILI_KISI || null,
        cinsiyet: h.CINSIYET || null,
        kimlikKaynagi: h.KIMLIK_KAYNAGI || null,
        meslekUnvani: h.MESLEK_UNVANI || null,
        calistigiKurum: h.CALISTIGI_KURUM || null,
        vekilTipi: h.VEKIL_TIPI || null,
        bankaHesabiId: h.BANKA_HESABI_ID ?? null,
        eBelgeNot: h.E_BELGE_NOT || null,
        kimlikGecerlilikTarihi: h.KIMLIK_GECERLILIK_TARIHI ? h.KIMLIK_GECERLILIK_TARIHI.toISOString().split("T")[0] : null,
        masakListesindeVar: h.MASAK_LISTESINDE_VAR === true || h.MASAK_LISTESINDE_VAR === 1,
        bankaAciklama: (h.BANKA_ACIKLAMA || "").trim() || null,
        satirlar: satirlar.map((r: any) => {
          // Milyemi 0 yazılmış kayıt (12.10–20.11 arası Sarraf ekranı): gerçek satış milyemi has / miktar; ürün tanımındaki değer değil
          const mVal = (r.MILYEM !== null && r.MILYEM !== undefined && Number(r.MILYEM) !== 0)
            ? Number(r.MILYEM)
            : Number(r.MIKTAR) > 0 && Number(r.HAS_GRAM) > 0
            ? Number((Number(r.HAS_GRAM) / Number(r.MIKTAR)).toFixed(4))
            : (r.HAS_ORANI !== null && r.HAS_ORANI !== undefined && Number(r.HAS_ORANI) !== 0
              ? Number(r.HAS_ORANI)
              : (r.PARA_HAS_ORANI !== null && r.PARA_HAS_ORANI !== undefined && Number(r.PARA_HAS_ORANI) !== 0
                ? Number(r.PARA_HAS_ORANI)
                : (Number(r.MILYEM) || 0)));
          return {
            satirNo: r.SATIR_NO, urunId: r.URUN_ID ?? 0,
            urunKodu: (r.URUN_KODU || "").trim(), urunAdi: r.URUN_ADI || "",
            miktar: Number(r.MIKTAR) || 0, milyem: mVal, hasGram: Number(r.HAS_GRAM) || 0,
            adet: Number(r.ADET) || 0, iscilikiMiktari: Number(r.ISCILIK_MIKTARI) || 0,
            iscilikHasGram: Number(r.ISCILIK_HAS_GRAM) || 0, aciklama: r.ACIKLAMA || null,
            iscilikHesaplamaSekli: r.ISCILIK_HESAPLAMA_SEKLI ?? null,
            iscilikTutari: Number(r.ISCILIK_TUTARI) || 0,
            kur: Number(r.KUR) || 0, tutar: Number(r.TUTAR) || 0, urunTipi: r.URUN_TIPI ?? 0,
            karat: r.KARAT != null ? Number(r.KARAT) : null, sarrafFisiSatiriId: r.SARRAF_FISI_SATIRI_ID,
          };
        }),
        odemeSatirlari: odemeler.map((r: any) => {
          // Milyemi 0 yazılmış kayıt (12.10–20.11 arası Sarraf ekranı): gerçek satış milyemi has / miktar; ürün tanımındaki değer değil
          const mVal = (r.MILYEM !== null && r.MILYEM !== undefined && Number(r.MILYEM) !== 0)
            ? Number(r.MILYEM)
            : Number(r.MIKTAR) > 0 && Number(r.HAS_GRAM) > 0
            ? Number((Number(r.HAS_GRAM) / Number(r.MIKTAR)).toFixed(4))
            : (r.HAS_ORANI !== null && r.HAS_ORANI !== undefined && Number(r.HAS_ORANI) !== 0
              ? Number(r.HAS_ORANI)
              : (r.PARA_HAS_ORANI !== null && r.PARA_HAS_ORANI !== undefined && Number(r.PARA_HAS_ORANI) !== 0
                ? Number(r.PARA_HAS_ORANI)
                : (Number(r.MILYEM) || 0)));
          const rawOat = Number(r.ODEME_ARACI_TURU) || 0;
          let effectiveCariKod = (r.CARI_KOD || "").trim();
          let effectiveCariUnvan = r.CARI_UNVAN || "";
          if (rawOat === 2) {
            effectiveCariKod = (r.POS_KODU || effectiveCariKod || "").trim();
            effectiveCariUnvan = r.POS_ADI || effectiveCariUnvan || "";
          } else if (rawOat === 3) {
            effectiveCariKod = (r.BANKA_HESAP_NO || effectiveCariKod || "").trim();
            effectiveCariUnvan = r.BANKA_HESAP_ADI || effectiveCariUnvan || "";
          }

          let effectiveParaKodu = (r.PARA_KODU || r.P_PARA_KODU || "").trim();
          let effectiveParaAdi = r.PARA_ADI || r.P_PARA_ADI || "";

          if (r.ISKONTO_ID && iskontolar.length > 0) {
            const matchIsk = iskontolar.find((isk: any) => isk.ISKONTO_ID === r.ISKONTO_ID);
            if (matchIsk) {
              if (!effectiveParaKodu || effectiveParaKodu === "TL") effectiveParaKodu = (matchIsk.KOD || `ISK-${matchIsk.ISKONTO_ID}`).trim();
              if (!effectiveParaAdi || effectiveParaAdi === "TÜRK LİRASI") effectiveParaAdi = matchIsk.TANIM || "İSKONTO";
            }
          }

          // If POS or Banka and paraKodu is empty, default to "TL"
          if ((rawOat === 2 || rawOat === 3) && !effectiveParaKodu) {
            effectiveParaKodu = "TL";
            effectiveParaAdi = "TÜRK LİRASI";
          }

          return {
            satirNo: r.SATIR_NO, islemeYeri: r.ISLEME_YERI, odemeAraciTuru: rawOat,
            cariKartId: r.CARI_KART_ID ?? null, cariKod: effectiveCariKod, cariUnvan: effectiveCariUnvan,
            bankaId: r.POS_CIHAZI_ID ?? r.BANKA_HESABI_ID ?? r.BANKA_ID ?? (rawOat === 3 ? r.CARI_KART_ID : null),
            posCihaziId: r.POS_CIHAZI_ID ?? (rawOat === 2 ? r.CARI_KART_ID : null),
            paraId: r.PARA_ID ?? null, paraKodu: effectiveParaKodu, paraAdi: effectiveParaAdi,
            iskontoId: r.ISKONTO_ID ?? null,
            adet: Number(r.ADET) || 0,
            miktar: Number(r.MIKTAR) || 0, milyem: mVal, hasGram: Number(r.HAS_GRAM) || 0,
            kur: Number(r.KUR) || 0, tutar: Number(r.TUTAR) || 0,
            aciklama: r.ACIKLAMA || null,
          };
        }),
      };
    } catch (err: any) {
      logger.error("getFisById error:", err);
      throw ApiError.internal("Sarraf fişi yüklenemedi: " + (err?.message || ""));
    }
  }

  public static async saveFis(dto: SaveSarrafFisDto, dbContext?: { dbServer?: string; dbName?: string }): Promise<{ sarrafFisiId: number; fisNo: string; seriNo?: string; belgeNo?: string; yeniKayit: boolean }> {
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
    await this.ensureSchema(pool);

    try {
      const ckRes = await pool.request().query(`
        SELECT cc.name, cc.definition 
        FROM sys.check_constraints cc 
        WHERE cc.name LIKE '%CKODVZ_ODEME_SATIRI%' OR OBJECT_NAME(cc.parent_object_id) = 'TODVZ_ODEME_SATIRI'
      `);
      logger.info(`[DEBUG CK] Constraints: ${JSON.stringify(ckRes.recordset)}`);
      logger.info(`[DEBUG DTO ODEME] ${JSON.stringify(dto.odemeSatirlari)}`);
    } catch (e: any) {
      logger.warn(`[DEBUG CK FAIL] ${e.message}`);
    }

    await pool.request().query(`
      IF COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'ISTATISTIK_ID') IS NULL ALTER TABLE dbo.TODVZ_SARRAF_FISI ADD [ISTATISTIK_ID] INT NULL;
      IF COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'BANKA_ACIKLAMA') IS NULL ALTER TABLE dbo.TODVZ_SARRAF_FISI ADD [BANKA_ACIKLAMA] VARCHAR(250) NULL;
      IF COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'E_BELGE_ISTISNA_KODU') IS NULL ALTER TABLE dbo.TODVZ_SARRAF_FISI ADD [E_BELGE_ISTISNA_KODU] VARCHAR(10) NULL;
      IF COL_LENGTH('dbo.TODVZ_ODEME_SATIRI', 'ISKONTO_ID') IS NULL ALTER TABLE dbo.TODVZ_ODEME_SATIRI ADD [ISKONTO_ID] INT NULL;
      IF COL_LENGTH('dbo.TODVZ_ODEME_SATIRI', 'ACIKLAMA') IS NULL ALTER TABLE dbo.TODVZ_ODEME_SATIRI ADD [ACIKLAMA] VARCHAR(250) NULL;
      IF COL_LENGTH('dbo.TODVZ_ODEME_SATIRI', 'BANKA_ACIKLAMA') IS NULL ALTER TABLE dbo.TODVZ_ODEME_SATIRI ADD [BANKA_ACIKLAMA] VARCHAR(250) NULL;
      IF COL_LENGTH('dbo.TODVZ_ODEME_SATIRI', 'PARA_KODU') IS NULL ALTER TABLE dbo.TODVZ_ODEME_SATIRI ADD [PARA_KODU] VARCHAR(50) NULL;
      IF COL_LENGTH('dbo.TODVZ_ODEME_SATIRI', 'PARA_ADI') IS NULL ALTER TABLE dbo.TODVZ_ODEME_SATIRI ADD [PARA_ADI] VARCHAR(100) NULL;
      -- Aşağıdaki UPDATE ADET ve BANKA_ID kolonlarını, kaydet yordamı CARI_KART_ID kolonunu kullanır (göç 034; ortak alan denetimi 19.11.2026, #1)
      IF COL_LENGTH('dbo.TODVZ_ODEME_SATIRI', 'ADET') IS NULL ALTER TABLE dbo.TODVZ_ODEME_SATIRI ADD [ADET] FLOAT NULL;
      IF COL_LENGTH('dbo.TODVZ_ODEME_SATIRI', 'BANKA_ID') IS NULL ALTER TABLE dbo.TODVZ_ODEME_SATIRI ADD [BANKA_ID] INT NULL;
      IF COL_LENGTH('dbo.TODVZ_ODEME_SATIRI', 'CARI_KART_ID') IS NULL ALTER TABLE dbo.TODVZ_ODEME_SATIRI ADD [CARI_KART_ID] INT NULL;
    `).catch(() => {});

    // e-Belge KDV kodu kolonu (göç 022): yoksa (yetki / eski şema) fiş yine kaydedilir, yalnız kod yazılmaz
    const istisnaKoduKolonu = (await pool.request().query(`SELECT COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'E_BELGE_ISTISNA_KODU') AS L`).catch(() => ({ recordset: [{ L: null }] }))).recordset[0]?.L != null;
    const req = pool.request();

    // Milyem kolonu (TAMSAYI) binde tutulur (916, 930). Sarraf ekranı ondalık gönderiyordu (0,93): tamsayıya yuvarlanıp 0 yazılıyor,
    // fiş düzeltmeye açılınca ürün tanımındaki milyem geliyor, eski program ve raporlar 0 görüyordu. Ondalık (≤ 1) binde çevrilir;
    // Hızlı Satış gibi binde gönderenler değişmez (ortak alan denetimi 20.11.2026, ekran denemesi)
    const milyemBinde = (val: any): number => { const m = parseNum(val); return m > 0 && m <= 1 ? Math.round(m * 1000) : Math.round(m); };

    const parseNum = (val: any): number => {
      if (val === null || val === undefined || val === "") return 0;
      if (typeof val === "number") return isNaN(val) ? 0 : val;
      let s = String(val).trim().replace(/\s/g, "");
      if (s.includes(".") && s.includes(",")) {
        s = s.replace(/\./g, "").replace(",", ".");
      } else if (s.includes(",")) {
        s = s.replace(",", ".");
      } else if ((s.match(/\./g) || []).length > 1) {
        s = s.replace(/\./g, "");
      }
      const n = parseFloat(s);
      return isNaN(n) ? 0 : n;
    };

    const safeDate = (val: any): Date | null => {
      if (!val) return null;
      if (val instanceof Date) {
        if (isNaN(val.getTime())) return null;
        const y = val.getFullYear();
        if (y <= 1900 || y > 9999) return null;
        return val;
      }
      let str = String(val).trim();
      if (
        !str ||
        str === "null" ||
        str === "undefined" ||
        str === "NaN" ||
        str === "0" ||
        str === "0000-00-00" ||
        str.startsWith("0001-01-01") ||
        str.startsWith("1899-12-30") ||
        str.startsWith("1900-01-01")
      ) {
        return null;
      }
      if (/^\d{2}\.\d{2}\.\d{4}/.test(str)) {
        const parts = str.split(".");
        str = `${parts[2].slice(0, 4)}-${parts[1]}-${parts[0]}`;
      }
      const dt = new Date(str);
      if (isNaN(dt.getTime())) return null;
      const y = dt.getFullYear();
      if (y <= 1900 || y > 9999) return null;
      return dt;
    };

    const parseDate = (d: any): Date => {
      const dt = safeDate(d);
      return dt || new Date();
    };

    const isResetNumbers = Boolean(dto.resetNumbers);
    const rawSeriNo = isResetNumbers ? "" : (dto.seriNo || "").trim();
    const rawBelgeNo = dto.belgeNoKesin?.trim() || (isResetNumbers ? "" : (dto.belgeNo || dto.irsaliyeNo || dto.fisNo || "").trim());
    // Belge no'su boş kaydedilmiş fiş yeniden kaydedilince de boş kalır (docs/NUMARATOR_YOL_HARITASI.md §5b)
    let belgeNoBos = Boolean(dto.belgeNoBos);
    if (!belgeNoBos && dto.sarrafFisiId && !isResetNumbers && !dto.gayriResmiNumara && (!rawBelgeNo || rawBelgeNo === rawSeriNo)) {
      const kayitli = await pool.request().input("id", sql.Int, Number(dto.sarrafFisiId))
        .query(`SELECT RTRIM(ISNULL(IRSALIYE_NO,'')) B FROM dbo.TODVZ_SARRAF_FISI WHERE SARRAF_FISI_ID=@id`);
      belgeNoBos = kayitli.recordset.length > 0 && !kayitli.recordset[0].B;
    }

    let effectiveSeriNo: string | null = null;
    if (rawSeriNo && /\d/.test(rawSeriNo)) {
      effectiveSeriNo = rawSeriNo;
    } else {
      effectiveSeriNo = null;
    }

    let effectiveBelgeNo: string | null = null;
    if (rawBelgeNo && rawBelgeNo !== rawSeriNo) {
      effectiveBelgeNo = rawBelgeNo;
    } else {
      effectiveBelgeNo = null;
    }

    let effectiveKdv = dto.kdv != null && !isNaN(parseNum(dto.kdv)) ? parseNum(dto.kdv) : null;
    if (effectiveKdv === null) {
      if (dto.kdvOrani != null && parseNum(dto.kdvOrani) > 0) {
        const totIscilik = (dto.satirlar || []).reduce((s, r) => s + (parseNum(r.iscilikHasGram) || 0), 0);
        effectiveKdv = (parseNum(dto.kdvOrani) * (parseNum(dto.altinHasKuru) || 0) * totIscilik) / 100;
      } else {
        effectiveKdv = 0;
      }
    }

    req.input("IN_SARRAF_FISI_ID", sql.Int, dto.sarrafFisiId ? Number(dto.sarrafFisiId) : null);
    req.input("IN_VEZNE_ID", sql.Int, Number(dto.vezneId) || 1);
    req.input("IN_CARI_KART_ID", sql.Int, dto.cariKartId ? Number(dto.cariKartId) : null);
    req.input("IN_TARIH", sql.DateTime, parseDate(dto.tarih));
    req.input("IN_SAAT", sql.DateTime, dto.saat ? (safeDate(dto.saat) || parseDate(dto.tarih)) : new Date());
    req.input("IN_FIS_NO", sql.Char(20), effectiveSeriNo);
    req.input("IN_IRSALIYE_NO", sql.Char(20), effectiveBelgeNo);
    req.input("IN_BELGE_NO_BOS", sql.Bit, belgeNoBos);
    req.input("IN_GAYRI_RESMI_NO", sql.Bit, Boolean(dto.gayriResmiNumara));
    req.input("IN_TIP", sql.TinyInt, parseNum(dto.tip));
    req.input("IN_ALTIN_HAS_KURU", sql.Float, parseNum(dto.altinHasKuru));
    req.input("IN_KDV_ORANI", sql.Float, dto.kdvOrani != null && !isNaN(parseNum(dto.kdvOrani)) ? parseNum(dto.kdvOrani) : null);
    req.input("IN_KDV", sql.Float, parseNum(effectiveKdv));
    req.input("IN_E_BELGE_ISTISNA_KODU", sql.VarChar(10), String(dto.istisnaKodu ?? "").trim().slice(0, 10) || null);
    req.input("IN_E_FATURA_POSTA", sql.VarChar(200), dto.eFaturaPosta ?? null);
    req.input("IN_E_IRSALIYE_POSTA", sql.VarChar(200), dto.eIrsaliyePosta ?? null);
    req.input("IN_IRSALIYE_ZAMANI", sql.DateTime, safeDate(dto.irsaliyeZamani));
    req.input("IN_KISILIK_TIPI", sql.TinyInt, dto.kisilikTipi !== undefined && dto.kisilikTipi !== null ? parseNum(dto.kisilikTipi) : 0);
    req.input("IN_UYRUK_ID", sql.Int, dto.uyrukId ? Number(dto.uyrukId) : null);
    req.input("IN_ULKE_ID", sql.Int, dto.ulkeId ? Number(dto.ulkeId) : null);
    req.input("IN_PASAPORT_NO", sql.Char(20), dto.pasaportNo ?? null);
    req.input("IN_HUKUKI_YAPI_ID", sql.Int, dto.hukukiYapiId ? Number(dto.hukukiYapiId) : null);
    req.input("IN_VERGI_DAIRESI_ID", sql.Int, dto.vergiDairesiId ? Number(dto.vergiDairesiId) : null);
    req.input("IN_VERGI_KIMLIK_NO", sql.Char(20), dto.vergiKimlikNo ?? null);
    req.input("IN_BABA_ADI", sql.VarChar(200), dto.babaAdi ?? null);
    req.input("IN_ADRES", sql.VarChar(100), dto.adres ?? null);
    req.input("IN_ILCE_ID", sql.Int, dto.ilceId ? Number(dto.ilceId) : null);
    req.input("IN_POSTA_KODU_ID", sql.Int, dto.postaKoduId ? Number(dto.postaKoduId) : null);
    req.input("IN_IL_ID", sql.Int, dto.ilId ? Number(dto.ilId) : null);
    req.input("IN_VEKIL_TURU", sql.TinyInt, dto.vekilTuru !== undefined && dto.vekilTuru !== null ? parseNum(dto.vekilTuru) : null);
    req.input("IN_VEKIL_KISILIK_TIPI", sql.TinyInt, dto.vekilKisilikTipi !== undefined && dto.vekilKisilikTipi !== null ? parseNum(dto.vekilKisilikTipi) : null);
    req.input("IN_VEKIL_ADI", sql.VarChar(200), dto.vekilAdi ?? null);
    req.input("IN_VEKIL_KIMLIK_NO", sql.Char(20), dto.vekilKimlikNo ?? null);
    req.input("IN_EPOSTA", sql.VarChar(100), dto.eposta ?? null);
    req.input("IN_TELEFON_NO", sql.VarChar(20), dto.telefonNo ?? null);
    req.input("IN_MESLEK_ID", sql.Int, dto.meslekId ? Number(dto.meslekId) : null);
    req.input("IN_DOGUM_TARIHI", sql.DateTime, safeDate(dto.dogumTarihi));
    req.input("IN_DOGUM_YERI", sql.VarChar(100), dto.dogumYeri ?? null);
    req.input("IN_KIMLIK_SERI_NO", sql.Char(20), dto.kimlikSeriNo ?? null);
    req.input("IN_ANNE_ADI", sql.VarChar(200), dto.anneAdi ?? null);
    req.input("IN_MASAK_LISTESINDE_VAR", sql.Bit, dto.masakListesindeVar ? 1 : 0);
    req.input("IN_SUPHELI_ISLEMLER_YETKILI_ID", sql.Int, dto.supheliIslemlerYetkiliId ? Number(dto.supheliIslemlerYetkiliId) : null);
    req.input("IN_YETKILI_KISI_ID", sql.Int, dto.yetkiliKisiId ? Number(dto.yetkiliKisiId) : null);
    req.input("IN_SIRKET_TURU", sql.TinyInt, dto.sirketTuru !== undefined && dto.sirketTuru !== null ? parseNum(dto.sirketTuru) : null);
    req.input("IN_KIMLIK_GECERLILIK_TARIHI", sql.DateTime, safeDate(dto.kimlikGecerlilikTarihi));
    req.input("IN_KIMLIK_BELGE_TURU", sql.TinyInt, dto.kimlikBelgeTuru !== undefined && dto.kimlikBelgeTuru !== null ? parseNum(dto.kimlikBelgeTuru) : null);
    req.input("IN_DERNEK_AMACI", sql.VarChar(200), dto.dernekAmaci ?? null);
    req.input("IN_YETKILI_KISI", sql.NVarChar(200), dto.yetkiliKisi ?? null);
    req.input("IN_CINSIYET", sql.NVarChar(20), dto.cinsiyet ? String(dto.cinsiyet).trim().slice(0, 20) : null);
    req.input("IN_KIMLIK_KAYNAGI", sql.NVarChar(100), dto.kimlikKaynagi ? String(dto.kimlikKaynagi).trim().slice(0, 100) : null);
    req.input("IN_MESLEK_UNVANI", sql.NVarChar(150), dto.meslekUnvani ? String(dto.meslekUnvani).trim().slice(0, 150) : null);
    req.input("IN_CALISTIGI_KURUM", sql.NVarChar(200), dto.calistigiKurum ? String(dto.calistigiKurum).trim().slice(0, 200) : null);
    req.input("IN_VEKIL_TIPI", sql.NVarChar(50), dto.vekilTipi ? String(dto.vekilTipi).trim().slice(0, 50) : null);
    req.input("IN_BANKA_HESABI_ID", sql.Int, dto.bankaHesabiId ? Number(dto.bankaHesabiId) : null);
    req.input("IN_E_BELGE_NOT", sql.NVarChar(500), dto.eBelgeNot ? String(dto.eBelgeNot).trim().slice(0, 500) : null);
    req.input("IN_BELGE_TURU", sql.TinyInt, parseNum(dto.belgeTuru));
    req.input("IN_SOFOR_ID", sql.Int, dto.soforId ? Number(dto.soforId) : null);
    const rawUnvan = (dto.unvan || "").trim();
    const finalUnvan = rawUnvan && rawUnvan.length > 0 ? rawUnvan : "İsim beyan edilmemiştir";
    req.input("IN_UNVAN", sql.VarChar(200), finalUnvan);
    req.input("IN_FAVORI_PARA_ID", sql.Int, dto.favoriParaId ? Number(dto.favoriParaId) : null);
    req.input("IN_ALIS_KURU", sql.Float, parseNum(dto.alisKuru));
    req.input("IN_SATIS_KURU", sql.Float, parseNum(dto.satisKuru));
    req.input("IN_GUMUS_HAS_KURU", sql.Float, parseNum(dto.gumusHasKuru));
    req.input("IN_KULLANICI_ID", sql.Int, parseNum(dto.kullaniciId) || 1);
    req.input("IN_GUID", sql.VarChar(40), dto.guid ?? null);
    req.input("IN_DEGISIKLIK_TAKIP_VAR", sql.Bit, dto.degisiklikTakipVar ? 1 : 0);
    req.input("IN_YAZDIRILAN_BELGE_TIPI", sql.TinyInt, dto.yazdirilanBelgeTipi !== undefined && dto.yazdirilanBelgeTipi !== null ? parseNum(dto.yazdirilanBelgeTipi) : 0);
    req.input("IN_ISTATISTIK_ID", sql.Int, dto.istatistikId ? Number(dto.istatistikId) : null);
    req.input("IN_ISTATISTIK_KODU", sql.VarChar(50), dto.istatistikKodu ? dto.istatistikKodu.trim() : null);
    req.input("IN_BANKA_ACIKLAMA", sql.VarChar(250), dto.bankaAciklama ? dto.bankaAciklama.trim().slice(0, 250) : null);

    let belgeBuffer: Buffer | null = null;
    if (dto.kimlikBelgeData) {
      const m = dto.kimlikBelgeData.match(/^data:([^;]+);base64,(.+)$/);
      if (m) {
        belgeBuffer = Buffer.from(m[2], "base64");
      } else {
        belgeBuffer = Buffer.from(dto.kimlikBelgeData, "base64");
      }
    }
    req.input("IN_KIMLIK_DEGISTIRME_NEDENI", sql.NVarChar(100), dto.kimlikDegistirmeNedeni || null);
    req.input("IN_KIMLIK_BELGE_DATA", sql.VarBinary(sql.MAX), belgeBuffer);
    req.input("IN_KIMLIK_BELGE_MIME", sql.VarChar(100), dto.kimlikBelgeMime || null);
    req.input("IN_KIMLIK_BELGE_DOSYA_ADI", sql.NVarChar(255), dto.kimlikBelgeDosyaAdi || null);

    const validLines = (dto.satirlar || []).filter((s) => s.urunId && Number(s.urunId) > 0);
    const lineValuesSql = validLines.map((s, idx) => {
      const p = `s_${idx}`;
      req.input(`${p}_sId`, sql.Int, s.satirId ? Number(s.satirId) : null);
      req.input(`${p}_sNo`, sql.Int, parseNum(s.satirNo) || (idx + 1));
      req.input(`${p}_uId`, sql.Int, Number(s.urunId));
      req.input(`${p}_mik`, sql.Float, parseNum(s.miktar));
      req.input(`${p}_mil`, sql.Float, milyemBinde(s.milyem));
      req.input(`${p}_hg`, sql.Float, parseNum(s.hasGram));
      req.input(`${p}_ad`, sql.Int, Math.round(parseNum(s.adet)));
      req.input(`${p}_im`, sql.Float, parseNum(s.iscilikiMiktari));
      req.input(`${p}_ihg`, sql.Float, parseNum(s.iscilikHasGram));
      req.input(`${p}_it`, sql.Float, parseNum(s.iscilikTutari));
      req.input(`${p}_ac`, sql.VarChar(100), s.aciklama || null);
      req.input(`${p}_ihs`, sql.TinyInt, parseNum(s.iscilikHesaplamaSekli));
      req.input(`${p}_kur`, sql.Float, parseNum(s.kur));
      req.input(`${p}_tut`, sql.Float, parseNum(s.tutar));
      req.input(`${p}_ut`, sql.TinyInt, parseNum(s.urunTipi));
      req.input(`${p}_uop`, sql.Int, s.urunOgesiParaId ? Number(s.urunOgesiParaId) : null);
      req.input(`${p}_kar`, sql.Float, s.karat != null && !isNaN(parseNum(s.karat)) && parseNum(s.karat) > 0 ? parseNum(s.karat) : null);
      return `(@${p}_sId, @${p}_sNo, @${p}_uId, @${p}_mik, @${p}_mil, @${p}_hg, @${p}_ad, @${p}_im, @${p}_ihg, @${p}_it, @${p}_ac, @${p}_ihs, @${p}_kur, @${p}_tut, @${p}_ut, @${p}_uop, @${p}_kar)`;
    });

    let validOdemeler = (dto.odemeSatirlari || []).filter((o) => {
      const m = parseNum(o.miktar);
      const t = parseNum(o.tutar);
      const h = parseNum(o.hasGram);
      const a = parseNum(o.adet);
      return m > 0 || t > 0 || h > 0 || a > 0;
    });

    if (validOdemeler.length === 0 && validLines.length > 0) {
      const totTutar = validLines.reduce((s, l) => s + (parseNum(l.tutar) || 0), 0);
      const totHas = validLines.reduce((s, l) => s + (parseNum(l.hasGram) || 0) + (parseNum(l.iscilikHasGram) || 0), 0);
      const effectiveHasKuru = parseNum(dto.altinHasKuru) > 0 ? parseNum(dto.altinHasKuru) : 1;
      const effectiveTutar = totTutar > 0 ? totTutar : (totHas * effectiveHasKuru);
      if (effectiveTutar > 0 || totHas > 0) {
        validOdemeler.push({
          satirNo: 1,
          islemeYeri: 0,
          odemeAraciTuru: 0,
          paraId: null,
          miktar: effectiveTutar > 0 ? effectiveTutar : totHas,
          milyem: 0,
          hasGram: totHas,
          kur: 1,
          tutar: effectiveTutar,
        });
      }
    }

    // TODVZ_HESAP.ISKONTO_ID göç 034'le / Kasa Hesap ekranıyla gelir; korumasız okunursa bütün kayıt derlemede düşer.
    // Kolon yoksa hesap yalnız kod / adla aranır (ortak alan denetimi 19.11.2026, #10)
    const hesapOdemesiVar = validOdemeler.some((o) => parseNum(o.odemeAraciTuru) === 3);
    const hesapIskontoKolonu = hesapOdemesiVar
      && (await pool.request().query(`SELECT COL_LENGTH('dbo.TODVZ_HESAP', 'ISKONTO_ID') AS L`).catch(() => ({ recordset: [{ L: null }] }))).recordset[0]?.L != null;

    const odemeValuesSql = validOdemeler.map((o, idx) => {
      const p = `o_${idx}`;
      const rawOat = parseNum(o.odemeAraciTuru);
      const posCihaziId = rawOat === 2 ? (o.posCihaziId ?? o.bankaId ?? o.cariKartId ?? null) : null;
      const cariKartId = rawOat === 1 ? (o.cariKartId ?? dto.cariKartId ?? null) : (rawOat === 3 ? (o.cariKartId ?? o.bankaId ?? null) : null);

      let oat = rawOat;
      if (oat === 1 && !cariKartId) oat = 0;
      if (oat === 2 && !posCihaziId) oat = 0;

      let iy = oat === 1 ? 1 : (oat === 2 ? 3 : (oat === 3 ? 2 : (o.islemeYeri != null ? parseNum(o.islemeYeri) : 0)));
      if (iy === 1 && !cariKartId) iy = 0;
      if (iy === 3 && !posCihaziId) iy = 0;

      const mik = parseNum(o.miktar) > 0 ? parseNum(o.miktar) : (parseNum(o.adet) > 0 ? parseNum(o.adet) : (parseNum(o.tutar) > 0 ? parseNum(o.tutar) : 0));
      const kur = parseNum(o.kur) > 0 ? parseNum(o.kur) : 1;
      const tut = parseNum(o.tutar) > 0 ? parseNum(o.tutar) : (mik * kur);

      const isPos = Boolean(posCihaziId);
      req.input(`${p}_sNo`, sql.Int, parseNum(o.satirNo) || (idx + 1));
      req.input(`${p}_iy`, sql.TinyInt, iy);
      req.input(`${p}_oat`, sql.TinyInt, oat);
      req.input(`${p}_pid`, sql.Int, isPos ? null : (o.paraId ? Number(o.paraId) : null));
      req.input(`${p}_pkod`, sql.VarChar(50), (o.paraKodu || "").trim());
      req.input(`${p}_pad`, sql.VarChar(100), (o.paraAdi || "").trim());
      req.input(`${p}_iskId`, sql.Int, o.iskontoId ? Number(o.iskontoId) : null);
      req.input(`${p}_ckId`, sql.Int, cariKartId ? Number(cariKartId) : null);
      req.input(`${p}_pos`, sql.Int, isPos && posCihaziId ? Number(posCihaziId) : null);
      req.input(`${p}_ad`, sql.Int, Math.round(parseNum(o.adet)));
      req.input(`${p}_bankaId`, sql.Int, o.bankaId ? Number(o.bankaId) : null);
      req.input(`${p}_mik`, sql.Float, mik);
      req.input(`${p}_mil`, sql.Float, milyemBinde(o.milyem));
      req.input(`${p}_hg`, sql.Float, parseNum(o.hasGram));
      req.input(`${p}_kur`, sql.Float, kur);
      req.input(`${p}_tut`, sql.Float, tut);
      req.input(`${p}_ack`, sql.VarChar(250), o.aciklama ? o.aciklama.trim().slice(0, 250) : null);
      req.input(`${p}_dg`, sql.Bit, o.degistirildi ? 1 : 0);

      const paraIdExpr = isPos
        ? `NULL`
        : `COALESCE(@${p}_pid, (SELECT TOP 1 PARA_ID FROM TODVZ_PARA WHERE UPPER(LTRIM(RTRIM(KOD))) = UPPER(@${p}_pkod)), @DEFAULT_TL_PARA_ID, 1)`;

      return `(@${p}_sNo, @${p}_iy, @${p}_oat, ${paraIdExpr}, @${p}_pos, @${p}_mik, @${p}_mil, @${p}_hg, @${p}_kur, @${p}_tut, @${p}_dg, @${p}_ckId)`;
    });

    const batchQuery = `
      SET NOCOUNT ON;

      DECLARE @DEFAULT_TL_PARA_ID INT;
      SELECT TOP 1 @DEFAULT_TL_PARA_ID = PARA_ID FROM TODVZ_PARA WHERE UPPER(LTRIM(RTRIM(KOD))) IN ('TL','TRY','TL.','TRL','YTL') ORDER BY SIRA_NO, PARA_ID;
      IF @DEFAULT_TL_PARA_ID IS NULL
        SELECT TOP 1 @DEFAULT_TL_PARA_ID = PARA_ID FROM TODVZ_PARA WHERE UPPER(AD) LIKE '%LİRA%' OR UPPER(AD) LIKE '%LIRA%' ORDER BY SIRA_NO, PARA_ID;
      IF @DEFAULT_TL_PARA_ID IS NULL
        SELECT TOP 1 @DEFAULT_TL_PARA_ID = PARA_ID FROM TODVZ_PARA ORDER BY SIRA_NO, PARA_ID;

      IF OBJECT_ID('tempdb..#TODVZ_ISKELE_SARRAF_FISI_SATIRI') IS NOT NULL DROP TABLE #TODVZ_ISKELE_SARRAF_FISI_SATIRI;
      CREATE TABLE #TODVZ_ISKELE_SARRAF_FISI_SATIRI (
        SATIR_ID INT NULL, SATIR_NO INT NOT NULL, URUN_ID INT NULL,
        MIKTAR FLOAT NOT NULL DEFAULT 0, MILYEM FLOAT NOT NULL DEFAULT 0,
        HAS_GRAM FLOAT NOT NULL DEFAULT 0, ADET INT NOT NULL DEFAULT 0,
        ISCILIK_MIKTARI FLOAT NOT NULL DEFAULT 0, ISCILIK_HAS_GRAM FLOAT NOT NULL DEFAULT 0,
        ISCILIK_TUTARI FLOAT NOT NULL DEFAULT 0,
        ACIKLAMA VARCHAR(100) NULL, ISCILIK_HESAPLAMA_SEKLI TINYINT NOT NULL DEFAULT 0,
        KUR FLOAT NOT NULL DEFAULT 1, TUTAR FLOAT NOT NULL DEFAULT 0,
        URUN_TIPI TINYINT NOT NULL DEFAULT 0, URUN_OGESI_PARA_ID INT NULL, KARAT FLOAT NULL
      );

      IF OBJECT_ID('tempdb..#TODVZ_ISKELE_ODEME_SATIRI') IS NOT NULL DROP TABLE #TODVZ_ISKELE_ODEME_SATIRI;
      CREATE TABLE #TODVZ_ISKELE_ODEME_SATIRI (
        SATIR_NO INT NOT NULL, ISLEME_YERI TINYINT NOT NULL DEFAULT 0,
        ODEME_ARACI_TURU TINYINT NOT NULL DEFAULT 0, PARA_ID INT NULL,
        POS_CIHAZI_ID INT NULL, MIKTAR FLOAT NOT NULL DEFAULT 0,
        MILYEM FLOAT NOT NULL DEFAULT 0, HAS_GRAM FLOAT NOT NULL DEFAULT 0,
        KUR FLOAT NOT NULL DEFAULT 1, TUTAR FLOAT NOT NULL DEFAULT 0, DEGISTIRILDI BIT NOT NULL DEFAULT 0,
        CARI_KART_ID INT NULL
      );

      IF OBJECT_ID('tempdb..#TODVZ_ISKELE_URUN_OGESI_ISLEMI') IS NOT NULL DROP TABLE #TODVZ_ISKELE_URUN_OGESI_ISLEMI;
      CREATE TABLE #TODVZ_ISKELE_URUN_OGESI_ISLEMI (
        SATIR_NO INT NOT NULL, URUN_OGESI_ID INT NOT NULL,
        ADET INT NOT NULL DEFAULT 1, GRAMAJ FLOAT NULL, FIYAT FLOAT NULL
      );

      ${lineValuesSql.length > 0 ? `INSERT INTO #TODVZ_ISKELE_SARRAF_FISI_SATIRI (
        SATIR_ID, SATIR_NO, URUN_ID, MIKTAR, MILYEM, HAS_GRAM, ADET,
        ISCILIK_MIKTARI, ISCILIK_HAS_GRAM, ISCILIK_TUTARI, ACIKLAMA, ISCILIK_HESAPLAMA_SEKLI,
        KUR, TUTAR, URUN_TIPI, URUN_OGESI_PARA_ID, KARAT
      ) VALUES ${lineValuesSql.join(",\n")};` : ""}

      ${odemeValuesSql.length > 0 ? `INSERT INTO #TODVZ_ISKELE_ODEME_SATIRI (
        SATIR_NO, ISLEME_YERI, ODEME_ARACI_TURU, PARA_ID, POS_CIHAZI_ID,
        MIKTAR, MILYEM, HAS_GRAM, KUR, TUTAR, DEGISTIRILDI, CARI_KART_ID
      ) VALUES ${odemeValuesSql.join(",\n")};` : ""}

      DECLARE @OUT_SARRAF_FISI_ID INT = @IN_SARRAF_FISI_ID;
      DECLARE @OUT_FIS_NO CHAR(20) = @IN_FIS_NO;
      DECLARE @OUT_IRSALIYE_NO CHAR(20) = @IN_IRSALIYE_NO;
      DECLARE @OUT_YENI_KAYIT BIT = 0;

      DECLARE @EFFECTIVE_FAVORI_PARA_ID INT = @IN_FAVORI_PARA_ID;
      IF @EFFECTIVE_FAVORI_PARA_ID IS NULL
      BEGIN
        SET @EFFECTIVE_FAVORI_PARA_ID = @DEFAULT_TL_PARA_ID;
      END;
      IF @EFFECTIVE_FAVORI_PARA_ID IS NULL
      BEGIN
        SELECT TOP 1 @EFFECTIVE_FAVORI_PARA_ID = PARA_ID FROM TODVZ_PARA ORDER BY SIRA_NO, PARA_ID;
      END;

      -- İstatistik Kodu -> Fiş Dizayn Tipi (0..3) çözümlemesi (Seri No ve Belge No üretiminden önce)
      DECLARE @CALC_FIS_DIZAYN_TIPI INT = 0;
      IF (@IN_ISTATISTIK_ID IS NULL AND @IN_ISTATISTIK_KODU IS NOT NULL AND LEN(LTRIM(RTRIM(@IN_ISTATISTIK_KODU))) > 0)
      BEGIN
        SELECT TOP 1 @IN_ISTATISTIK_ID = ISTATISTIK_ID
        FROM [dbo].[TODVZ_ISTATISTIK] WITH (NOLOCK)
        WHERE LTRIM(RTRIM(KOD)) = LTRIM(RTRIM(@IN_ISTATISTIK_KODU));
      END;
      IF (@IN_ISTATISTIK_ID IS NOT NULL)
      BEGIN
        SELECT @CALC_FIS_DIZAYN_TIPI = ISNULL(FIS_DIZAYN_TIPI, 0)
        FROM [dbo].[TODVZ_ISTATISTIK] WITH (NOLOCK)
        WHERE ISTATISTIK_ID = @IN_ISTATISTIK_ID;
      END;

      -- 1. SERİ NO (FIS_NO) Otomatik Atama (Sarraf'a özel ayrı seri no: Alış #1..#4 -> TUR 29..32, Satış #1..#4 -> TUR 33..36; yoksa genel Alış/Satış seri no fallback)
      -- SODVZ_SARRAF_FISI_KAYDET öncesinde üretilir ki SP içindeki eski TUR 22..26 mantığı üzerine yazmasın.
      IF (@OUT_FIS_NO IS NULL OR LEN(LTRIM(RTRIM(@OUT_FIS_NO))) = 0)
      BEGIN
        DECLARE @SARRAF_BASE_TUR INT = CASE @IN_TIP WHEN 0 THEN 29 ELSE 33 END;
        DECLARE @SARRAF_NUM_TUR INT = @SARRAF_BASE_TUR + ISNULL(@CALC_FIS_DIZAYN_TIPI, 0);
        IF OBJECT_ID('TODVZ_NUMERATOR') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM TODVZ_NUMERATOR WHERE TUR = @SARRAF_NUM_TUR)
        BEGIN
          IF EXISTS (SELECT 1 FROM TODVZ_NUMERATOR WHERE TUR = @SARRAF_BASE_TUR)
            SET @SARRAF_NUM_TUR = @SARRAF_BASE_TUR;
          ELSE IF EXISTS (SELECT 1 FROM TODVZ_NUMERATOR WHERE TUR BETWEEN @SARRAF_BASE_TUR AND (@SARRAF_BASE_TUR + 3))
            SELECT TOP 1 @SARRAF_NUM_TUR = TUR FROM TODVZ_NUMERATOR WHERE TUR BETWEEN @SARRAF_BASE_TUR AND (@SARRAF_BASE_TUR + 3) ORDER BY TUR ASC;
          ELSE IF EXISTS (SELECT 1 FROM TODVZ_NUMERATOR WHERE TUR = (@IN_TIP * 4 + ISNULL(@CALC_FIS_DIZAYN_TIPI, 0)))
            SET @SARRAF_NUM_TUR = @IN_TIP * 4 + ISNULL(@CALC_FIS_DIZAYN_TIPI, 0);
          ELSE IF EXISTS (SELECT 1 FROM TODVZ_NUMERATOR WHERE TUR = @IN_TIP * 4)
            SET @SARRAF_NUM_TUR = @IN_TIP * 4;
          ELSE IF EXISTS (SELECT 1 FROM TODVZ_NUMERATOR WHERE TUR BETWEEN (@IN_TIP * 4) AND (@IN_TIP * 4 + 3))
            SELECT TOP 1 @SARRAF_NUM_TUR = TUR FROM TODVZ_NUMERATOR WHERE TUR BETWEEN (@IN_TIP * 4) AND (@IN_TIP * 4 + 3) ORDER BY TUR ASC;
        END;

        DECLARE @NUM_YAZICI_ID INT = NULL;
        IF OBJECT_ID('TODVZ_NUMERATOR') IS NOT NULL
        BEGIN
          SELECT TOP 1 @NUM_YAZICI_ID = YAZICI_ID
          FROM TODVZ_NUMERATOR
          WHERE TUR = @SARRAF_NUM_TUR
          ORDER BY CASE WHEN YAZICI_ID IS NOT NULL AND YAZICI_ID > 0 THEN 0 ELSE 1 END, YAZICI_ID DESC;
        END;

        DECLARE @GEN_FIS_NO VARCHAR(20) = NULL;
        DECLARE @GEN_ONEK VARCHAR(50) = NULL;
        DECLARE @GEN_SIFIR BIT = 1;
        DECLARE @GEN_RET INT = 0;

        IF OBJECT_ID('SODVZ_NUMERATOR_URET') IS NOT NULL
        BEGIN
          BEGIN TRY
            EXEC @GEN_RET = SODVZ_NUMERATOR_URET @SARRAF_NUM_TUR, @GEN_FIS_NO OUTPUT, @NUM_YAZICI_ID, 1, @GEN_ONEK OUTPUT, @GEN_SIFIR OUTPUT;
          END TRY
          BEGIN CATCH
          END CATCH;

          IF (@GEN_FIS_NO IS NULL OR LEN(LTRIM(RTRIM(@GEN_FIS_NO))) = 0) AND @NUM_YAZICI_ID IS NOT NULL
          BEGIN
            BEGIN TRY
              EXEC @GEN_RET = SODVZ_NUMERATOR_URET @SARRAF_NUM_TUR, @GEN_FIS_NO OUTPUT, NULL, 1, @GEN_ONEK OUTPUT, @GEN_SIFIR OUTPUT;
            END TRY
            BEGIN CATCH
            END CATCH;
          END;

          IF (@GEN_FIS_NO IS NULL OR LEN(LTRIM(RTRIM(@GEN_FIS_NO))) = 0) AND @SARRAF_NUM_TUR <> @SARRAF_BASE_TUR
          BEGIN
            DECLARE @BASE_TUR INT = @SARRAF_BASE_TUR;
            DECLARE @BASE_YAZICI_ID INT = NULL;
            IF OBJECT_ID('TODVZ_NUMERATOR') IS NOT NULL
              SELECT TOP 1 @BASE_YAZICI_ID = YAZICI_ID FROM TODVZ_NUMERATOR WHERE TUR = @BASE_TUR ORDER BY CASE WHEN YAZICI_ID IS NOT NULL THEN 0 ELSE 1 END, YAZICI_ID DESC;
            BEGIN TRY
              EXEC @GEN_RET = SODVZ_NUMERATOR_URET @BASE_TUR, @GEN_FIS_NO OUTPUT, @BASE_YAZICI_ID, 1, @GEN_ONEK OUTPUT, @GEN_SIFIR OUTPUT;
            END TRY
            BEGIN CATCH
            END CATCH;
          END;
        END;

        -- Prosedürden üretilemediyse TODVZ_NUMERATOR tablosundan doğrudan üret ve sayacı artır
        IF (@GEN_FIS_NO IS NULL OR LEN(LTRIM(RTRIM(@GEN_FIS_NO))) = 0) AND OBJECT_ID('TODVZ_NUMERATOR') IS NOT NULL
        BEGIN
          DECLARE @N_ONEK VARCHAR(50) = NULL;
          DECLARE @N_BASLANGIC BIGINT = NULL;
          DECLARE @N_UZUNLUK INT = 10;
          DECLARE @N_SIFIR BIT = 1;
          DECLARE @N_TUR INT = @SARRAF_NUM_TUR;
          DECLARE @N_YAZICI_ID INT = NULL;

          SELECT TOP 1
            @N_ONEK = ONEK,
            @N_BASLANGIC = BASLANGIC,
            @N_UZUNLUK = ISNULL(UZUNLUK, 10),
            @N_SIFIR = ISNULL(ONUNE_SIFIR_KOY, 1),
            @N_YAZICI_ID = YAZICI_ID
          FROM TODVZ_NUMERATOR
          WHERE TUR = @SARRAF_NUM_TUR
          ORDER BY CASE WHEN YAZICI_ID IS NOT NULL THEN 0 ELSE 1 END, YAZICI_ID DESC;

          IF @N_BASLANGIC IS NULL
          BEGIN
            SET @N_TUR = @SARRAF_BASE_TUR;
            SELECT TOP 1
              @N_ONEK = ONEK,
              @N_BASLANGIC = BASLANGIC,
              @N_UZUNLUK = ISNULL(UZUNLUK, 10),
              @N_SIFIR = ISNULL(ONUNE_SIFIR_KOY, 1),
              @N_YAZICI_ID = YAZICI_ID
            FROM TODVZ_NUMERATOR
            WHERE TUR = @N_TUR
            ORDER BY CASE WHEN YAZICI_ID IS NOT NULL THEN 0 ELSE 1 END, YAZICI_ID DESC;
          END;

          IF @N_BASLANGIC IS NOT NULL
          BEGIN
            UPDATE TODVZ_NUMERATOR
            SET BASLANGIC = @N_BASLANGIC + 1
            WHERE TUR = @N_TUR AND ((@N_YAZICI_ID IS NULL AND YAZICI_ID IS NULL) OR YAZICI_ID = @N_YAZICI_ID);

            DECLARE @N_PAD_LEN INT = @N_UZUNLUK - LEN(LTRIM(RTRIM(ISNULL(@N_ONEK, ''))));
            IF @N_PAD_LEN < 1 SET @N_PAD_LEN = 1;

            DECLARE @N_NUM_STR VARCHAR(20) = ISNULL(TRY_CAST(@N_BASLANGIC AS VARCHAR(20)), '');
            IF @N_SIFIR = 1 AND LEN(@N_NUM_STR) < @N_PAD_LEN
              SET @N_NUM_STR = REPLICATE('0', @N_PAD_LEN - LEN(@N_NUM_STR)) + @N_NUM_STR;

            SET @GEN_ONEK = LTRIM(RTRIM(ISNULL(@N_ONEK, '')));
            SET @GEN_SIFIR = @N_SIFIR;
            SET @GEN_FIS_NO = LEFT(@GEN_ONEK + @N_NUM_STR, 20);
          END;
        END;

        -- Önde 0 koyma aktifse ve rakam kısmı 0 ile başlıyorsa ilk haneyi Fiş Dizayn Tipi yap
        IF @GEN_FIS_NO IS NOT NULL AND LEN(LTRIM(RTRIM(@GEN_FIS_NO))) > 0
        BEGIN
          SET @GEN_FIS_NO = LTRIM(RTRIM(@GEN_FIS_NO));
          IF @GEN_SIFIR = 1
          BEGIN
            DECLARE @SF_ONEK VARCHAR(50) = LTRIM(RTRIM(ISNULL(@GEN_ONEK, '')));
            DECLARE @SF_NUM VARCHAR(50) = CASE
              WHEN LEN(@SF_ONEK) > 0 AND LEFT(@GEN_FIS_NO, LEN(@SF_ONEK)) = @SF_ONEK
                THEN SUBSTRING(@GEN_FIS_NO, LEN(@SF_ONEK) + 1, 50)
              ELSE @GEN_FIS_NO
            END;
            IF LEN(@SF_NUM) > 1 AND LEFT(@SF_NUM, 1) = '0'
            BEGIN
              SET @SF_NUM = CAST(ISNULL(@CALC_FIS_DIZAYN_TIPI, 0) AS VARCHAR(1)) + SUBSTRING(@SF_NUM, 2, 50);
              SET @GEN_FIS_NO = LEFT(@SF_ONEK + @SF_NUM, 20);
            END;
          END;
        END
        ELSE
        BEGIN
          -- Numaratörde hiç yoksa son kayıttan türet
          DECLARE @SON_FIS_NO VARCHAR(20) = NULL;
          SELECT TOP 1 @SON_FIS_NO = RTRIM(FIS_NO)
          FROM TODVZ_SARRAF_FISI
          WHERE TIP = @IN_TIP AND FIS_NO IS NOT NULL AND LEN(RTRIM(FIS_NO)) > 0
          ORDER BY SARRAF_FISI_ID DESC;

          DECLARE @DEF_ONEK VARCHAR(5) = CASE WHEN @IN_TIP = 0 THEN 'A' ELSE 'S' END;
          IF @SON_FIS_NO IS NOT NULL
          BEGIN
            DECLARE @DIGITS VARCHAR(30) = '';
            DECLARE @PREFIX VARCHAR(30) = '';
            DECLARE @P_IDX INT = 1;
            WHILE @P_IDX <= LEN(@SON_FIS_NO)
            BEGIN
              DECLARE @CH CHAR(1) = SUBSTRING(@SON_FIS_NO, @P_IDX, 1);
              IF @CH LIKE '[0-9]'
                SET @DIGITS = @DIGITS + @CH;
              ELSE IF LEN(@DIGITS) = 0
                SET @PREFIX = @PREFIX + @CH;
              SET @P_IDX = @P_IDX + 1;
            END;
            IF LEN(@DIGITS) > 0
            BEGIN
              DECLARE @NEXT_VAL BIGINT = ISNULL(TRY_CAST(@DIGITS AS BIGINT), 0) + 1;
              DECLARE @NEXT_STR VARCHAR(30) = ISNULL(TRY_CAST(@NEXT_VAL AS VARCHAR(30)), '');
              IF LEN(@NEXT_STR) < LEN(@DIGITS)
                SET @NEXT_STR = REPLICATE('0', LEN(@DIGITS) - LEN(@NEXT_STR)) + @NEXT_STR;
              IF LEN(@NEXT_STR) > 1 AND LEFT(@NEXT_STR, 1) = '0'
                SET @NEXT_STR = CAST(ISNULL(@CALC_FIS_DIZAYN_TIPI, 0) AS VARCHAR(1)) + SUBSTRING(@NEXT_STR, 2, 30);
              SET @GEN_FIS_NO = LEFT((CASE WHEN LEN(@PREFIX) > 0 THEN @PREFIX ELSE @DEF_ONEK END) + @NEXT_STR, 20);
            END
            ELSE
              SET @GEN_FIS_NO = @DEF_ONEK + CAST(ISNULL(@CALC_FIS_DIZAYN_TIPI, 0) AS VARCHAR(1)) + '00000001';
          END
          ELSE
            SET @GEN_FIS_NO = @DEF_ONEK + CAST(ISNULL(@CALC_FIS_DIZAYN_TIPI, 0) AS VARCHAR(1)) + '00000001';
        END;

        -- Çakışma kontrolü (numaratör geri kalmışsa çakışmayan ilk numaraya ilerle)
        DECLARE @SF_RETRY INT = 0;
        WHILE @SF_RETRY < 200 AND @GEN_FIS_NO IS NOT NULL
          AND EXISTS (SELECT 1 FROM TODVZ_SARRAF_FISI WHERE RTRIM(FIS_NO) = LTRIM(RTRIM(@GEN_FIS_NO)) AND (@OUT_SARRAF_FISI_ID IS NULL OR SARRAF_FISI_ID <> @OUT_SARRAF_FISI_ID))
        BEGIN
          SET @SF_RETRY = @SF_RETRY + 1;
          DECLARE @PREV_SF VARCHAR(20) = LTRIM(RTRIM(@GEN_FIS_NO));
          DECLARE @NEXT_SF VARCHAR(20) = NULL;
          IF OBJECT_ID('SODVZ_NUMERATOR_URET') IS NOT NULL
          BEGIN
            BEGIN TRY
              EXEC @GEN_RET = SODVZ_NUMERATOR_URET @SARRAF_NUM_TUR, @NEXT_SF OUTPUT, @NUM_YAZICI_ID, 1, @GEN_ONEK OUTPUT, @GEN_SIFIR OUTPUT;
            END TRY
            BEGIN CATCH
            END CATCH;
          END;
          IF @NEXT_SF IS NOT NULL AND LEN(LTRIM(RTRIM(@NEXT_SF))) > 0 AND LTRIM(RTRIM(@NEXT_SF)) <> @PREV_SF
          BEGIN
            SET @GEN_FIS_NO = LTRIM(RTRIM(@NEXT_SF));
            IF @GEN_SIFIR = 1
            BEGIN
              DECLARE @SFR_ONEK VARCHAR(50) = LTRIM(RTRIM(ISNULL(@GEN_ONEK, '')));
              DECLARE @SFR_NUM VARCHAR(50) = CASE
                WHEN LEN(@SFR_ONEK) > 0 AND LEFT(@GEN_FIS_NO, LEN(@SFR_ONEK)) = @SFR_ONEK
                  THEN SUBSTRING(@GEN_FIS_NO, LEN(@SFR_ONEK) + 1, 50)
                ELSE @GEN_FIS_NO
              END;
              IF LEN(@SFR_NUM) > 1 AND LEFT(@SFR_NUM, 1) = '0'
              BEGIN
                SET @SFR_NUM = CAST(ISNULL(@CALC_FIS_DIZAYN_TIPI, 0) AS VARCHAR(1)) + SUBSTRING(@SFR_NUM, 2, 50);
                SET @GEN_FIS_NO = LEFT(@SFR_ONEK + @SFR_NUM, 20);
              END;
            END;
          END
          ELSE
          BEGIN
            DECLARE @R_DIGITS VARCHAR(30) = '';
            DECLARE @R_PREFIX VARCHAR(30) = '';
            DECLARE @R_I INT = 1;
            WHILE @R_I <= LEN(@PREV_SF)
            BEGIN
              DECLARE @R_CH CHAR(1) = SUBSTRING(@PREV_SF, @R_I, 1);
              IF @R_CH LIKE '[0-9]' SET @R_DIGITS = @R_DIGITS + @R_CH;
              ELSE IF LEN(@R_DIGITS) = 0 SET @R_PREFIX = @R_PREFIX + @R_CH;
              SET @R_I = @R_I + 1;
            END;
            IF LEN(@R_DIGITS) > 0
            BEGIN
              DECLARE @R_NEXT VARCHAR(30) = CAST((ISNULL(TRY_CAST(@R_DIGITS AS BIGINT), 0) + 1) AS VARCHAR(30));
              IF LEN(@R_NEXT) < LEN(@R_DIGITS)
                SET @R_NEXT = REPLICATE('0', LEN(@R_DIGITS) - LEN(@R_NEXT)) + @R_NEXT;
              SET @GEN_FIS_NO = LEFT(@R_PREFIX + @R_NEXT, 20);
            END
            ELSE BREAK;
          END;
        END;

        SET @OUT_FIS_NO = LTRIM(RTRIM(@GEN_FIS_NO));
      END;

      -- 2. BELGE NO (IRSALIYE_NO) Otomatik Atama
      -- Alışta (TIP = 0): e-Gider pusulası belge no (TUR 28)
      -- Satışta (TIP = 1): İstatistik Kodu Fiş Dizayn Tipi'ne göre: 0 -> e-Fatura (TUR 27), 1 -> e-Arşiv (TUR 26), 2 -> e-Gider Pusulası (TUR 28), 3 -> e-İrsaliye (TUR 22)
      IF @IN_BELGE_NO_BOS = 0 AND (@OUT_IRSALIYE_NO IS NULL OR LEN(LTRIM(RTRIM(@OUT_IRSALIYE_NO))) = 0)
      BEGIN
        DECLARE @TARGET_BELGE_TUR INT = CASE
          WHEN @IN_GAYRI_RESMI_NO = 1 THEN 8 + @IN_TIP  -- Gayri resmi fiş: Alış / Satış belge no
          WHEN @IN_TIP = 0 THEN 28  -- Alışta e-Gider pusulası belge no
          ELSE
            CASE ISNULL(@CALC_FIS_DIZAYN_TIPI, 0)
              WHEN 0 THEN 27  -- 1- e-Fatura belge no
              WHEN 1 THEN 26  -- 2- e-Arşiv fatura belge no
              WHEN 2 THEN 28  -- 3- e-Gider pusulası belge no
              WHEN 3 THEN 22  -- 4- e-İrsaliye belge no
              ELSE 27
            END
        END;

        IF @IN_GAYRI_RESMI_NO = 0 AND OBJECT_ID('TODVZ_NUMERATOR') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM TODVZ_NUMERATOR WHERE TUR = @TARGET_BELGE_TUR)
        BEGIN
          IF @IN_TIP = 1
          BEGIN
            IF EXISTS (SELECT 1 FROM TODVZ_NUMERATOR WHERE TUR = 26)
              SET @TARGET_BELGE_TUR = 26;
            ELSE IF EXISTS (SELECT 1 FROM TODVZ_NUMERATOR WHERE TUR = 27)
              SET @TARGET_BELGE_TUR = 27;
            ELSE IF EXISTS (SELECT 1 FROM TODVZ_NUMERATOR WHERE TUR = 9)
              SET @TARGET_BELGE_TUR = 9;
          END
          ELSE
          BEGIN
            DECLARE @ALIS_EBELGE_TUR INT = 14 + ISNULL(@CALC_FIS_DIZAYN_TIPI, 0);
            IF EXISTS (SELECT 1 FROM TODVZ_NUMERATOR WHERE TUR = 8)
              SET @TARGET_BELGE_TUR = 8;
            ELSE IF EXISTS (SELECT 1 FROM TODVZ_NUMERATOR WHERE TUR = @ALIS_EBELGE_TUR)
              SET @TARGET_BELGE_TUR = @ALIS_EBELGE_TUR;
          END;
        END;

        DECLARE @BELGE_YAZICI_ID INT = NULL;
        IF OBJECT_ID('TODVZ_NUMERATOR') IS NOT NULL
        BEGIN
          SELECT TOP 1 @BELGE_YAZICI_ID = YAZICI_ID
          FROM TODVZ_NUMERATOR
          WHERE TUR = @TARGET_BELGE_TUR
          ORDER BY CASE WHEN YAZICI_ID IS NOT NULL AND YAZICI_ID > 0 THEN 0 ELSE 1 END, YAZICI_ID DESC;
        END;

        DECLARE @GEN_BELGE_NO VARCHAR(20) = NULL;
        DECLARE @GEN_B_ONEK VARCHAR(50) = NULL;
        DECLARE @GEN_B_SIFIR BIT = 1;
        DECLARE @GEN_B_RET INT = 0;

        IF OBJECT_ID('SODVZ_NUMERATOR_URET') IS NOT NULL
        BEGIN
          BEGIN TRY
            EXEC @GEN_B_RET = SODVZ_NUMERATOR_URET @TARGET_BELGE_TUR, @GEN_BELGE_NO OUTPUT, @BELGE_YAZICI_ID, 1, @GEN_B_ONEK OUTPUT, @GEN_B_SIFIR OUTPUT;
          END TRY
          BEGIN CATCH
          END CATCH;

          IF (@GEN_BELGE_NO IS NULL OR LEN(LTRIM(RTRIM(@GEN_BELGE_NO))) = 0) AND @BELGE_YAZICI_ID IS NOT NULL
          BEGIN
            BEGIN TRY
              EXEC @GEN_B_RET = SODVZ_NUMERATOR_URET @TARGET_BELGE_TUR, @GEN_BELGE_NO OUTPUT, NULL, 1, @GEN_B_ONEK OUTPUT, @GEN_B_SIFIR OUTPUT;
            END TRY
            BEGIN CATCH
            END CATCH;
          END;
        END;

        IF (@GEN_BELGE_NO IS NULL OR LEN(LTRIM(RTRIM(@GEN_BELGE_NO))) = 0) AND OBJECT_ID('TODVZ_NUMERATOR') IS NOT NULL
        BEGIN
          DECLARE @BN_ONEK VARCHAR(50) = NULL;
          DECLARE @BN_BASLANGIC BIGINT = NULL;
          DECLARE @BN_UZUNLUK INT = 16;
          DECLARE @BN_SIFIR BIT = 1;
          DECLARE @BN_YAZICI_ID INT = NULL;

          SELECT TOP 1
            @BN_ONEK = ONEK,
            @BN_BASLANGIC = BASLANGIC,
            @BN_UZUNLUK = ISNULL(UZUNLUK, 16),
            @BN_SIFIR = ISNULL(ONUNE_SIFIR_KOY, 1),
            @BN_YAZICI_ID = YAZICI_ID
          FROM TODVZ_NUMERATOR
          WHERE TUR = @TARGET_BELGE_TUR
          ORDER BY CASE WHEN YAZICI_ID IS NOT NULL THEN 0 ELSE 1 END, YAZICI_ID DESC;

          IF @BN_BASLANGIC IS NOT NULL
          BEGIN
            UPDATE TODVZ_NUMERATOR
            SET BASLANGIC = @BN_BASLANGIC + 1
            WHERE TUR = @TARGET_BELGE_TUR AND ((@BN_YAZICI_ID IS NULL AND YAZICI_ID IS NULL) OR YAZICI_ID = @BN_YAZICI_ID);

            DECLARE @BN_PAD_LEN INT = @BN_UZUNLUK - LEN(LTRIM(RTRIM(ISNULL(@BN_ONEK, ''))));
            IF @BN_PAD_LEN < 1 SET @BN_PAD_LEN = 1;

            DECLARE @BN_NUM_STR VARCHAR(20) = ISNULL(TRY_CAST(@BN_BASLANGIC AS VARCHAR(20)), '');
            IF @BN_SIFIR = 1 AND LEN(@BN_NUM_STR) < @BN_PAD_LEN
              SET @BN_NUM_STR = REPLICATE('0', @BN_PAD_LEN - LEN(@BN_NUM_STR)) + @BN_NUM_STR;

            SET @GEN_B_ONEK = LTRIM(RTRIM(ISNULL(@BN_ONEK, '')));
            SET @GEN_B_SIFIR = @BN_SIFIR;
            SET @GEN_BELGE_NO = LEFT(@GEN_B_ONEK + @BN_NUM_STR, 20);
          END;
        END;

        -- Önde 0 koyma aktifse ve rakam kısmı 0 ile başlıyorsa ilk haneyi Fiş Dizayn Tipi yap
        IF @GEN_BELGE_NO IS NOT NULL AND LEN(LTRIM(RTRIM(@GEN_BELGE_NO))) > 0
        BEGIN
          SET @GEN_BELGE_NO = LTRIM(RTRIM(@GEN_BELGE_NO));
          IF @GEN_B_SIFIR = 1
          BEGIN
            DECLARE @SB_ONEK VARCHAR(50) = LTRIM(RTRIM(ISNULL(@GEN_B_ONEK, '')));
            DECLARE @SB_NUM VARCHAR(50) = CASE
              WHEN LEN(@SB_ONEK) > 0 AND LEFT(@GEN_BELGE_NO, LEN(@SB_ONEK)) = @SB_ONEK
                THEN SUBSTRING(@GEN_BELGE_NO, LEN(@SB_ONEK) + 1, 50)
              ELSE @GEN_BELGE_NO
            END;
            IF LEN(@SB_NUM) > 1 AND LEFT(@SB_NUM, 1) = '0'
            BEGIN
              SET @SB_NUM = CAST(ISNULL(@CALC_FIS_DIZAYN_TIPI, 0) AS VARCHAR(1)) + SUBSTRING(@SB_NUM, 2, 50);
              SET @GEN_BELGE_NO = LEFT(@SB_ONEK + @SB_NUM, 20);
            END;
          END;
        END
        ELSE
        BEGIN
          DECLARE @SON_IRSALIYE VARCHAR(20) = NULL;
          SELECT TOP 1 @SON_IRSALIYE = RTRIM(IRSALIYE_NO)
          FROM TODVZ_SARRAF_FISI
          WHERE TIP = @IN_TIP AND IRSALIYE_NO IS NOT NULL AND LEN(RTRIM(IRSALIYE_NO)) > 0
          ORDER BY SARRAF_FISI_ID DESC;

          DECLARE @DEF_B_ONEK VARCHAR(10) = CASE
            WHEN @IN_TIP = 0 THEN 'EGD' + CAST(YEAR(GETDATE()) AS VARCHAR(4))
            ELSE
              CASE ISNULL(@CALC_FIS_DIZAYN_TIPI, 0)
                WHEN 0 THEN 'EFT' + CAST(YEAR(GETDATE()) AS VARCHAR(4))
                WHEN 1 THEN 'EAR' + CAST(YEAR(GETDATE()) AS VARCHAR(4))
                WHEN 2 THEN 'EGD' + CAST(YEAR(GETDATE()) AS VARCHAR(4))
                WHEN 3 THEN 'EIR' + CAST(YEAR(GETDATE()) AS VARCHAR(4))
                ELSE 'EFT' + CAST(YEAR(GETDATE()) AS VARCHAR(4))
              END
          END;

          IF @SON_IRSALIYE IS NOT NULL
          BEGIN
            DECLARE @B_DIGITS VARCHAR(30) = '';
            DECLARE @B_PREFIX VARCHAR(30) = '';
            DECLARE @BP_IDX INT = 1;
            WHILE @BP_IDX <= LEN(@SON_IRSALIYE)
            BEGIN
              DECLARE @BCH CHAR(1) = SUBSTRING(@SON_IRSALIYE, @BP_IDX, 1);
              IF @BCH LIKE '[0-9]'
                SET @B_DIGITS = @B_DIGITS + @BCH;
              ELSE IF LEN(@B_DIGITS) = 0
                SET @B_PREFIX = @B_PREFIX + @BCH;
              SET @BP_IDX = @BP_IDX + 1;
            END;
            IF LEN(@B_DIGITS) > 0
            BEGIN
              DECLARE @NEXT_BVAL BIGINT = ISNULL(TRY_CAST(@B_DIGITS AS BIGINT), 0) + 1;
              DECLARE @NEXT_BSTR VARCHAR(30) = ISNULL(TRY_CAST(@NEXT_BVAL AS VARCHAR(30)), '');
              IF LEN(@NEXT_BSTR) < LEN(@B_DIGITS)
                SET @NEXT_BSTR = REPLICATE('0', LEN(@B_DIGITS) - LEN(@NEXT_BSTR)) + @NEXT_BSTR;
              IF LEN(@NEXT_BSTR) > 1 AND LEFT(@NEXT_BSTR, 1) = '0'
                SET @NEXT_BSTR = CAST(ISNULL(@CALC_FIS_DIZAYN_TIPI, 0) AS VARCHAR(1)) + SUBSTRING(@NEXT_BSTR, 2, 30);
              SET @GEN_BELGE_NO = LEFT((CASE WHEN LEN(@B_PREFIX) > 0 THEN @B_PREFIX ELSE @DEF_B_ONEK END) + @NEXT_BSTR, 20);
            END
            ELSE
              SET @GEN_BELGE_NO = LEFT(@DEF_B_ONEK + CAST(ISNULL(@CALC_FIS_DIZAYN_TIPI, 0) AS VARCHAR(1)) + '00000001', 20);
          END
          ELSE
            SET @GEN_BELGE_NO = LEFT(@DEF_B_ONEK + CAST(ISNULL(@CALC_FIS_DIZAYN_TIPI, 0) AS VARCHAR(1)) + '00000001', 20);
        END;

        -- Çakışma kontrolü (belge no)
        DECLARE @SB_RETRY INT = 0;
        WHILE @SB_RETRY < 200 AND @GEN_BELGE_NO IS NOT NULL
          AND EXISTS (SELECT 1 FROM TODVZ_SARRAF_FISI WHERE RTRIM(IRSALIYE_NO) = LTRIM(RTRIM(@GEN_BELGE_NO)) AND (@OUT_SARRAF_FISI_ID IS NULL OR SARRAF_FISI_ID <> @OUT_SARRAF_FISI_ID))
        BEGIN
          SET @SB_RETRY = @SB_RETRY + 1;
          DECLARE @PREV_SB VARCHAR(20) = LTRIM(RTRIM(@GEN_BELGE_NO));
          DECLARE @NEXT_SB VARCHAR(20) = NULL;
          IF OBJECT_ID('SODVZ_NUMERATOR_URET') IS NOT NULL
          BEGIN
            BEGIN TRY
              EXEC @GEN_B_RET = SODVZ_NUMERATOR_URET @TARGET_BELGE_TUR, @NEXT_SB OUTPUT, @BELGE_YAZICI_ID, 1, @GEN_B_ONEK OUTPUT, @GEN_B_SIFIR OUTPUT;
            END TRY
            BEGIN CATCH
            END CATCH;
          END;
          IF @NEXT_SB IS NOT NULL AND LEN(LTRIM(RTRIM(@NEXT_SB))) > 0 AND LTRIM(RTRIM(@NEXT_SB)) <> @PREV_SB
          BEGIN
            SET @GEN_BELGE_NO = LTRIM(RTRIM(@NEXT_SB));
            IF @GEN_B_SIFIR = 1
            BEGIN
              DECLARE @SBR_ONEK VARCHAR(50) = LTRIM(RTRIM(ISNULL(@GEN_B_ONEK, '')));
              DECLARE @SBR_NUM VARCHAR(50) = CASE
                WHEN LEN(@SBR_ONEK) > 0 AND LEFT(@GEN_BELGE_NO, LEN(@SBR_ONEK)) = @SBR_ONEK
                  THEN SUBSTRING(@GEN_BELGE_NO, LEN(@SBR_ONEK) + 1, 50)
                ELSE @GEN_BELGE_NO
              END;
              IF LEN(@SBR_NUM) > 1 AND LEFT(@SBR_NUM, 1) = '0'
              BEGIN
                SET @SBR_NUM = CAST(ISNULL(@CALC_FIS_DIZAYN_TIPI, 0) AS VARCHAR(1)) + SUBSTRING(@SBR_NUM, 2, 50);
                SET @GEN_BELGE_NO = LEFT(@SBR_ONEK + @SBR_NUM, 20);
              END;
            END;
          END
          ELSE
          BEGIN
            DECLARE @RB_DIGITS VARCHAR(30) = '';
            DECLARE @RB_PREFIX VARCHAR(30) = '';
            DECLARE @RB_I INT = 1;
            WHILE @RB_I <= LEN(@PREV_SB)
            BEGIN
              DECLARE @RB_CH CHAR(1) = SUBSTRING(@PREV_SB, @RB_I, 1);
              IF @RB_CH LIKE '[0-9]' SET @RB_DIGITS = @RB_DIGITS + @RB_CH;
              ELSE IF LEN(@RB_DIGITS) = 0 SET @RB_PREFIX = @RB_PREFIX + @RB_CH;
              SET @RB_I = @RB_I + 1;
            END;
            IF LEN(@RB_DIGITS) > 0
            BEGIN
              DECLARE @RB_NEXT VARCHAR(30) = CAST((ISNULL(TRY_CAST(@RB_DIGITS AS BIGINT), 0) + 1) AS VARCHAR(30));
              IF LEN(@RB_NEXT) < LEN(@RB_DIGITS)
                SET @RB_NEXT = REPLICATE('0', LEN(@RB_DIGITS) - LEN(@RB_NEXT)) + @RB_NEXT;
              SET @GEN_BELGE_NO = LEFT(@RB_PREFIX + @RB_NEXT, 20);
            END
            ELSE BREAK;
          END;
        END;

        SET @OUT_IRSALIYE_NO = LTRIM(RTRIM(@GEN_BELGE_NO));
      END;

      EXEC SODVZ_SARRAF_FISI_KAYDET
        @SARRAF_FISI_ID = @OUT_SARRAF_FISI_ID OUTPUT,
        @VEZNE_ID = @IN_VEZNE_ID,
        @CARI_KART_ID = @IN_CARI_KART_ID,
        @TARIH = @IN_TARIH,
        @SAAT = @IN_SAAT,
        @FIS_NO = @OUT_FIS_NO OUTPUT,
        @TIP = @IN_TIP,
        @ALTIN_HAS_KURU = @IN_ALTIN_HAS_KURU,
        @KDV_ORANI = @IN_KDV_ORANI,
        @KDV = @IN_KDV,
        @E_FATURA_POSTA_KUTUSU = @IN_E_FATURA_POSTA,
        @E_IRSALIYE_POSTA_KUTUSU = @IN_E_IRSALIYE_POSTA,
        @IRSALIYE_NO = @OUT_IRSALIYE_NO OUTPUT,
        @IRSALIYE_ZAMANI = @IN_IRSALIYE_ZAMANI,
        @KISILIK_TIPI = @IN_KISILIK_TIPI,
        @UYRUK_ID = @IN_UYRUK_ID,
        @ULKE_ID = @IN_ULKE_ID,
        @PASAPORT_NO = @IN_PASAPORT_NO,
        @HUKUKI_YAPI_ID = @IN_HUKUKI_YAPI_ID,
        @VERGI_DAIRESI_ID = @IN_VERGI_DAIRESI_ID,
        @VERGI_KIMLIK_NO = @IN_VERGI_KIMLIK_NO,
        @BABA_ADI = @IN_BABA_ADI,
        @ADRES = @IN_ADRES,
        @ILCE_ID = @IN_ILCE_ID,
        @POSTA_KODU_ID = @IN_POSTA_KODU_ID,
        @IL_ID = @IN_IL_ID,
        @VEKIL_TURU = @IN_VEKIL_TURU,
        @VEKIL_KISILIK_TIPI = @IN_VEKIL_KISILIK_TIPI,
        @VEKIL_ADI = @IN_VEKIL_ADI,
        @VEKIL_KIMLIK_NO = @IN_VEKIL_KIMLIK_NO,
        @EPOSTA = @IN_EPOSTA,
        @TELEFON_NO = @IN_TELEFON_NO,
        @MESLEK_ID = @IN_MESLEK_ID,
        @DOGUM_TARIHI = @IN_DOGUM_TARIHI,
        @DOGUM_YERI = @IN_DOGUM_YERI,
        @KIMLIK_SERI_NO = @IN_KIMLIK_SERI_NO,
        @ANNE_ADI = @IN_ANNE_ADI,
        @MASAK_LISTESINDE_VAR = @IN_MASAK_LISTESINDE_VAR,
        @SUPHELI_ISLEMLER_YETKILI_ID = @IN_SUPHELI_ISLEMLER_YETKILI_ID,
        @YETKILI_KISI_ID = @IN_YETKILI_KISI_ID,
        @SIRKET_TURU = @IN_SIRKET_TURU,
        @KIMLIK_GECERLILIK_TARIHI = @IN_KIMLIK_GECERLILIK_TARIHI,
        @KIMLIK_BELGE_TURU = @IN_KIMLIK_BELGE_TURU,
        @DERNEK_AMACI = @IN_DERNEK_AMACI,
        @YETKILI_KISI = @IN_YETKILI_KISI,
        @BELGE_TURU = @IN_BELGE_TURU,
        @SOFOR_ID = @IN_SOFOR_ID,
        @UNVAN = @IN_UNVAN,
        @FAVORI_PARA_ID = @EFFECTIVE_FAVORI_PARA_ID,
        @ALIS_KURU = @IN_ALIS_KURU,
        @SATIS_KURU = @IN_SATIS_KURU,
        @GUMUS_HAS_KURU = @IN_GUMUS_HAS_KURU,
        @KULLANICI_ID = @IN_KULLANICI_ID,
        @GUID = @IN_GUID,
        @DEGISIKLIK_TAKIP_VAR = @IN_DEGISIKLIK_TAKIP_VAR,
        @YAZDIRILAN_BELGE_TIPI = @IN_YAZDIRILAN_BELGE_TIPI,
        @YENI_KAYIT = @OUT_YENI_KAYIT OUTPUT;

      IF OBJECT_ID('tempdb..#TODVZ_ISKELE_SARRAF_FISI_SATIRI') IS NOT NULL DROP TABLE #TODVZ_ISKELE_SARRAF_FISI_SATIRI;
      IF OBJECT_ID('tempdb..#TODVZ_ISKELE_ODEME_SATIRI') IS NOT NULL DROP TABLE #TODVZ_ISKELE_ODEME_SATIRI;
      IF OBJECT_ID('tempdb..#TODVZ_ISKELE_URUN_OGESI_ISLEMI') IS NOT NULL DROP TABLE #TODVZ_ISKELE_URUN_OGESI_ISLEMI;

      -- Üretilen Seri No ve Belge No değerlerinin kayda yazıldığından emin ol
      IF (@OUT_SARRAF_FISI_ID IS NOT NULL AND @OUT_SARRAF_FISI_ID > 0)
      BEGIN
        IF (@OUT_FIS_NO IS NOT NULL AND LEN(LTRIM(RTRIM(@OUT_FIS_NO))) > 0)
          UPDATE [dbo].[TODVZ_SARRAF_FISI] SET FIS_NO = LTRIM(RTRIM(@OUT_FIS_NO)) WHERE SARRAF_FISI_ID = @OUT_SARRAF_FISI_ID;
        IF (@OUT_IRSALIYE_NO IS NOT NULL AND LEN(LTRIM(RTRIM(@OUT_IRSALIYE_NO))) > 0)
          UPDATE [dbo].[TODVZ_SARRAF_FISI] SET IRSALIYE_NO = LTRIM(RTRIM(@OUT_IRSALIYE_NO)) WHERE SARRAF_FISI_ID = @OUT_SARRAF_FISI_ID;
        IF @IN_BELGE_NO_BOS = 1
        BEGIN
          UPDATE [dbo].[TODVZ_SARRAF_FISI] SET IRSALIYE_NO = NULL WHERE SARRAF_FISI_ID = @OUT_SARRAF_FISI_ID;
          SET @OUT_IRSALIYE_NO = NULL;
        END;
        ${isResetNumbers ? `
        IF COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'GUID') IS NOT NULL
          EXEC sp_executesql N'UPDATE [dbo].[TODVZ_SARRAF_FISI] SET GUID = NEWID() WHERE SARRAF_FISI_ID = @I', N'@I INT', @I = @OUT_SARRAF_FISI_ID;
        IF COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'E_BELGE_DURUMU') IS NOT NULL
          EXEC sp_executesql N'UPDATE [dbo].[TODVZ_SARRAF_FISI] SET E_BELGE_DURUMU = 0 WHERE SARRAF_FISI_ID = @I', N'@I INT', @I = @OUT_SARRAF_FISI_ID;
        IF COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'E_BELGE_HATA_ACIKLAMASI') IS NOT NULL
          EXEC sp_executesql N'UPDATE [dbo].[TODVZ_SARRAF_FISI] SET E_BELGE_HATA_ACIKLAMASI = NULL WHERE SARRAF_FISI_ID = @I', N'@I INT', @I = @OUT_SARRAF_FISI_ID;
        ` : ""}
      END;

      IF (@OUT_SARRAF_FISI_ID IS NOT NULL AND @OUT_SARRAF_FISI_ID > 0)
      BEGIN
        IF (@IN_ISTATISTIK_ID IS NULL AND @IN_ISTATISTIK_KODU IS NOT NULL AND LEN(@IN_ISTATISTIK_KODU) > 0)
        BEGIN
          SELECT TOP 1 @IN_ISTATISTIK_ID = ISTATISTIK_ID FROM [dbo].[TODVZ_ISTATISTIK] WITH (NOLOCK) WHERE KOD = @IN_ISTATISTIK_KODU;
        END;

        UPDATE [dbo].[TODVZ_SARRAF_FISI]
        SET ISTATISTIK_ID = @IN_ISTATISTIK_ID,
            UNVAN = ISNULL(@IN_UNVAN, UNVAN),
            VERGI_KIMLIK_NO = @IN_VERGI_KIMLIK_NO,
            ADRES = @IN_ADRES,
            TELEFON_NO = @IN_TELEFON_NO,
            EPOSTA = @IN_EPOSTA,
            BABA_ADI = @IN_BABA_ADI,
            ANNE_ADI = @IN_ANNE_ADI,
            DOGUM_TARIHI = @IN_DOGUM_TARIHI,
            DOGUM_YERI = @IN_DOGUM_YERI,
            KIMLIK_SERI_NO = @IN_KIMLIK_SERI_NO,
            PASAPORT_NO = @IN_PASAPORT_NO,
            KIMLIK_BELGE_TURU = @IN_KIMLIK_BELGE_TURU,
            KIMLIK_DEGISTIRME_NEDENI = @IN_KIMLIK_DEGISTIRME_NEDENI,
            KIMLIK_BELGE_DATA = @IN_KIMLIK_BELGE_DATA,
            KIMLIK_BELGE_MIME = @IN_KIMLIK_BELGE_MIME,
            KIMLIK_BELGE_DOSYA_ADI = @IN_KIMLIK_BELGE_DOSYA_ADI,
            KIMLIK_GECERLILIK_TARIHI = @IN_KIMLIK_GECERLILIK_TARIHI,
            BANKA_ACIKLAMA = @IN_BANKA_ACIKLAMA,
            VEKIL_ADI = @IN_VEKIL_ADI,
            VEKIL_KIMLIK_NO = @IN_VEKIL_KIMLIK_NO,
            VEKIL_TURU = @IN_VEKIL_TURU,
            VEKIL_KISILIK_TIPI = @IN_VEKIL_KISILIK_TIPI,
            VEKIL_TIPI = @IN_VEKIL_TIPI,
            UYRUK_ID = @IN_UYRUK_ID,
            ULKE_ID = @IN_ULKE_ID,
            HUKUKI_YAPI_ID = @IN_HUKUKI_YAPI_ID,
            VERGI_DAIRESI_ID = @IN_VERGI_DAIRESI_ID,
            IL_ID = @IN_IL_ID,
            ILCE_ID = @IN_ILCE_ID,
            POSTA_KODU_ID = @IN_POSTA_KODU_ID,
            MESLEK_ID = @IN_MESLEK_ID,
            DERNEK_AMACI = @IN_DERNEK_AMACI,
            YETKILI_KISI_ID = @IN_YETKILI_KISI_ID,
            YETKILI_KISI = @IN_YETKILI_KISI,
            CINSIYET = @IN_CINSIYET,
            KIMLIK_KAYNAGI = @IN_KIMLIK_KAYNAGI,
            MESLEK_UNVANI = @IN_MESLEK_UNVANI,
            CALISTIGI_KURUM = @IN_CALISTIGI_KURUM,
            BANKA_HESABI_ID = @IN_BANKA_HESABI_ID,
            E_BELGE_NOT = @IN_E_BELGE_NOT,
            KISILIK_TIPI = @IN_KISILIK_TIPI${istisnaKoduKolonu ? ", E_BELGE_ISTISNA_KODU = @IN_E_BELGE_ISTISNA_KODU" : ""}
        WHERE SARRAF_FISI_ID = @OUT_SARRAF_FISI_ID;

        ${validOdemeler.map((o, idx) => `
        UPDATE [dbo].[TODVZ_ODEME_SATIRI]
        SET ISKONTO_ID = COALESCE(@o_${idx}_iskId, (SELECT TOP 1 ISKONTO_ID FROM [dbo].[TODVZ_ISKONTO] WHERE UPPER(LTRIM(RTRIM(KOD))) = UPPER(@o_${idx}_pkod) OR UPPER(LTRIM(RTRIM(TANIM))) = UPPER(@o_${idx}_pad))),
            PARA_KODU = NULLIF(@o_${idx}_pkod, ''),
            PARA_ADI = NULLIF(@o_${idx}_pad, ''),
            ADET = @o_${idx}_ad,
            BANKA_ID = @o_${idx}_bankaId,
            ACIKLAMA = @o_${idx}_ack,
            MIKTAR = @o_${idx}_mik,
            TUTAR = @o_${idx}_tut
        WHERE SARRAF_FISI_ID = @OUT_SARRAF_FISI_ID AND SATIR_NO = @o_${idx}_sNo;
        `).join("\n")}

        -- İşçilik Hareketini TODVZ_HESAP_HAREKETI tablosuna işleme (Firma Tanımlarındaki ISCILIK_HESABI)
        DECLARE @ISCILIK_HESAP_KODU VARCHAR(50) = NULL;
        DECLARE @TARGET_ISCILIK_HESAP_ID INT = NULL;
        
        SELECT TOP 1 @ISCILIK_HESAP_KODU = LTRIM(RTRIM(ISCILIK_HESABI))
        FROM [dbo].[TODVZ_TANIM] WITH (NOLOCK);

        IF (@ISCILIK_HESAP_KODU IS NOT NULL AND LEN(@ISCILIK_HESAP_KODU) > 0)
        BEGIN
          SELECT TOP 1 @TARGET_ISCILIK_HESAP_ID = HESAP_ID 
          FROM [dbo].[TODVZ_HESAP] WITH (NOLOCK) 
          WHERE UPPER(LTRIM(RTRIM(KOD))) = UPPER(@ISCILIK_HESAP_KODU) 
             OR UPPER(LTRIM(RTRIM(AD))) = UPPER(@ISCILIK_HESAP_KODU)
             OR (TRY_CAST(@ISCILIK_HESAP_KODU AS INT) IS NOT NULL AND HESAP_ID = TRY_CAST(@ISCILIK_HESAP_KODU AS INT));
        END;

        IF (@TARGET_ISCILIK_HESAP_ID IS NOT NULL)
        BEGIN
          DECLARE @TOPLAM_ISCILIK_TUTARI FLOAT = 0;
          DECLARE @TOPLAM_ISCILIK_MIKTARI FLOAT = 0;
          DECLARE @TOPLAM_ISCILIK_HAS_GRAM FLOAT = 0;

          SELECT 
            @TOPLAM_ISCILIK_TUTARI = ISNULL(SUM(
              CASE 
                WHEN ISNULL(ISCILIK_TUTARI, 0) > 0 THEN ISCILIK_TUTARI
                WHEN ISNULL(ISCILIK_HAS_GRAM, 0) > 0 THEN ISCILIK_HAS_GRAM * @IN_ALTIN_HAS_KURU 
                WHEN ISNULL(ISCILIK_MIKTARI, 0) > 0 THEN ISCILIK_MIKTARI 
                ELSE 0 
              END
            ), 0),
            @TOPLAM_ISCILIK_MIKTARI = ISNULL(SUM(
              CASE 
                WHEN ISNULL(ISCILIK_MIKTARI, 0) > 0 THEN ISCILIK_MIKTARI 
                WHEN ISNULL(ISCILIK_HAS_GRAM, 0) > 0 THEN ISNULL(NULLIF(MIKTAR, 0), ISNULL(ADET, 0))
                ELSE 0 
              END
            ), 0),
            @TOPLAM_ISCILIK_HAS_GRAM = ISNULL(SUM(ISNULL(ISCILIK_HAS_GRAM, 0)), 0)
          FROM [dbo].[TODVZ_SARRAF_FISI_SATIRI] WITH (NOLOCK)
          WHERE SARRAF_FISI_ID = @OUT_SARRAF_FISI_ID;

          IF (@TOPLAM_ISCILIK_HAS_GRAM = 0 AND @IN_ALTIN_HAS_KURU > 0 AND @TOPLAM_ISCILIK_TUTARI > 0)
            SET @TOPLAM_ISCILIK_HAS_GRAM = @TOPLAM_ISCILIK_TUTARI / @IN_ALTIN_HAS_KURU;

          IF (@TOPLAM_ISCILIK_TUTARI = 0 AND @IN_ALTIN_HAS_KURU > 0 AND @TOPLAM_ISCILIK_HAS_GRAM > 0)
            SET @TOPLAM_ISCILIK_TUTARI = @TOPLAM_ISCILIK_HAS_GRAM * @IN_ALTIN_HAS_KURU;

          DELETE FROM [dbo].[TODVZ_HESAP_HAREKETI] 
          WHERE ACIKLAMA LIKE '%Sarraf Fişi İşçilik%' AND ACIKLAMA LIKE '%' + LTRIM(RTRIM(@OUT_FIS_NO)) + '%';

          IF (@TOPLAM_ISCILIK_TUTARI > 0 OR @TOPLAM_ISCILIK_HAS_GRAM > 0)
          BEGIN
            DECLARE @HH_ACIKLAMA VARCHAR(200) = 'Sarraf Fişi İşçilik - Fiş No: ' + LTRIM(RTRIM(@OUT_FIS_NO));
            DECLARE @HH_TIP TINYINT = CASE WHEN @IN_TIP = 1 THEN 0 ELSE 1 END;
            
            INSERT INTO [dbo].[TODVZ_HESAP_HAREKETI] (
              HESAP_ID, TARIH, ACIKLAMA, PARA_ID, MEBLAG, KDV_ORANI, KDV, TIP, VEZNE_ID,
              MIKTAR, HAS_TUTARI, KUR,
              EKLEYEN_ID, EKLEME_ZAMANI, GUNCELLEYEN_ID, GUNCELLEME_ZAMANI
            ) VALUES (
              @TARGET_ISCILIK_HESAP_ID, @IN_TARIH, @HH_ACIKLAMA, @DEFAULT_TL_PARA_ID, @TOPLAM_ISCILIK_TUTARI, 
              ISNULL(@IN_KDV_ORANI, 0), ISNULL(@IN_KDV, 0), @HH_TIP, @IN_VEZNE_ID,
              @TOPLAM_ISCILIK_MIKTARI, @TOPLAM_ISCILIK_HAS_GRAM, @IN_ALTIN_HAS_KURU,
              @IN_KULLANICI_ID, GETDATE(), @IN_KULLANICI_ID, GETDATE()
            );
          END;
        END;

        -- Hesap (ODEME_ARACI_TURU = 3) hareketlerini TODVZ_HESAP_HAREKETI tablosuna işleme
        DELETE FROM [dbo].[TODVZ_HESAP_HAREKETI] 
        WHERE ACIKLAMA LIKE '%Sarraf Fişi Ödeme%' AND ACIKLAMA LIKE '%' + LTRIM(RTRIM(@OUT_FIS_NO)) + '%';

        ${validOdemeler.map((o, idx) => {
          const rawOat = parseNum(o.odemeAraciTuru);
          if (rawOat !== 3) return "";
          return `
        BEGIN
          DECLARE @TARGET_HESAP_ID_${idx} INT = NULL;
          ${hesapIskontoKolonu ? `IF (@o_${idx}_iskId IS NOT NULL)
          BEGIN
            SELECT TOP 1 @TARGET_HESAP_ID_${idx} = HESAP_ID FROM [dbo].[TODVZ_HESAP] WITH (NOLOCK) WHERE ISKONTO_ID = @o_${idx}_iskId;
          END;` : ""}
          IF (@TARGET_HESAP_ID_${idx} IS NULL AND LEN(LTRIM(RTRIM(@o_${idx}_pkod))) > 0)
          BEGIN
            SELECT TOP 1 @TARGET_HESAP_ID_${idx} = HESAP_ID FROM [dbo].[TODVZ_HESAP] WITH (NOLOCK) 
            WHERE UPPER(LTRIM(RTRIM(KOD))) = UPPER(@o_${idx}_pkod) OR UPPER(LTRIM(RTRIM(AD))) = UPPER(@o_${idx}_pkod);
          END;
          IF (@TARGET_HESAP_ID_${idx} IS NULL AND LEN(LTRIM(RTRIM(@o_${idx}_pad))) > 0)
          BEGIN
            SELECT TOP 1 @TARGET_HESAP_ID_${idx} = HESAP_ID FROM [dbo].[TODVZ_HESAP] WITH (NOLOCK) 
            WHERE UPPER(LTRIM(RTRIM(KOD))) = UPPER(@o_${idx}_pad) OR UPPER(LTRIM(RTRIM(AD))) = UPPER(@o_${idx}_pad);
          END;
          -- Hesap bulunamazsa ilk hesaba yazılmaz, kasa kaydı açılmaz (ortak alan denetimi 19.11.2026, #11)

          IF (@TARGET_HESAP_ID_${idx} IS NOT NULL AND @o_${idx}_tut > 0)
          BEGIN
            DECLARE @H_ACIK_${idx} VARCHAR(200) = 'Sarraf Fişi Ödeme - Fiş No: ' + LTRIM(RTRIM(@OUT_FIS_NO)) + ' (Satır ' + CAST(@o_${idx}_sNo AS VARCHAR) + ')';
            DECLARE @H_TIP_${idx} TINYINT = CASE WHEN @IN_TIP = 1 THEN 0 ELSE 1 END;

            INSERT INTO [dbo].[TODVZ_HESAP_HAREKETI] (
              HESAP_ID, TARIH, ACIKLAMA, PARA_ID, MEBLAG, KDV_ORANI, KDV, TIP, VEZNE_ID,
              MIKTAR, HAS_TUTARI, KUR,
              EKLEYEN_ID, EKLEME_ZAMANI, GUNCELLEYEN_ID, GUNCELLEME_ZAMANI
            ) VALUES (
              @TARGET_HESAP_ID_${idx}, @IN_TARIH, @H_ACIK_${idx}, @DEFAULT_TL_PARA_ID, @o_${idx}_tut,
              0, 0, @H_TIP_${idx}, @IN_VEZNE_ID,
              @o_${idx}_mik, @o_${idx}_hg, @o_${idx}_kur,
              @IN_KULLANICI_ID, GETDATE(), @IN_KULLANICI_ID, GETDATE()
            );
          END;
        END;
          `;
        }).filter(Boolean).join("\n")}

        -- POS ödemeleri burada TODVZ_POS_ISLEM tablosuna yazılmaz, oradan silinmez: kart fiş kaydından sonra POS penceresinden
        -- çekilir ve kaydı yalnız POS modülü (pos.service) tutar. Burada yazılan ONAY satırı pencereyi açtırmıyor, yeniden kayıtta
        -- cihazdan gelen gerçek kaydı siliyordu (docs/POS_ENTEGRASYON_YOL_HARITASI.md K15, K18, K28, K29; ortak alan denetimi 19.11.2026, #9)
      END;

      SELECT 
        @OUT_SARRAF_FISI_ID AS OUT_SARRAF_FISI_ID,
        @OUT_FIS_NO AS OUT_FIS_NO,
        @OUT_IRSALIYE_NO AS OUT_IRSALIYE_NO,
        @OUT_YENI_KAYIT AS OUT_YENI_KAYIT;
    `;

    try {
      const result = await req.query(batchQuery);
      let outRecord: any = null;
      const rsets = result.recordsets as any[];
      if (Array.isArray(rsets) && rsets.length > 0) {
        for (const rs of rsets) {
          if (rs && rs.length > 0 && rs[0]?.OUT_SARRAF_FISI_ID !== undefined) {
            outRecord = rs[0];
            break;
          }
        }
      }
      if (!outRecord) {
        outRecord = result.recordset?.[0];
      }
      const sarrafFisiId = Number(outRecord?.OUT_SARRAF_FISI_ID || dto.sarrafFisiId || 0);
      const fullFisNo = String(outRecord?.OUT_FIS_NO || dto.fisNo || "").trim();
      const rawIrsaliye = belgeNoBos ? "" : String(outRecord?.OUT_IRSALIYE_NO || dto.irsaliyeNo || "").trim();
      const yeniKayit = outRecord?.OUT_YENI_KAYIT === 1 || outRecord?.OUT_YENI_KAYIT === true;
      return { sarrafFisiId, fisNo: fullFisNo, seriNo: fullFisNo, belgeNo: rawIrsaliye, yeniKayit };
    } catch (err: any) {
      const precedingMsgs = Array.isArray(err?.precedingErrors)
        ? err.precedingErrors.map((p: any) => p?.message).filter(Boolean).join(" | ")
        : "";
      const rawMsg = [err?.message, err?.originalError?.message, precedingMsgs, String(err)].filter(Boolean).join(" - ");
      logger.error("saveFis error:", {
        message: err?.message,
        precedingMsgs,
        original: err?.originalError?.message,
        number: err?.number,
        state: err?.state,
        lineNumber: err?.lineNumber,
        procName: err?.procName,
        rawMsg,
      });

      let userFriendlyMsg = err?.message || "Fiş kaydedilemedi.";
      if (precedingMsgs.includes("FOREIGN KEY") || rawMsg.includes("FOREIGN KEY")) {
        if (rawMsg.includes("CARI_KART")) {
          userFriendlyMsg = "Seçilen cari kart sistemde bulunamadı. Lütfen geçerli bir cari kart seçiniz veya boş bırakınız.";
        } else if (rawMsg.includes("VEZNE")) {
          userFriendlyMsg = "Seçilen vezne sistemde tanımlı değil veya bu vezneye yetkiniz bulunmuyor.";
        } else if (rawMsg.includes("PARA") || rawMsg.includes("URUN")) {
          userFriendlyMsg = "Seçilen ürün sistemde tanımlı değil. Lütfen geçerli bir ürün seçiniz.";
        } else {
          userFriendlyMsg = `Veritabanı ilişkisel kural hatası: ${precedingMsgs || err?.message || rawMsg}`;
        }
      } else if (rawMsg.includes("Cannot insert the value NULL")) {
        const colMatch = rawMsg.match(/column '([^']+)'/i);
        const tblMatch = rawMsg.match(/table '([^']+)'/i);
        const colName = colMatch ? colMatch[1] : "";
        const tblName = tblMatch ? tblMatch[1] : "";
        const fieldLabels: Record<string, string> = {
          "VEZNE_ID": "Vezne",
          "CARI_KART_ID": "Cari Kart",
          "FIS_NO": "Belge / Fiş No",
          "TARIH": "Tarih",
          "SAAT": "Saat",
          "TIP": "İşlem Tipi",
          "UNVAN": "Ünvan / Ad Soyad",
          "URUN_ID": "Ürün",
          "MIKTAR": "Miktar (Gram)",
          "MILYEM": "Milyem",
          "HAS_GRAM": "Has Gram",
          "ADET": "Adet",
          "ISCILIK_MIKTARI": "İşçilik Miktarı",
          "ISCILIK_HAS_GRAM": "İşçilik Has Gram",
          "ISCILIK_HESAPLAMA_SEKLI": "İşçilik Hesaplama Şekli",
          "KUR": "Kur",
          "TUTAR": "Tutar",
          "URUN_TIPI": "Ürün Tipi",
          "PARA_ID": "Ödeme Para Birimi",
          "FAVORI_PARA_ID": "Favori Para Birimi",
          "KDV_ORANI": "KDV Oranı",
          "KDV": "KDV Tutarı",
          "KISILIK_TIPI": "Kişilik Tipi",
          "KULLANICI_ID": "Kullanıcı",
          "SOFOR_ID": "Şoför",
          "MESLEK_ID": "Meslek",
          "IL_ID": "İl",
          "ILCE_ID": "İlçe",
          "ULKE_ID": "Ülke",
          "UYRUK_ID": "Uyruk"
        };
        const friendlyCol = colName ? (fieldLabels[colName.toUpperCase()] || colName) : "Zorunlu Alan";
        userFriendlyMsg = `Fiş kaydedilirken zorunlu alan eksik bırakıldı: [${friendlyCol}] (Kolon: ${colName || "?"} - Tablo: ${tblName || "?"}). Lütfen bu alanı kontrol ediniz.`;
      } else if (rawMsg.includes("zorunlu")) {
        userFriendlyMsg = `Fiş kaydedilirken zorunlu alan hatası: ${precedingMsgs || err?.message || rawMsg}`;
      } else if (rawMsg.includes("Numeratör bitiş sayısını geçmiş")) {
        userFriendlyMsg = "Vezne numeratör serisi dolmuştur. Lütfen Numaratör Tanımları menüsünden yeni bir seri aralığı belirleyiniz.";
      } else if (rawMsg.includes("Barkodlu ürünün toplam satış adedi")) {
        userFriendlyMsg = rawMsg;
      } else if (precedingMsgs) {
        userFriendlyMsg = `Fiş kaydedilemedi: ${precedingMsgs}`;
      }

      throw ApiError.badRequest(userFriendlyMsg);
    }
  }

  /** Döner: "iade bekliyor" işaretlenen POS çekimlerinin adedi ve tutarı — ekran kullanıcıya cihazdan iade etmesini söyler (POS K14) */
  public static async deleteFis(sarrafFisiId: number, kullaniciId: number, dbContext?: { dbServer?: string; dbName?: string }): Promise<{ iadeBekleyenAdet: number; iadeBekleyenTutar: number }> {
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
    // Sarraf fişi düzeltmede her türlü fiş (GİB'e gönderilmiş dahil) kalıcı silinebilir
    try {
      // Fişin işçilik hesabına yazılmış kasa kaydı ("Sarraf Fişi İşçilik - Fiş No: <fiş no>") fiş silinince kalmasın (rapor denetimi 01.10.2026)
      const fisNo = String((await pool.request().input("ID", sql.Int, sarrafFisiId).query(`SELECT RTRIM(ISNULL(FIS_NO,'')) f FROM [dbo].[TODVZ_SARRAF_FISI] WHERE SARRAF_FISI_ID = @ID`)).recordset[0]?.f || "");
      const req = pool.request();
      req.output("SARRAF_FISI_ID", sql.Int, sarrafFisiId);
      req.input("KULLANICI_ID", sql.Int, kullaniciId);
      await req.execute("SODVZ_SARRAF_FISI_SIL");
      if (fisNo) {
        await pool.request()
          .input("A_ISC", sql.VarChar(200), `Sarraf Fişi İşçilik - Fiş No: ${fisNo}`)
          .input("A_ODE", sql.VarChar(200), `%Sarraf Fişi Ödeme - Fiş No: ${fisNo}%`)
          .query(`IF OBJECT_ID('dbo.TODVZ_HESAP_HAREKETI','U') IS NOT NULL DELETE FROM [dbo].[TODVZ_HESAP_HAREKETI] WHERE ACIKLAMA = @A_ISC OR ACIKLAMA LIKE @A_ODE`)
          .catch((e: any) => logger.warn("Sarraf fişi hesap kaydı silinemedi:", e?.message));
      }

      // POS kayıtları silinmez (ortak alan denetimi 19.11.2026, #9): fişin tahsil edilmiş ve iade işareti olmayan çekimleri
      // "iade bekliyor" olur (K14; IADE_DURUMU 1, POS modülünün iadeIsaretle'siyle aynı alanlar). Bekleyen / belirsiz işlemlere dokunulmaz.
      // Ekran uyarısı için işaretlenen çekimlerin adedi ve tutarı OUTPUT ile alınır (ortak alan denetimi 19.11.2026)
      return await SarrafFisSqlRepository.posIadeBekliyor(pool, sarrafFisiId, kullaniciId, "silindi");
    } catch (err: any) {
      logger.error("deleteFis error:", err);
      throw ApiError.internal("Sarraf fişi silinemedi: " + (err?.message || ""));
    }
  }

  /**
   * Fiş iptali (docs/EBELGE_IPTAL_YOL_HARITASI.md K8, 4.2b): `SODVZ_SARRAF_FISI_SIL` (göç 034) + `deleteFis`'in etkileri, fiş ve
   * satırları silinmeden, tek işlemde: kalem ve vezneye işlenen ödeme satırlarının vezne etkisi geri alınır, barkodlu ürün
   * işlemleri (URUN_OGESI_ISLEMI) ve işçilik / hesap ödemesi kasa kayıtları silinir, fiş IPTAL=1 olur. Sonra (silmedeki gibi,
   * hatası iptali geri almaz) POS çekimleri "iade bekliyor" işaretlenir. ICE tarafı KuyumFisIptalService'te; bu yalnız fiş.
   */
  public static async iptalEt(sarrafFisiId: number, kullaniciId: number, dbContext?: { dbServer?: string; dbName?: string }): Promise<{ iadeBekleyenAdet: number; iadeBekleyenTutar: number }> {
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
    await SarrafFisSqlRepository.ensureSchema(pool);
    // Kasa kaydı açıklamaları deleteFis'teki gibi parametreyle (sabit metin veritabanı kod sayfasına farklı çevrilebilir)
    const fisNo = String((await pool.request().input("ID", sql.Int, sarrafFisiId).query(`SELECT RTRIM(ISNULL(FIS_NO,'')) f FROM [dbo].[TODVZ_SARRAF_FISI] WHERE SARRAF_FISI_ID = @ID`)).recordset[0]?.f || "");
    try {
      await pool.request()
        .input("ID", sql.Int, sarrafFisiId)
        .input("K", sql.Int, kullaniciId || null)
        .input("FIS_NO", sql.VarChar(50), fisNo)
        .input("A_ISC", sql.VarChar(200), `Sarraf Fişi İşçilik - Fiş No: ${fisNo}`)
        .input("A_ODE", sql.VarChar(200), `%Sarraf Fişi Ödeme - Fiş No: ${fisNo}%`)
        .query(`
          SET XACT_ABORT ON;
          BEGIN TRAN;
          DECLARE @IPTAL BIT;
          SELECT @IPTAL = ISNULL(IPTAL, 0) FROM dbo.TODVZ_SARRAF_FISI WITH (UPDLOCK, HOLDLOCK) WHERE SARRAF_FISI_ID = @ID;
          IF @IPTAL IS NULL BEGIN ROLLBACK; THROW 50404, 'Sarraf fişi bulunamadı.', 1; END;
          IF @IPTAL = 1 BEGIN ROLLBACK; THROW 50409, 'Bu sarraf fişi zaten iptal edilmiş.', 1; END;

          -- 1. Kalemlerin vezne etkisi (silme yordamı adım 1, birebir)
          UPDATE B SET B.MIKTAR = B.MIKTAR - SX.MIKTAR
          FROM (SELECT SFS.URUN_ID, SF.VEZNE_ID, SUM(CASE WHEN SF.TIP = 0 THEN 1.0 ELSE -1.0 END *
                  CASE WHEN ISNULL(SFS.URUN_TIPI, PR.URUN_TIPI) IN (1, 2) THEN SFS.MIKTAR
                       WHEN ISNULL(SFS.URUN_TIPI, PR.URUN_TIPI) IN (0, 3)
                         THEN CASE WHEN ISNULL(SFS.ADET, 0) > 0 THEN SFS.ADET ELSE (CASE WHEN ISNULL(SFS.MIKTAR, 0) > 0 THEN SFS.MIKTAR ELSE 1 END) END
                       ELSE SFS.MIKTAR END) AS MIKTAR
                FROM dbo.TODVZ_SARRAF_FISI SF
                  INNER JOIN dbo.TODVZ_SARRAF_FISI_SATIRI SFS ON SF.SARRAF_FISI_ID = SFS.SARRAF_FISI_ID
                  INNER JOIN dbo.TODVZ_PARA PR ON PR.PARA_ID = SFS.URUN_ID
                WHERE SF.SARRAF_FISI_ID = @ID
                GROUP BY SFS.URUN_ID, SF.VEZNE_ID) AS SX
            INNER JOIN dbo.TODVZ_VEZNE_BAKIYE B ON B.VEZNE_ID = SX.VEZNE_ID AND B.PARA_ID = SX.URUN_ID;

          -- 2. Vezneye işlenen ödeme satırları (adım 2, birebir)
          UPDATE B SET B.MIKTAR = B.MIKTAR - SX.MIKTAR
          FROM (SELECT COALESCE(SFS.PARA_ID, 1) AS PARA_ID, SF.VEZNE_ID, SUM(CASE WHEN SF.TIP = 1 THEN 1.0 ELSE -1.0 END * SFS.MIKTAR) AS MIKTAR
                FROM dbo.TODVZ_SARRAF_FISI SF
                  INNER JOIN dbo.TODVZ_ODEME_SATIRI SFS ON SF.SARRAF_FISI_ID = SFS.SARRAF_FISI_ID
                WHERE SF.SARRAF_FISI_ID = @ID AND ISNULL(SFS.ODEME_ARACI_TURU, 0) = 0 AND SFS.ISLEME_YERI = 0
                GROUP BY COALESCE(SFS.PARA_ID, 1), SF.VEZNE_ID) AS SX
            INNER JOIN dbo.TODVZ_VEZNE_BAKIYE B ON B.VEZNE_ID = SX.VEZNE_ID AND B.PARA_ID = SX.PARA_ID;

          -- 3. Barkodlu ürün işlemleri (adım 3): ürün yeniden stokta görünür
          IF OBJECT_ID('dbo.TODVZ_URUN_OGESI_ISLEMI', 'U') IS NOT NULL
            DELETE OG FROM dbo.TODVZ_SARRAF_FISI_SATIRI S
              INNER JOIN dbo.TODVZ_URUN_OGESI_ISLEMI OG ON OG.SARRAF_FISI_SATIRI_ID = S.SARRAF_FISI_SATIRI_ID
            WHERE S.SARRAF_FISI_ID = @ID;

          -- 4. İşçilik ve hesap ödemesi kasa kayıtları (deleteFis ile aynı açıklamalar)
          IF @FIS_NO <> '' AND OBJECT_ID('dbo.TODVZ_HESAP_HAREKETI', 'U') IS NOT NULL
            DELETE FROM dbo.TODVZ_HESAP_HAREKETI WHERE ACIKLAMA = @A_ISC OR ACIKLAMA LIKE @A_ODE;

          UPDATE dbo.TODVZ_SARRAF_FISI SET IPTAL = 1, IPTAL_TARIHI = GETDATE(), IPTAL_EDEN_ID = @K WHERE SARRAF_FISI_ID = @ID;
          COMMIT;`);
    } catch (err: any) {
      const no = Number(err?.number ?? err?.originalError?.info?.number);
      if (no === 50404) throw ApiError.notFound("Sarraf fişi bulunamadı.");
      if (no === 50409) throw ApiError.badRequest("Bu sarraf fişi zaten iptal edilmiş.");
      logger.error("iptalEt (sarraf) error:", err);
      throw ApiError.internal("Sarraf fişi iptal edilemedi: " + (err?.message || ""));
    }
    return SarrafFisSqlRepository.posIadeBekliyor(pool, sarrafFisiId, kullaniciId, "iptal edildi");
  }

  /**
   * Henüz GİB'e gönderilmemiş iptal sarraf fişini tekrar normal (aktif) fişe çevirir:
   * iptalEt'in vezne etkilerinin tam tersini uygular ve IPTAL = 0 yapar. GİB'e gönderilmişse reddedilir.
   */
  public static async iptaliGeriAl(sarrafFisiId: number, _kullaniciId: number, dbContext?: { dbServer?: string; dbName?: string }): Promise<void> {
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
    await SarrafFisSqlRepository.ensureSchema(pool);
    const gibGitti = await gibeGonderildiMi(pool, EVRAK_TURU_SARRAF, sarrafFisiId);
    if (gibGitti) {
      throw ApiError.conflict("GİB'e gönderilmiş iptal fişi normal fişe çevrilemez.");
    }
    // Giden kutusunda iptal/gönderildi kaydı varsa da normale çevirme
    const gidenRes = await pool.request()
      .input("FID", sql.Int, sarrafFisiId)
      .input("ET", sql.Int, EVRAK_TURU_SARRAF)
      .query(`
        IF OBJECT_ID('dbo.TODVZ_EBELGE_GIDEN', 'U') IS NOT NULL
          SELECT TOP 1 1 AS VAR FROM dbo.TODVZ_EBELGE_GIDEN WITH (NOLOCK)
          WHERE KAYNAK_EVRAK_TURU = @ET AND KAYNAK_FIS_ID = @FID
            AND GONDERIM_DURUMU IN ('GONDERILDI', 'IPTAL', 'IPTAL_BEKLIYOR', 'IPTAL_BELIRSIZ', 'KUYRUKTA')
        ELSE
          SELECT 0 AS VAR WHERE 1 = 0
      `).catch(() => ({ recordset: [] as any[] }));
    if (gidenRes.recordset && gidenRes.recordset.length > 0) {
      throw ApiError.conflict("GİB'e gönderilmiş iptal fişi normal fişe çevrilemez.");
    }
    try {
      await pool.request()
        .input("ID", sql.Int, sarrafFisiId)
        .query(`
          SET XACT_ABORT ON;
          BEGIN TRAN;
          DECLARE @IPTAL BIT;
          SELECT @IPTAL = ISNULL(IPTAL, 0) FROM dbo.TODVZ_SARRAF_FISI WITH (UPDLOCK, HOLDLOCK) WHERE SARRAF_FISI_ID = @ID;
          IF @IPTAL IS NULL BEGIN ROLLBACK; THROW 50404, 'Sarraf fişi bulunamadı.', 1; END;
          IF @IPTAL = 0 BEGIN ROLLBACK; THROW 50409, 'Bu sarraf fişi iptal edilmiş değil.', 1; END;

          -- 1. Kalemlerin vezne etkisini geri yükle (iptalEt adım 1'in tersi)
          UPDATE B SET B.MIKTAR = B.MIKTAR + SX.MIKTAR
          FROM (SELECT SFS.URUN_ID, SF.VEZNE_ID, SUM(CASE WHEN SF.TIP = 0 THEN 1.0 ELSE -1.0 END *
                  CASE WHEN ISNULL(SFS.URUN_TIPI, PR.URUN_TIPI) IN (1, 2) THEN SFS.MIKTAR
                       WHEN ISNULL(SFS.URUN_TIPI, PR.URUN_TIPI) IN (0, 3)
                         THEN CASE WHEN ISNULL(SFS.ADET, 0) > 0 THEN SFS.ADET ELSE (CASE WHEN ISNULL(SFS.MIKTAR, 0) > 0 THEN SFS.MIKTAR ELSE 1 END) END
                       ELSE SFS.MIKTAR END) AS MIKTAR
                FROM dbo.TODVZ_SARRAF_FISI SF
                  INNER JOIN dbo.TODVZ_SARRAF_FISI_SATIRI SFS ON SF.SARRAF_FISI_ID = SFS.SARRAF_FISI_ID
                  INNER JOIN dbo.TODVZ_PARA PR ON PR.PARA_ID = SFS.URUN_ID
                WHERE SF.SARRAF_FISI_ID = @ID
                GROUP BY SFS.URUN_ID, SF.VEZNE_ID) AS SX
            INNER JOIN dbo.TODVZ_VEZNE_BAKIYE B ON B.VEZNE_ID = SX.VEZNE_ID AND B.PARA_ID = SX.URUN_ID;

          -- 2. Vezneye işlenen ödeme satırlarının etkisini geri yükle (iptalEt adım 2'nin tersi)
          UPDATE B SET B.MIKTAR = B.MIKTAR + SX.MIKTAR
          FROM (SELECT COALESCE(SFS.PARA_ID, 1) AS PARA_ID, SF.VEZNE_ID, SUM(CASE WHEN SF.TIP = 1 THEN 1.0 ELSE -1.0 END * SFS.MIKTAR) AS MIKTAR
                FROM dbo.TODVZ_SARRAF_FISI SF
                  INNER JOIN dbo.TODVZ_ODEME_SATIRI SFS ON SF.SARRAF_FISI_ID = SFS.SARRAF_FISI_ID
                WHERE SF.SARRAF_FISI_ID = @ID AND ISNULL(SFS.ODEME_ARACI_TURU, 0) = 0 AND SFS.ISLEME_YERI = 0
                GROUP BY COALESCE(SFS.PARA_ID, 1), SF.VEZNE_ID) AS SX
            INNER JOIN dbo.TODVZ_VEZNE_BAKIYE B ON B.VEZNE_ID = SX.VEZNE_ID AND B.PARA_ID = SX.PARA_ID;

          UPDATE dbo.TODVZ_SARRAF_FISI SET IPTAL = 0, IPTAL_TARIHI = NULL, IPTAL_EDEN_ID = NULL WHERE SARRAF_FISI_ID = @ID;
          COMMIT;`);
    } catch (err: any) {
      const no = Number(err?.number ?? err?.originalError?.info?.number);
      if (no === 50404) throw ApiError.notFound("Sarraf fişi bulunamadı.");
      if (no === 50409) throw ApiError.badRequest("Bu sarraf fişi iptal edilmiş değil.");
      logger.error("iptaliGeriAl (sarraf) error:", err);
      throw ApiError.internal("Sarraf fişi iptali geri alınamadı: " + (err?.message || ""));
    }
  }

  /**
   * İptal edilmiş fişin kalıcı silinmesi (docs/NUMARATOR_YOL_HARITASI.md §5d S3): vezne, barkod ve kasa etkileri iptalde geri alındığı
   * için ikinci kez geri alınmaz; yalnız fiş, satırları ve ödeme satırları silinir (Servis › Veri Silme ile aynı). Fiş iptal değilse
   * silinmez (silme yordamı vezneyi geri alır, ayrı yol: deleteFis).
   */
  public static async iptalFisiniSil(sarrafFisiId: number, dbContext?: { dbServer?: string; dbName?: string }): Promise<void> {
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
    await SarrafFisSqlRepository.ensureSchema(pool);
    // Sarraf fişi düzeltmede iptal edilmiş veya GİB'e gönderilmiş fişler de kalıcı silinebilir
    try {
      await pool.request().input("ID", sql.Int, sarrafFisiId).query(`
        SET XACT_ABORT ON;
        BEGIN TRAN;
        DECLARE @IPTAL BIT;
        SELECT @IPTAL = ISNULL(IPTAL, 0) FROM dbo.TODVZ_SARRAF_FISI WITH (UPDLOCK, HOLDLOCK) WHERE SARRAF_FISI_ID = @ID;
        IF @IPTAL IS NULL BEGIN ROLLBACK; THROW 50404, 'Sarraf fişi bulunamadı.', 1; END;
        IF @IPTAL = 0 BEGIN ROLLBACK; THROW 50409, 'Fiş iptal edilmemiş.', 1; END;
        IF OBJECT_ID('dbo.TODVZ_URUN_OGESI_ISLEMI', 'U') IS NOT NULL
          DELETE OG FROM dbo.TODVZ_SARRAF_FISI_SATIRI S
            INNER JOIN dbo.TODVZ_URUN_OGESI_ISLEMI OG ON OG.SARRAF_FISI_SATIRI_ID = S.SARRAF_FISI_SATIRI_ID
          WHERE S.SARRAF_FISI_ID = @ID;
        DELETE FROM dbo.TODVZ_ODEME_SATIRI WHERE SARRAF_FISI_ID = @ID;
        DELETE FROM dbo.TODVZ_SARRAF_FISI_SATIRI WHERE SARRAF_FISI_ID = @ID;
        DELETE FROM dbo.TODVZ_SARRAF_FISI WHERE SARRAF_FISI_ID = @ID;
        COMMIT;`);
    } catch (err: any) {
      const no = Number(err?.number ?? err?.originalError?.info?.number);
      if (no === 50404) throw ApiError.notFound("Sarraf fişi bulunamadı.");
      if (no === 50409) throw ApiError.conflict("Fiş iptal edilmemiş; yeniden açıp deneyin.");
      logger.error("iptalFisiniSil error:", err);
      throw ApiError.internal("Sarraf fişi silinemedi: " + (err?.message || ""));
    }
  }

  /** Fişin tahsil edilmiş, iade işareti olmayan POS çekimleri "iade bekliyor" olur (POS K14); hata fişi geri almaz, yalnız uyarı */
  private static async posIadeBekliyor(pool: sql.ConnectionPool, sarrafFisiId: number, kullaniciId: number, olay: string) {
    const iade = { iadeBekleyenAdet: 0, iadeBekleyenTutar: 0 };
    await pool.request()
      .input("FID", sql.Int, sarrafFisiId)
      .input("KID", sql.Int, kullaniciId || null)
      .query(`
        DECLARE @IADE TABLE (TUTAR FLOAT);
        IF OBJECT_ID('dbo.TODVZ_POS_ISLEM','U') IS NOT NULL
          UPDATE [dbo].[TODVZ_POS_ISLEM]
          SET IADE_DURUMU = 1, IADE_KULLANICI_ID = @KID, IADE_ZAMANI = GETDATE()
          OUTPUT inserted.TUTAR INTO @IADE (TUTAR)
          WHERE BELGE_TURU = 'sarraf' AND BELGE_ID = @FID AND DURUM = 'ONAY' AND IADE_DURUMU = 0;
        SELECT COUNT(*) AS ADET, ISNULL(SUM(TUTAR), 0) AS TUTAR FROM @IADE;`)
      .then((r) => {
        const s: any = r.recordset?.[0] || {};
        iade.iadeBekleyenAdet = Number(s.ADET) || 0;
        iade.iadeBekleyenTutar = Math.round((Number(s.TUTAR) || 0) * 100) / 100;
        if (iade.iadeBekleyenAdet > 0) logger.info(`Sarraf fişi #${sarrafFisiId} ${olay}; ${iade.iadeBekleyenAdet} POS çekimi (${iade.iadeBekleyenTutar} TL) "iade bekliyor" işaretlendi.`);
      })
      .catch((e: any) => logger.warn("Sarraf fişinin POS çekimleri iade bekliyor işaretlenemedi:", e?.message));
    return iade;
  }

  /** Fişin iptal işareti; fiş yoksa null (kolon yoksa 0: göç 056 öncesi) */
  public static async iptalMi(pool: sql.ConnectionPool, sarrafFisiId: number): Promise<boolean | null> {
    const r = await pool.request().input("ID", sql.Int, sarrafFisiId).query(`
      IF COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'IPTAL') IS NULL SELECT CAST(0 AS INT) AS IPTAL FROM dbo.TODVZ_SARRAF_FISI WHERE SARRAF_FISI_ID = @ID;
      ELSE EXEC sp_executesql N'SELECT CAST(ISNULL(IPTAL, 0) AS INT) AS IPTAL FROM dbo.TODVZ_SARRAF_FISI WHERE SARRAF_FISI_ID = @ID', N'@ID INT', @ID;`);
    return r.recordset.length ? Number(r.recordset[0].IPTAL) === 1 : null;
  }

  public static async saveDetay(dto: SaveSarrafFisDetayDto, dbContext?: { dbServer?: string; dbName?: string }): Promise<void> {
    try {
      const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
      await this.ensureSchema(pool);
      const req = pool.request();
      req.input("SARRAF_FISI_ID", sql.Int, dto.sarrafFisiId);
      req.input("UNVAN", sql.VarChar(200), dto.unvan ?? null);
      req.input("KISILIK_TIPI", sql.TinyInt, dto.kisilikTipi ?? null);
      req.input("UYRUK_ID", sql.Int, dto.uyrukId ?? null);
      req.input("ULKE_ID", sql.Int, dto.ulkeId ?? null);
      req.input("PASAPORT_NO", sql.Char(20), dto.pasaportNo ?? null);
      req.input("HUKUKI_YAPI_ID", sql.Int, dto.hukukiYapiId ?? null);
      req.input("VERGI_DAIRESI_ID", sql.Int, dto.vergiDairesiId ?? null);
      req.input("VERGI_KIMLIK_NO", sql.Char(20), dto.vergiKimlikNo ?? null);
      req.input("BABA_ADI", sql.VarChar(200), dto.babaAdi ?? null);
      req.input("ADRES", sql.VarChar(100), dto.adres ?? null);
      req.input("ILCE_ID", sql.Int, dto.ilceId ?? null);
      req.input("POSTA_KODU_ID", sql.Int, dto.postaKoduId ?? null);
      req.input("IL_ID", sql.Int, dto.ilId ?? null);
      req.input("VEKIL_TURU", sql.TinyInt, dto.vekilTuru ?? null);
      req.input("VEKIL_KISILIK_TIPI", sql.TinyInt, dto.vekilKisilikTipi ?? null);
      req.input("VEKIL_ADI", sql.VarChar(200), dto.vekilAdi ?? null);
      req.input("VEKIL_KIMLIK_NO", sql.Char(20), dto.vekilKimlikNo ?? null);
      req.input("EPOSTA", sql.VarChar(100), dto.eposta ?? null);
      req.input("TELEFON_NO", sql.VarChar(20), dto.telefonNo ?? null);
      req.input("MESLEK_ID", sql.Int, dto.meslekId ?? null);
      req.input("DOGUM_TARIHI", sql.DateTime, dto.dogumTarihi ? new Date(dto.dogumTarihi) : null);
      req.input("DOGUM_YERI", sql.VarChar(100), dto.dogumYeri ?? null);
      req.input("KIMLIK_SERI_NO", sql.Char(20), dto.kimlikSeriNo ?? null);
      req.input("ANNE_ADI", sql.VarChar(200), dto.anneAdi ?? null);
      req.input("SIRKET_TURU", sql.TinyInt, dto.sirketTuru ?? null);
      req.input("KIMLIK_BELGE_TURU", sql.TinyInt, dto.kimlikBelgeTuru ?? null);
      req.input("DERNEK_AMACI", sql.VarChar(200), dto.dernekAmaci ?? null);
      req.input("YETKILI_KISI_ID", sql.Int, dto.yetkiliKisiId ?? null);
      req.input("KIMLIK_GECERLILIK_TARIHI", sql.DateTime, dto.kimlikGecerlilikTarihi ? new Date(dto.kimlikGecerlilikTarihi) : null);
      req.input("KULLANICI_ID", sql.Int, dto.kullaniciId);
      try {
        await req.execute("SODVZ_SARRAF_FISI_DETAYI_KAYDET");
      } catch (procErr) {
        logger.warn("SODVZ_SARRAF_FISI_DETAYI_KAYDET warning:", procErr);
      }

      let detayBelgeBuffer: Buffer | null = null;
      if (dto.kimlikBelgeData) {
        const m = dto.kimlikBelgeData.match(/^data:([^;]+);base64,(.+)$/);
        if (m) {
          detayBelgeBuffer = Buffer.from(m[2], "base64");
        } else {
          try { detayBelgeBuffer = Buffer.from(dto.kimlikBelgeData, "base64"); } catch { detayBelgeBuffer = null; }
        }
      }

      await pool.request()
        .input("id", sql.Int, dto.sarrafFisiId)
        .input("unvan", sql.VarChar(200), dto.unvan ?? null)
        .input("kisilikTipi", sql.TinyInt, dto.kisilikTipi ?? null)
        .input("uyrukId", sql.Int, dto.uyrukId ? Number(dto.uyrukId) : null)
        .input("ulkeId", sql.Int, dto.ulkeId ? Number(dto.ulkeId) : null)
        .input("hukukiYapiId", sql.Int, dto.hukukiYapiId ? Number(dto.hukukiYapiId) : null)
        .input("postaKoduId", sql.Int, dto.postaKoduId ? Number(dto.postaKoduId) : null)
        .input("meslekId", sql.Int, dto.meslekId ? Number(dto.meslekId) : null)
        .input("dernekAmaci", sql.VarChar(200), dto.dernekAmaci ?? null)
        .input("yetkiliKisiId", sql.Int, dto.yetkiliKisiId ? Number(dto.yetkiliKisiId) : null)
        .input("yetkiliKisi", sql.NVarChar(200), dto.yetkiliKisi ?? null)
        .input("cinsiyet", sql.NVarChar(20), dto.cinsiyet ? String(dto.cinsiyet).trim().slice(0, 20) : null)
        .input("kimlikKaynagi", sql.NVarChar(100), dto.kimlikKaynagi ? String(dto.kimlikKaynagi).trim().slice(0, 100) : null)
        .input("meslekUnvani", sql.NVarChar(150), dto.meslekUnvani ? String(dto.meslekUnvani).trim().slice(0, 150) : null)
        .input("calistigiKurum", sql.NVarChar(200), dto.calistigiKurum ? String(dto.calistigiKurum).trim().slice(0, 200) : null)
        .input("vekilTuru", sql.TinyInt, dto.vekilTuru ?? null)
        .input("vekilKisilikTipi", sql.TinyInt, dto.vekilKisilikTipi ?? null)
        .input("vekilTipi", sql.NVarChar(50), dto.vekilTipi ? String(dto.vekilTipi).trim().slice(0, 50) : null)
        .input("bankaHesabiId", sql.Int, dto.bankaHesabiId ? Number(dto.bankaHesabiId) : null)
        .input("eBelgeNot", sql.NVarChar(500), dto.eBelgeNot ? String(dto.eBelgeNot).trim().slice(0, 500) : null)
        .input("kimlikDegistirmeNedeni", sql.NVarChar(250), dto.kimlikDegistirmeNedeni ?? null)
        .input("kimlikBelgeData", sql.VarBinary(sql.MAX), detayBelgeBuffer)
        .input("kimlikBelgeMime", sql.VarChar(100), dto.kimlikBelgeMime ?? null)
        .input("kimlikBelgeDosyaAdi", sql.NVarChar(255), dto.kimlikBelgeDosyaAdi ?? null)
        .input("vergiKimlikNo", sql.Char(20), dto.vergiKimlikNo ?? null)
        .input("pasaportNo", sql.Char(20), dto.pasaportNo ?? null)
        .input("babaAdi", sql.VarChar(200), dto.babaAdi ?? null)
        .input("anneAdi", sql.VarChar(200), dto.anneAdi ?? null)
        .input("adres", sql.VarChar(100), dto.adres ?? null)
        .input("eposta", sql.VarChar(100), dto.eposta ?? null)
        .input("telefonNo", sql.VarChar(20), dto.telefonNo ?? null)
        .input("dogumTarihi", sql.DateTime, dto.dogumTarihi ? new Date(dto.dogumTarihi) : null)
        .input("dogumYeri", sql.VarChar(100), dto.dogumYeri ?? null)
        .input("kimlikSeriNo", sql.Char(20), dto.kimlikSeriNo ?? null)
        .input("kimlikBelgeTuru", sql.TinyInt, dto.kimlikBelgeTuru ?? null)
        .input("kimlikGecerlilikTarihi", sql.DateTime, dto.kimlikGecerlilikTarihi ? new Date(dto.kimlikGecerlilikTarihi) : null)
        .input("vekilAdi", sql.VarChar(200), dto.vekilAdi ?? null)
        .input("vekilKimlikNo", sql.Char(20), dto.vekilKimlikNo ?? null)
        // Vergi dairesi / il / ilçe (docs/GIB_BUTON_IL_ILCE_YOL_HARITASI.md K8): yordam hata verse de yazılır; istekte yoksa dokunulmaz
        .input("vdVar", sql.Bit, dto.vergiDairesiId !== undefined ? 1 : 0)
        .input("vergiDairesiId", sql.Int, Number(dto.vergiDairesiId) > 0 ? Number(dto.vergiDairesiId) : null)
        .input("ilVar", sql.Bit, dto.ilId !== undefined ? 1 : 0)
        .input("ilId", sql.Int, Number(dto.ilId) > 0 ? Number(dto.ilId) : null)
        .input("ilceVar", sql.Bit, dto.ilceId !== undefined ? 1 : 0)
        .input("ilceId", sql.Int, Number(dto.ilceId) > 0 ? Number(dto.ilceId) : null)
        .query(`
          UPDATE [dbo].[TODVZ_SARRAF_FISI]
          SET VERGI_DAIRESI_ID = CASE WHEN @vdVar = 1 THEN @vergiDairesiId ELSE VERGI_DAIRESI_ID END,
              IL_ID = CASE WHEN @ilVar = 1 THEN @ilId ELSE IL_ID END,
              ILCE_ID = CASE WHEN @ilceVar = 1 THEN @ilceId ELSE ILCE_ID END,
              UNVAN = COALESCE(@unvan, UNVAN),
              KISILIK_TIPI = @kisilikTipi,
              UYRUK_ID = @uyrukId,
              ULKE_ID = @ulkeId,
              HUKUKI_YAPI_ID = @hukukiYapiId,
              POSTA_KODU_ID = @postaKoduId,
              MESLEK_ID = @meslekId,
              DERNEK_AMACI = @dernekAmaci,
              YETKILI_KISI_ID = @yetkiliKisiId,
              YETKILI_KISI = @yetkiliKisi,
              CINSIYET = @cinsiyet,
              KIMLIK_KAYNAGI = @kimlikKaynagi,
              MESLEK_UNVANI = @meslekUnvani,
              CALISTIGI_KURUM = @calistigiKurum,
              VEKIL_TURU = @vekilTuru,
              VEKIL_KISILIK_TIPI = @vekilKisilikTipi,
              VEKIL_TIPI = @vekilTipi,
              BANKA_HESABI_ID = @bankaHesabiId,
              E_BELGE_NOT = @eBelgeNot,
              KIMLIK_DEGISTIRME_NEDENI = @kimlikDegistirmeNedeni,
              KIMLIK_BELGE_DATA = @kimlikBelgeData,
              KIMLIK_BELGE_MIME = @kimlikBelgeMime,
              KIMLIK_BELGE_DOSYA_ADI = @kimlikBelgeDosyaAdi,
              VERGI_KIMLIK_NO = @vergiKimlikNo,
              PASAPORT_NO = @pasaportNo,
              BABA_ADI = @babaAdi,
              ANNE_ADI = @anneAdi,
              ADRES = @adres,
              EPOSTA = @eposta,
              TELEFON_NO = @telefonNo,
              DOGUM_TARIHI = @dogumTarihi,
              DOGUM_YERI = @dogumYeri,
              KIMLIK_SERI_NO = @kimlikSeriNo,
              KIMLIK_BELGE_TURU = @kimlikBelgeTuru,
              KIMLIK_GECERLILIK_TARIHI = @kimlikGecerlilikTarihi,
              VEKIL_ADI = @vekilAdi,
              VEKIL_KIMLIK_NO = @vekilKimlikNo
          WHERE SARRAF_FISI_ID = @id
        `);
    } catch (err: any) {
      logger.error("saveDetay error:", err);
      throw ApiError.internal("Müşteri detayı kaydedilemedi: " + (err?.message || ""));
    }
  }
}
