import { hazirlikKumesi } from "../config/semaOnbellegi.js";
import sql from "mssql";
import { getDbPool } from "../config/mssql.config.js";

export type IslemOnayDurum = "BEKLIYOR" | "ONAYLANDI" | "REDDEDILDI";

export interface IslemOnayOzetSatir {
  ad: string;
  miktar?: number | string;
  birim?: string;
  kur?: number | string;
  tutar?: number | string;
}

export interface IslemOnayOzet {
  baslik?: string;
  tarih?: string;
  unvan?: string;
  toplamTutar?: number;
  aciklama?: string;
  satirlar?: IslemOnayOzetSatir[];
}

export interface IslemOnayModel {
  onayId: number;
  islemTuru: string;
  islemAdi: string;
  islemTipi: "KAYIT" | "DUZELTME";
  talepEdenId: number;
  talepEdenAd: string;
  onayVezneId: number;
  onayVezneAd: string;
  ozet: IslemOnayOzet;
  requestMethod: string;
  requestPath: string;
  payloadJson: string;
  durum: IslemOnayDurum;
  sonucJson: string | null;
  hataMesaji: string | null;
  onaylayanId: number | null;
  onaylayanAd: string | null;
  kararZamani: string | null;
  talepEdenGordu: boolean;
  olusturmaZamani: string;
}

export interface CreateIslemOnayInput {
  islemTuru: string;
  islemAdi: string;
  islemTipi: "KAYIT" | "DUZELTME";
  talepEdenId: number;
  talepEdenAd: string;
  onayVezneId: number;
  onayVezneAd?: string;
  ozet: IslemOnayOzet;
  requestMethod: string;
  requestPath: string;
  payloadJson: string;
}

const ensuredDbs = hazirlikKumesi();

function mapRow(r: any): IslemOnayModel {
  let ozet: IslemOnayOzet = {};
  try {
    if (r.OZET_JSON) ozet = JSON.parse(String(r.OZET_JSON));
  } catch {
    ozet = {};
  }
  return {
    onayId: Number(r.ONAY_ID),
    islemTuru: String(r.ISLEM_TURU || "").trim(),
    islemAdi: String(r.ISLEM_ADI || "").trim(),
    islemTipi: String(r.ISLEM_TIPI || "KAYIT").trim().toUpperCase() === "DUZELTME" ? "DUZELTME" : "KAYIT",
    talepEdenId: Number(r.TALEP_EDEN_ID),
    talepEdenAd: String(r.TALEP_EDEN_AD || "").trim(),
    onayVezneId: Number(r.ONAY_VEZNE_ID),
    onayVezneAd: String(r.ONAY_VEZNE_AD || "").trim(),
    ozet,
    requestMethod: String(r.REQUEST_METHOD || "POST").trim().toUpperCase(),
    requestPath: String(r.REQUEST_PATH || "").trim(),
    payloadJson: String(r.PAYLOAD_JSON || "{}"),
    durum: (String(r.DURUM || "BEKLIYOR").trim().toUpperCase() as IslemOnayDurum),
    sonucJson: r.SONUC_JSON ? String(r.SONUC_JSON) : null,
    hataMesaji: r.HATA_MESAJI ? String(r.HATA_MESAJI) : null,
    onaylayanId: r.ONAYLAYAN_ID != null ? Number(r.ONAYLAYAN_ID) : null,
    onaylayanAd: r.ONAYLAYAN_AD ? String(r.ONAYLAYAN_AD).trim() : null,
    kararZamani: r.KARAR_ZAMANI ? new Date(r.KARAR_ZAMANI).toISOString() : null,
    talepEdenGordu: r.TALEP_EDEN_GORDU === true || r.TALEP_EDEN_GORDU === 1,
    olusturmaZamani: r.OLUSTURMA_ZAMANI ? new Date(r.OLUSTURMA_ZAMANI).toISOString() : new Date().toISOString(),
  };
}

