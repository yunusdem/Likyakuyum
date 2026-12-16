import sql from "mssql";
import { getDbPool } from "../config/mssql.config.js";
import { logger } from "../utils/logger.js";
import { ApiError } from "../utils/ApiError.js";
import { iptalsizVe, kuyumIptalKolonlari } from "../utils/kuyumIptal.js";
/** TL'nin PARA_ID'si (services/rapor/raporOrtak.ts TL_PARA_SQL ile aynı ifade; rapor modülüne bağımlılık kurmamak için burada). */
const TL_PARA_SQL = `ISNULL((SELECT TOP 1 PARA_ID FROM dbo.TODVZ_PARA WHERE RTRIM(UPPER(KOD)) IN ('TL','TRY') ORDER BY PARA_ID), 1)`;
const HAREKET_TIPI_LABELS = {
    0: "Nakit",
    1: "Banka / Havale",
    2: "POS / Kredi Kartı",
    3: "Dekont",
    4: "Virman",
    5: "Devir",
    6: "Stok Girişi",
    7: "Tedarikçiye İade",
};
export class CariHareketSqlRepository {
    static ensuredPools = new WeakMap();
    /**
     * Automatically ensure tables TODVZ_CARI_HAREKET and TODVZ_CARI_HAREKET_SATIRI exist in the database.
     */
    static async ensureTablesExist(pool) {
        let pending = CariHareketSqlRepository.ensuredPools.get(pool);
        if (!pending) {
            pending = CariHareketSqlRepository.ensureTablesExistOnce(pool).catch((err) => {
                CariHareketSqlRepository.ensuredPools.delete(pool);
                throw err;
            });
            CariHareketSqlRepository.ensuredPools.set(pool, pending);
        }
        return pending;
    }
    static async ensureTablesExistOnce(pool) {
        const checkQuery = `
      IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'TODVZ_CARI_HAREKET')
      BEGIN
        CREATE TABLE [dbo].[TODVZ_CARI_HAREKET] (
          [CARI_HAREKET_ID] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
          [CARI_KART_ID] INT NOT NULL,
          [TARIH] DATETIME NOT NULL DEFAULT GETDATE(),
          [HAREKET_TIPI] TINYINT NOT NULL DEFAULT 0,
          [ACIKLAMA] VARCHAR(100) NULL,
          [TIP] TINYINT NOT NULL DEFAULT 0,
          [EKLEYEN_ID] INT NOT NULL DEFAULT 1,
          [EKLEME_ZAMANI] DATETIME NOT NULL DEFAULT GETDATE(),
          [GUNCELLEYEN_ID] INT NOT NULL DEFAULT 1,
          [GUNCELLEME_ZAMANI] DATETIME NOT NULL DEFAULT GETDATE(),
          [VEZNE_ID] INT NOT NULL DEFAULT 1,
          [POS_CIHAZI_ID] INT NULL
        );
      END

      IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'TODVZ_CARI_HAREKET_SATIRI')
      BEGIN
        CREATE TABLE [dbo].[TODVZ_CARI_HAREKET_SATIRI] (
          [CARI_HAREKET_ID] INT NOT NULL,
          [SATIR_NO] INT NOT NULL,
          [PARA_ID] INT NOT NULL,
          [MEBLAG] FLOAT NOT NULL DEFAULT 0,
          CONSTRAINT [PK_TODVZ_CARI_HAREKET_SATIRI] PRIMARY KEY CLUSTERED ([CARI_HAREKET_ID] ASC, [SATIR_NO] ASC)
        );
      END

      -- Ensure columns on TODVZ_CARI_HAREKET
      IF COL_LENGTH('dbo.TODVZ_CARI_HAREKET', 'ACIKLAMA') IS NULL ALTER TABLE [dbo].[TODVZ_CARI_HAREKET] ADD [ACIKLAMA] VARCHAR(250) NULL;
      IF COL_LENGTH('dbo.TODVZ_CARI_HAREKET', 'VEZNE_ID') IS NULL ALTER TABLE [dbo].[TODVZ_CARI_HAREKET] ADD [VEZNE_ID] INT NOT NULL DEFAULT 1;
      IF COL_LENGTH('dbo.TODVZ_CARI_HAREKET', 'POS_CIHAZI_ID') IS NULL ALTER TABLE [dbo].[TODVZ_CARI_HAREKET] ADD [POS_CIHAZI_ID] INT NULL;

      -- Ensure BANKA_ACIKLAMA & ACIKLAMA columns on other tables
      IF COL_LENGTH('dbo.TODVZ_FIS', 'BANKA_ACIKLAMA') IS NULL ALTER TABLE [dbo].[TODVZ_FIS] ADD [BANKA_ACIKLAMA] VARCHAR(250) NULL;
      IF COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'BANKA_ACIKLAMA') IS NULL ALTER TABLE [dbo].[TODVZ_SARRAF_FISI] ADD [BANKA_ACIKLAMA] VARCHAR(250) NULL;
      IF COL_LENGTH('dbo.TODVZ_FATURA', 'BANKA_ACIKLAMA') IS NULL ALTER TABLE [dbo].[TODVZ_FATURA] ADD [BANKA_ACIKLAMA] VARCHAR(250) NULL;
      IF COL_LENGTH('dbo.TODVZ_FATURA', 'ACIKLAMA') IS NULL ALTER TABLE [dbo].[TODVZ_FATURA] ADD [ACIKLAMA] VARCHAR(250) NULL;
      IF COL_LENGTH('dbo.TODVZ_ODEME_SATIRI', 'ACIKLAMA') IS NULL ALTER TABLE [dbo].[TODVZ_ODEME_SATIRI] ADD [ACIKLAMA] VARCHAR(250) NULL;
      IF COL_LENGTH('dbo.TODVZ_ODEME_SATIRI', 'BANKA_ACIKLAMA') IS NULL ALTER TABLE [dbo].[TODVZ_ODEME_SATIRI] ADD [BANKA_ACIKLAMA] VARCHAR(250) NULL;
    `;
        try {
            await pool.request().query(checkQuery);
        }
        catch (err) {
            logger.warn("CariHareketSqlRepository.ensureTablesExist warning:", err);
        }
    }
    static formatIsoDate(d) {
        if (!d)
            return "";
        try {
            return new Date(d).toISOString();
        }
        catch {
            return "";
        }
    }
    static async findAll(filters, dbContext) {
        try {
            const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
            await CariHareketSqlRepository.ensureTablesExist(pool);
            // İptal edilen sarraf / perakende fişi (göç 056) cari hareketi değildir — silinmiş gibi (docs/EBELGE_IPTAL_YOL_HARITASI.md K8)
            const iptalKolonu = await kuyumIptalKolonlari(pool);
            // Fiş kaynağı (Ticari = FIS_KAYNAGI 1) ve adisyon bağı (Restoran) firmada olmayabilir; yoksa o ayrım yapılmaz
            const fatYapi = (await pool.request().query(`
        SELECT
          CASE WHEN OBJECT_ID('dbo.TODVZ_FATURA', 'U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_FATURA_ODEME', 'CARI_KART_ID') IS NOT NULL
            AND COL_LENGTH('dbo.TODVZ_FATURA_ODEME', 'ODEME_ARACI_TURU') IS NOT NULL THEN 1 ELSE 0 END AS [FATURA],
          CASE WHEN COL_LENGTH('dbo.TODVZ_FATURA', 'FIS_KAYNAGI') IS NULL THEN 0 ELSE 1 END AS [FIS_KAYNAGI],
          CASE WHEN OBJECT_ID('dbo.TODVZ_ADISYON_FIS', 'U') IS NOT NULL AND OBJECT_ID('dbo.TODVZ_ADISYON', 'U') IS NOT NULL
            AND OBJECT_ID('dbo.TODVZ_ADISYON_MASA', 'U') IS NOT NULL THEN 1 ELSE 0 END AS [ADISYON],
          CASE WHEN OBJECT_ID('dbo.TODVZ_TICARI_IADE', 'U') IS NULL THEN 0 ELSE 1 END AS [IADE],
          CASE WHEN OBJECT_ID('dbo.TODVZ_BANKA_HAREKET', 'U') IS NOT NULL AND OBJECT_ID('dbo.TODVZ_BANKA_HAREKET_SATIRI', 'U') IS NOT NULL THEN 1 ELSE 0 END AS [BANKA_HAREKET];
      `)).recordset[0] || {};
            const request = pool.request();
            let startParam = null;
            let endParam = null;
            if (filters?.startDate && filters.startDate.trim()) {
                startParam = new Date(filters.startDate);
                request.input("startDate", sql.DateTime, startParam);
            }
            if (filters?.endDate && filters.endDate.trim()) {
                endParam = new Date(filters.endDate);
                endParam.setHours(23, 59, 59, 999);
                request.input("endDate", sql.DateTime, endParam);
            }
            if (filters?.cariKartId) {
                request.input("cariKartId", sql.Int, Number(filters.cariKartId));
            }
            if (filters?.vezneId) {
                request.input("vezneId", sql.Int, Number(filters.vezneId));
            }
            if (filters?.tip !== undefined && filters?.tip !== null && String(filters?.tip) !== "-1") {
                request.input("tip", sql.TinyInt, Number(filters.tip));
            }
            if (filters?.hareketTipi !== undefined && filters?.hareketTipi !== null && String(filters?.hareketTipi) !== "-1") {
                request.input("hareketTipi", sql.TinyInt, Number(filters.hareketTipi));
            }
            if (filters?.search && filters.search.trim()) {
                request.input("search", sql.VarChar(100), `%${filters.search.trim()}%`);
            }
            if (filters?.onlyOwnRecords && filters?.userId) {
                request.input("ownUserId", sql.Int, Number(filters.userId));
                request.input("ownVezneId", sql.Int, Number(filters.userVezneId || 0));
            }
            if (filters?.cariSinirlamaTipi && filters?.userId) {
                request.input("cariLimitUserId", sql.Int, Number(filters.userId));
            }
            const onlyCariHareket = filters?.onlyCariHareket === true || String(filters?.onlyCariHareket) === "true" || filters?.kaynak === "CARI_HAREKET";
            // Build unified query across slip sources
            const queries = [];
            // 1. TODVZ_CARI_HAREKET
            let chWhere = ["1=1"];
            if (startParam)
                chWhere.push("H.[TARIH] >= @startDate");
            if (endParam)
                chWhere.push("H.[TARIH] <= @endDate");
            if (filters?.cariKartId)
                chWhere.push("H.[CARI_KART_ID] = @cariKartId");
            if (filters?.vezneId)
                chWhere.push("H.[VEZNE_ID] = @vezneId");
            if (filters?.tip !== undefined && filters?.tip !== null && String(filters?.tip) !== "-1")
                chWhere.push("H.[TIP] = @tip");
            if (filters?.hareketTipi !== undefined && filters?.hareketTipi !== null && String(filters?.hareketTipi) !== "-1")
                chWhere.push("H.[HAREKET_TIPI] = @hareketTipi");
            if (filters?.search && filters.search.trim()) {
                chWhere.push("(C.[KOD] LIKE @search OR C.[AD] LIKE @search OR H.[ACIKLAMA] LIKE @search OR V.[KOD] LIKE @search OR V.[AD] LIKE @search)");
            }
            if (filters?.onlyOwnRecords && filters?.userId) {
                chWhere.push("(H.[EKLEYEN_ID] = @ownUserId OR H.[GUNCELLEYEN_ID] = @ownUserId OR (@ownVezneId > 0 AND H.[VEZNE_ID] = @ownVezneId))");
            }
            if (filters?.cariSinirlamaTipi && filters?.userId) {
                if (filters.cariSinirlamaTipi === 1) {
                    chWhere.push("H.[CARI_KART_ID] IN (SELECT CARI_KART_ID FROM [dbo].[TODVZ_KULLANICI_CARI] WITH (NOLOCK) WHERE KULLANICI_ID = @cariLimitUserId)");
                }
                else if (filters.cariSinirlamaTipi === 2) {
                    chWhere.push("H.[CARI_KART_ID] NOT IN (SELECT CARI_KART_ID FROM [dbo].[TODVZ_KULLANICI_CARI] WITH (NOLOCK) WHERE KULLANICI_ID = @cariLimitUserId)");
                }
            }
            queries.push(`
        SELECT 
          H.[CARI_HAREKET_ID] AS [ID],
          'CARI_HAREKET' AS [KAYNAK],
          H.[CARI_KART_ID],
          H.[TARIH],
          H.[HAREKET_TIPI],
          H.[ACIKLAMA],
          H.[TIP],
          H.[EKLEYEN_ID],
          H.[EKLEME_ZAMANI],
          H.[GUNCELLEYEN_ID],
          H.[GUNCELLEME_ZAMANI],
          H.[VEZNE_ID],
          H.[POS_CIHAZI_ID],
          LTRIM(RTRIM(ISNULL(C.[KOD], ''))) AS [CARI_KOD],
          LTRIM(RTRIM(ISNULL(C.[AD], ''))) AS [CARI_AD],
          LTRIM(RTRIM(ISNULL(V.[KOD], ''))) AS [VEZNE_KOD],
          LTRIM(RTRIM(ISNULL(V.[AD], ''))) AS [VEZNE_AD],
          0 AS [BILGI]
        FROM [dbo].[TODVZ_CARI_HAREKET] H WITH (NOLOCK)
        LEFT JOIN [dbo].[TODVZ_CARI_KART] C WITH (NOLOCK) ON H.[CARI_KART_ID] = C.[CARI_KART_ID]
        LEFT JOIN [dbo].[TODVZ_VEZNE] V WITH (NOLOCK) ON H.[VEZNE_ID] = V.[VEZNE_ID]
        WHERE ${chWhere.join(" AND ")}
      `);
            if (!onlyCariHareket) {
                // 2. TODVZ_SARRAF_FISI (Sadece Türü Cari (ODEME_ARACI_TURU = 1) olan Ödeme Satırları)
                let sfWhere = ["OS.[ODEME_ARACI_TURU] = 1", "(COALESCE(NULLIF(OS.[CARI_KART_ID], 0), NULLIF(SF.[CARI_KART_ID], 0)) IS NOT NULL)"];
                if (iptalKolonu.sarraf)
                    sfWhere.push("ISNULL(SF.[IPTAL], 0) = 0");
                if (startParam)
                    sfWhere.push("SF.[TARIH] >= @startDate");
                if (endParam)
                    sfWhere.push("SF.[TARIH] <= @endDate");
                if (filters?.cariKartId)
                    sfWhere.push("COALESCE(NULLIF(OS.[CARI_KART_ID], 0), NULLIF(SF.[CARI_KART_ID], 0)) = @cariKartId");
                if (filters?.vezneId)
                    sfWhere.push("SF.[VEZNE_ID] = @vezneId");
                if (filters?.tip !== undefined && filters?.tip !== null && String(filters?.tip) !== "-1") {
                    // SF.TIP: 1 Satış (Borç=0), 0 Alış (Alacak=1)
                    sfWhere.push("(CASE WHEN SF.[TIP] = 1 THEN 0 ELSE 1 END) = @tip");
                }
                if (filters?.hareketTipi !== undefined && filters?.hareketTipi !== null && String(filters?.hareketTipi) !== "-1") {
                    // Sarraf fişleri hareketTipi = 10
                    if (Number(filters.hareketTipi) !== 10)
                        sfWhere.push("1=0");
                }
                if (filters?.search && filters.search.trim()) {
                    sfWhere.push("(C.[KOD] LIKE @search OR C.[AD] LIKE @search OR SF.[UNVAN] LIKE @search OR SF.[FIS_NO] LIKE @search)");
                }
                if (filters?.onlyOwnRecords && filters?.userId) {
                    // TODVZ_SARRAF_FISI'nde KULLANICI_ID yok, kaydeden EKLEYEN_ID (fisYetkileri KAYIT_TABLOLARI) (ortak alan denetimi 19.11.2026, #25)
                    sfWhere.push("(SF.[EKLEYEN_ID] = @ownUserId OR (@ownVezneId > 0 AND SF.[VEZNE_ID] = @ownVezneId))");
                }
                if (filters?.cariSinirlamaTipi && filters?.userId) {
                    if (filters.cariSinirlamaTipi === 1) {
                        sfWhere.push("COALESCE(NULLIF(OS.[CARI_KART_ID], 0), NULLIF(SF.[CARI_KART_ID], 0)) IN (SELECT CARI_KART_ID FROM [dbo].[TODVZ_KULLANICI_CARI] WITH (NOLOCK) WHERE KULLANICI_ID = @cariLimitUserId)");
                    }
                    else if (filters.cariSinirlamaTipi === 2) {
                        sfWhere.push("COALESCE(NULLIF(OS.[CARI_KART_ID], 0), NULLIF(SF.[CARI_KART_ID], 0)) NOT IN (SELECT CARI_KART_ID FROM [dbo].[TODVZ_KULLANICI_CARI] WITH (NOLOCK) WHERE KULLANICI_ID = @cariLimitUserId)");
                    }
                }
                queries.push(`
        SELECT DISTINCT
          SF.[SARRAF_FISI_ID] AS [ID],
          'SARRAF_FISI' AS [KAYNAK],
          COALESCE(NULLIF(OS.[CARI_KART_ID], 0), NULLIF(SF.[CARI_KART_ID], 0)) AS [CARI_KART_ID],
          SF.[TARIH],
          10 AS [HAREKET_TIPI],
          CASE WHEN SF.[TIP] = 0 THEN 'Sarraf Alış Fişi #' + ISNULL(SF.[FIS_NO], CAST(SF.[SARRAF_FISI_ID] AS VARCHAR)) ELSE 'Sarraf Satış Fişi #' + ISNULL(SF.[FIS_NO], CAST(SF.[SARRAF_FISI_ID] AS VARCHAR)) END +
          CASE 
            WHEN NULLIF(LTRIM(RTRIM(SF.[BANKA_ACIKLAMA])), '') IS NOT NULL THEN ' - ' + LTRIM(RTRIM(SF.[BANKA_ACIKLAMA]))
            WHEN NULLIF(LTRIM(RTRIM(OS.[ACIKLAMA])), '') IS NOT NULL THEN ' - ' + LTRIM(RTRIM(OS.[ACIKLAMA]))
            ELSE ''
          END AS [ACIKLAMA],
          CASE WHEN SF.[TIP] = 1 THEN 0 ELSE 1 END AS [TIP],
          1 AS [EKLEYEN_ID],
          ISNULL(SF.[EKLEME_ZAMANI], SF.[TARIH]) AS [EKLEME_ZAMANI],
          1 AS [GUNCELLEYEN_ID],
          ISNULL(SF.[EKLEME_ZAMANI], SF.[TARIH]) AS [GUNCELLEME_ZAMANI],
          SF.[VEZNE_ID],
          NULL AS [POS_CIHAZI_ID],
          LTRIM(RTRIM(ISNULL(C.[KOD], ''))) AS [CARI_KOD],
          LTRIM(RTRIM(ISNULL(C.[AD], ISNULL(SF.[UNVAN], '')))) AS [CARI_AD],
          LTRIM(RTRIM(ISNULL(V.[KOD], ''))) AS [VEZNE_KOD],
          LTRIM(RTRIM(ISNULL(V.[AD], ''))) AS [VEZNE_AD],
          0 AS [BILGI]
        FROM [dbo].[TODVZ_SARRAF_FISI] SF WITH (NOLOCK)
        INNER JOIN [dbo].[TODVZ_ODEME_SATIRI] OS WITH (NOLOCK) ON OS.[SARRAF_FISI_ID] = SF.[SARRAF_FISI_ID]
        LEFT JOIN [dbo].[TODVZ_CARI_KART] C WITH (NOLOCK) ON C.[CARI_KART_ID] = COALESCE(NULLIF(OS.[CARI_KART_ID], 0), NULLIF(SF.[CARI_KART_ID], 0))
        LEFT JOIN [dbo].[TODVZ_VEZNE] V WITH (NOLOCK) ON SF.[VEZNE_ID] = V.[VEZNE_ID]
        WHERE ${sfWhere.join(" AND ")}
      `);
                // 3. TODVZ_FIS (Döviz Fişi - Sadece Cari Kartı seçilmiş olanlar)
                let dfWhere = ["F.[CARI_KART_ID] IS NOT NULL AND F.[CARI_KART_ID] > 0", "ISNULL(F.[IPTAL], 0) = 0"];
                if (startParam)
                    dfWhere.push("F.[TARIH] >= @startDate");
                if (endParam)
                    dfWhere.push("F.[TARIH] <= @endDate");
                if (filters?.cariKartId)
                    dfWhere.push("F.[CARI_KART_ID] = @cariKartId");
                if (filters?.vezneId)
                    dfWhere.push("F.[VEZNE_ID] = @vezneId");
                if (filters?.tip !== undefined && filters?.tip !== null && String(filters?.tip) !== "-1") {
                    // F.TIP: 0 Alış (Alacak=1), 1 Satış (Borç=0), 2 Arbitraj
                    dfWhere.push("(CASE WHEN F.[TIP] = 0 THEN 1 ELSE 0 END) = @tip");
                }
                if (filters?.hareketTipi !== undefined && filters?.hareketTipi !== null && String(filters?.hareketTipi) !== "-1") {
                    if (Number(filters.hareketTipi) !== 11)
                        dfWhere.push("1=0");
                }
                if (filters?.search && filters.search.trim()) {
                    dfWhere.push("(C.[KOD] LIKE @search OR C.[AD] LIKE @search OR F.[UNVAN] LIKE @search OR F.[BELGE_NO] LIKE @search)");
                }
                if (filters?.onlyOwnRecords && filters?.userId) {
                    // TODVZ_FIS'te KULLANICI_ID yok, kaydeden EKLEYEN_ID (ortak alan denetimi 19.11.2026, #25)
                    dfWhere.push("(F.[EKLEYEN_ID] = @ownUserId OR (@ownVezneId > 0 AND F.[VEZNE_ID] = @ownVezneId))");
                }
                if (filters?.cariSinirlamaTipi && filters?.userId) {
                    if (filters.cariSinirlamaTipi === 1) {
                        dfWhere.push("F.[CARI_KART_ID] IN (SELECT CARI_KART_ID FROM [dbo].[TODVZ_KULLANICI_CARI] WITH (NOLOCK) WHERE KULLANICI_ID = @cariLimitUserId)");
                    }
                    else if (filters.cariSinirlamaTipi === 2) {
                        dfWhere.push("F.[CARI_KART_ID] NOT IN (SELECT CARI_KART_ID FROM [dbo].[TODVZ_KULLANICI_CARI] WITH (NOLOCK) WHERE KULLANICI_ID = @cariLimitUserId)");
                    }
                }
                queries.push(`
        SELECT 
          F.[FIS_ID] AS [ID],
          'DOVIZ_FISI' AS [KAYNAK],
          F.[CARI_KART_ID],
          F.[TARIH],
          11 AS [HAREKET_TIPI],
          CASE 
            WHEN F.[TIP] = 0 THEN 'Döviz Alış Fişi #' + ISNULL(F.[BELGE_NO], CAST(F.[FIS_ID] AS VARCHAR))
            WHEN F.[TIP] = 1 THEN 'Döviz Satış Fişi #' + ISNULL(F.[BELGE_NO], CAST(F.[FIS_ID] AS VARCHAR))
            ELSE 'Döviz Arbitraj Fişi #' + ISNULL(F.[BELGE_NO], CAST(F.[FIS_ID] AS VARCHAR))
          END +
          CASE 
            WHEN NULLIF(LTRIM(RTRIM(F.[BANKA_ACIKLAMA])), '') IS NOT NULL THEN ' - ' + LTRIM(RTRIM(F.[BANKA_ACIKLAMA]))
            ELSE ''
          END AS [ACIKLAMA],
          CASE WHEN F.[TIP] = 0 THEN 1 ELSE 0 END AS [TIP],
          ISNULL(F.[EKLEYEN_ID], 1) AS [EKLEYEN_ID],
          ISNULL(F.[EKLEME_ZAMANI], F.[TARIH]) AS [EKLEME_ZAMANI],
          ISNULL(F.[GUNCELLEYEN_ID], 1) AS [GUNCELLEYEN_ID],
          ISNULL(F.[GUNCELLEME_ZAMANI], F.[TARIH]) AS [GUNCELLEME_ZAMANI],
          F.[VEZNE_ID],
          NULL AS [POS_CIHAZI_ID],
          LTRIM(RTRIM(ISNULL(C.[KOD], ''))) AS [CARI_KOD],
          LTRIM(RTRIM(ISNULL(C.[AD], ISNULL(F.[UNVAN], '')))) AS [CARI_AD],
          LTRIM(RTRIM(ISNULL(V.[KOD], ''))) AS [VEZNE_KOD],
          LTRIM(RTRIM(ISNULL(V.[AD], ''))) AS [VEZNE_AD],
          0 AS [BILGI]
        FROM [dbo].[TODVZ_FIS] F WITH (NOLOCK)
        LEFT JOIN [dbo].[TODVZ_CARI_KART] C WITH (NOLOCK) ON C.[CARI_KART_ID] = F.[CARI_KART_ID]
        LEFT JOIN [dbo].[TODVZ_VEZNE] V WITH (NOLOCK) ON F.[VEZNE_ID] = V.[VEZNE_ID]
        WHERE ${dfWhere.join(" AND ")}
      `);
                // 4. TODVZ_FATURA — Perakende / Ticari Satış / Restoran fişi (docs/CARI_TICARI_HAREKET_YOL_HARITASI.md K1–K3).
                //    Cari Ekstre ile aynı kural (services/rapor/kaynak.ts cariHareketleriSql): fiş × cari başına yalnız ödeme aracı Cari olan satırlar
                //    (tutar satırlarda, para birimi başına); satış borç, iade alacak. Müşteri carisi seçili ama hiç cari ödemesi olmayan fiş
                //    (nakit / POS) bilgi satırıdır: listede görünür, borç / alacak toplamına ve Borç / Alacak süzgecine girmez.
                if (fatYapi.FATURA) {
                    const fatHareketTipi = fatYapi.ADISYON
                        ? `CASE WHEN ADF.[ADISYON_ID] IS NOT NULL THEN 14${fatYapi.FIS_KAYNAGI ? " WHEN ISNULL(FAT.[FIS_KAYNAGI], 0) = 1 THEN 13" : ""} ELSE 12 END`
                        : fatYapi.FIS_KAYNAGI ? "CASE WHEN ISNULL(FAT.[FIS_KAYNAGI], 0) = 1 THEN 13 ELSE 12 END" : "12";
                    // Eski tabloların kolon harmanlaması ile uygulamanın kurduğu masa tablosununki farklı olabilir: parçalar veritabanı varsayılanına çekilir
                    const fatNo = "ISNULL(NULLIF(RTRIM(FAT.[FATURA_NO]), ''), CAST(FAT.[FATURA_ID] AS VARCHAR(20))) COLLATE DATABASE_DEFAULT";
                    const restoranYeri = `CASE ADF.[TUR] WHEN 1 THEN ISNULL(N' · Masa ' + NULLIF(RTRIM(ADF.[MASA_AD]), '') COLLATE DATABASE_DEFAULT, N'') WHEN 2 THEN N' · Paket' WHEN 3 THEN N' · Gel-Al' WHEN 4 THEN N' · Tezgah' ELSE N'' END`;
                    const fatAd = `CASE ${fatHareketTipi}
            WHEN 14 THEN CASE WHEN FAT.[FATURA_TIPI] = 1 THEN N'Restoran Fişi #' ELSE N'Restoran İade Fişi #' END + ${fatNo}${fatYapi.ADISYON ? ` + ${restoranYeri}` : ""}
            WHEN 13 THEN CASE WHEN FAT.[FATURA_TIPI] = 1 THEN N'Ticari Satış Fişi #' ELSE N'Ticari İade Fişi #' END + ${fatNo}
            ELSE CASE WHEN FAT.[FATURA_TIPI] = 1 THEN N'Perakende Satış Faturası #' ELSE N'Perakende İade Faturası #' END + ${fatNo}
          END`;
                    let fatWhere = ["1=1"];
                    if (iptalKolonu.fatura)
                        fatWhere.push("ISNULL(FAT.[IPTAL], 0) = 0");
                    if (startParam)
                        fatWhere.push("FAT.[TARIH] >= @startDate");
                    if (endParam)
                        fatWhere.push("FAT.[TARIH] <= @endDate");
                    if (filters?.cariKartId)
                        fatWhere.push("FC.[CARI_KART_ID] = @cariKartId");
                    if (filters?.vezneId)
                        fatWhere.push("FAT.[VEZNE_ID] = @vezneId");
                    if (filters?.tip !== undefined && filters?.tip !== null && String(filters?.tip) !== "-1") {
                        // FAT.FATURA_TIPI: 1 Satış (Borç=0), diğer İade (Alacak=1); bilgi satırı Borç / Alacak süzgecine girmez
                        fatWhere.push("FC.[BILGI] = 0 AND (CASE WHEN FAT.[FATURA_TIPI] = 1 THEN 0 ELSE 1 END) = @tip");
                    }
                    if (filters?.hareketTipi !== undefined && filters?.hareketTipi !== null && String(filters?.hareketTipi) !== "-1") {
                        if ([12, 13, 14].includes(Number(filters.hareketTipi)))
                            fatWhere.push(`(${fatHareketTipi}) = @hareketTipi`);
                        else
                            fatWhere.push("1=0");
                    }
                    if (filters?.search && filters.search.trim()) {
                        fatWhere.push("(C.[KOD] LIKE @search OR C.[AD] LIKE @search OR FAT.[ALICI_UNVAN] LIKE @search OR FAT.[FATURA_NO] LIKE @search)");
                    }
                    if (filters?.onlyOwnRecords && filters?.userId) {
                        fatWhere.push("(FAT.[EKLEYEN_ID] = @ownUserId OR (@ownVezneId > 0 AND FAT.[VEZNE_ID] = @ownVezneId))");
                    }
                    if (filters?.cariSinirlamaTipi && filters?.userId) {
                        if (filters.cariSinirlamaTipi === 1) {
                            fatWhere.push("FC.[CARI_KART_ID] IN (SELECT CARI_KART_ID FROM [dbo].[TODVZ_KULLANICI_CARI] WITH (NOLOCK) WHERE KULLANICI_ID = @cariLimitUserId)");
                        }
                        else if (filters.cariSinirlamaTipi === 2) {
                            fatWhere.push("FC.[CARI_KART_ID] NOT IN (SELECT CARI_KART_ID FROM [dbo].[TODVZ_KULLANICI_CARI] WITH (NOLOCK) WHERE KULLANICI_ID = @cariLimitUserId)");
                        }
                    }
                    queries.push(`
        SELECT
          FAT.[FATURA_ID] AS [ID],
          'FATURA' AS [KAYNAK],
          FC.[CARI_KART_ID],
          FAT.[TARIH],
          ${fatHareketTipi} AS [HAREKET_TIPI],
          ${fatAd} +
          CASE
            WHEN NULLIF(LTRIM(RTRIM(FAT.[BANKA_ACIKLAMA])), '') IS NOT NULL THEN N' - ' + LTRIM(RTRIM(FAT.[BANKA_ACIKLAMA]))
            ELSE N''
          END AS [ACIKLAMA],
          CASE WHEN FAT.[FATURA_TIPI] = 1 THEN 0 ELSE 1 END AS [TIP],
          1 AS [EKLEYEN_ID],
          FAT.[TARIH] AS [EKLEME_ZAMANI],
          1 AS [GUNCELLEYEN_ID],
          FAT.[TARIH] AS [GUNCELLEME_ZAMANI],
          FAT.[VEZNE_ID],
          NULL AS [POS_CIHAZI_ID],
          LTRIM(RTRIM(ISNULL(C.[KOD], ''))) AS [CARI_KOD],
          LTRIM(RTRIM(ISNULL(C.[AD], ISNULL(FAT.[ALICI_UNVAN], '')))) AS [CARI_AD],
          LTRIM(RTRIM(ISNULL(V.[KOD], ''))) AS [VEZNE_KOD],
          LTRIM(RTRIM(ISNULL(V.[AD], ''))) AS [VEZNE_AD],
          FC.[BILGI]
        FROM [dbo].[TODVZ_FATURA] FAT WITH (NOLOCK)
        INNER JOIN (
          SELECT O.[FATURA_ID], O.[CARI_KART_ID], 0 AS [BILGI]
          FROM [dbo].[TODVZ_FATURA_ODEME] O WITH (NOLOCK)
          WHERE O.[ODEME_ARACI_TURU] = 1 AND O.[CARI_KART_ID] IS NOT NULL
          GROUP BY O.[FATURA_ID], O.[CARI_KART_ID]
          UNION ALL
          SELECT F2.[FATURA_ID], F2.[CARI_KART_ID], 1 AS [BILGI]
          FROM [dbo].[TODVZ_FATURA] F2 WITH (NOLOCK)
          WHERE ISNULL(F2.[CARI_KART_ID], 0) > 0
            AND NOT EXISTS (SELECT 1 FROM [dbo].[TODVZ_FATURA_ODEME] O2 WITH (NOLOCK)
                            WHERE O2.[FATURA_ID] = F2.[FATURA_ID] AND O2.[ODEME_ARACI_TURU] = 1 AND O2.[CARI_KART_ID] = F2.[CARI_KART_ID])
        ) FC ON FC.[FATURA_ID] = FAT.[FATURA_ID]
        ${fatYapi.ADISYON ? `OUTER APPLY (
          SELECT TOP 1 AF.[ADISYON_ID], A.[TUR], M.[AD] AS [MASA_AD]
          FROM [dbo].[TODVZ_ADISYON_FIS] AF WITH (NOLOCK)
          INNER JOIN [dbo].[TODVZ_ADISYON] A WITH (NOLOCK) ON A.[ADISYON_ID] = AF.[ADISYON_ID]
          LEFT JOIN [dbo].[TODVZ_ADISYON_MASA] M WITH (NOLOCK) ON M.[MASA_ID] = A.[MASA_ID]
          WHERE AF.[FATURA_ID] = FAT.[FATURA_ID]${fatYapi.IADE ? `
            -- Satış İadesi: asıl fiş adisyonun fişiyse iade de Restoran fişidir (aynı masa adıyla)
            OR AF.[FATURA_ID] = (SELECT TOP 1 I.[ASIL_FATURA_ID] FROM [dbo].[TODVZ_TICARI_IADE] I WITH (NOLOCK) WHERE I.[IADE_FATURA_ID] = FAT.[FATURA_ID])` : ""}
          ORDER BY AF.[ADISYON_ID]
        ) ADF` : ""}
        LEFT JOIN [dbo].[TODVZ_CARI_KART] C WITH (NOLOCK) ON C.[CARI_KART_ID] = FC.[CARI_KART_ID]
        LEFT JOIN [dbo].[TODVZ_VEZNE] V WITH (NOLOCK) ON FAT.[VEZNE_ID] = V.[VEZNE_ID]
        WHERE ${fatWhere.join(" AND ")}
      `);
                }
                // 5. TODVZ_BANKA_HAREKET (Havale/EFT Alma = 0 -> Alacak (1), Havale/EFT Gönderme = 1 -> Borç (0))
                if (fatYapi.BANKA_HAREKET) {
                    let bhWhere = ["ISNULL(BH.[IPTAL], 0) = 0", "BH.[ISLEM_TIPI] IN (0, 1)", "ISNULL(BH.[CARI_KART_ID], 0) > 0"];
                    if (startParam)
                        bhWhere.push("BH.[TARIH] >= @startDate");
                    if (endParam)
                        bhWhere.push("BH.[TARIH] <= @endDate");
                    if (filters?.cariKartId)
                        bhWhere.push("BH.[CARI_KART_ID] = @cariKartId");
                    if (filters?.vezneId)
                        bhWhere.push("BH.[VEZNE_ID] = @vezneId");
                    if (filters?.tip !== undefined && filters?.tip !== null && String(filters?.tip) !== "-1") {
                        bhWhere.push("(CASE WHEN BH.[ISLEM_TIPI] = 0 THEN 1 ELSE 0 END) = @tip");
                    }
                    if (filters?.hareketTipi !== undefined && filters?.hareketTipi !== null && String(filters?.hareketTipi) !== "-1") {
                        const ht = Number(filters.hareketTipi);
                        if (ht !== 15 && ht !== 1)
                            bhWhere.push("1=0");
                    }
                    if (filters?.search && filters.search.trim()) {
                        bhWhere.push("(C.[KOD] LIKE @search OR C.[AD] LIKE @search OR BH.[ACIKLAMA] LIKE @search OR BH.[BELGE_NO] LIKE @search OR B.[HESAP_ADI] LIKE @search)");
                    }
                    if (filters?.onlyOwnRecords && filters?.userId) {
                        bhWhere.push("(BH.[EKLEYEN_ID] = @ownUserId OR BH.[GUNCELLEYEN_ID] = @ownUserId OR (@ownVezneId > 0 AND BH.[VEZNE_ID] = @ownVezneId))");
                    }
                    if (filters?.cariSinirlamaTipi && filters?.userId) {
                        if (filters.cariSinirlamaTipi === 1) {
                            bhWhere.push("BH.[CARI_KART_ID] IN (SELECT CARI_KART_ID FROM [dbo].[TODVZ_KULLANICI_CARI] WITH (NOLOCK) WHERE KULLANICI_ID = @cariLimitUserId)");
                        }
                        else if (filters.cariSinirlamaTipi === 2) {
                            bhWhere.push("BH.[CARI_KART_ID] NOT IN (SELECT CARI_KART_ID FROM [dbo].[TODVZ_KULLANICI_CARI] WITH (NOLOCK) WHERE KULLANICI_ID = @cariLimitUserId)");
                        }
                    }
                    queries.push(`
          SELECT
            BH.[BANKA_HAREKET_ID] AS [ID],
            'BANKA_HAREKET' AS [KAYNAK],
            BH.[CARI_KART_ID],
            BH.[TARIH],
            15 AS [HAREKET_TIPI],
            CASE
              WHEN NULLIF(RTRIM(ISNULL(BH.[ACIKLAMA], '')), '') IS NOT NULL THEN RTRIM(BH.[ACIKLAMA])
              ELSE (CASE WHEN BH.[ISLEM_TIPI] = 0 THEN 'Havale / EFT Alma' ELSE 'Havale / EFT Gönderme' END)
                + CASE WHEN NULLIF(RTRIM(ISNULL(B.[HESAP_ADI], '')), '') IS NOT NULL THEN ' - ' + RTRIM(B.[HESAP_ADI]) ELSE '' END
            END AS [ACIKLAMA],
            CASE WHEN BH.[ISLEM_TIPI] = 0 THEN 1 ELSE 0 END AS [TIP],
            ISNULL(BH.[EKLEYEN_ID], 1) AS [EKLEYEN_ID],
            ISNULL(BH.[EKLEME_ZAMANI], BH.[TARIH]) AS [EKLEME_ZAMANI],
            ISNULL(BH.[GUNCELLEYEN_ID], 1) AS [GUNCELLEYEN_ID],
            ISNULL(BH.[GUNCELLEME_ZAMANI], BH.[TARIH]) AS [GUNCELLEME_ZAMANI],
            ISNULL(BH.[VEZNE_ID], 1) AS [VEZNE_ID],
            NULL AS [POS_CIHAZI_ID],
            LTRIM(RTRIM(ISNULL(C.[KOD], ''))) AS [CARI_KOD],
            LTRIM(RTRIM(ISNULL(C.[AD], ''))) AS [CARI_AD],
            LTRIM(RTRIM(ISNULL(V.[KOD], ''))) AS [VEZNE_KOD],
            LTRIM(RTRIM(ISNULL(V.[AD], ''))) AS [VEZNE_AD],
            0 AS [BILGI]
          FROM [dbo].[TODVZ_BANKA_HAREKET] BH WITH (NOLOCK)
          LEFT JOIN [dbo].[TODVZ_BANKA] B WITH (NOLOCK) ON B.[BANKA_ID] = BH.[BANKA_ID]
          LEFT JOIN [dbo].[TODVZ_CARI_KART] C WITH (NOLOCK) ON C.[CARI_KART_ID] = BH.[CARI_KART_ID]
          LEFT JOIN [dbo].[TODVZ_VEZNE] V WITH (NOLOCK) ON V.[VEZNE_ID] = BH.[VEZNE_ID]
          WHERE ${bhWhere.join(" AND ")}
        `);
                }
            }
            const finalUnionQuery = `
        WITH CombinedMovements AS (
          ${queries.join("\nUNION ALL\n")}
        )
        SELECT DISTINCT
          [ID] AS [CARI_HAREKET_ID],
          [KAYNAK],
          [CARI_KART_ID],
          [TARIH],
          [HAREKET_TIPI],
          [ACIKLAMA],
          [TIP],
          [EKLEYEN_ID],
          [EKLEME_ZAMANI],
          [GUNCELLEYEN_ID],
          [GUNCELLEME_ZAMANI],
          [VEZNE_ID],
          [POS_CIHAZI_ID],
          [CARI_KOD],
          [CARI_AD],
          [VEZNE_KOD],
          [VEZNE_AD],
          [BILGI]
        FROM CombinedMovements
        WHERE [CARI_KART_ID] IS NOT NULL
        ORDER BY [TARIH] DESC, [ID] DESC;
      `;
            const result = await request.query(finalUnionQuery);
            const headers = result.recordset || [];
            if (headers.length === 0)
                return [];
            // Fetch lines for Cari Hareket
            const chIds = headers.filter((h) => h.KAYNAK === "CARI_HAREKET").map((h) => h.CARI_HAREKET_ID);
            const chLinesMap = new Map();
            if (chIds.length > 0) {
                const linesQuery = `
          SELECT 
            S.[CARI_HAREKET_ID],
            S.[SATIR_NO],
            S.[PARA_ID],
            S.[MEBLAG],
            LTRIM(RTRIM(ISNULL(P.[KOD], ''))) AS [PARA_KOD],
            LTRIM(RTRIM(ISNULL(P.[AD], ''))) AS [PARA_AD],
            P.[HAS_ORANI]
          FROM [dbo].[TODVZ_CARI_HAREKET_SATIRI] S WITH (NOLOCK)
          LEFT JOIN [dbo].[TODVZ_PARA] P WITH (NOLOCK) ON S.[PARA_ID] = P.[PARA_ID]
          WHERE S.[CARI_HAREKET_ID] IN (${chIds.join(",")})
          ORDER BY S.[CARI_HAREKET_ID] ASC, S.[SATIR_NO] ASC;
        `;
                const linesResult = await pool.request().query(linesQuery);
                for (const line of linesResult.recordset || []) {
                    if (!chLinesMap.has(line.CARI_HAREKET_ID)) {
                        chLinesMap.set(line.CARI_HAREKET_ID, []);
                    }
                    chLinesMap.get(line.CARI_HAREKET_ID).push({
                        satirNo: line.SATIR_NO,
                        paraId: line.PARA_ID,
                        paraKodu: line.PARA_KOD || "",
                        paraAdi: line.PARA_AD || "",
                        meblag: line.MEBLAG || 0,
                        hasOrani: line.HAS_ORANI ?? 1,
                    });
                }
            }
            // Fetch lines for Sarraf Fisi (Sadece Ödeme / Tahsilat Tablosundaki Satırlar)
            const sfIds = Array.from(new Set(headers.filter((h) => h.KAYNAK === "SARRAF_FISI").map((h) => h.CARI_HAREKET_ID)));
            const sfLinesMap = new Map();
            if (sfIds.length > 0) {
                const sfQuery = `
          SELECT 
            OS.[SARRAF_FISI_ID],
            OS.[SATIR_NO],
            ISNULL(OS.[PARA_ID], 1) AS [PARA_ID],
            CASE 
              WHEN UPPER(LTRIM(RTRIM(ISNULL(P.[KOD], OS.[PARA_KODU])))) IN ('HAS', 'ALTIN', 'HAS ALTIN', 'HASALTIN') THEN ISNULL(NULLIF(OS.[HAS_GRAM], 0), OS.[MIKTAR])
              WHEN COALESCE(OS.[PARA_ID], P.[PARA_ID], 1) = 1 THEN ISNULL(NULLIF(OS.[TUTAR], 0), OS.[MIKTAR])
              ELSE ISNULL(NULLIF(OS.[MIKTAR], 0), ISNULL(NULLIF(OS.[ADET], 0), OS.[TUTAR]))
            END AS [MEBLAG],
            ISNULL(NULLIF(RTRIM(OS.[PARA_KODU]), ''), RTRIM(P.[KOD])) AS [PARA_KOD],
            ISNULL(NULLIF(RTRIM(OS.[PARA_ADI]), ''), RTRIM(P.[AD])) AS [PARA_AD],
            ISNULL(P.[HAS_ORANI], 1) AS [HAS_ORANI]
          FROM [dbo].[TODVZ_ODEME_SATIRI] OS WITH (NOLOCK)
          LEFT JOIN [dbo].[TODVZ_PARA] P WITH (NOLOCK) ON OS.[PARA_ID] = P.[PARA_ID]
          WHERE OS.[SARRAF_FISI_ID] IN (${sfIds.join(",")})
          ORDER BY OS.[SARRAF_FISI_ID] ASC, OS.[SATIR_NO] ASC;
        `;
                const sfRes = await pool.request().query(sfQuery);
                for (const line of sfRes.recordset || []) {
                    if (!sfLinesMap.has(line.SARRAF_FISI_ID))
                        sfLinesMap.set(line.SARRAF_FISI_ID, []);
                    sfLinesMap.get(line.SARRAF_FISI_ID).push({
                        satirNo: line.SATIR_NO || 1,
                        paraId: line.PARA_ID || 1,
                        paraKodu: line.PARA_KOD || "TL",
                        paraAdi: line.PARA_AD || "",
                        meblag: line.MEBLAG || 0,
                        hasOrani: line.HAS_ORANI ?? 1,
                    });
                }
            }
            // Fetch lines for Doviz Fisi
            const dfIds = headers.filter((h) => h.KAYNAK === "DOVIZ_FISI").map((h) => h.CARI_HAREKET_ID);
            const dfLinesMap = new Map();
            if (dfIds.length > 0) {
                const dfQuery = `
          SELECT 
            FS.[FIS_ID],
            FS.[SATIR_NO],
            FS.[PARA_ID],
            FS.[TUTAR] AS [MEBLAG],
            LTRIM(RTRIM(ISNULL(P.[KOD], ''))) AS [PARA_KOD],
            LTRIM(RTRIM(ISNULL(P.[AD], ''))) AS [PARA_AD],
            ISNULL(P.[HAS_ORANI], 1) AS [HAS_ORANI]
          FROM [dbo].[TODVZ_FIS_SATIRI] FS WITH (NOLOCK)
          LEFT JOIN [dbo].[TODVZ_PARA] P WITH (NOLOCK) ON FS.[PARA_ID] = P.[PARA_ID]
          WHERE FS.[FIS_ID] IN (${dfIds.join(",")});
        `;
                const dfRes = await pool.request().query(dfQuery);
                for (const line of dfRes.recordset || []) {
                    if (!dfLinesMap.has(line.FIS_ID))
                        dfLinesMap.set(line.FIS_ID, []);
                    dfLinesMap.get(line.FIS_ID).push({
                        satirNo: line.SATIR_NO || 1,
                        paraId: line.PARA_ID || 1,
                        paraKodu: line.PARA_KOD || "TL",
                        paraAdi: line.PARA_AD || "",
                        meblag: line.MEBLAG || 0,
                        hasOrani: line.HAS_ORANI ?? 1,
                    });
                }
            }
            // Fetch lines for Fatura: fiş × cari başına cari ödeme satırları (para birimi başına toplam, miktar kaynak.ts FATURA_ODEME_MIKTARI ile
            // aynı); bilgi satırında fişin genel toplamı TL olarak yazılır, toplamlara girmez.
            const fatHeaders = headers.filter((h) => h.KAYNAK === "FATURA");
            const fatIds = Array.from(new Set(fatHeaders.map((h) => Number(h.CARI_HAREKET_ID))));
            const fatLinesMap = new Map();
            const fatKey = (faturaId, cariKartId) => `${faturaId}_${cariKartId}`;
            if (fatIds.length > 0) {
                const fatQuery = `
          SELECT
            O.[FATURA_ID],
            O.[CARI_KART_ID],
            O.[PARA_ID],
            SUM(ISNULL(NULLIF(O.[MIKTAR], 0), O.[TUTAR] / NULLIF(O.[KUR], 0))) AS [MEBLAG],
            LTRIM(RTRIM(ISNULL(P.[KOD], ''))) AS [PARA_KOD],
            LTRIM(RTRIM(ISNULL(P.[AD], ''))) AS [PARA_AD],
            ISNULL(P.[HAS_ORANI], 1) AS [HAS_ORANI],
            ISNULL(P.[SIRA_NO], 99) AS [SIRA_NO]
          FROM [dbo].[TODVZ_FATURA_ODEME] O WITH (NOLOCK)
          INNER JOIN [dbo].[TODVZ_PARA] P WITH (NOLOCK) ON P.[PARA_ID] = O.[PARA_ID]
          WHERE O.[ODEME_ARACI_TURU] = 1 AND O.[CARI_KART_ID] IS NOT NULL AND O.[FATURA_ID] IN (${fatIds.join(",")})
          GROUP BY O.[FATURA_ID], O.[CARI_KART_ID], O.[PARA_ID], P.[KOD], P.[AD], P.[HAS_ORANI], P.[SIRA_NO]
          ORDER BY O.[FATURA_ID] ASC, ISNULL(P.[SIRA_NO], 99) ASC, O.[PARA_ID] ASC;
        `;
                const fatRes = await pool.request().query(fatQuery);
                for (const line of fatRes.recordset || []) {
                    const k = fatKey(Number(line.FATURA_ID), Number(line.CARI_KART_ID));
                    if (!fatLinesMap.has(k))
                        fatLinesMap.set(k, []);
                    const liste = fatLinesMap.get(k);
                    liste.push({
                        satirNo: liste.length + 1,
                        paraId: line.PARA_ID,
                        paraKodu: line.PARA_KOD || "TL",
                        paraAdi: line.PARA_AD || "",
                        meblag: Number(line.MEBLAG) || 0,
                        hasOrani: line.HAS_ORANI ?? 1,
                    });
                }
                const bilgiIds = Array.from(new Set(fatHeaders.filter((h) => Number(h.BILGI) === 1).map((h) => Number(h.CARI_HAREKET_ID))));
                if (bilgiIds.length > 0) {
                    const bilgiRes = await pool.request().query(`
            SELECT FAT.[FATURA_ID], FAT.[CARI_KART_ID], FAT.[GENEL_TOPLAM], ${TL_PARA_SQL} AS [PARA_ID]
            FROM [dbo].[TODVZ_FATURA] FAT WITH (NOLOCK)
            WHERE FAT.[FATURA_ID] IN (${bilgiIds.join(",")});
          `);
                    for (const line of bilgiRes.recordset || []) {
                        fatLinesMap.set(`bilgi_${fatKey(Number(line.FATURA_ID), Number(line.CARI_KART_ID))}`, [
                            { satirNo: 1, paraId: Number(line.PARA_ID) || 1, paraKodu: "TL", paraAdi: "Türk Lirası", meblag: Number(line.GENEL_TOPLAM) || 0, hasOrani: 0 },
                        ]);
                    }
                }
            }
            // Fetch lines for Banka Hareketi
            const bhIds = Array.from(new Set(headers.filter((h) => h.KAYNAK === "BANKA_HAREKET").map((h) => Number(h.CARI_HAREKET_ID))));
            const bhLinesMap = new Map();
            if (bhIds.length > 0) {
                const bhQuery = `
          SELECT
            BS.[BANKA_HAREKET_ID],
            BS.[SATIR_NO],
            BS.[PARA_ID],
            BS.[MEBLAG],
            LTRIM(RTRIM(ISNULL(P.[KOD], ''))) AS [PARA_KOD],
            LTRIM(RTRIM(ISNULL(P.[AD], ''))) AS [PARA_AD],
            ISNULL(P.[HAS_ORANI], 0) AS [HAS_ORANI]
          FROM [dbo].[TODVZ_BANKA_HAREKET_SATIRI] BS WITH (NOLOCK)
          LEFT JOIN [dbo].[TODVZ_PARA] P WITH (NOLOCK) ON BS.[PARA_ID] = P.[PARA_ID]
          WHERE BS.[BANKA_HAREKET_ID] IN (${bhIds.join(",")})
          ORDER BY BS.[BANKA_HAREKET_ID] ASC, BS.[SATIR_NO] ASC;
        `;
                const bhRes = await pool.request().query(bhQuery);
                for (const line of bhRes.recordset || []) {
                    const hid = Number(line.BANKA_HAREKET_ID);
                    if (!bhLinesMap.has(hid))
                        bhLinesMap.set(hid, []);
                    bhLinesMap.get(hid).push({
                        satirNo: Number(line.SATIR_NO) || 1,
                        paraId: Number(line.PARA_ID) || 1,
                        paraKodu: line.PARA_KOD || "TL",
                        paraAdi: line.PARA_AD || "",
                        meblag: Number(line.MEBLAG) || 0,
                        hasOrani: Number(line.HAS_ORANI) || 0,
                    });
                }
            }
            const HAREKET_TIPI_ALL_LABELS = {
                0: "Nakit",
                1: "Banka / Havale",
                2: "POS / Kredi Kartı",
                3: "Dekont",
                4: "Virman",
                5: "Devir",
                6: "Stok Girişi",
                7: "Tedarikçiye İade",
                10: "Sarraf Fişi",
                11: "Döviz Fişi",
                12: "Perakende Faturası",
                13: "Ticari Satış Fişi",
                14: "Restoran Fişi",
                15: "Banka Hareketi",
            };
            const uniqueHeaders = [];
            const seenHeaders = new Set();
            for (const h of headers) {
                const key = `${h.KAYNAK}_${h.CARI_HAREKET_ID}_${h.CARI_KART_ID}`;
                if (!seenHeaders.has(key)) {
                    seenHeaders.add(key);
                    uniqueHeaders.push(h);
                }
            }
            return uniqueHeaders.map((h) => {
                let lines = [];
                if (h.KAYNAK === "CARI_HAREKET")
                    lines = chLinesMap.get(h.CARI_HAREKET_ID) || [];
                else if (h.KAYNAK === "SARRAF_FISI")
                    lines = sfLinesMap.get(h.CARI_HAREKET_ID) || [];
                else if (h.KAYNAK === "DOVIZ_FISI")
                    lines = dfLinesMap.get(h.CARI_HAREKET_ID) || [];
                else if (h.KAYNAK === "FATURA") {
                    const k = `${h.CARI_HAREKET_ID}_${h.CARI_KART_ID}`;
                    lines = (Number(h.BILGI) === 1 ? fatLinesMap.get(`bilgi_${k}`) : fatLinesMap.get(k)) || [];
                }
                else if (h.KAYNAK === "BANKA_HAREKET") {
                    lines = bhLinesMap.get(Number(h.CARI_HAREKET_ID)) || [];
                }
                const bilgi = Number(h.BILGI) === 1;
                const ozet = lines
                    .map((l) => `${new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(l.meblag)} ${l.paraKodu}`)
                    .join(", ");
                return {
                    id: h.CARI_HAREKET_ID,
                    cariKartId: h.CARI_KART_ID,
                    cariKod: h.CARI_KOD || "",
                    cariAd: h.CARI_AD || "",
                    tarih: CariHareketSqlRepository.formatIsoDate(h.TARIH),
                    hareketTipi: h.HAREKET_TIPI,
                    hareketTipiLabel: HAREKET_TIPI_ALL_LABELS[h.HAREKET_TIPI] || "Diğer",
                    aciklama: (h.ACIKLAMA || "").trim(),
                    tip: h.TIP,
                    tipLabel: bilgi ? "Bilgi" : h.TIP === 0 ? "Borç" : "Alacak",
                    ...(bilgi ? { bilgi: true } : {}),
                    ekleyenId: h.EKLEYEN_ID || 1,
                    eklemeZamani: CariHareketSqlRepository.formatIsoDate(h.EKLEME_ZAMANI),
                    guncelleyenId: h.GUNCELLEYEN_ID || 1,
                    guncellemeZamani: CariHareketSqlRepository.formatIsoDate(h.GUNCELLEME_ZAMANI),
                    vezneId: h.VEZNE_ID || 1,
                    vezneKod: h.VEZNE_KOD || "",
                    vezneAd: h.VEZNE_AD || "",
                    posCihaziId: h.POS_CIHAZI_ID ?? null,
                    satirlar: lines,
                    toplamSatirSayisi: lines.length,
                    satirlarOzet: ozet,
                };
            });
        }
        catch (error) {
            logger.error("CariHareketSqlRepository.findAll error:", error);
            throw error;
        }
    }
    static async findById(id, dbContext) {
        try {
            const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
            await CariHareketSqlRepository.ensureTablesExist(pool);
            const request = pool.request();
            request.input("id", sql.Int, parseInt(String(id), 10));
            const query = `
        SELECT TOP 1
          H.[CARI_HAREKET_ID],
          H.[CARI_KART_ID],
          H.[TARIH],
          H.[HAREKET_TIPI],
          H.[ACIKLAMA],
          H.[TIP],
          H.[EKLEYEN_ID],
          H.[EKLEME_ZAMANI],
          H.[GUNCELLEYEN_ID],
          H.[GUNCELLEME_ZAMANI],
          H.[VEZNE_ID],
          H.[POS_CIHAZI_ID],
          LTRIM(RTRIM(ISNULL(C.[KOD], ''))) AS [CARI_KOD],
          LTRIM(RTRIM(ISNULL(C.[AD], ''))) AS [CARI_AD],
          LTRIM(RTRIM(ISNULL(V.[KOD], ''))) AS [VEZNE_KOD],
          LTRIM(RTRIM(ISNULL(V.[AD], ''))) AS [VEZNE_AD]
        FROM [dbo].[TODVZ_CARI_HAREKET] H
        LEFT JOIN [dbo].[TODVZ_CARI_KART] C ON H.[CARI_KART_ID] = C.[CARI_KART_ID]
        LEFT JOIN [dbo].[TODVZ_VEZNE] V ON H.[VEZNE_ID] = V.[VEZNE_ID]
        WHERE H.[CARI_HAREKET_ID] = @id;
      `;
            const result = await request.query(query);
            if (!result.recordset || result.recordset.length === 0) {
                // Fallback 1: check if id exists in TODVZ_SARRAF_FISI
                const sfRes = await pool.request().input("id", sql.Int, parseInt(String(id), 10)).query(`
          SELECT TOP 1
            SF.[SARRAF_FISI_ID] AS [ID],
            COALESCE(NULLIF(OS.[CARI_KART_ID], 0), NULLIF(SF.[CARI_KART_ID], 0)) AS [CARI_KART_ID],
            SF.[TARIH],
            10 AS [HAREKET_TIPI],
            CASE WHEN SF.[TIP] = 0 THEN 'Sarraf Alış Fişi #' + ISNULL(SF.[FIS_NO], CAST(SF.[SARRAF_FISI_ID] AS VARCHAR)) ELSE 'Sarraf Satış Fişi #' + ISNULL(SF.[FIS_NO], CAST(SF.[SARRAF_FISI_ID] AS VARCHAR)) END +
            CASE 
              WHEN NULLIF(LTRIM(RTRIM(SF.[BANKA_ACIKLAMA])), '') IS NOT NULL THEN ' - ' + LTRIM(RTRIM(SF.[BANKA_ACIKLAMA]))
              WHEN NULLIF(LTRIM(RTRIM(OS.[ACIKLAMA])), '') IS NOT NULL THEN ' - ' + LTRIM(RTRIM(OS.[ACIKLAMA]))
              ELSE ''
            END AS [ACIKLAMA],
            CASE WHEN SF.[TIP] = 1 THEN 0 ELSE 1 END AS [TIP],
            1 AS [EKLEYEN_ID],
            ISNULL(SF.[EKLEME_ZAMANI], SF.[TARIH]) AS [EKLEME_ZAMANI],
            1 AS [GUNCELLEYEN_ID],
            ISNULL(SF.[EKLEME_ZAMANI], SF.[TARIH]) AS [GUNCELLEME_ZAMANI],
            SF.[VEZNE_ID],
            NULL AS [POS_CIHAZI_ID],
            LTRIM(RTRIM(ISNULL(C.[KOD], ''))) AS [CARI_KOD],
            LTRIM(RTRIM(ISNULL(C.[AD], ISNULL(SF.[UNVAN], '')))) AS [CARI_AD],
            LTRIM(RTRIM(ISNULL(V.[KOD], ''))) AS [VEZNE_KOD],
            LTRIM(RTRIM(ISNULL(V.[AD], ''))) AS [VEZNE_AD]
          FROM [dbo].[TODVZ_SARRAF_FISI] SF WITH (NOLOCK)
          INNER JOIN [dbo].[TODVZ_ODEME_SATIRI] OS WITH (NOLOCK) ON OS.[SARRAF_FISI_ID] = SF.[SARRAF_FISI_ID] AND OS.[ODEME_ARACI_TURU] = 1
          LEFT JOIN [dbo].[TODVZ_CARI_KART] C WITH (NOLOCK) ON C.[CARI_KART_ID] = COALESCE(NULLIF(OS.[CARI_KART_ID], 0), NULLIF(SF.[CARI_KART_ID], 0))
          LEFT JOIN [dbo].[TODVZ_VEZNE] V WITH (NOLOCK) ON SF.[VEZNE_ID] = V.[VEZNE_ID]
          WHERE SF.[SARRAF_FISI_ID] = @id;
        `);
                if (sfRes.recordset && sfRes.recordset.length > 0) {
                    const sf = sfRes.recordset[0];
                    const sfLinesRes = await pool.request().input("id", sql.Int, parseInt(String(id), 10)).query(`
            SELECT 
              OS.[SATIR_NO],
              ISNULL(OS.[PARA_ID], 1) AS [PARA_ID],
              ISNULL(NULLIF(OS.[ADET], 0), ISNULL(NULLIF(OS.[MIKTAR], 0), OS.[TUTAR])) AS [MEBLAG],
              LTRIM(RTRIM(ISNULL(P.[KOD], ''))) AS [PARA_KOD],
              LTRIM(RTRIM(ISNULL(P.[AD], ''))) AS [PARA_AD],
              ISNULL(P.[HAS_ORANI], 1) AS [HAS_ORANI]
            FROM [dbo].[TODVZ_ODEME_SATIRI] OS WITH (NOLOCK)
            LEFT JOIN [dbo].[TODVZ_PARA] P WITH (NOLOCK) ON OS.[PARA_ID] = P.[PARA_ID]
            WHERE OS.[SARRAF_FISI_ID] = @id AND OS.[ODEME_ARACI_TURU] = 1
            ORDER BY OS.[SATIR_NO] ASC;
          `);
                    let lines = (sfLinesRes.recordset || []).map((l) => ({
                        satirNo: l.SATIR_NO || 1,
                        paraId: l.PARA_ID || 1,
                        paraKodu: l.PARA_KOD || "TL",
                        paraAdi: l.PARA_AD || "",
                        meblag: l.MEBLAG || 0,
                        hasOrani: l.HAS_ORANI ?? 1,
                    }));
                    const ozet = lines
                        .map((l) => `${new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(l.meblag)} ${l.paraKodu}`)
                        .join(", ");
                    return {
                        id: sf.ID,
                        cariKartId: sf.CARI_KART_ID || 0,
                        cariKod: sf.CARI_KOD || "",
                        cariAd: sf.CARI_AD || "",
                        tarih: CariHareketSqlRepository.formatIsoDate(sf.TARIH),
                        hareketTipi: 10,
                        hareketTipiLabel: "Sarraf Fişi",
                        aciklama: (sf.ACIKLAMA || "").trim(),
                        tip: sf.TIP,
                        tipLabel: sf.TIP === 0 ? "Borç" : "Alacak",
                        ekleyenId: sf.EKLEYEN_ID || 1,
                        eklemeZamani: CariHareketSqlRepository.formatIsoDate(sf.EKLEME_ZAMANI),
                        guncelleyenId: sf.GUNCELLEYEN_ID || 1,
                        guncellemeZamani: CariHareketSqlRepository.formatIsoDate(sf.GUNCELLEME_ZAMANI),
                        vezneId: sf.VEZNE_ID || 1,
                        vezneKod: sf.VEZNE_KOD || "",
                        vezneAd: sf.VEZNE_AD || "",
                        posCihaziId: null,
                        satirlar: lines,
                        toplamSatirSayisi: lines.length,
                        satirlarOzet: ozet,
                    };
                }
                // Fallback 2: check Döviz Fişi
                const dfRes = await pool.request().input("id", sql.Int, parseInt(String(id), 10)).query(`
          SELECT TOP 1
            F.[FIS_ID] AS [ID],
            F.[CARI_KART_ID],
            F.[TARIH],
            11 AS [HAREKET_TIPI],
            CASE 
              WHEN F.[TIP] = 0 THEN 'Döviz Alış Fişi #' + ISNULL(F.[BELGE_NO], CAST(F.[FIS_ID] AS VARCHAR))
              WHEN F.[TIP] = 1 THEN 'Döviz Satış Fişi #' + ISNULL(F.[BELGE_NO], CAST(F.[FIS_ID] AS VARCHAR))
              ELSE 'Döviz Arbitraj Fişi #' + ISNULL(F.[BELGE_NO], CAST(F.[FIS_ID] AS VARCHAR))
            END AS [ACIKLAMA],
            CASE WHEN F.[TIP] = 0 THEN 1 ELSE 0 END AS [TIP],
            ISNULL(F.[EKLEYEN_ID], 1) AS [EKLEYEN_ID],
            ISNULL(F.[EKLEME_ZAMANI], F.[TARIH]) AS [EKLEME_ZAMANI],
            ISNULL(F.[GUNCELLEYEN_ID], 1) AS [GUNCELLEYEN_ID],
            ISNULL(F.[GUNCELLEME_ZAMANI], F.[TARIH]) AS [GUNCELLEME_ZAMANI],
            F.[VEZNE_ID],
            NULL AS [POS_CIHAZI_ID],
            LTRIM(RTRIM(ISNULL(C.[KOD], ''))) AS [CARI_KOD],
            LTRIM(RTRIM(ISNULL(C.[AD], ISNULL(F.[UNVAN], '')))) AS [CARI_AD],
            LTRIM(RTRIM(ISNULL(V.[KOD], ''))) AS [VEZNE_KOD],
            LTRIM(RTRIM(ISNULL(V.[AD], ''))) AS [VEZNE_AD]
          FROM [dbo].[TODVZ_FIS] F WITH (NOLOCK)
          LEFT JOIN [dbo].[TODVZ_CARI_KART] C WITH (NOLOCK) ON C.[CARI_KART_ID] = F.[CARI_KART_ID]
          LEFT JOIN [dbo].[TODVZ_VEZNE] V WITH (NOLOCK) ON F.[VEZNE_ID] = V.[VEZNE_ID]
          WHERE F.[FIS_ID] = @id;
        `);
                if (dfRes.recordset && dfRes.recordset.length > 0) {
                    const df = dfRes.recordset[0];
                    const dfLinesRes = await pool.request().input("id", sql.Int, parseInt(String(id), 10)).query(`
            SELECT 
              FS.[SATIR_NO],
              FS.[PARA_ID],
              FS.[TUTAR] AS [MEBLAG],
              LTRIM(RTRIM(ISNULL(P.[KOD], ''))) AS [PARA_KOD],
              LTRIM(RTRIM(ISNULL(P.[AD], ''))) AS [PARA_AD],
              ISNULL(P.[HAS_ORANI], 1) AS [HAS_ORANI]
            FROM [dbo].[TODVZ_FIS_SATIRI] FS WITH (NOLOCK)
            LEFT JOIN [dbo].[TODVZ_PARA] P WITH (NOLOCK) ON FS.[PARA_ID] = P.[PARA_ID]
            WHERE FS.[FIS_ID] = @id
            ORDER BY FS.[SATIR_NO] ASC;
          `);
                    const lines = (dfLinesRes.recordset || []).map((l) => ({
                        satirNo: l.SATIR_NO || 1,
                        paraId: l.PARA_ID || 1,
                        paraKodu: l.PARA_KOD || "TL",
                        paraAdi: l.PARA_AD || "",
                        meblag: l.MEBLAG || 0,
                        hasOrani: l.HAS_ORANI ?? 1,
                    }));
                    const ozet = lines
                        .map((l) => `${new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(l.meblag)} ${l.paraKodu}`)
                        .join(", ");
                    return {
                        id: df.ID,
                        cariKartId: df.CARI_KART_ID || 0,
                        cariKod: df.CARI_KOD || "",
                        cariAd: df.CARI_AD || "",
                        tarih: CariHareketSqlRepository.formatIsoDate(df.TARIH),
                        hareketTipi: 11,
                        hareketTipiLabel: "Döviz Fişi",
                        aciklama: (df.ACIKLAMA || "").trim(),
                        tip: df.TIP,
                        tipLabel: df.TIP === 1 ? "Alacak" : "Borç",
                        ekleyenId: df.EKLEYEN_ID || 1,
                        eklemeZamani: CariHareketSqlRepository.formatIsoDate(df.EKLEME_ZAMANI),
                        guncelleyenId: df.GUNCELLEYEN_ID || 1,
                        guncellemeZamani: CariHareketSqlRepository.formatIsoDate(df.GUNCELLEME_ZAMANI),
                        vezneId: df.VEZNE_ID || 1,
                        vezneKod: df.VEZNE_KOD || "",
                        vezneAd: df.VEZNE_AD || "",
                        posCihaziId: null,
                        satirlar: lines,
                        toplamSatirSayisi: lines.length,
                        satirlarOzet: ozet,
                    };
                }
                // Fallback 3: check Perakende Fatura
                const fatRes = await pool.request().input("id", sql.Int, parseInt(String(id), 10)).query(`
          SELECT TOP 1
            FAT.[FATURA_ID] AS [ID],
            COALESCE(NULLIF(FO.[CARI_KART_ID], 0), NULLIF(FAT.[CARI_KART_ID], 0)) AS [CARI_KART_ID],
            FAT.[TARIH],
            12 AS [HAREKET_TIPI],
            CASE WHEN FAT.[FATURA_TIPI] = 2 THEN 'Perakende İade Faturası #' + ISNULL(FAT.[FATURA_NO], CAST(FAT.[FATURA_ID] AS VARCHAR)) ELSE 'Perakende Satış Faturası #' + ISNULL(FAT.[FATURA_NO], CAST(FAT.[FATURA_ID] AS VARCHAR)) END AS [ACIKLAMA],
            CASE WHEN FAT.[FATURA_TIPI] = 2 THEN 1 ELSE 0 END AS [TIP],
            1 AS [EKLEYEN_ID],
            FAT.[TARIH] AS [EKLEME_ZAMANI],
            1 AS [GUNCELLEYEN_ID],
            FAT.[TARIH] AS [GUNCELLEME_ZAMANI],
            FAT.[VEZNE_ID],
            NULL AS [POS_CIHAZI_ID],
            LTRIM(RTRIM(ISNULL(C.[KOD], ''))) AS [CARI_KOD],
            LTRIM(RTRIM(ISNULL(C.[AD], ISNULL(FAT.[ALICI_UNVAN], '')))) AS [CARI_AD],
            LTRIM(RTRIM(ISNULL(V.[KOD], ''))) AS [VEZNE_KOD],
            LTRIM(RTRIM(ISNULL(V.[AD], ''))) AS [VEZNE_AD],
            FAT.[GENEL_TOPLAM] AS [MEBLAG]
          FROM [dbo].[TODVZ_FATURA] FAT WITH (NOLOCK)
          LEFT JOIN [dbo].[TODVZ_FATURA_ODEME] FO WITH (NOLOCK) ON FO.[FATURA_ID] = FAT.[FATURA_ID] AND (FO.[ODEME_ARACI_TURU] = 1 OR FO.[CARI_KART_ID] IS NOT NULL)
          LEFT JOIN [dbo].[TODVZ_CARI_KART] C WITH (NOLOCK) ON C.[CARI_KART_ID] = COALESCE(NULLIF(FO.[CARI_KART_ID], 0), NULLIF(FAT.[CARI_KART_ID], 0))
          LEFT JOIN [dbo].[TODVZ_VEZNE] V WITH (NOLOCK) ON FAT.[VEZNE_ID] = V.[VEZNE_ID]
          WHERE FAT.[FATURA_ID] = @id;
        `);
                if (fatRes.recordset && fatRes.recordset.length > 0) {
                    const fat = fatRes.recordset[0];
                    const lines = [
                        {
                            satirNo: 1,
                            paraId: 1,
                            paraKodu: "TL",
                            paraAdi: "Türk Lirası",
                            meblag: fat.MEBLAG || 0,
                            hasOrani: 0,
                        },
                    ];
                    const ozet = `${new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(fat.MEBLAG || 0)} TL`;
                    return {
                        id: fat.ID,
                        cariKartId: fat.CARI_KART_ID || 0,
                        cariKod: fat.CARI_KOD || "",
                        cariAd: fat.CARI_AD || "",
                        tarih: CariHareketSqlRepository.formatIsoDate(fat.TARIH),
                        hareketTipi: 12,
                        hareketTipiLabel: "Perakende Faturası",
                        aciklama: (fat.ACIKLAMA || "").trim(),
                        tip: fat.TIP,
                        tipLabel: fat.TIP === 1 ? "Alacak" : "Borç",
                        ekleyenId: fat.EKLEYEN_ID || 1,
                        eklemeZamani: CariHareketSqlRepository.formatIsoDate(fat.EKLEME_ZAMANI),
                        guncelleyenId: fat.GUNCELLEYEN_ID || 1,
                        guncellemeZamani: CariHareketSqlRepository.formatIsoDate(fat.GUNCELLEME_ZAMANI),
                        vezneId: fat.VEZNE_ID || 1,
                        vezneKod: fat.VEZNE_KOD || "",
                        vezneAd: fat.VEZNE_AD || "",
                        posCihaziId: null,
                        satirlar: lines,
                        toplamSatirSayisi: lines.length,
                        satirlarOzet: ozet,
                    };
                }
                return null;
            }
            const h = result.recordset[0];
            // Fetch lines
            const lineRequest = pool.request();
            lineRequest.input("id", sql.Int, h.CARI_HAREKET_ID);
            const linesResult = await lineRequest.query(`
        SELECT 
          S.[CARI_HAREKET_ID],
          S.[SATIR_NO],
          S.[PARA_ID],
          S.[MEBLAG],
          LTRIM(RTRIM(ISNULL(P.[KOD], ''))) AS [PARA_KOD],
          LTRIM(RTRIM(ISNULL(P.[AD], ''))) AS [PARA_AD],
          P.[HAS_ORANI]
        FROM [dbo].[TODVZ_CARI_HAREKET_SATIRI] S
        LEFT JOIN [dbo].[TODVZ_PARA] P ON S.[PARA_ID] = P.[PARA_ID]
        WHERE S.[CARI_HAREKET_ID] = @id
        ORDER BY S.[SATIR_NO] ASC;
      `);
            const lines = (linesResult.recordset || []).map((l) => ({
                satirNo: l.SATIR_NO,
                paraId: l.PARA_ID,
                paraKodu: l.PARA_KOD || "",
                paraAdi: l.PARA_AD || "",
                meblag: l.MEBLAG || 0,
                hasOrani: l.HAS_ORANI ?? 1,
            }));
            const ozet = lines
                .map((l) => `${new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(l.meblag)} ${l.paraKodu}`)
                .join(", ");
            return {
                id: h.CARI_HAREKET_ID,
                cariKartId: h.CARI_KART_ID,
                cariKod: h.CARI_KOD || "",
                cariAd: h.CARI_AD || "",
                tarih: CariHareketSqlRepository.formatIsoDate(h.TARIH),
                hareketTipi: h.HAREKET_TIPI,
                hareketTipiLabel: HAREKET_TIPI_LABELS[h.HAREKET_TIPI] || "Diğer",
                aciklama: (h.ACIKLAMA || "").trim(),
                tip: h.TIP,
                tipLabel: h.TIP === 0 ? "Borç" : "Alacak",
                ekleyenId: h.EKLEYEN_ID,
                eklemeZamani: CariHareketSqlRepository.formatIsoDate(h.EKLEME_ZAMANI),
                guncelleyenId: h.GUNCELLEYEN_ID,
                guncellemeZamani: CariHareketSqlRepository.formatIsoDate(h.GUNCELLEME_ZAMANI),
                vezneId: h.VEZNE_ID,
                vezneKod: h.VEZNE_KOD || "",
                vezneAd: h.VEZNE_AD || "",
                posCihaziId: h.POS_CIHAZI_ID ?? null,
                satirlar: lines,
                toplamSatirSayisi: lines.length,
                satirlarOzet: ozet,
            };
        }
        catch (error) {
            logger.error(`CariHareketSqlRepository.findById(${id}) error:`, error);
            throw error;
        }
    }
    /**
     * Nakit (HAREKET_TIPI 0) cari hareketin vezne etkisi: alacak (TIP 1) veznede giriş, borç (TIP 0) çıkış. `isaret` 1 = uygula, -1 = geri al.
     * Eski programdaki gibi nakit tahsilat / ödeme vezne bakiyesini değiştirir; raporlar (Vezne Hareket Listesi, Vezne Bakiye) da böyle sayar.
     * Önceden yazılmadığından anlık vezne bakiyesi rapordan sapıyordu (rapor denetimi 01.10.2026). Hareketin veritabanındaki hâli kullanılır.
     */
    static async nakitVezneEtkisi(transaction, hareketId, isaret) {
        const req = new sql.Request(transaction);
        req.input("ID", sql.Int, hareketId).input("ISARET", sql.Int, isaret);
        await req.query(`
      DECLARE @ETKI TABLE (VEZNE_ID INT, PARA_ID INT, M FLOAT);
      INSERT INTO @ETKI (VEZNE_ID, PARA_ID, M)
        SELECT H.VEZNE_ID, S.PARA_ID, SUM(CASE WHEN H.TIP = 1 THEN S.MEBLAG ELSE -S.MEBLAG END) * @ISARET
        FROM [dbo].[TODVZ_CARI_HAREKET] H JOIN [dbo].[TODVZ_CARI_HAREKET_SATIRI] S ON S.CARI_HAREKET_ID = H.CARI_HAREKET_ID
        WHERE H.CARI_HAREKET_ID = @ID AND H.HAREKET_TIPI = 0 AND H.VEZNE_ID IS NOT NULL
        GROUP BY H.VEZNE_ID, S.PARA_ID;
      UPDATE B SET MIKTAR = B.MIKTAR + E.M FROM [dbo].[TODVZ_VEZNE_BAKIYE] B JOIN @ETKI E ON E.VEZNE_ID = B.VEZNE_ID AND E.PARA_ID = B.PARA_ID;
      INSERT INTO [dbo].[TODVZ_VEZNE_BAKIYE] (VEZNE_ID, PARA_ID, MIKTAR)
        SELECT E.VEZNE_ID, E.PARA_ID, E.M FROM @ETKI E
        WHERE NOT EXISTS (SELECT 1 FROM [dbo].[TODVZ_VEZNE_BAKIYE] B WHERE B.VEZNE_ID = E.VEZNE_ID AND B.PARA_ID = E.PARA_ID);
    `);
    }
    static async create(data, userId = 1, dbContext) {
        const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
        await CariHareketSqlRepository.ensureTablesExist(pool);
        const transaction = new sql.Transaction(pool);
        try {
            await transaction.begin();
            let effectiveCariKartId = data.cariKartId;
            const chkReq = new sql.Request(transaction);
            chkReq.input("chkId", sql.Int, Number(data.cariKartId));
            chkReq.input("chkKod", sql.VarChar(50), (data.cariKod || "").trim());
            const chkRes = await chkReq.query(`
        SELECT TOP 1 [CARI_KART_ID] FROM [dbo].[TODVZ_CARI_KART] WITH (NOLOCK)
        WHERE [CARI_KART_ID] = @chkId
           OR (@chkKod <> '' AND [KOD] = @chkKod)
      `);
            if (chkRes.recordset.length > 0) {
                effectiveCariKartId = chkRes.recordset[0].CARI_KART_ID;
            }
            else {
                throw ApiError.badRequest(`Seçilen Cari Kart (#${data.cariKartId}${data.cariKod ? ` - ${data.cariKod}` : ""}) veritabanında bulunamadı. Lütfen sayfayı yenileyip güncel cari listesinden seçim yapınız.`);
            }
            const headerRequest = new sql.Request(transaction);
            headerRequest.input("CARI_KART_ID", sql.Int, effectiveCariKartId);
            headerRequest.input("TARIH", sql.DateTime, data.tarih ? new Date(data.tarih) : new Date());
            headerRequest.input("HAREKET_TIPI", sql.TinyInt, data.hareketTipi ?? 0);
            headerRequest.input("ACIKLAMA", sql.VarChar(100), (data.aciklama || "").trim().slice(0, 100));
            headerRequest.input("TIP", sql.TinyInt, data.tip ?? 0);
            headerRequest.input("EKLEYEN_ID", sql.Int, userId);
            headerRequest.input("GUNCELLEYEN_ID", sql.Int, userId);
            headerRequest.input("VEZNE_ID", sql.Int, data.vezneId);
            headerRequest.input("POS_CIHAZI_ID", sql.Int, data.posCihaziId || null);
            const insertHeaderQuery = `
        INSERT INTO [dbo].[TODVZ_CARI_HAREKET] (
          [CARI_KART_ID], [TARIH], [HAREKET_TIPI], [ACIKLAMA], [TIP],
          [EKLEYEN_ID], [EKLEME_ZAMANI], [GUNCELLEYEN_ID], [GUNCELLEME_ZAMANI],
          [VEZNE_ID], [POS_CIHAZI_ID]
        )
        VALUES (
          @CARI_KART_ID, @TARIH, @HAREKET_TIPI, @ACIKLAMA, @TIP,
          @EKLEYEN_ID, GETDATE(), @GUNCELLEYEN_ID, GETDATE(),
          @VEZNE_ID, @POS_CIHAZI_ID
        );
        SELECT CAST(SCOPE_IDENTITY() AS INT) AS [CARI_HAREKET_ID];
      `;
            const headerRes = await headerRequest.query(insertHeaderQuery);
            const newId = headerRes.recordset[0]?.CARI_HAREKET_ID;
            if (!newId) {
                throw new Error("Cari hareket başlığı oluşturulamadı.");
            }
            // Insert lines
            const validLines = (data.satirlar || []).filter((s) => s.paraId && s.meblag > 0);
            for (let i = 0; i < validLines.length; i++) {
                const line = validLines[i];
                const lineReq = new sql.Request(transaction);
                lineReq.input("CARI_HAREKET_ID", sql.Int, newId);
                lineReq.input("SATIR_NO", sql.Int, i + 1);
                lineReq.input("PARA_ID", sql.Int, line.paraId);
                lineReq.input("MEBLAG", sql.Float, Number(line.meblag));
                await lineReq.query(`
          INSERT INTO [dbo].[TODVZ_CARI_HAREKET_SATIRI] ([CARI_HAREKET_ID], [SATIR_NO], [PARA_ID], [MEBLAG])
          VALUES (@CARI_HAREKET_ID, @SATIR_NO, @PARA_ID, @MEBLAG);
        `);
            }
            await CariHareketSqlRepository.nakitVezneEtkisi(transaction, newId, 1);
            await transaction.commit();
            const created = await CariHareketSqlRepository.findById(newId, dbContext);
            if (!created) {
                throw ApiError.internal("Cari hareket eklendi ancak veri okunamadı.");
            }
            return created;
        }
        catch (error) {
            await transaction.rollback();
            logger.error("CariHareketSqlRepository.create error:", error);
            throw error;
        }
    }
    static async update(id, data, userId = 1, dbContext) {
        const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
        await CariHareketSqlRepository.ensureTablesExist(pool);
        const transaction = new sql.Transaction(pool);
        try {
            await transaction.begin();
            const numId = parseInt(String(id), 10);
            // Tek geri alma noktası: kayıt TODVZ_CARI_HAREKET'te ise eski nakit vezne etkisi burada BİR KEZ geri alınır, dalın sonunda
            // yeni hâli BİR KEZ uygulanır; sarraf fişi dalında (kayıt cari harekette yok) bu çağrılar etkisizdir (ortak alan denetimi 19.11.2026, #2)
            await CariHareketSqlRepository.stokGirisiDegil(transaction, numId);
            await CariHareketSqlRepository.nakitVezneEtkisi(transaction, numId, -1);
            let effectiveCariKartId = data.cariKartId;
            const chkReq = new sql.Request(transaction);
            chkReq.input("chkId", sql.Int, Number(data.cariKartId));
            chkReq.input("chkKod", sql.VarChar(50), (data.cariKod || "").trim());
            const chkRes = await chkReq.query(`
        SELECT TOP 1 [CARI_KART_ID] FROM [dbo].[TODVZ_CARI_KART] WITH (NOLOCK)
        WHERE [CARI_KART_ID] = @chkId
           OR (@chkKod <> '' AND [KOD] = @chkKod)
      `);
            if (chkRes.recordset.length > 0) {
                effectiveCariKartId = chkRes.recordset[0].CARI_KART_ID;
            }
            else {
                throw ApiError.badRequest(`Seçilen Cari Kart (#${data.cariKartId}${data.cariKod ? ` - ${data.cariKod}` : ""}) veritabanında bulunamadı. Lütfen sayfayı yenileyip güncel cari listesinden seçim yapınız.`);
            }
            // 1. Önce bu ID'nin TODVZ_CARI_HAREKET tablosunda olup olmadığını kontrol et
            const chCheck = await new sql.Request(transaction).input("CH_ID", sql.Int, numId).query(`
        SELECT [CARI_HAREKET_ID] FROM [dbo].[TODVZ_CARI_HAREKET] WITH (NOLOCK) WHERE [CARI_HAREKET_ID] = @CH_ID;
      `);
            if (chCheck.recordset.length > 0) {
                // Stok girişi denetimi ve eski nakit vezne etkisinin geri alınması yukarıda (fonksiyon başında) bir kez yapıldı;
                // burada tekrar geri almak vezneyi iki kez düşürüyordu (2.000→2.500 düzeltmede +500 yerine −1.500) (ortak alan denetimi 19.11.2026, #2)
                const headerRequest = new sql.Request(transaction);
                headerRequest.input("CARI_HAREKET_ID", sql.Int, numId);
                headerRequest.input("CARI_KART_ID", sql.Int, effectiveCariKartId);
                headerRequest.input("TARIH", sql.DateTime, data.tarih ? new Date(data.tarih) : new Date());
                headerRequest.input("HAREKET_TIPI", sql.TinyInt, data.hareketTipi ?? 0);
                headerRequest.input("ACIKLAMA", sql.VarChar(100), (data.aciklama || "").trim().slice(0, 100));
                headerRequest.input("TIP", sql.TinyInt, data.tip ?? 0);
                headerRequest.input("GUNCELLEYEN_ID", sql.Int, userId);
                headerRequest.input("VEZNE_ID", sql.Int, data.vezneId);
                headerRequest.input("POS_CIHAZI_ID", sql.Int, data.posCihaziId || null);
                await headerRequest.query(`
          UPDATE [dbo].[TODVZ_CARI_HAREKET]
          SET
            [CARI_KART_ID] = @CARI_KART_ID,
            [TARIH] = @TARIH,
            [HAREKET_TIPI] = @HAREKET_TIPI,
            [ACIKLAMA] = @ACIKLAMA,
            [TIP] = @TIP,
            [GUNCELLEYEN_ID] = @GUNCELLEYEN_ID,
            [GUNCELLEME_ZAMANI] = GETDATE(),
            [VEZNE_ID] = @VEZNE_ID,
            [POS_CIHAZI_ID] = @POS_CIHAZI_ID
          WHERE [CARI_HAREKET_ID] = @CARI_HAREKET_ID;
        `);
                // Delete existing lines
                const delReq = new sql.Request(transaction);
                delReq.input("CARI_HAREKET_ID", sql.Int, numId);
                await delReq.query("DELETE FROM [dbo].[TODVZ_CARI_HAREKET_SATIRI] WHERE [CARI_HAREKET_ID] = @CARI_HAREKET_ID;");
                // Insert new lines
                const validLines = (data.satirlar || []).filter((s) => s.paraId && s.meblag > 0);
                for (let i = 0; i < validLines.length; i++) {
                    const line = validLines[i];
                    const lineReq = new sql.Request(transaction);
                    lineReq.input("CARI_HAREKET_ID", sql.Int, numId);
                    lineReq.input("SATIR_NO", sql.Int, i + 1);
                    lineReq.input("PARA_ID", sql.Int, line.paraId);
                    lineReq.input("MEBLAG", sql.Float, Number(line.meblag));
                    await lineReq.query(`
            INSERT INTO [dbo].[TODVZ_CARI_HAREKET_SATIRI] ([CARI_HAREKET_ID], [SATIR_NO], [PARA_ID], [MEBLAG])
            VALUES (@CARI_HAREKET_ID, @SATIR_NO, @PARA_ID, @MEBLAG);
          `);
                }
                await CariHareketSqlRepository.nakitVezneEtkisi(transaction, numId, 1);
                await transaction.commit();
                const updated = await CariHareketSqlRepository.findById(numId, dbContext);
                if (!updated) {
                    throw ApiError.internal("Cari hareket güncellendi ancak okunamadı.");
                }
                return updated;
            }
            // 2. TODVZ_CARI_HAREKET'te yoksa, Sarraf Fişi fallback kontrolü
            const sfCheck = await new sql.Request(transaction).input("SF_ID", sql.Int, numId).query(`
        SELECT [SARRAF_FISI_ID] FROM [dbo].[TODVZ_SARRAF_FISI] WITH (NOLOCK) WHERE [SARRAF_FISI_ID] = @SF_ID;
      `);
            if (sfCheck.recordset.length > 0) {
                // Sarraf Fişi sadece Cari ödeme satırlarını güncelle (Vezne, POS, Hesap satırlarına dokunma!)
                const delOdeme = new sql.Request(transaction);
                delOdeme.input("SF_ID", sql.Int, numId);
                await delOdeme.query("DELETE FROM [dbo].[TODVZ_ODEME_SATIRI] WHERE [SARRAF_FISI_ID] = @SF_ID AND [ODEME_ARACI_TURU] = 1;");
                // Mevcut en büyük SATIR_NO'yu bul
                const maxSnoRes = await new sql.Request(transaction).input("SF_ID", sql.Int, numId).query(`
          SELECT ISNULL(MAX(SATIR_NO), 0) AS MAX_SNO FROM [dbo].[TODVZ_ODEME_SATIRI] WHERE [SARRAF_FISI_ID] = @SF_ID;
        `);
                const startSno = maxSnoRes.recordset[0]?.MAX_SNO || 0;
                const validLines = (data.satirlar || []).filter((s) => s.paraId && s.meblag > 0);
                for (let i = 0; i < validLines.length; i++) {
                    const l = validLines[i];
                    const insOdeme = new sql.Request(transaction);
                    insOdeme.input("SARRAF_FISI_ID", sql.Int, numId);
                    insOdeme.input("SATIR_NO", sql.Int, startSno + i + 1);
                    insOdeme.input("ISLEME_YERI", sql.Int, 1);
                    insOdeme.input("ODEME_ARACI_TURU", sql.Int, 1);
                    insOdeme.input("PARA_ID", sql.Int, l.paraId);
                    insOdeme.input("MIKTAR", sql.Float, l.meblag);
                    insOdeme.input("KUR", sql.Float, 1);
                    insOdeme.input("TUTAR", sql.Float, l.meblag);
                    insOdeme.input("CARI_KART_ID", sql.Int, effectiveCariKartId);
                    await insOdeme.query(`
            DECLARE @HAS_ORANI FLOAT = 0;
            SELECT TOP 1 @HAS_ORANI = ISNULL(HAS_ORANI, 0)
            FROM [dbo].[TODVZ_PARA] WITH (NOLOCK)
            WHERE PARA_ID = @PARA_ID;

            DECLARE @MILYEM_VAL FLOAT = ISNULL(@HAS_ORANI * 1000, 0);
            DECLARE @HAS_GRAM_VAL FLOAT = CASE WHEN @HAS_ORANI > 0 THEN @MIKTAR * @HAS_ORANI ELSE 0 END;

            INSERT INTO [dbo].[TODVZ_ODEME_SATIRI] (
              SARRAF_FISI_ID, SATIR_NO, ISLEME_YERI, ODEME_ARACI_TURU, PARA_ID,
              POS_CIHAZI_ID, MIKTAR, MILYEM, HAS_GRAM, KUR, TUTAR, DEGISTIRILDI,
              CARI_KART_ID
            ) VALUES (
              @SARRAF_FISI_ID, @SATIR_NO, @ISLEME_YERI, @ODEME_ARACI_TURU, @PARA_ID,
              NULL, @MIKTAR, @MILYEM_VAL, @HAS_GRAM_VAL, @KUR, @TUTAR, 0,
              @CARI_KART_ID
            );
          `);
                }
                await transaction.commit();
                const updated = await CariHareketSqlRepository.findById(numId, dbContext);
                if (!updated)
                    throw ApiError.notFound("Güncellenen Sarraf Fişi bulunamadı.");
                return updated;
            }
            const headerRequest = new sql.Request(transaction);
            headerRequest.input("CARI_HAREKET_ID", sql.Int, numId);
            headerRequest.input("CARI_KART_ID", sql.Int, effectiveCariKartId);
            headerRequest.input("TARIH", sql.DateTime, data.tarih ? new Date(data.tarih) : new Date());
            headerRequest.input("HAREKET_TIPI", sql.TinyInt, data.hareketTipi ?? 0);
            headerRequest.input("ACIKLAMA", sql.VarChar(100), (data.aciklama || "").trim().slice(0, 100));
            headerRequest.input("TIP", sql.TinyInt, data.tip ?? 0);
            headerRequest.input("GUNCELLEYEN_ID", sql.Int, userId);
            headerRequest.input("VEZNE_ID", sql.Int, data.vezneId);
            headerRequest.input("POS_CIHAZI_ID", sql.Int, data.posCihaziId || null);
            await headerRequest.query(`
        UPDATE [dbo].[TODVZ_CARI_HAREKET]
        SET
          [CARI_KART_ID] = @CARI_KART_ID,
          [TARIH] = @TARIH,
          [HAREKET_TIPI] = @HAREKET_TIPI,
          [ACIKLAMA] = @ACIKLAMA,
          [TIP] = @TIP,
          [GUNCELLEYEN_ID] = @GUNCELLEYEN_ID,
          [GUNCELLEME_ZAMANI] = GETDATE(),
          [VEZNE_ID] = @VEZNE_ID,
          [POS_CIHAZI_ID] = @POS_CIHAZI_ID
        WHERE [CARI_HAREKET_ID] = @CARI_HAREKET_ID;
      `);
            // Delete existing lines
            const delReq = new sql.Request(transaction);
            delReq.input("CARI_HAREKET_ID", sql.Int, numId);
            await delReq.query("DELETE FROM [dbo].[TODVZ_CARI_HAREKET_SATIRI] WHERE [CARI_HAREKET_ID] = @CARI_HAREKET_ID;");
            // Insert new lines
            const validLines = (data.satirlar || []).filter((s) => s.paraId && s.meblag > 0);
            for (let i = 0; i < validLines.length; i++) {
                const line = validLines[i];
                const lineReq = new sql.Request(transaction);
                lineReq.input("CARI_HAREKET_ID", sql.Int, numId);
                lineReq.input("SATIR_NO", sql.Int, i + 1);
                lineReq.input("PARA_ID", sql.Int, line.paraId);
                lineReq.input("MEBLAG", sql.Float, Number(line.meblag));
                await lineReq.query(`
          INSERT INTO [dbo].[TODVZ_CARI_HAREKET_SATIRI] ([CARI_HAREKET_ID], [SATIR_NO], [PARA_ID], [MEBLAG])
          VALUES (@CARI_HAREKET_ID, @SATIR_NO, @PARA_ID, @MEBLAG);
        `);
            }
            await CariHareketSqlRepository.nakitVezneEtkisi(transaction, numId, 1);
            await transaction.commit();
            const updated = await CariHareketSqlRepository.findById(numId, dbContext);
            if (!updated) {
                throw ApiError.internal("Cari hareket güncellendi ancak okunamadı.");
            }
            return updated;
        }
        catch (error) {
            await transaction.rollback();
            logger.error(`CariHareketSqlRepository.update(${id}) error:`, error);
            throw error;
        }
    }
    static async delete(id, dbContext) {
        const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
        await CariHareketSqlRepository.ensureTablesExist(pool);
        const transaction = new sql.Transaction(pool);
        try {
            await transaction.begin();
            const numId = parseInt(String(id), 10);
            await CariHareketSqlRepository.stokGirisiDegil(transaction, numId);
            await CariHareketSqlRepository.nakitVezneEtkisi(transaction, numId, -1);
            const delLines = new sql.Request(transaction);
            delLines.input("CARI_HAREKET_ID", sql.Int, numId);
            await delLines.query("DELETE FROM [dbo].[TODVZ_CARI_HAREKET_SATIRI] WHERE [CARI_HAREKET_ID] = @CARI_HAREKET_ID;");
            const delHeader = new sql.Request(transaction);
            delHeader.input("CARI_HAREKET_ID", sql.Int, numId);
            const res = await delHeader.query("DELETE FROM [dbo].[TODVZ_CARI_HAREKET] WHERE [CARI_HAREKET_ID] = @CARI_HAREKET_ID;");
            await transaction.commit();
            return (res.rowsAffected[0] || 0) > 0;
        }
        catch (error) {
            await transaction.rollback();
            logger.error(`CariHareketSqlRepository.delete(${id}) error:`, error);
            throw error;
        }
    }
    /** Stok giriş fişinden oluşan alacak kaydı (HAREKET_TIPI 6) yalnız kendi fişinden değişir (docs/TICARI_ISLEMLER_YOL_HARITASI.md, T9) */
    static async stokGirisiDegil(transaction, id) {
        const r = await new sql.Request(transaction).input("ID", sql.Int, id).query(`SELECT HAREKET_TIPI FROM [dbo].[TODVZ_CARI_HAREKET] WHERE [CARI_HAREKET_ID] = @ID`);
        if (Number(r.recordset[0]?.HAREKET_TIPI) === 6) {
            throw ApiError.badRequest("Bu kayıt bir Stok Giriş Fişi'nden oluştu; Ticari İşlemler › Stok Giriş Fişi'nden düzeltin ya da silin.");
        }
    }
    static async getNavigationIds(currentId, dbContext, baslangic, userFilter) {
        try {
            const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
            await CariHareketSqlRepository.ensureTablesExist(pool);
            // baslangic: kullanıcının işlem gösterme sınırı (docs/YETKI_VE_VEZNE_YOL_HARITASI.md §4.2)
            const chFilter = userFilter ? "AND (H.[EKLEYEN_ID] = @uId OR H.[GUNCELLEYEN_ID] = @uId OR (@vId > 0 AND H.[VEZNE_ID] = @vId))" : "";
            // Fiş tablolarında KULLANICI_ID yok; kaydeden EKLEYEN_ID (fisYetkileri KAYIT_TABLOLARI) (ortak alan denetimi 19.11.2026, #25)
            const sfFilter = userFilter ? "AND (SF.[EKLEYEN_ID] = @uId OR (@vId > 0 AND SF.[VEZNE_ID] = @vId))" : "";
            const fFilter = userFilter ? "AND (F.[EKLEYEN_ID] = @uId OR (@vId > 0 AND F.[VEZNE_ID] = @vId))" : "";
            const fatFilter = userFilter ? "AND (FAT.[EKLEYEN_ID] = @uId OR (@vId > 0 AND FAT.[VEZNE_ID] = @vId))" : "";
            // İptal edilen sarraf / perakende fişi listede olmadığı gibi gezinmede de yok (göç 056)
            const iptalKolonu = await kuyumIptalKolonlari(pool);
            const query = `
        WITH CombinedMovements AS (
          SELECT 
            H.[CARI_HAREKET_ID] AS [ID],
            H.[TARIH],
            H.[EKLEME_ZAMANI]
          FROM [dbo].[TODVZ_CARI_HAREKET] H WITH (NOLOCK)
          WHERE H.[CARI_KART_ID] IS NOT NULL
            ${baslangic ? "AND H.[TARIH] >= CAST(@BAS AS date)" : ""}
            ${chFilter}

          UNION ALL

          SELECT 
            SF.[SARRAF_FISI_ID] AS [ID],
            SF.[TARIH],
            ISNULL(SF.[EKLEME_ZAMANI], SF.[TARIH]) AS [EKLEME_ZAMANI]
          FROM [dbo].[TODVZ_SARRAF_FISI] SF WITH (NOLOCK)
          INNER JOIN [dbo].[TODVZ_ODEME_SATIRI] OS WITH (NOLOCK) ON OS.[SARRAF_FISI_ID] = SF.[SARRAF_FISI_ID]
          WHERE OS.[ODEME_ARACI_TURU] = 1 
            AND (COALESCE(NULLIF(OS.[CARI_KART_ID], 0), NULLIF(SF.[CARI_KART_ID], 0)) IS NOT NULL)
            ${baslangic ? "AND SF.[TARIH] >= CAST(@BAS AS date)" : ""}
            ${sfFilter}${iptalsizVe(iptalKolonu.sarraf, "SF")}

          UNION ALL

          SELECT 
            F.[FIS_ID] AS [ID],
            F.[TARIH],
            ISNULL(F.[EKLEME_ZAMANI], F.[TARIH]) AS [EKLEME_ZAMANI]
          FROM [dbo].[TODVZ_FIS] F WITH (NOLOCK)
          WHERE F.[CARI_KART_ID] IS NOT NULL
            ${baslangic ? "AND F.[TARIH] >= CAST(@BAS AS date)" : ""}
            ${fFilter}

          UNION ALL

          SELECT 
            FAT.[FATURA_ID] AS [ID],
            FAT.[TARIH],
            ISNULL(FAT.[EKLEME_ZAMANI], FAT.[TARIH]) AS [EKLEME_ZAMANI]
          FROM [dbo].[TODVZ_FATURA] FAT WITH (NOLOCK)
          LEFT JOIN [dbo].[TODVZ_FATURA_ODEME] FO WITH (NOLOCK) ON FO.[FATURA_ID] = FAT.[FATURA_ID] AND (FO.[ODEME_ARACI_TURU] = 1 OR FO.[CARI_KART_ID] IS NOT NULL)
          WHERE (COALESCE(NULLIF(FO.[CARI_KART_ID], 0), NULLIF(FAT.[CARI_KART_ID], 0)) IS NOT NULL)
            ${baslangic ? "AND FAT.[TARIH] >= CAST(@BAS AS date)" : ""}
            ${fatFilter}${iptalsizVe(iptalKolonu.fatura, "FAT")}
        )
        SELECT 
          [ID] AS [CARI_HAREKET_ID],
          MAX([TARIH]) AS [TARIH],
          MAX([EKLEME_ZAMANI]) AS [EKLEME_ZAMANI]
        FROM CombinedMovements
        GROUP BY [ID]
        ORDER BY MAX([TARIH]) ASC, MAX([EKLEME_ZAMANI]) ASC, [ID] ASC;
      `;
            const navReq = pool.request();
            if (baslangic)
                navReq.input("BAS", sql.VarChar(10), baslangic);
            if (userFilter) {
                navReq.input("uId", sql.Int, userFilter.userId);
                navReq.input("vId", sql.Int, userFilter.userVezneId || 0);
            }
            const res = await navReq.query(query);
            const rawIds = (res.recordset || []).map((r) => r.CARI_HAREKET_ID);
            // Tekil ve sıralı ID listesi
            const ids = Array.from(new Set(rawIds));
            if (ids.length === 0) {
                return { firstId: null, prevId: null, nextId: null, lastId: null, currentIndex: -1, total: 0 };
            }
            const firstId = ids[0];
            const lastId = ids[ids.length - 1];
            if (!currentId) {
                return { firstId, prevId: null, nextId: ids[1] || null, lastId, currentIndex: 0, total: ids.length };
            }
            const cur = parseInt(String(currentId), 10);
            const idx = ids.indexOf(cur);
            return {
                firstId,
                prevId: idx > 0 ? ids[idx - 1] : null,
                nextId: idx >= 0 && idx < ids.length - 1 ? ids[idx + 1] : null,
                lastId,
                currentIndex: idx,
                total: ids.length,
            };
        }
        catch (error) {
            logger.error("CariHareketSqlRepository.getNavigationIds error:", error);
            return { firstId: null, prevId: null, nextId: null, lastId: null, currentIndex: -1, total: 0 };
        }
    }
    /**
     * Calculates the real-time balance breakdown of a Cari Kart for all currencies.
     */
    static async getCariBakiye(cariKartId, dbContext) {
        try {
            const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
            await CariHareketSqlRepository.ensureTablesExist(pool);
            const iptalKolonu = await kuyumIptalKolonlari(pool); // iptal edilen sarraf fişi bakiyeye girmez (göç 056)
            const id = parseInt(String(cariKartId), 10);
            // 1. Get Cari Card details
            const cariRes = await pool
                .request()
                .input("id", sql.Int, id)
                .query(`
          SELECT [CARI_KART_ID], LTRIM(RTRIM(ISNULL([KOD], ''))) AS [KOD], LTRIM(RTRIM(ISNULL([AD], ''))) AS [AD]
          FROM [dbo].[TODVZ_CARI_KART] WITH (NOLOCK)
          WHERE [CARI_KART_ID] = @id;
        `);
            const cari = cariRes.recordset[0] || { CARI_KART_ID: id, KOD: "", AD: "" };
            let rawRecordset = [];
            // Firmada olmayabilecek tablo / kolonlar: TODVZ_ODEME_SATIRI'nın PARA_KODU / HAS_GRAM / ADET / CARI_KART_ID kolonlarını Sarraf ekranı
            // ekler; şablondan açılan Ticari / Restoran firmasında yoktu, sorgu "Invalid column name" ile düşüp panel boş kalıyordu
            // (docs/CARI_TICARI_HAREKET_YOL_HARITASI.md). Olmayan kolon NULL sayılır, olmayan tablo parçası sorguya hiç girmez.
            const yapi = (await pool.request().query(`
        SELECT
          CASE WHEN OBJECT_ID('dbo.TODVZ_SARRAF_FISI', 'U') IS NOT NULL AND OBJECT_ID('dbo.TODVZ_ODEME_SATIRI', 'U') IS NOT NULL THEN 1 ELSE 0 END AS [SARRAF],
          CASE WHEN COL_LENGTH('dbo.TODVZ_ODEME_SATIRI', 'PARA_KODU') IS NULL THEN 0 ELSE 1 END AS [PARA_KODU],
          CASE WHEN COL_LENGTH('dbo.TODVZ_ODEME_SATIRI', 'HAS_GRAM') IS NULL THEN 0 ELSE 1 END AS [HAS_GRAM],
          CASE WHEN COL_LENGTH('dbo.TODVZ_ODEME_SATIRI', 'ADET') IS NULL THEN 0 ELSE 1 END AS [ADET],
          CASE WHEN COL_LENGTH('dbo.TODVZ_ODEME_SATIRI', 'CARI_KART_ID') IS NULL THEN 0 ELSE 1 END AS [OS_CARI],
          CASE WHEN OBJECT_ID('dbo.TODVZ_FATURA', 'U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_FATURA_ODEME', 'CARI_KART_ID') IS NOT NULL
            AND COL_LENGTH('dbo.TODVZ_FATURA_ODEME', 'ODEME_ARACI_TURU') IS NOT NULL THEN 1 ELSE 0 END AS [FATURA],
          CASE WHEN OBJECT_ID('dbo.TODVZ_BANKA_HAREKET', 'U') IS NOT NULL AND OBJECT_ID('dbo.TODVZ_BANKA_HAREKET_SATIRI', 'U') IS NOT NULL THEN 1 ELSE 0 END AS [BANKA_HAREKET];
      `)).recordset[0] || {};
            const osKolon = (ad, var_) => (var_ ? `S.[${ad}]` : "NULL");
            const osParaKodu = osKolon("PARA_KODU", yapi.PARA_KODU);
            const osHasGram = osKolon("HAS_GRAM", yapi.HAS_GRAM);
            const osAdet = osKolon("ADET", yapi.ADET);
            const sarrafMiktar = `CASE
                WHEN COALESCE(S.[PARA_ID], P.[PARA_ID], 1) = 1 THEN ISNULL(NULLIF(S.[TUTAR], 0), S.[MIKTAR])
                WHEN UPPER(LTRIM(RTRIM(ISNULL(P.[KOD], ${osParaKodu})))) IN ('HAS', 'ALTIN', 'HAS ALTIN', 'HASALTIN') THEN ISNULL(NULLIF(${osHasGram}, 0), S.[MIKTAR])
                ELSE ISNULL(NULLIF(S.[MIKTAR], 0), ISNULL(NULLIF(${osAdet}, 0), S.[TUTAR]))
              END`;
            // 6. Sarraf Fişi Ödeme / Tahsilat Satırı (Sadece Türü Cari olan Ödeme Satırları: Satış -> Borç (0), Alış -> Alacak (1))
            const sarrafParca = yapi.SARRAF ? `
          UNION ALL

          SELECT
            COALESCE(S.[PARA_ID], P.[PARA_ID], 1) AS [PARA_ID],
            CASE WHEN F.[TIP] = 1 THEN ${sarrafMiktar} ELSE 0.0 END AS [BORC],
            CASE WHEN F.[TIP] = 0 THEN ${sarrafMiktar} ELSE 0.0 END AS [ALACAK]
          FROM [dbo].[TODVZ_SARRAF_FISI] F WITH (NOLOCK)
            INNER JOIN [dbo].[TODVZ_ODEME_SATIRI] S WITH (NOLOCK) ON S.[SARRAF_FISI_ID] = F.[SARRAF_FISI_ID]
            LEFT JOIN [dbo].[TODVZ_PARA] P WITH (NOLOCK) ON (S.[PARA_ID] = P.[PARA_ID]${yapi.PARA_KODU ? " OR UPPER(LTRIM(RTRIM(P.[KOD]))) = UPPER(LTRIM(RTRIM(S.[PARA_KODU])))" : ""})
          WHERE S.[ODEME_ARACI_TURU] = 1
            AND (${yapi.OS_CARI ? "S.[CARI_KART_ID] = @id OR (ISNULL(S.[CARI_KART_ID], 0) = 0 AND F.[CARI_KART_ID] = @id)" : "F.[CARI_KART_ID] = @id"})${iptalsizVe(iptalKolonu.sarraf, "F")}` : "";
            // 7. Perakende / Ticari / Restoran fişinin cari (veresiye) ödemesi — Cari Ekstre ile aynı kural (services/rapor/kaynak.ts cariHareketleriSql):
            //    yalnız ödeme aracı Cari olan satır, ödeme satırındaki cari / para / miktar; satış borç, iade alacak; iptal edilen fiş yok.
            //    Nakit / POS ödenen fişin müşteri carisi bakiyeyi etkilemez (K1, K2).
            const faturaParca = yapi.FATURA ? `
          UNION ALL

          SELECT
            O.[PARA_ID],
            CASE WHEN FT.[FATURA_TIPI] = 1 THEN ISNULL(NULLIF(O.[MIKTAR], 0), O.[TUTAR] / NULLIF(O.[KUR], 0)) ELSE 0.0 END AS [BORC],
            CASE WHEN FT.[FATURA_TIPI] = 1 THEN 0.0 ELSE ISNULL(NULLIF(O.[MIKTAR], 0), O.[TUTAR] / NULLIF(O.[KUR], 0)) END AS [ALACAK]
          FROM [dbo].[TODVZ_FATURA] FT WITH (NOLOCK)
            INNER JOIN [dbo].[TODVZ_FATURA_ODEME] O WITH (NOLOCK) ON O.[FATURA_ID] = FT.[FATURA_ID]
          WHERE O.[ODEME_ARACI_TURU] = 1 AND O.[CARI_KART_ID] = @id${iptalsizVe(iptalKolonu.fatura, "FT")}` : "";
            // 8. Banka hesap hareketleri: Havale/EFT Alma (0) -> caride Alacak, Havale/EFT Gönderme (1) -> caride Borç
            const bankaParca = yapi.BANKA_HAREKET ? `
          UNION ALL

          SELECT
            BS.[PARA_ID],
            CASE WHEN BH.[ISLEM_TIPI] = 1 THEN BS.[MEBLAG] ELSE 0.0 END AS [BORC],
            CASE WHEN BH.[ISLEM_TIPI] = 0 THEN BS.[MEBLAG] ELSE 0.0 END AS [ALACAK]
          FROM [dbo].[TODVZ_BANKA_HAREKET] BH WITH (NOLOCK)
            INNER JOIN [dbo].[TODVZ_BANKA_HAREKET_SATIRI] BS WITH (NOLOCK) ON BS.[BANKA_HAREKET_ID] = BH.[BANKA_HAREKET_ID]
          WHERE BH.[CARI_KART_ID] = @id AND ISNULL(BH.[IPTAL], 0) = 0 AND BH.[ISLEM_TIPI] IN (0, 1)` : "";
            // Calculate real-time balance for Cari across movements (Sarraf Fişi sadece Ödeme / Tahsilat satırları yansıtılır)
            const bakiyeQuery = `
        SET NOCOUNT ON;
        WITH MovementUnion AS (
          -- 1. Cari Hareket
          SELECT 
            S.[PARA_ID],
            CASE WHEN H.[TIP] = 0 THEN S.[MEBLAG] ELSE 0.0 END AS [BORC],
            CASE WHEN H.[TIP] = 1 THEN S.[MEBLAG] ELSE 0.0 END AS [ALACAK]
          FROM [dbo].[TODVZ_CARI_HAREKET_SATIRI] S WITH (NOLOCK)
            INNER JOIN [dbo].[TODVZ_CARI_HAREKET] H WITH (NOLOCK) ON S.[CARI_HAREKET_ID] = H.[CARI_HAREKET_ID]
          WHERE H.[CARI_KART_ID] = @id

          UNION ALL

          -- 2. Cari Dekont (Borçlu)
          SELECT 
            CDS.[PARA_ID],
            CDS.[MEBLAG] AS [BORC],
            0.0 AS [ALACAK]
          FROM [dbo].[TODVZ_CARI_DEKONT] CD WITH (NOLOCK)
            INNER JOIN [dbo].[TODVZ_CARI_DEKONT_SATIRI] CDS WITH (NOLOCK) ON CD.[CARI_DEKONT_ID] = CDS.[CARI_DEKONT_ID]
            LEFT OUTER JOIN [dbo].[TODVZ_CARI_DEKONT] PRV WITH (NOLOCK) ON PRV.[ONCEKI_ID] = CD.[CARI_DEKONT_ID]
          WHERE CD.[BORCLU_ID] = @id AND CD.[IPTAL_TARIHI] IS NULL AND PRV.[CARI_DEKONT_ID] IS NULL AND CDS.[TIP] = 0 AND CD.[TIP] <> 0

          UNION ALL

          -- 3. Cari Dekont (Alacaklı)
          SELECT 
            CDS.[PARA_ID],
            0.0 AS [BORC],
            CDS.[MEBLAG] AS [ALACAK]
          FROM [dbo].[TODVZ_CARI_DEKONT] CD WITH (NOLOCK)
            INNER JOIN [dbo].[TODVZ_CARI_DEKONT_SATIRI] CDS WITH (NOLOCK) ON CD.[CARI_DEKONT_ID] = CDS.[CARI_DEKONT_ID]
            LEFT OUTER JOIN [dbo].[TODVZ_CARI_DEKONT] PRV WITH (NOLOCK) ON PRV.[ONCEKI_ID] = CD.[CARI_DEKONT_ID]
          WHERE CD.[ALACAKLI_ID] = @id AND CD.[IPTAL_TARIHI] IS NULL AND PRV.[CARI_DEKONT_ID] IS NULL AND CDS.[TIP] = 1 AND CD.[TIP] <> 1

          UNION ALL

          -- 4-5. Döviz Fişi: YALNIZ bankadan ödenen fiş, bankanın carisine yazılır — Cari Bakiye Raporu (CARBAK1) ve eski programın
          --      cari bakiye raporuyla aynı kapsam (services/rapor/kaynak.ts cariHareketleriSql). Fişte seçilen cari kart müşterinin
          --      kimliğidir; işlem veznede nakit kapanır, cariye borç / alacak yazmaz. (19.11.2026: önceden cari kartı seçilmiş her
          --      fiş iki bacakla cariye yazılıyor, bakiye eski programdakinden farklı çıkıyordu — yönetici kararı: rapora eşitlendi.)
          -- 4. Döviz bacağı: satırdaki banka hesabı bu cari ise
          SELECT
            FS.[PARA_ID],
            CASE WHEN F.[TIP] = 0 THEN FS.[MIKTAR] ELSE 0.0 END AS [BORC],
            CASE WHEN F.[TIP] = 0 THEN 0.0 ELSE FS.[MIKTAR] END AS [ALACAK]
          FROM [dbo].[TODVZ_FIS] F WITH (NOLOCK)
            INNER JOIN [dbo].[TODVZ_FIS_SATIRI] FS WITH (NOLOCK) ON FS.[FIS_ID] = F.[FIS_ID]
          WHERE FS.[BANKA_HESABI_ID] = @id AND ISNULL(F.[IPTAL], 0) = 0

          UNION ALL

          -- 5. TL karşılığı: fişin banka hesabı bu cari ise
          SELECT
            ${TL_PARA_SQL} AS [PARA_ID],
            CASE WHEN F.[TIP] = 0 THEN 0.0 ELSE F.[ODEME_TUTARI] END AS [BORC],
            CASE WHEN F.[TIP] = 0 THEN F.[ODEME_TUTARI] ELSE 0.0 END AS [ALACAK]
          FROM [dbo].[TODVZ_FIS] F WITH (NOLOCK)
          WHERE F.[BANKA_HESABI_ID] = @id AND ISNULL(F.[IPTAL], 0) = 0 AND ISNULL(F.[ODEME_TUTARI], 0) <> 0
          ${sarrafParca}
          ${faturaParca}
          ${bankaParca}
        )
        SELECT 
          PR.[PARA_ID],
          LTRIM(RTRIM(ISNULL(PR.[KOD], 'TL'))) AS [KOD],
          LTRIM(RTRIM(ISNULL(PR.[AD], 'Türk Lirası'))) AS [AD],
          ISNULL(PR.[HAS_ORANI], 0) AS [HAS_ORANI],
          ISNULL(PR.[SIRA_NO], 99) AS [SIRA_NO],
          SUM(ISNULL(M.[BORC], 0.0)) AS [BORC_BAKIYE],
          SUM(ISNULL(M.[ALACAK], 0.0)) AS [ALACAK_BAKIYE]
        FROM MovementUnion M
          INNER JOIN [dbo].[TODVZ_PARA] PR WITH (NOLOCK) ON M.[PARA_ID] = PR.[PARA_ID]
        GROUP BY PR.[PARA_ID], PR.[KOD], PR.[AD], PR.[HAS_ORANI], PR.[SIRA_NO]
        HAVING SUM(ISNULL(M.[BORC], 0.0)) <> 0 OR SUM(ISNULL(M.[ALACAK], 0.0)) <> 0
        ORDER BY ISNULL(PR.[SIRA_NO], 99) ASC, PR.[KOD] ASC;
      `;
            const qRes = await pool.request().input("id", sql.Int, id).query(bakiyeQuery);
            rawRecordset = qRes.recordset || [];
            // Fetch Para metadata if needed
            const paraMetaRes = await pool.request().query(`
        SELECT [PARA_ID], LTRIM(RTRIM(ISNULL([KOD], ''))) AS [KOD], LTRIM(RTRIM(ISNULL([AD], ''))) AS [AD], ISNULL([HAS_ORANI], 0) AS [HAS_ORANI], ISNULL([SIRA_NO], 99) AS [SIRA_NO], [URUN_TIPI]
        FROM [dbo].[TODVZ_PARA] WITH (NOLOCK);
      `);
            const paraMap = new Map();
            for (const p of paraMetaRes.recordset || []) {
                paraMap.set(p.PARA_ID, { kod: p.KOD, ad: p.AD, hasOrani: Number(p.HAS_ORANI) || 0, urunTipi: p.URUN_TIPI !== null ? Number(p.URUN_TIPI) : undefined });
            }
            // 1. Fetch live rates and product definitions from Anlık Fiyat Listesi (TUR = 0)
            let anlikTablo = null;
            try {
                const { KurSqlRepository } = await import("./kurSql.repository.js");
                anlikTablo = await KurSqlRepository.findTablo({ tur: 0 }, dbContext);
            }
            catch (kTabloErr) {
                logger.warn("CariHareketSqlRepository.getCariBakiye KurSqlRepository warning:", kTabloErr);
            }
            const kurMap = new Map();
            let hasAltinKuru = 0;
            if (anlikTablo && Array.isArray(anlikTablo.satirlar)) {
                for (const s of anlikTablo.satirlar) {
                    const dovizAlis = Number(s.dovizAlis) || 0;
                    const efektifAlis = Number(s.efektifAlis) || 0;
                    const dovizSatis = Number(s.dovizSatis) || 0;
                    const efektifSatis = Number(s.efektifSatis) || 0;
                    const primaryAlis = dovizAlis > 0 ? dovizAlis : (efektifAlis > 0 ? efektifAlis : (dovizSatis > 0 ? dovizSatis : efektifSatis));
                    const primarySatis = dovizSatis > 0 ? dovizSatis : (efektifSatis > 0 ? efektifSatis : (dovizAlis > 0 ? dovizAlis : efektifAlis));
                    kurMap.set(s.paraId, {
                        alis: primaryAlis,
                        satis: primarySatis,
                        hasOrani: s.hasOrani,
                        kod: s.kod,
                        urunTipi: s.urunTipi,
                    });
                    const upper = (s.kod || "").trim().toUpperCase();
                    // Patron talimatı: HAS Altın çevriminde kesinlikle HAS satırındaki dinamik EFEKTİF ALIŞ (örn: 6.700) kuru kullanılır:
                    if (upper === "HAS" || upper === "HAS ALTIN" || upper === "HASALTIN" || s.hasOrani === 1) {
                        const hasAlisFiyati = efektifAlis > 0 ? efektifAlis : (dovizAlis > 0 ? dovizAlis : 0);
                        if (hasAlisFiyati > 0) {
                            hasAltinKuru = hasAlisFiyati;
                        }
                    }
                }
            }
            // Fallback: check TODVZ_TANIM -> HAS_ALTIN_PARA_ID
            if (!hasAltinKuru) {
                try {
                    const tanimRes = await pool.request().query(`
            SELECT TOP 1 [HAS_ALTIN_PARA_ID] FROM [dbo].[TODVZ_TANIM] WITH (NOLOCK);
          `);
                    const hasAltinParaId = tanimRes.recordset[0]?.HAS_ALTIN_PARA_ID;
                    if (hasAltinParaId && kurMap.has(hasAltinParaId) && kurMap.get(hasAltinParaId).alis > 0) {
                        hasAltinKuru = kurMap.get(hasAltinParaId).alis;
                    }
                }
                catch (tErr) {
                    logger.warn("CariHareketSqlRepository.getCariBakiye tanim fetch warning:", tErr);
                }
            }
            // Fallback: check any latest TODVZ_KUR record for HAS EFEKTIF_ALIS
            if (!hasAltinKuru) {
                try {
                    const fbRes = await pool.request().query(`
            SELECT TOP 1 COALESCE(NULLIF(K.[EFEKTIF_ALIS], 0), NULLIF(K.[DOVIZ_ALIS], 0), 0) AS [HAS_ALIS]
            FROM [dbo].[TODVZ_KUR] K WITH (NOLOCK)
            INNER JOIN [dbo].[TODVZ_PARA] P WITH (NOLOCK) ON P.[PARA_ID] = K.[PARA_ID]
            WHERE (UPPER(LTRIM(RTRIM(P.[KOD]))) IN ('HAS', 'HAS ALTIN', 'HASALTIN', 'ALTIN') OR P.[HAS_ORANI] = 1)
              AND (K.[EFEKTIF_ALIS] > 0 OR K.[DOVIZ_ALIS] > 0)
            ORDER BY K.[KUR_TABLOSU_ID] DESC;
          `);
                    if (fbRes.recordset[0]?.HAS_ALIS > 0) {
                        hasAltinKuru = Number(fbRes.recordset[0].HAS_ALIS);
                    }
                }
                catch (fErr) {
                    logger.warn("CariHareketSqlRepository.getCariBakiye fallback kur warning:", fErr);
                }
            }
            const rows = [];
            let totalNetHas = 0;
            let totalBorcSum = 0;
            let totalAlacakSum = 0;
            for (const r of rawRecordset) {
                const rawBorc = Number(r.BORC_BAKIYE) || 0;
                const rawAlacak = Number(r.ALACAK_BAKIYE) || 0;
                const diff = rawAlacak - rawBorc; // > 0 Alacak, < 0 Borç
                let borcBakiye = 0;
                let alacakBakiye = 0;
                let yon = "-";
                if (diff < -0.0001) {
                    borcBakiye = Math.abs(diff);
                    yon = "B";
                    totalBorcSum += borcBakiye;
                }
                else if (diff > 0.0001) {
                    alacakBakiye = diff;
                    yon = "A";
                    totalAlacakSum += alacakBakiye;
                }
                const pid = Number(r.PARA_ID);
                const meta = kurMap.get(pid) || paraMap.get(pid);
                const kod = (r.KOD || meta?.kod || "TL").trim();
                const ad = (r.AD || paraMap.get(pid)?.ad || kod).trim();
                const rawHasOrani = Number(r.HAS_ORANI ?? meta?.hasOrani ?? 0);
                const hasOrani = rawHasOrani > 10 ? rawHasOrani / 1000 : rawHasOrani;
                if (rawBorc > 0 || rawAlacak > 0 || borcBakiye > 0 || alacakBakiye > 0) {
                    const signedBakiye = (yon === "A" ? 1 : -1) * Math.abs(diff);
                    const upperKod = kod.toUpperCase();
                    const isTL = upperKod === "TL" || upperKod === "TRY" || upperKod === "TRL" || upperKod === "TL." || upperKod === "YTL";
                    const isDirectHas = upperKod === "HAS" || upperKod === "HAS ALTIN" || upperKod === "HASALTIN";
                    // Bilinen döviz kodları (Asla altın/maden olarak kabul edilmez)
                    const dovizKodlari = [
                        "USD", "EUR", "GBP", "CHF", "CAD", "AUD", "JPY", "DKK", "SAR", "NOK",
                        "SEK", "RUB", "CNY", "IRR", "KWD", "AED", "QAR", "BHD", "OMR", "JOD",
                        "AZN", "GEL", "KZT", "RON", "BGN", "PLN", "RSD", "UAH", "LEI", "LEV",
                        "MNT", "CAT", "MET", "DEM", "TEN", "GRV", "LAR"
                    ];
                    const isDoviz = dovizKodlari.includes(upperKod) || (meta?.urunTipi === 0 && !isDirectHas && !isTL);
                    let rowHasVal = 0;
                    if (isDirectHas) {
                        // HAS Altın doğrudan 1:1 gramdır
                        rowHasVal = signedBakiye;
                    }
                    else if (isTL) {
                        // Türk Lirası: Anlık Fiyat Listesindeki Has Altın TL Fiyatına bölünür
                        rowHasVal = hasAltinKuru > 0 ? signedBakiye / hasAltinKuru : 0;
                    }
                    else if (isDoviz) {
                        // Dövizler (USD, EUR, GBP, CAD, CHF vb.): Anlık Fiyat Listesindeki Alış Kuru ile TL'ye, ardından Has Altın Fiyatına bölünür
                        const kInfo = kurMap.get(pid);
                        const dovizKuru = kInfo && kInfo.alis > 0 ? kInfo.alis : 1;
                        const tlVal = signedBakiye * dovizKuru;
                        rowHasVal = hasAltinKuru > 0 ? tlVal / hasAltinKuru : 0;
                    }
                    else {
                        // Diğer Maden ve Altın Grupları (22 Ayar, 14 Ayar, Hurda vb.): Has Oranı ile HAS gramına çevrilir
                        const effectiveHasOrani = hasOrani > 0 ? (hasOrani > 10 ? hasOrani / 1000 : hasOrani) : 1;
                        rowHasVal = signedBakiye * effectiveHasOrani;
                    }
                    totalNetHas += rowHasVal;
                    rows.push({
                        paraId: pid,
                        kod,
                        ad,
                        borcBakiye,
                        alacakBakiye,
                        netBakiye: Math.abs(diff),
                        yon,
                        hasOrani: rawHasOrani,
                    });
                }
            }
            const netHasYon = totalNetHas > 0.0001 ? "A" : (totalNetHas < -0.0001 ? "B" : "-");
            const absHas = Math.abs(totalNetHas);
            const fmtHas = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 3 }).format(absHas);
            const headerLabel = absHas > 0.0001
                ? `${fmtHas} HAS (${netHasYon === "A" ? "Alacak" : "Borç"})`
                : "0,00 HAS";
            return {
                cariKartId: id,
                kod: cari.KOD,
                ad: cari.AD,
                satirlar: rows,
                netHasBakiye: absHas,
                netHasYon,
                headerLabel,
            };
        }
        catch (error) {
            logger.error(`CariHareketSqlRepository.getCariBakiye(${cariKartId}) error:`, error);
            return {
                cariKartId: Number(cariKartId),
                kod: "",
                ad: "",
                satirlar: [],
                netHasBakiye: 0,
                netHasYon: "-",
                headerLabel: "0,00",
            };
        }
    }
}
