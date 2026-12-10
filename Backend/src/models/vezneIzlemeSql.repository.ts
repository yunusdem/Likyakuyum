import sql from "mssql";
import { getDbPool } from "../config/mssql.config.js";
import { logger } from "../utils/logger.js";
import { ApiError } from "../utils/ApiError.js";
import { VezneBakiyeDuzeltmeSqlRepository } from "./vezneBakiyeDuzeltmeSql.repository.js";
import {
  VEZNE_HAREKET_KOLONLARI,
  VEZNE_BELGE,
  belgeTablolari,
  saatTr,
  vezneHareketleriSql,
} from "../services/rapor/kaynak.js";

export interface VezneSonIslemItem {
  id: string;
  belgeTipi: number;
  belgeTipiAdi: string;
  belgeId: number;
  satirNo: number;
  ayak: number;
  vezneId: number;
  vezneKod: string;
  vezneAd: string;
  tarih: string;
  saat: string;
  paraId: number;
  paraKod: string;
  paraAdi: string;
  giris: number;
  cikis: number;
  miktar: number;
  yon: "GIRIS" | "CIKIS";
  kur: number;
  tutar: number;
  belgeNo: string;
  unvan: string;
  aciklama: string;
  fisTip: number | null;
}

export interface VezneIzlemeSettings {
  tazelemeSuresi: number;
  ekrandakiVezneSayisi: number;
  toplamdaParaKodu: boolean;
  firmaDurumuRaporu: boolean;
}

export interface VezneIzlemeColumn {
  vezneId: number;
  kod: string;
  ad: string;
  isAnaKasa: boolean;
}

export interface VezneIzlemeRow {
  paraId: number;
  paraKodu: string;
  paraAdi: string;
  siraNo: number;
  urunTipi?: number | null;
  hasOrani?: number | null;
  bagliParaKodu?: string | null;
  bakiyeler: Record<number, number>; // vezneId -> miktar
  toplam: number;
}

export interface VezneIzlemeDataResponse {
  settings: VezneIzlemeSettings;
  columns: VezneIzlemeColumn[];
  rows: VezneIzlemeRow[];
}

export class VezneIzlemeSqlRepository {
  private static spEnsured = false;

  /**
   * Ensures the stored procedure SODVZ_VEZNE_IZLEME_TANIMI_KAYDET exists in the database
   */
  public static async ensureStoredProcedure(pool: sql.ConnectionPool): Promise<void> {
    if (this.spEnsured) return;

    try {
      const checkQuery = `
        SELECT 1 FROM sys.objects 
        WHERE object_id = OBJECT_ID(N'[dbo].[SODVZ_VEZNE_IZLEME_TANIMI_KAYDET]') 
          AND type in (N'P', N'PC')
      `;
      const res = await pool.request().query(checkQuery);

      if (!res.recordset || res.recordset.length === 0) {
        logger.info("SODVZ_VEZNE_IZLEME_TANIMI_KAYDET prosedürü bulunamadı, oluşturuluyor...");
        await pool.request().batch(`
          CREATE PROCEDURE [dbo].[SODVZ_VEZNE_IZLEME_TANIMI_KAYDET]
            @TAZELEME_SURESI INT,
            @EKRANDAKI_VEZNE_SAYISI TINYINT,
            @TOPLAMDA_PARA_KODU BIT,
            @FIRMA_DURUMU_RAPORU BIT
          AS
          BEGIN
            SET NOCOUNT ON;
            UPDATE [dbo].[TODVZ_TANIM] SET
              TAZELEME_SURESI = @TAZELEME_SURESI,
              EKRANDAKI_VEZNE_SAYISI = @EKRANDAKI_VEZNE_SAYISI,
              TOPLAMDA_PARA_KODU = @TOPLAMDA_PARA_KODU,
              FIRMA_DURUMU_RAPORU = @FIRMA_DURUMU_RAPORU;
          END
        `);
        logger.info("SODVZ_VEZNE_IZLEME_TANIMI_KAYDET prosedürü başarıyla oluşturuldu.");
      }
      this.spEnsured = true;
    } catch (err) {
      logger.warn("ensureStoredProcedure(SODVZ_VEZNE_IZLEME_TANIMI_KAYDET) uyarısı:", err);
    }
  }