export class IslemOnaySqlRepository {
  public static async ensureTable(dbContext?: { dbServer?: string; dbName?: string }): Promise<void> {
    const key = `${dbContext?.dbServer || ""}|${dbContext?.dbName || ""}`;
    if (ensuredDbs.has(key)) return;
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
    await pool.request().query(`
      IF OBJECT_ID('dbo.TODVZ_ISLEM_ONAY', 'U') IS NULL
      BEGIN
        CREATE TABLE [dbo].[TODVZ_ISLEM_ONAY] (
          [ONAY_ID] INT IDENTITY(1,1) PRIMARY KEY,
          [ISLEM_TURU] VARCHAR(40) NOT NULL,
          [ISLEM_ADI] NVARCHAR(120) NOT NULL,
          [ISLEM_TIPI] VARCHAR(20) NOT NULL DEFAULT 'KAYIT',
          [TALEP_EDEN_ID] INT NOT NULL,
          [TALEP_EDEN_AD] NVARCHAR(120) NOT NULL,
          [ONAY_VEZNE_ID] INT NOT NULL,
          [ONAY_VEZNE_AD] NVARCHAR(120) NULL,
          [OZET_JSON] NVARCHAR(MAX) NULL,
          [REQUEST_METHOD] VARCHAR(10) NOT NULL DEFAULT 'POST',
          [REQUEST_PATH] NVARCHAR(300) NOT NULL,
          [PAYLOAD_JSON] NVARCHAR(MAX) NOT NULL,
          [DURUM] VARCHAR(20) NOT NULL DEFAULT 'BEKLIYOR',
          [SONUC_JSON] NVARCHAR(MAX) NULL,
          [HATA_MESAJI] NVARCHAR(500) NULL,
          [ONAYLAYAN_ID] INT NULL,
          [ONAYLAYAN_AD] NVARCHAR(120) NULL,
          [KARAR_ZAMANI] DATETIME NULL,
          [TALEP_EDEN_GORDU] BIT NOT NULL DEFAULT 0,
          [OLUSTURMA_ZAMANI] DATETIME NOT NULL DEFAULT GETDATE()
        );
        CREATE INDEX IX_TODVZ_ISLEM_ONAY_VEZNE ON [dbo].[TODVZ_ISLEM_ONAY] ([ONAY_VEZNE_ID], [DURUM]);
        CREATE INDEX IX_TODVZ_ISLEM_ONAY_TALEP ON [dbo].[TODVZ_ISLEM_ONAY] ([TALEP_EDEN_ID], [TALEP_EDEN_GORDU]);
      END
    `);
    ensuredDbs.add(key);
  }

  public static async create(
    input: CreateIslemOnayInput,
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<IslemOnayModel> {
    await this.ensureTable(dbContext);
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);

    let vezneAd = input.onayVezneAd || "";
    if (!vezneAd) {
      try {
        const vr = await pool
          .request()
          .input("VID", sql.Int, input.onayVezneId)
          .query(`SELECT TOP 1 RTRIM(ISNULL(KOD,'')) AS KOD, RTRIM(ISNULL(AD,'')) AS AD FROM [dbo].[TODVZ_VEZNE] WITH (NOLOCK) WHERE VEZNE_ID = @VID`);
        const row = vr.recordset?.[0];
        if (row) vezneAd = row.KOD ? `${row.KOD} - ${row.AD}` : row.AD;
      } catch {}
    }

    const req = pool.request();
    req.input("ISLEM_TURU", sql.VarChar(40), input.islemTuru);
    req.input("ISLEM_ADI", sql.NVarChar(120), input.islemAdi);
    req.input("ISLEM_TIPI", sql.VarChar(20), input.islemTipi);
    req.input("TALEP_EDEN_ID", sql.Int, input.talepEdenId);
    req.input("TALEP_EDEN_AD", sql.NVarChar(120), input.talepEdenAd);
    req.input("ONAY_VEZNE_ID", sql.Int, input.onayVezneId);
    req.input("ONAY_VEZNE_AD", sql.NVarChar(120), vezneAd || `Vezne #${input.onayVezneId}`);
    req.input("OZET_JSON", sql.NVarChar(sql.MAX), JSON.stringify(input.ozet || {}));
    req.input("REQUEST_METHOD", sql.VarChar(10), input.requestMethod);
    req.input("REQUEST_PATH", sql.NVarChar(300), input.requestPath);
    req.input("PAYLOAD_JSON", sql.NVarChar(sql.MAX), input.payloadJson);

    const res = await req.query(`
      INSERT INTO [dbo].[TODVZ_ISLEM_ONAY] (
        [ISLEM_TURU], [ISLEM_ADI], [ISLEM_TIPI], [TALEP_EDEN_ID], [TALEP_EDEN_AD],
        [ONAY_VEZNE_ID], [ONAY_VEZNE_AD], [OZET_JSON], [REQUEST_METHOD], [REQUEST_PATH], [PAYLOAD_JSON]
      )
      OUTPUT INSERTED.*
      VALUES (
        @ISLEM_TURU, @ISLEM_ADI, @ISLEM_TIPI, @TALEP_EDEN_ID, @TALEP_EDEN_AD,
        @ONAY_VEZNE_ID, @ONAY_VEZNE_AD, @OZET_JSON, @REQUEST_METHOD, @REQUEST_PATH, @PAYLOAD_JSON
      )
    `);
    return mapRow(res.recordset[0]);
  }

