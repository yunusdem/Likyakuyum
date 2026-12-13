import sql from "mssql";
import { getDbPool } from "../config/mssql.config.js";
import { EtiketLogoSqlRepository } from "./etiketLogoSql.repository.js";
import type { DbContext } from "./belgeSql.repository.js";

/**
 * e-Belge görselleri: firmanın e-Fatura / e-Arşiv / e-Döviz / e-Gider belgesine basılan logo, imza ve kaşesi
 * (docs/EBELGE_LOGO_KASE_YOL_HARITASI.md, K5). `TODVZ_FOTOGRAF` tablosunda URUN_TIPI 12 / 13 / 14, URUN_ID 0;
 * her türden tek satır tutulur (yenisi eskisinin yerine). Fiş tasarımının logo / imza görselleri (10 / 11),
 * etiket logoları (9) ve cari belgeleri (20–23) bu sınıfla okunmaz, silinmez.
 */
export const EBELGE_GORSEL_TIPLERI = { LOGO: 12, IMZA: 13, KASE: 14 } as const;
export type EbelgeGorselTuru = keyof typeof EBELGE_GORSEL_TIPLERI;
export const EBELGE_GORSEL_TURLERI = Object.keys(EBELGE_GORSEL_TIPLERI) as EbelgeGorselTuru[];

export interface EbelgeGorselKaydi {
  tur: EbelgeGorselTuru;
  mime: string;
  veri: Buffer;
  boyut: number;
  tarih: string | null;
}

const turAdi = (tip: number): EbelgeGorselTuru | null =>
  (EBELGE_GORSEL_TURLERI.find((t) => EBELGE_GORSEL_TIPLERI[t] === Number(tip)) ?? null);

export class EbelgeGorselSqlRepository {
  private static async pool(ctx?: DbContext) {
    const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
    await EtiketLogoSqlRepository.ensureTables(pool);
    return pool;
  }

  /** Firmanın e-Belge görselleri; her türün en son eklenen satırı. */
  static async listele(ctx?: DbContext): Promise<EbelgeGorselKaydi[]> {
    const pool = await this.pool(ctx);
    const res = await pool.request()
      .input("L", sql.TinyInt, EBELGE_GORSEL_TIPLERI.LOGO)
      .input("I", sql.TinyInt, EBELGE_GORSEL_TIPLERI.IMZA)
      .input("K", sql.TinyInt, EBELGE_GORSEL_TIPLERI.KASE)
      .query(`
        SELECT URUN_TIPI, MIME_TIPI, FOTOGRAF_DATA, EKLEME_ZAMANI
        FROM (
          SELECT URUN_TIPI, MIME_TIPI, FOTOGRAF_DATA, EKLEME_ZAMANI,
                 ROW_NUMBER() OVER (PARTITION BY URUN_TIPI ORDER BY FOTOGRAF_ID DESC) SIRA
          FROM dbo.TODVZ_FOTOGRAF WHERE URUN_TIPI IN (@L, @I, @K) AND URUN_ID = 0
        ) X WHERE SIRA = 1`);
    const sonuc: EbelgeGorselKaydi[] = [];
    for (const r of res.recordset as any[]) {
      const tur = turAdi(r.URUN_TIPI);
      if (!tur || !r.FOTOGRAF_DATA) continue;
      const veri = Buffer.isBuffer(r.FOTOGRAF_DATA) ? r.FOTOGRAF_DATA : Buffer.from(r.FOTOGRAF_DATA);
      sonuc.push({
        tur, veri, boyut: veri.length,
        mime: String(r.MIME_TIPI || "image/png").trim(),
        tarih: r.EKLEME_ZAMANI ? new Date(r.EKLEME_ZAMANI).toISOString() : null,
      });
    }
    return sonuc;
  }

  /** Türün görselini yenisiyle değiştirir (eskiler silinir); tek işlem. */
  static async kaydet(tur: EbelgeGorselTuru, g: { mime: string; veri: Buffer }, kullaniciId: number | null, ctx?: DbContext): Promise<void> {
    const pool = await this.pool(ctx);
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      await new sql.Request(tx)
        .input("TIP", sql.TinyInt, EBELGE_GORSEL_TIPLERI[tur])
        .query(`DELETE FROM dbo.TODVZ_FOTOGRAF WHERE URUN_TIPI = @TIP AND URUN_ID = 0`);
      await new sql.Request(tx)
        .input("TIP", sql.TinyInt, EBELGE_GORSEL_TIPLERI[tur])
        .input("VERI", sql.VarBinary(sql.MAX), g.veri)
        .input("AD", sql.VarChar(255), `EBELGE_${tur}`)
        .input("MIME", sql.VarChar(50), g.mime)
        .input("KUL", sql.Int, kullaniciId)
        .query(`INSERT INTO dbo.TODVZ_FOTOGRAF (URUN_TIPI, URUN_ID, FOTOGRAF_DATA, DOSYA_ADI, MIME_TIPI, VARSAYILAN, EKLEYEN_ID, EKLEME_ZAMANI)
          VALUES (@TIP, 0, @VERI, @AD, @MIME, 0, @KUL, GETDATE())`);
      await tx.commit();
    } catch (e) {
      await tx.rollback().catch(() => undefined);
      throw e;
    }
  }

  /** Türün görselini siler; silinen satır sayısı. */
  static async sil(tur: EbelgeGorselTuru, ctx?: DbContext): Promise<number> {
    const pool = await this.pool(ctx);
    const res = await pool.request()
      .input("TIP", sql.TinyInt, EBELGE_GORSEL_TIPLERI[tur])
      .query(`DELETE FROM dbo.TODVZ_FOTOGRAF WHERE URUN_TIPI = @TIP AND URUN_ID = 0; SELECT @@ROWCOUNT ADET`);
    return Number(res.recordset?.[0]?.ADET ?? 0);
  }
}
