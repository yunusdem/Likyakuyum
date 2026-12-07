import sql from "mssql";
import { STOK_RESIM_TIPI } from "../../models/ticariStokSql.repository.js";

/**
 * Ürün görseli (docs/TICARI_ADISYON_YOL_HARITASI.md §17 İ1): stok kartının ilk resmi (TODVZ_URUN_RESIM TIP 2). Masa ekranı, garson
 * telefonu ve misafir siparişi görseli bu kimlikle (sürüm) ister; görsel değişince kimlik değişir, eski adres önbellekte kalır.
 */
export async function kartGorselSurumleri(pool: sql.ConnectionPool | sql.Transaction): Promise<Map<number, number>> {
  const m = new Map<number, number>();
  const r = await new sql.Request(pool as any).input("T", sql.TinyInt, STOK_RESIM_TIPI).query(`
    IF OBJECT_ID('dbo.TODVZ_URUN_RESIM', 'U') IS NOT NULL
      SELECT ISLEM_ID, MIN(RESIM_ID) AS RESIM_ID FROM dbo.TODVZ_URUN_RESIM WHERE TIP = @T AND ISLEM_ID IS NOT NULL GROUP BY ISLEM_ID`);
  for (const x of r.recordset || []) m.set(Number(x.ISLEM_ID), Number(x.RESIM_ID));
  return m;
}

/** Görsel adresindeki kart kimliği ve sürüm (?v=); geçersiz kimlik null (404 verilir) */
export function gorselIstegi(idHam: unknown, vHam: unknown): { id: number; surum: number | null } | null {
  const id = Number(idHam);
  if (!Number.isInteger(id) || id <= 0 || id > 2_147_483_647) return null;
  const v = vHam === undefined || vHam === null || vHam === "" ? null : Number(vHam);
  return { id, surum: v !== null && Number.isInteger(v) && v > 0 && v <= 2_147_483_647 ? v : null };
}
