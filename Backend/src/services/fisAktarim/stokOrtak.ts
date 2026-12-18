import sql from "mssql";

/**
 * Ticari stok belgelerinin ortak denetimleri (docs/ALAN_FIS_AKTARIM.md Faz 6).
 */

const trTarih = (d: Date) => new Date(d.getTime() + 3 * 3600_000).toISOString().slice(0, 10).split("-").reverse().join(".");

/**
 * Onaylı sayım kilidi (Ticari dönem kilidi K7): hedefte belgenin kartlarından birinin, belgenin tarihinden SONRA onaylanmış sayımı
 * varsa belge o sayımın farkını eskitir. Kullanıcıya gösterilecek neden döner (yoksa null).
 */
export async function sayimKilidi(R: sql.ConnectionPool, kartIdler: number[], tarih: Date | null): Promise<string | null> {
  const kartlar = [...new Set(kartIdler.filter((x) => Number.isInteger(x) && x > 0))];
  if (!kartlar.length || !tarih) return null;
  const r = await R.request()
    .input("T", sql.DateTime, tarih)
    .input("X", sql.NVarChar(sql.MAX), kartlar.map((k) => `<i>${k}</i>`).join("")).query(`
      IF OBJECT_ID('dbo.TODVZ_STOK_SAYIM','U') IS NULL SELECT TOP 0 '' AS AD, GETDATE() AS TARIH
      ELSE BEGIN
        DECLARE @xd XML = CAST(@X AS XML);
        SELECT TOP 1 RTRIM(K.AD) AS AD, S.TARIH FROM dbo.TODVZ_STOK_SAYIM S JOIN dbo.TODVZ_STOK_SAYIM_SATIR SS ON SS.SAYIM_ID=S.SAYIM_ID
          JOIN dbo.TODVZ_STOK_KART K ON K.STOK_KART_ID=SS.STOK_KART_ID
        WHERE S.DURUM=1 AND S.TARIH>@T AND SS.STOK_KART_ID IN (SELECT X.i.value('.', 'INT') FROM @xd.nodes('/i') X(i)) ORDER BY S.TARIH DESC
      END`);
  const x = r.recordset?.[0];
  return x ? `"${x.AD}" için hedef alanda ${trTarih(new Date(x.TARIH))} tarihli onaylı sayım var` : null;
}

/** Kaynak alanda bu belgenin stok hareketleri (tür + kimlik): kart → giriş / çıkış (satır numarasıyla) */
export async function stokHareketleri(A: sql.ConnectionPool, belgeTuru: number, belgeId: number) {
  const r = await A.request()
    .input("T", sql.TinyInt, belgeTuru)
    .input("I", sql.Int, belgeId)
    .query(`SELECT STOK_KART_ID, SATIR_NO, GIRIS, CIKIS FROM dbo.TODVZ_STOK_HAREKET WHERE BELGE_TURU=@T AND BELGE_ID=@I`);
  return (r.recordset || []) as { STOK_KART_ID: number; SATIR_NO: number; GIRIS: number; CIKIS: number }[];
}

/** Kaynak alandaki kart kimliklerini hedefe eşler; eşlenemeyen varsa hata metni döner */
export async function kartlariEsle(
  esleme: { stokKart: (id: number | null | undefined) => Promise<number | null> },
  idler: (number | null | undefined)[],
  ad = "Satır"
): Promise<{ map: Map<number, number> } | { neden: string }> {
  const map = new Map<number, number>();
  for (const [i, id] of idler.entries()) {
    const n = Number(id);
    if (!n || map.has(n)) continue;
    const h = await esleme.stokKart(n);
    if (!h) return { neden: `${ad} ${i + 1}: stok kartı kaynak alanda bulunamadı.` };
    map.set(n, h);
  }
  return { map };
}
