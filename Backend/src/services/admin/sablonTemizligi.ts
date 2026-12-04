import sql from "mssql";

/**
 * Şablondan (LIKYA_SABLON) firmaya geçmemesi gereken barkodlu ürün kayıtları (04.12.2026, Firma Son Durum'da "tanımsız -5").
 *
 * Şablon canlı R2016_dvz'den kuruldu ve `TODVZ_ALTIN_URUN` yanlışlıkla "tanım" sayılıp şablonda bırakıldı (docs/sql/LIKYA_SABLON_OLUSTUR.sql).
 * Oysa her satır vezneden stok düşmüş fiziksel bir üründür (STOK_VEZNE_ID / STOK_PARA_ID / STOK_MIKTAR): şablondan açılan her firma, hiç
 * fişi yokken kaynak firmanın deneme ürünleri kadar eksi vezne bakiyesiyle başlıyordu (raporlar ürün tanımını "ayar stoğundan düşüş"
 * hareketi sayar; anlık bakiye tablosu şablonda boş olduğu için Vezne İzleme bunu göstermez). Ürünün parası silinince satır kodsuz kalıyordu.
 *
 * Bu tablolar yeni açılan firmada ve şablonda her zaman boş olmalıdır. Başka tablo bunlara yabancı anahtarla bağlı değildir; perakende fiş
 * satırı ürünü ALTIN_URUN_ID ile gösterir ama şablonda ve yeni firmada fiş yoktur.
 */
export const SABLONDA_BOS_URUN_TABLOLARI = ["TODVZ_ALTIN_URUN", "TODVZ_OZEL_URUN"] as const;

export type UrunTemizligi = { tablo: string; silinen: number }[];

/**
 * Barkodlu ürün tablolarını boşaltır; yalnız silinen satırı olan tabloları döner. YALNIZ şablonda ve şablondan YENİ açılmış firma
 * veritabanında çağrılır (firmanın kendi girdiği ürünleri siler). Düz DELETE: ürün silme yordamı (SODVZ_*_URUN_SIL) stoğu anlık bakiyeye
 * geri eklerdi; şablondan gelen ürünün anlık bakiyede hiç düşüşü olmadığından bu yanlış bir artı bakiye yaratırdı.
 */
export async function sablonUrunleriniTemizle(pool: sql.ConnectionPool): Promise<UrunTemizligi> {
  const sonuc: UrunTemizligi = [];
  for (const tablo of SABLONDA_BOS_URUN_TABLOLARI) {
    const r = await pool.request().query(`
      IF OBJECT_ID(N'dbo.${tablo}', N'U') IS NOT NULL
      BEGIN
        DELETE FROM dbo.${tablo};
        SELECT @@ROWCOUNT AS n;
      END
      ELSE SELECT 0 AS n;`);
    const silinen = Number(r.recordset?.[0]?.n) || 0;
    if (silinen) sonuc.push({ tablo, silinen });
  }
  return sonuc;
}

/** "TODVZ_ALTIN_URUN 5, TODVZ_OZEL_URUN 2" — işlem kaydı ve dağıtım günlüğü için */
export const urunTemizligiMetni = (t: UrunTemizligi): string => t.map((x) => `${x.tablo} ${x.silinen}`).join(", ");