  public static async getById(
    onayId: number,
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<IslemOnayModel | null> {
    await this.ensureTable(dbContext);
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
    const res = await pool
      .request()
      .input("ONAY_ID", sql.Int, onayId)
      .query(`SELECT * FROM [dbo].[TODVZ_ISLEM_ONAY] WITH (NOLOCK) WHERE [ONAY_ID] = @ONAY_ID`);
    return res.recordset?.[0] ? mapRow(res.recordset[0]) : null;
  }

  public static async getPendingForVezne(
    onayVezneId: number,
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<IslemOnayModel[]> {
    await this.ensureTable(dbContext);
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
    const res = await pool
      .request()
      .input("ONAY_VEZNE_ID", sql.Int, onayVezneId)
      .query(`
        SELECT * FROM [dbo].[TODVZ_ISLEM_ONAY] WITH (NOLOCK)
        WHERE [ONAY_VEZNE_ID] = @ONAY_VEZNE_ID AND [DURUM] = 'BEKLIYOR'
        ORDER BY [ONAY_ID] ASC
      `);
    return (res.recordset || []).map(mapRow);
  }

  public static async decide(
    onayId: number,
    data: {
      durum: "ONAYLANDI" | "REDDEDILDI";
      onaylayanId: number;
      onaylayanAd: string;
      sonucJson?: string | null;
      hataMesaji?: string | null;
    },
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<IslemOnayModel | null> {
    await this.ensureTable(dbContext);
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
    const req = pool.request();
    req.input("ONAY_ID", sql.Int, onayId);
    req.input("DURUM", sql.VarChar(20), data.durum);
    req.input("ONAYLAYAN_ID", sql.Int, data.onaylayanId);
    req.input("ONAYLAYAN_AD", sql.NVarChar(120), data.onaylayanAd);
    req.input("SONUC_JSON", sql.NVarChar(sql.MAX), data.sonucJson ?? null);
    req.input("HATA_MESAJI", sql.NVarChar(500), data.hataMesaji ?? null);

    const res = await req.query(`
      UPDATE [dbo].[TODVZ_ISLEM_ONAY]
      SET [DURUM] = @DURUM,
          [ONAYLAYAN_ID] = @ONAYLAYAN_ID,
          [ONAYLAYAN_AD] = @ONAYLAYAN_AD,
          [SONUC_JSON] = @SONUC_JSON,
          [HATA_MESAJI] = @HATA_MESAJI,
          [KARAR_ZAMANI] = GETDATE()
      OUTPUT INSERTED.*
      WHERE [ONAY_ID] = @ONAY_ID AND [DURUM] = 'BEKLIYOR'
    `);
    return res.recordset?.[0] ? mapRow(res.recordset[0]) : null;
  }

  public static async markSeen(
    onayId: number,
    talepEdenId: number,
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<void> {
    await this.ensureTable(dbContext);
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
    await pool
      .request()
      .input("ONAY_ID", sql.Int, onayId)
      .input("TALEP_EDEN_ID", sql.Int, talepEdenId)
      .query(`UPDATE [dbo].[TODVZ_ISLEM_ONAY] SET [TALEP_EDEN_GORDU] = 1 WHERE [ONAY_ID] = @ONAY_ID AND [TALEP_EDEN_ID] = @TALEP_EDEN_ID`);
  }
}
