import sql from "mssql";

/**
 * Para silinmeden önce: vezne raporlarına giren ama TODVZ_PARA'ya yabancı anahtarı OLMAYAN bağlantılar (04.12.2026).
 * Fiş, sarraf, cari, kasa, dekont ve transfer satırları anahtarla korunur (silme 547 ile durur); bunlar korunmuyordu ve para silinince
 * Firma Son Durum / Vezne raporlarında kodu ve adı boş ("tanımsız") satır kalıyordu:
 *  - barkodlu altın / özel ürünün vezneden düşülmüş stoğu (STOK_PARA_ID, STOK_MIKTAR > 0),
 *  - perakende fişinin barkodsuz satır stoğu (TODVZ_FATURA_SATIRI.STOK_PARA_ID),
 *  - Vezne İzleme bakiye düzeltmeleri (net tutar sıfır değilse).
 * Engel varsa kullanıcıya gösterilecek metni, yoksa null döner. Kolonu / tablosu olmayan veritabanında o denetim atlanır. Yalnızca SELECT.
 */
export async function paraStokBaglantisiHatasi(pool: sql.ConnectionPool, paraId: number): Promise<string | null> {
  const v = (await pool.request().query(`SELECT
      CASE WHEN COL_LENGTH('dbo.TODVZ_ALTIN_URUN','STOK_PARA_ID') IS NULL OR COL_LENGTH('dbo.TODVZ_ALTIN_URUN','STOK_MIKTAR') IS NULL THEN 0 ELSE 1 END altin,
      CASE WHEN COL_LENGTH('dbo.TODVZ_OZEL_URUN','STOK_PARA_ID') IS NULL OR COL_LENGTH('dbo.TODVZ_OZEL_URUN','STOK_MIKTAR') IS NULL THEN 0 ELSE 1 END ozel,
      CASE WHEN COL_LENGTH('dbo.TODVZ_FATURA_SATIRI','STOK_PARA_ID') IS NULL OR COL_LENGTH('dbo.TODVZ_FATURA_SATIRI','STOK_MIKTAR') IS NULL THEN 0 ELSE 1 END fatura,
      CASE WHEN OBJECT_ID('dbo.TODVZ_VEZNE_BAKIYE_DUZELTME','U') IS NULL THEN 0 ELSE 1 END duzeltme`)).recordset[0] || {};

  const urunParcalari = ([["altin", "ALTIN"], ["ozel", "OZEL"]] as const)
    .filter(([k]) => v[k])
    .map(([, T]) => `SELECT RTRIM(ISNULL(U.GRUP_KODU,''))+'-'+CAST(U.URUN_NO AS varchar(20))+CASE WHEN NULLIF(RTRIM(U.BARKOD),'') IS NULL THEN '' ELSE ' ('+RTRIM(U.BARKOD)+')' END AS ad
      FROM dbo.TODVZ_${T}_URUN U WHERE U.STOK_PARA_ID = @p AND ISNULL(U.STOK_MIKTAR,0) > 0 AND U.STOK_VEZNE_ID IS NOT NULL`);
  if (urunParcalari.length) {
    const urunler = (await pool.request().input("p", sql.Int, paraId).query(`SELECT ad FROM (${urunParcalari.join(" UNION ALL ")}) X ORDER BY ad`)).recordset as { ad: string }[];
    if (urunler.length) {
      const ornek = urunler.slice(0, 3).map((u) => u.ad).join(", ") + (urunler.length > 3 ? ` ve ${urunler.length - 3} ürün daha` : "");
      return `Bu para birimi ${urunler.length} barkodlu ürünün stok parası (${ornek}); ürünlerin stoğu vezneden bu paradan düşülmüş. Para silinirse raporlarda kodsuz satır kalır. Önce bu ürünleri silin ya da başka ayara geçirin.`;
    }
  }
  if (v.fatura) {
    const n = Number((await pool.request().input("p", sql.Int, paraId).query(
      `SELECT COUNT(*) n FROM dbo.TODVZ_FATURA_SATIRI WHERE STOK_PARA_ID = @p AND ISNULL(STOK_MIKTAR,0) <> 0`)).recordset[0]?.n) || 0;
    if (n) return `Bu para birimiyle yapılmış perakende fişi satırları bulunmaktadır (${n} satır). Geçmiş fiş hareketi olan para birimleri silinemez.`;
  }
  if (v.duzeltme) {
    const net = Number((await pool.request().input("p", sql.Int, paraId).query(
      `SELECT ISNULL(SUM(MIKTAR),0) n FROM dbo.TODVZ_VEZNE_BAKIYE_DUZELTME WHERE PARA_ID = @p`)).recordset[0]?.n) || 0;
    if (Math.abs(net) >= 0.00005) {
      return "Bu para biriminin vezne bakiyesi Vezne İzleme'den elle değiştirilmiş. Para silinirse raporlarda kodsuz satır kalır; önce Vezne İzleme'den bakiyeyi sıfırlayın.";
    }
  }
  return null;
}
