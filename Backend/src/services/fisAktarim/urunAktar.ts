import sql from "mssql";
import { logger } from "../../utils/logger.js";
import { satirEkle } from "./fisAktarimOrtak.js";
import { CalismaBaglami } from "./fisAktarimTur.js";

/**
 * Barkodlu ürün kartı (TODVZ_ALTIN_URUN / TODVZ_OZEL_URUN) aktarılan fişin hedef alanında (docs/ALAN_FIS_AKTARIM.md FA10).
 * Ürün R'de barkoduyla bulunur. Yoksa kartı A'dan kopyalanır: kart açılırken olduğu gibi stoğu (STOK_MIKTAR) R'deki veznenin
 * stoğundan düşer, satıldı işaretini fişin kaydı koyar. R'de zaten satılmış ürünü satan fiş aktarılmaz (aynı ürün iki kez satılmasın).
 */

type UrunTablosu = { tablo: "TODVZ_ALTIN_URUN" | "TODVZ_OZEL_URUN"; id: "ALTIN_URUN_ID" | "OZEL_URUN_ID" };
const ALTIN: UrunTablosu = { tablo: "TODVZ_ALTIN_URUN", id: "ALTIN_URUN_ID" };
const OZEL: UrunTablosu = { tablo: "TODVZ_OZEL_URUN", id: "OZEL_URUN_ID" };

const tabloVar = async (pool: sql.ConnectionPool, tablo: string) =>
  Number((await pool.request().query(`SELECT CASE WHEN OBJECT_ID('dbo.${tablo}','U') IS NULL THEN 0 ELSE 1 END AS V`)).recordset?.[0]?.V) === 1;

const barkodIle = async (pool: sql.ConnectionPool, t: UrunTablosu, barkod: string): Promise<any | null> => {
  if (!barkod || !(await tabloVar(pool, t.tablo))) return null;
  const r = await pool.request().input("B", sql.VarChar(50), barkod).query(`SELECT TOP 1 * FROM dbo.${t.tablo} WHERE LTRIM(RTRIM(BARKOD))=@B ORDER BY ${t.id}`);
  return r.recordset?.[0] ?? null;
};

export async function barkodluUrunHedefte(
  c: CalismaBaglami,
  satir: { altinUrunId: number | null; barkod: string | null },
  satis: boolean
): Promise<{ altinUrunId: number | null } | { neden: string }> {
  const { kaynakPool: A, hedefPool: R, esleme } = c;

  // Kaynaktaki kart
  let t: UrunTablosu | null = null;
  let kaynak: any = null;
  if (satir.altinUrunId && (await tabloVar(A, ALTIN.tablo))) {
    kaynak = (await A.request().input("I", sql.Int, satir.altinUrunId).query(`SELECT * FROM dbo.TODVZ_ALTIN_URUN WHERE ALTIN_URUN_ID=@I`)).recordset?.[0] ?? null;
    if (kaynak) t = ALTIN;
  }
  if (!kaynak && satir.barkod) {
    kaynak = await barkodIle(A, ALTIN, satir.barkod);
    if (kaynak) t = ALTIN;
    else {
      kaynak = await barkodIle(A, OZEL, satir.barkod);
      if (kaynak) t = OZEL;
    }
  }
  const barkod = String(kaynak?.BARKOD ?? satir.barkod ?? "").trim();
  if (!barkod) return { neden: "barkodlu ürünün barkodu yok; aktarılamaz." };

  // Hedefte aynı barkod
  const tablolar = t ? [t] : [ALTIN, OZEL];
  for (const h of tablolar) {
    const hedef = await barkodIle(R, h, barkod);
    if (!hedef) continue;
    if (satis && hedef.SATILDI) return { neden: `barkodlu ürün (${barkod}) hedef alanda satılmış; fiş aktarılmaz.` };
    return { altinUrunId: h === ALTIN ? Number(hedef.ALTIN_URUN_ID) : null };
  }
  if (!kaynak || !t) {
    // Kart A'da da yok (silinmiş): fiş barkoduyla aktarılır, ürün işareti yazılmaz
    logger.warn(`[Fiş aktarımı] Barkodlu ürün ${barkod} iki alanda da bulunamadı; satır barkoduyla aktarılıyor.`);
    return { altinUrunId: null };
  }
  if (!(await tabloVar(R, t.tablo))) return { neden: `barkodlu ürün tablosu (${t.tablo}) hedef alanda yok.` };

  // Kartı kopyala: tanımlar eşlenir; stok R'deki veznenin stoğundan düşer (kart açılırkenki gibi), satıldı işaretini fiş koyar
  // Kart doğrudan yazılır: 0 kimlikli vezne (Ana Kasa) de geçerli
  const vezneId = kaynak.VEZNE_ID != null ? await esleme.vezne(kaynak.VEZNE_ID) : null;
  const stokVezne = kaynak.STOK_VEZNE_ID != null ? await esleme.vezne(kaynak.STOK_VEZNE_ID) : null;
  const stokPara = kaynak.STOK_PARA_ID ? await esleme.para(kaynak.STOK_PARA_ID) : null;
  if ((Number(kaynak.STOK_VEZNE_ID) > 0 && stokVezne == null) || (kaynak.STOK_PARA_ID && !stokPara)) {
    return { neden: `barkodlu ürünün (${barkod}) stok veznesi / parası kaynak alanda bulunamadı.` };
  }
  const kullanici = (await esleme.kullanici(kaynak.EKLEYEN_ID)) ?? c.hedefKullaniciId;
  const stok = Number(kaynak.STOK_MIKTAR) || 0;
  const tx = new sql.Transaction(R);
  await tx.begin();
  let yeniId: number | null;
  try {
    yeniId = await satirEkle(
      R,
      t.tablo,
      kaynak,
      {
        VEZNE_ID: vezneId,
        STOK_VEZNE_ID: stokVezne,
        STOK_PARA_ID: stokPara,
        EKLEYEN_ID: kullanici,
        GUNCELLEYEN_ID: kullanici,
        SATILDI: satis ? 0 : 1,
        MENU_ID: null,
      },
      tx
    );
    if (stokVezne != null && stokPara && stok > 0 && !kaynak.KONSINYE) {
      await new sql.Request(tx).input("V", sql.Int, stokVezne).input("P", sql.Int, stokPara).input("M", sql.Float, stok).query(`
        IF EXISTS (SELECT 1 FROM dbo.TODVZ_VEZNE_BAKIYE WHERE VEZNE_ID=@V AND PARA_ID=@P)
          UPDATE dbo.TODVZ_VEZNE_BAKIYE SET MIKTAR = MIKTAR - @M WHERE VEZNE_ID=@V AND PARA_ID=@P;
        ELSE
          INSERT INTO dbo.TODVZ_VEZNE_BAKIYE (VEZNE_ID, PARA_ID, MIKTAR) VALUES (@V, @P, -@M);`);
    }
    await tx.commit();
  } catch (err) {
    await tx.rollback().catch(() => undefined);
    throw err;
  }
  esleme.kopyalanan.push(`${t.tablo}:${barkod}`);
  logger.info(`[Fiş aktarımı] Barkodlu ürün ${barkod} hedef alana kopyalandı (${yeniId}).`);
  return { altinUrunId: t === ALTIN ? yeniId : null };
}