  /**
   * Executes SODVZ_VEZNE_IZLEME_TANIMI_KAYDET to update TODVZ_TANIM
   */
  public static async saveSettings(
    settings: VezneIzlemeSettings,
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<VezneIzlemeSettings> {
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
    await this.ensureStoredProcedure(pool);

    try {
      const req = pool.request();
      req.input("TAZELEME_SURESI", sql.Int, settings.tazelemeSuresi ?? 5);
      req.input("EKRANDAKI_VEZNE_SAYISI", sql.TinyInt, settings.ekrandakiVezneSayisi ?? 8);
      req.input("TOPLAMDA_PARA_KODU", sql.Bit, settings.toplamdaParaKodu ? 1 : 0);
      req.input("FIRMA_DURUMU_RAPORU", sql.Bit, settings.firmaDurumuRaporu ? 1 : 0);

      try {
        await req.execute("[dbo].[SODVZ_VEZNE_IZLEME_TANIMI_KAYDET]");
      } catch (spError) {
        logger.warn("SP execution failed, attempting direct UPDATE on TODVZ_TANIM:", spError);
        const directReq = pool.request();
        directReq.input("TAZELEME_SURESI", sql.Int, settings.tazelemeSuresi ?? 5);
        directReq.input("EKRANDAKI_VEZNE_SAYISI", sql.TinyInt, settings.ekrandakiVezneSayisi ?? 8);
        directReq.input("TOPLAMDA_PARA_KODU", sql.Bit, settings.toplamdaParaKodu ? 1 : 0);
        directReq.input("FIRMA_DURUMU_RAPORU", sql.Bit, settings.firmaDurumuRaporu ? 1 : 0);
        await directReq.query(`
          UPDATE [dbo].[TODVZ_TANIM] SET
            TAZELEME_SURESI = @TAZELEME_SURESI,
            EKRANDAKI_VEZNE_SAYISI = @EKRANDAKI_VEZNE_SAYISI,
            TOPLAMDA_PARA_KODU = @TOPLAMDA_PARA_KODU,
            FIRMA_DURUMU_RAPORU = @FIRMA_DURUMU_RAPORU;
        `);
      }

      return settings;
    } catch (error: any) {
      logger.error("VezneIzlemeSqlRepository.saveSettings error:", error);
      throw ApiError.internal("Vezne izleme tanımı kaydedilemedi: " + (error?.message || ""));
    }
  }

  /**
   * Retrieves complete data matrix for Vezne İzleme page
   */
  public static async getIzlemeData(
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<VezneIzlemeDataResponse> {
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);

    try {
      // 1. Settings from TODVZ_TANIM
      const tanimResult = await pool.request().query(`
        SELECT TOP 1
          ISNULL(TAZELEME_SURESI, 5) AS tazelemeSuresi,
          ISNULL(EKRANDAKI_VEZNE_SAYISI, 8) AS ekrandakiVezneSayisi,
          ISNULL(TOPLAMDA_PARA_KODU, 1) AS toplamdaParaKodu,
          ISNULL(FIRMA_DURUMU_RAPORU, 0) AS firmaDurumuRaporu
        FROM [dbo].[TODVZ_TANIM] WITH (NOLOCK)
      `);

      const tanimRow = tanimResult.recordset[0] || {};
      const settings: VezneIzlemeSettings = {
        tazelemeSuresi: tanimRow.tazelemeSuresi !== undefined ? Number(tanimRow.tazelemeSuresi) : 5,
        ekrandakiVezneSayisi: tanimRow.ekrandakiVezneSayisi !== undefined ? Number(tanimRow.ekrandakiVezneSayisi) : 8,
        toplamdaParaKodu: tanimRow.toplamdaParaKodu === true || tanimRow.toplamdaParaKodu === 1,
        firmaDurumuRaporu: tanimRow.firmaDurumuRaporu === true || tanimRow.firmaDurumuRaporu === 1,
      };

      // 2. Vezneler from TODVZ_VEZNE
      // Sort priority: "Ana kasa" first, then KOD ascending
      const veznelerResult = await pool.request().query(`
        SELECT
          VEZNE_ID AS vezneId,
          LTRIM(RTRIM(ISNULL(KOD, ''))) AS kod,
          LTRIM(RTRIM(ISNULL(AD, ''))) AS ad
        FROM [dbo].[TODVZ_VEZNE] WITH (NOLOCK)
        ORDER BY
          CASE 
            WHEN LOWER(LTRIM(RTRIM(AD))) LIKE '%ana%' OR LOWER(LTRIM(RTRIM(KOD))) = 'ana' OR LTRIM(RTRIM(KOD)) = '00' THEN 0 
            ELSE 1 
          END ASC,
          KOD ASC,
          VEZNE_ID ASC
      `);

      const columns: VezneIzlemeColumn[] = (veznelerResult.recordset || []).map((v: any) => {
        const ad = (v.ad || "").trim();
        const kod = (v.kod || "").trim();
        const isAna =
          ad.toLowerCase().includes("ana") ||
          kod.toLowerCase() === "ana" ||
          kod === "00";
        return {
          vezneId: Number(v.vezneId),
          kod,
          ad: ad || kod,
          isAnaKasa: isAna,
        };
      });

      // 3. Paralar from TODVZ_PARA (SQL Tablosundaki sıraya göre PARA_ID ASC)
      const colMeta = (await pool.request().query(`
        SELECT
          CASE WHEN COL_LENGTH('dbo.TODVZ_PARA','URUN_TIPI') IS NULL THEN 0 ELSE 1 END AS hasUrunTipi,
          CASE WHEN COL_LENGTH('dbo.TODVZ_PARA','HAS_ORANI') IS NULL THEN 0 ELSE 1 END AS hasHasOrani,
          CASE WHEN COL_LENGTH('dbo.TODVZ_PARA','BAGLI_PARA_KODU') IS NULL THEN 0 ELSE 1 END AS hasBagliPara
      `)).recordset?.[0] || {};
      const paralarResult = await pool.request().query(`
        SELECT
          PARA_ID AS paraId,
          LTRIM(RTRIM(ISNULL(KOD, ''))) AS paraKodu,
          LTRIM(RTRIM(ISNULL(AD, ''))) AS paraAdi,
          ISNULL(SIRA_NO, 0) AS siraNo,
          ${colMeta.hasUrunTipi ? "URUN_TIPI" : "NULL"} AS urunTipi,
          ${colMeta.hasHasOrani ? "HAS_ORANI" : "NULL"} AS hasOrani,
          ${colMeta.hasBagliPara ? "LTRIM(RTRIM(ISNULL(BAGLI_PARA_KODU, '')))" : "''"} AS bagliParaKodu
        FROM [dbo].[TODVZ_PARA] WITH (NOLOCK)
        ORDER BY PARA_ID ASC
      `);

      const paralar = (paralarResult.recordset || []).map((p: any) => ({
        paraId: Number(p.paraId),
        paraKodu: (p.paraKodu || "").trim(),
        paraAdi: (p.paraAdi || "").trim(),
        siraNo: Number(p.siraNo),
        urunTipi: p.urunTipi === null || p.urunTipi === undefined ? null : Number(p.urunTipi),
        hasOrani: p.hasOrani === null || p.hasOrani === undefined ? null : Number(p.hasOrani),
        bagliParaKodu: (p.bagliParaKodu || "").trim() || null,
      }));

      // 4. Bakiyeler from TODVZ_VEZNE_BAKIYE
      let bakiyeMap = new Map<string, number>(); // `${paraId}_${vezneId}` -> miktar

      try {
        const bakiyeResult = await pool.request().query(`
          SELECT
            VEZNE_ID AS vezneId,
            PARA_ID AS paraId,
            ISNULL(MIKTAR, 0) AS miktar
          FROM [dbo].[TODVZ_VEZNE_BAKIYE] WITH (NOLOCK)
        `);

        if (bakiyeResult.recordset && bakiyeResult.recordset.length > 0) {
          for (const row of bakiyeResult.recordset) {
            const key = `${row.paraId}_${row.vezneId}`;
            bakiyeMap.set(key, Number(row.miktar) || 0);
          }
        }
      } catch (bErr) {
        logger.warn("TODVZ_VEZNE_BAKIYE okunamadı:", bErr);
      }

      const rows: VezneIzlemeRow[] = paralar.map((p) => {
        const rowBakiyeler: Record<number, number> = {};
        let rowToplam = 0;

        for (const col of columns) {
          const key = `${p.paraId}_${col.vezneId}`;
          const miktar = bakiyeMap.get(key) || 0;
          rowBakiyeler[col.vezneId] = miktar;
          rowToplam += miktar;
        }

        return {
          paraId: p.paraId,
          paraKodu: p.paraKodu,
          paraAdi: p.paraAdi,
          siraNo: p.siraNo,
          urunTipi: p.urunTipi,
          hasOrani: p.hasOrani,
          bagliParaKodu: p.bagliParaKodu,
          bakiyeler: rowBakiyeler,
          toplam: rowToplam,
        };
      });

      return {
        settings,
        columns,
        rows,
      };
    } catch (error: any) {
      logger.error("VezneIzlemeSqlRepository.getIzlemeData error:", error);
      throw ApiError.internal("Vezne izleme verileri yüklenemedi: " + (error?.message || ""));
    }
  }

  /**
   * Bakiyeyi yazar; elle yapılan değişikliğin farkı (yeni − eski) "Bakiye düzeltme" kaydı olarak saklanır — raporlar bunu vezne hareketi olarak okur,
   * anlık bakiye belgelerden ayrışmaz (rapor denetimi 01.10.2026). Parametreler: @vezneId, @paraId, @miktar, @kullaniciId.
   */
  private static readonly BAKIYE_YAZ_SQL = `
    DECLARE @eski FLOAT = (SELECT SUM(MIKTAR) FROM [dbo].[TODVZ_VEZNE_BAKIYE] WHERE VEZNE_ID = @vezneId AND PARA_ID = @paraId);
    IF EXISTS (SELECT 1 FROM [dbo].[TODVZ_VEZNE_BAKIYE] WHERE VEZNE_ID = @vezneId AND PARA_ID = @paraId)
      UPDATE [dbo].[TODVZ_VEZNE_BAKIYE] SET MIKTAR = @miktar WHERE VEZNE_ID = @vezneId AND PARA_ID = @paraId
    ELSE
      INSERT INTO [dbo].[TODVZ_VEZNE_BAKIYE] (VEZNE_ID, PARA_ID, MIKTAR) VALUES (@vezneId, @paraId, @miktar);
    DECLARE @yeni FLOAT = (SELECT SUM(MIKTAR) FROM [dbo].[TODVZ_VEZNE_BAKIYE] WHERE VEZNE_ID = @vezneId AND PARA_ID = @paraId);
    IF OBJECT_ID('dbo.TODVZ_VEZNE_BAKIYE_DUZELTME','U') IS NOT NULL AND ABS(ISNULL(@yeni,0) - ISNULL(@eski,0)) >= 0.00005
      INSERT INTO [dbo].[TODVZ_VEZNE_BAKIYE_DUZELTME] (VEZNE_ID, PARA_ID, MIKTAR, ESKI_MIKTAR, YENI_MIKTAR, TARIH, KAYNAK, ACIKLAMA, EKLEYEN_ID)
      VALUES (@vezneId, @paraId, ISNULL(@yeni,0) - ISNULL(@eski,0), @eski, @yeni, CAST(DATEADD(hour, 3, GETUTCDATE()) AS date), 1, 'Vezne İzleme — elle düzeltme', @kullaniciId);`;

  /**
   * Updates balance for a specific vezne and para in TODVZ_VEZNE_BAKIYE
   */
  public static async updateBakiye(
    vezneId: number,
    paraId: number,
    miktar: number,
    dbContext?: { dbServer?: string; dbName?: string },
    kullaniciId?: number | null
  ): Promise<void> {
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
    try {
      // Düzeltme tablosu ilk kez kuruluyorsa açılış farkı bu değişiklikten önce yazılır
      await VezneBakiyeDuzeltmeSqlRepository.ensure(pool, `${dbContext?.dbServer || ""}|${dbContext?.dbName || ""}`);
      const req = pool.request();
      req.input("vezneId", sql.Int, vezneId);
      req.input("paraId", sql.Int, paraId);
      req.input("miktar", sql.Decimal(18, 4), miktar);
      req.input("kullaniciId", sql.Int, kullaniciId || null);

      await req.query(`SET XACT_ABORT ON; BEGIN TRAN; ${VezneIzlemeSqlRepository.BAKIYE_YAZ_SQL} COMMIT TRAN;`);
    } catch (error: any) {
      logger.error(`VezneIzlemeSqlRepository.updateBakiye(${vezneId}, ${paraId}, ${miktar}) error:`, error);
      throw ApiError.internal("Vezne bakiyesi güncellenemedi: " + (error?.message || ""));
    }
  }

  /**
   * Batch updates balances for all provided vezne-para pairs in TODVZ_VEZNE_BAKIYE
   */
  public static async updateAllBakiyeler(
    items: { vezneId: number; paraId: number; miktar: number }[],
    dbContext?: { dbServer?: string; dbName?: string },
    kullaniciId?: number | null
  ): Promise<void> {
    if (!items || items.length === 0) return;

    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
    // Düzeltme tablosu ilk kez kuruluyorsa açılış farkı bu değişikliklerden önce yazılır
    await VezneBakiyeDuzeltmeSqlRepository.ensure(pool, `${dbContext?.dbServer || ""}|${dbContext?.dbName || ""}`);
    const transaction = new sql.Transaction(pool);

    try {
      await transaction.begin();

      for (const item of items) {
        const req = new sql.Request(transaction);
        req.input("vezneId", sql.Int, item.vezneId);
        req.input("paraId", sql.Int, item.paraId);
        req.input("miktar", sql.Decimal(18, 4), item.miktar || 0);
        req.input("kullaniciId", sql.Int, kullaniciId || null);

        await req.query(VezneIzlemeSqlRepository.BAKIYE_YAZ_SQL);
      }

      await transaction.commit();
    } catch (error: any) {
      try {
        await transaction.rollback();
      } catch (rbErr) {
        // ignore
      }
      logger.error("VezneIzlemeSqlRepository.updateAllBakiyeler error:", error);
      throw ApiError.internal("Toplu vezne bakiyeleri kaydedilemedi: " + (error?.message || ""));
    }
  }

  /**
   * Retrieves the last transactions across all cash desks (Son 100 İşlem)
   */
  public static async getSonIslemler(
    dbContext?: { dbServer?: string; dbName?: string },
    limit = 100,
    vezneId?: number,
    filters?: {
      paraId?: number;
      startDate?: string;
      endDate?: string;
      yon?: "GIRIS" | "CIKIS";
      search?: string;
    }
  ): Promise<VezneSonIslemItem[]> {
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
    const d = await belgeTablolari(pool);

    const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 1000);
    const request = pool.request();
    let whereFilter = "(ABS(ISNULL(X.giris, 0)) > 0.0000001 OR ABS(ISNULL(X.cikis, 0)) > 0.0000001)";

    if (vezneId !== undefined && vezneId !== null && Number(vezneId) > 0) {
      request.input("vezneId", sql.Int, Number(vezneId));
      whereFilter += " AND X.vezneId = @vezneId";
    }
    if (filters?.paraId !== undefined && filters.paraId !== null && Number(filters.paraId) > 0) {
      request.input("paraId", sql.Int, Number(filters.paraId));
      whereFilter += " AND X.paraId = @paraId";
    }
    if (filters?.startDate && /^\d{4}-\d{2}-\d{2}$/.test(filters.startDate.trim())) {
      request.input("startDate", sql.Date, filters.startDate.trim());
      whereFilter += " AND CAST(X.tarih AS date) >= @startDate";
    }
    if (filters?.endDate && /^\d{4}-\d{2}-\d{2}$/.test(filters.endDate.trim())) {
      request.input("endDate", sql.Date, filters.endDate.trim());
      whereFilter += " AND CAST(X.tarih AS date) <= @endDate";
    }
    if (filters?.yon === "GIRIS") {
      whereFilter += " AND ISNULL(X.giris, 0) > 0.0000001";
    } else if (filters?.yon === "CIKIS") {
      whereFilter += " AND ISNULL(X.cikis, 0) > 0.0000001";
    }
    if (filters?.search && filters.search.trim() !== "") {
      request.input("searchLike", sql.NVarChar(120), `%${filters.search.trim()}%`);
      whereFilter += ` AND (
        ISNULL(X.belgeNo, '') LIKE @searchLike
        OR ISNULL(X.unvan, '') LIKE @searchLike
        OR ISNULL(X.aciklama, '') LIKE @searchLike
        OR ISNULL(P.KOD, '') LIKE @searchLike
        OR ISNULL(P.AD, '') LIKE @searchLike
        OR ISNULL(V.KOD, '') LIKE @searchLike
        OR ISNULL(V.AD, '') LIKE @searchLike
      )`;
    }

    const query = `
      ;WITH X (${VEZNE_HAREKET_KOLONLARI}) AS (
        ${vezneHareketleriSql(d)}
      )
      SELECT TOP (${safeLimit})
        X.belgeTipi,
        X.belgeId,
        X.satirNo,
        X.ayak,
        X.vezneId,
        X.tarih,
        X.zaman,
        X.paraId,
        X.giris,
        X.cikis,
        X.kur,
        X.aciklama,
        X.fisTip,
        X.belgeNo,
        X.unvan,
        X.tutar,
        X.komisyon,
        X.bmv,
        V.KOD AS vezneKod,
        V.AD AS vezneAd,
        P.KOD AS paraKod,
        P.AD AS paraAd
      FROM X
      LEFT JOIN dbo.TODVZ_VEZNE V ON V.VEZNE_ID = X.vezneId
      LEFT JOIN dbo.TODVZ_PARA P ON P.PARA_ID = X.paraId
      WHERE ${whereFilter}
      ORDER BY 
        CAST(X.tarih AS date) DESC, 
        ISNULL(CONVERT(varchar(8), X.zaman, 108), ISNULL(CONVERT(varchar(8), X.tarih, 108), '00:00:00')) DESC, 
        X.belgeId DESC, 
        X.satirNo DESC;
    `;

    const res = await request.query(query);

    return (res.recordset || []).map((r: any) => {
      const giris = Number(r.giris) || 0;
      const cikis = Number(r.cikis) || 0;
      const miktar = giris > 0 ? giris : cikis;
      const bTipi = Number(r.belgeTipi);
      const fisTipNum = r.fisTip != null ? Number(r.fisTip) : null;

      let belgeTipiAdi = VEZNE_BELGE[bTipi] || "İşlem";
      if (bTipi === 0) {
        belgeTipiAdi = fisTipNum === 1 ? "Döviz Satış Fişi" : "Döviz Alış Fişi";
      } else if (bTipi === 5) {
        belgeTipiAdi = fisTipNum === 1 ? "Sarraf Satış Fişi" : "Sarraf Alış Fişi";
      } else if (bTipi === 6) {
        belgeTipiAdi = fisTipNum === 1 ? "Perakende Satış Fişi" : "Perakende Alış Fişi";
      } else if (bTipi === 1) {
        belgeTipiAdi = "Vezne Transferi";
      } else if (bTipi === 2) {
        belgeTipiAdi = "Nakit Cari Hareket";
      } else if (bTipi === 3) {
        belgeTipiAdi = "Kasa Hesap Hareketi";
      } else if (bTipi === 4) {
        belgeTipiAdi = "Cari Dekont";
      } else if (bTipi === 8) {
        belgeTipiAdi = "Bakiye Düzeltme";
      } else if (bTipi === 9) {
        belgeTipiAdi = "Ticari Fiş";
      }

      const tarihStr = r.tarih
        ? (r.tarih instanceof Date
            ? `${r.tarih.getFullYear()}-${String(r.tarih.getMonth() + 1).padStart(2, "0")}-${String(r.tarih.getDate()).padStart(2, "0")}`
            : String(r.tarih).slice(0, 10))
        : "";
      const saat = saatTr(r.zaman || r.tarih) || "00:00";

      return {
        id: `${bTipi}-${r.belgeId}-${r.satirNo}-${r.ayak}`,
        belgeTipi: bTipi,
        belgeTipiAdi,
        belgeId: Number(r.belgeId),
        satirNo: Number(r.satirNo),
        ayak: Number(r.ayak),
        vezneId: Number(r.vezneId),
        vezneKod: String(r.vezneKod || "").trim(),
        vezneAd: String(r.vezneAd || "").trim(),
        tarih: tarihStr,
        saat,
        paraId: Number(r.paraId),
        paraKod: String(r.paraKod || "").trim(),
        paraAdi: String(r.paraAd || "").trim(),
        giris,
        cikis,
        miktar,
        yon: giris > 0 ? "GIRIS" : "CIKIS",
        kur: Number(r.kur) || 0,
        tutar: Number(r.tutar) || 0,
        belgeNo: String(r.belgeNo || "").trim(),
        unvan: String(r.unvan || "").trim(),
        aciklama: String(r.aciklama || "").trim(),
        fisTip: fisTipNum,
      };
    });
  }
}
