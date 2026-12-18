import sql from "mssql";

/**
 * Başka alana aktarılmış fişin e-Belgesi (docs/ALAN_FIS_AKTARIM.md FA3): e-Belge aktarıldığı alandan (R) gider. Kaynak alanda (A)
 * GİB'e ulaşmamış belge e-Belge › Kaynak listesine gelmez, hazırlanmaz, gönderilemez; A'dan önceden gönderilmiş belge A'da görünmeye
 * devam eder (durumu / iptali izlensin), R'de de "gönderildi" sayılır (ebelgeDurumKopya).
 * Aktarılıyor (DURUM 0) olan fiş de son 10 dakikadaysa kilitlidir: aktarım ile A'dan gönderim aynı anda yapılmasın. Yarıda kalmış
 * eski "aktarılıyor" kaydı kilitlemez (sonraki geçişte yeniden işlenir).
 */

/** e-Belge evrak türü → aktarım türü (LKY_FIS_AKTARIM.TUR) */
export const EVRAK_AKTARIM_TURU: Record<number, string> = { 99: "DOVIZ", 0: "SARRAF", 98: "FATURA" };

/** Aynı tabloyu paylaşan aktarım türleri: TODVZ_FATURA'da Perakende (FATURA) ve Ticari (TICARI) fişleri */
const TUR_GRUBU: Record<string, string[]> = { FATURA: ["FATURA", "TICARI"] };
const turKosulu = (tur: string) => `LA.TUR IN (${(TUR_GRUBU[tur] || [tur]).map((t) => `'${t}'`).join(",")})`;

const tabloVar = new WeakMap<object, true>();

/** Göç 063 bu alanda uygulanmış mı (yalnız olumlu sonuç saklanır: göç sonradan uygulanınca yeniden bakılır) */
export async function aktarimTablosuVar(pool: sql.ConnectionPool): Promise<boolean> {
  if (tabloVar.has(pool)) return true;
  const r = await pool.request().query(`SELECT CASE WHEN OBJECT_ID('dbo.LKY_FIS_AKTARIM','U') IS NULL THEN 0 ELSE 1 END AS V`);
  const var_ = Number(r.recordset?.[0]?.V) === 1;
  if (var_) tabloVar.set(pool, true);
  return var_;
}

/** Aktarılmış ya da şu an aktarılmakta olan fişin koşulu (LA: LKY_FIS_AKTARIM) */
const aktarilmisKosulu = `(LA.DURUM=1 OR (LA.DURUM=0 AND LA.TARIH>=DATEADD(MINUTE,-10,GETDATE())))`;

/**
 * Liste süzgeci: fiş başka alana aktarılmamış ya da belgesi bu alandan GİB'e ulaşmış. `gibeUlasmisSql` listenin kendi
 * giden / kaynak kaydı ifadesidir. Göç 063 uygulanmamış alanda boş döner (çağıran `aktarimTablosuVar` ile bakar).
 */
export const aktarilmamisSql = (tur: string, idKolon: string, gibeUlasmisSql: string) =>
  `(NOT EXISTS (SELECT 1 FROM dbo.LKY_FIS_AKTARIM LA WHERE ${turKosulu(tur)} AND LA.KAYNAK_ID=${idKolon} AND ${aktarilmisKosulu}) OR ${gibeUlasmisSql})`;

/** Fiş başka alana aktarılmışsa (ya da aktarılıyorsa) hedef alanın veritabanı adı */
export async function aktarildigiAlan(pool: sql.ConnectionPool, evrakTuru: number, belgeId: number): Promise<{ hedefDb: string; suruyor: boolean } | null> {
  const tur = EVRAK_AKTARIM_TURU[evrakTuru];
  if (!tur || !(await aktarimTablosuVar(pool))) return null;
  const r = await pool
    .request()
    .input("I", sql.Int, belgeId)
    .query(`SELECT TOP 1 LA.HEDEF_DB, LA.DURUM FROM dbo.LKY_FIS_AKTARIM LA WHERE ${turKosulu(tur)} AND LA.KAYNAK_ID=@I AND ${aktarilmisKosulu} ORDER BY LA.DURUM DESC`);
  const x = r.recordset?.[0];
  return x ? { hedefDb: String(x.HEDEF_DB), suruyor: Number(x.DURUM) === 0 } : null;
}
