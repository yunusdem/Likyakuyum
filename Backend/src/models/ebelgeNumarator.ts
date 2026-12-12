import sql from "mssql";
import { getDbPool } from "../config/mssql.config.js";
import { logger } from "../utils/logger.js";
import { FATURA_NO_BICIMI } from "../utils/faturaNo.utils.js";

/**
 * e-Belge serileri ve sayaçları: Ayarlar › Numaratörler (TODVZ_NUMERATOR) — docs/NUMARATOR_YOL_HARITASI.md.
 * Tür numaraları Numaratörler ekranındaki adlarla aynı: 27 e-Fatura, 26 e-Arşiv, 28 e-Gider pusulası, 22 e-İrsaliye
 * (29–36 sarraf alış / satış fişinin kendi seri numarası; burada kullanılmaz).
 */
export type SeriBelgeTuru = "EFatura" | "EArsiv" | "EGider" | "EIrsaliye";
export const EBELGE_NUMARATOR_TURU: Record<SeriBelgeTuru, number> = { EFatura: 27, EArsiv: 26, EGider: 28, EIrsaliye: 22 };
export const SERI_BELGE_TURLERI = Object.keys(EBELGE_NUMARATOR_TURU) as SeriBelgeTuru[];
/** Giden kutusundaki belge türü → seri türü */
const GIDEN_TURU: Record<string, SeriBelgeTuru> = { EFatura: "EFatura", EArsiv: "EArsiv", EGiderPusulasi: "EGider", EIrsaliye: "EIrsaliye" };

type DbBaglam = { dbServer?: string; dbName?: string };
export interface EbelgeNumaratoru {
  belgeTuru: SeriBelgeTuru;
  /** 3 karakter seri */
  seri: string;
  /** Ön ekte yazan yıl; yazmıyorsa null */
  yil: number | null;
  /** Sıradaki numara (TODVZ_NUMERATOR.BASLANGIC) */
  sonraki: number;
}

const buYil = () => Number(new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" }).slice(0, 4));

/** Numaratör ön eki "EFA" ya da "EFA2026"; GİB biçimine uymayan ön ek (ör. "A") e-Belge serisi değildir */
export function numaratorOnekiCoz(onek: unknown): { seri: string; yil: number | null } | null {
  const m = /^([A-Z0-9]{3})(20\d{2})?$/.exec(String(onek ?? "").trim().toUpperCase());
  return m ? { seri: m[1], yil: m[2] ? Number(m[2]) : null } : null;
}

/** O yılın belgesi için numaratörden gelen sıra; ön ek başka yılınsa (yılı geçmiş numaratör) sayaç kullanılmaz */
export const numaratorSirasi = (n: EbelgeNumaratoru | null | undefined, yil: number): number =>
  n && (n.yil ?? buYil()) === yil && n.sonraki > 0 ? n.sonraki : 1;

/**
 * Fişin kayıtta aldığı numara gönderimde aynen kullanılabilir mi: o türün serisi ve yılı, sayaçtan çıkmış (sayaçtan küçük) ve
 * serinin son kullanılan sırasından büyük. Sayaçtan büyük sıra (elle yazılmış ya da hanesi değiştirilmiş) kullanılmaz: GİB
 * sırası oraya sıçrar, sonraki belgeler "sıra küçük" diye reddedilirdi.
 */
export function fisNumarasiUygun(no: string, seri: string, yil: number, sonSira: number, sayac: number): boolean {
  if (!FATURA_NO_BICIMI.test(no) || no.slice(0, 7) !== `${seri}${yil}`) return false;
  const sira = Number(no.slice(7));
  return sira > sonSira && sira < sayac;
}

/** Numara giden kutusunda ya da bir Perakende / Ticari fişte var mı */
export async function ebelgeNumarasiKullanildi(no: string, ctx?: DbBaglam): Promise<boolean> {
  const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
  const r = await pool.request().input("no", sql.VarChar(40), no).query(`
    DECLARE @v bit = 0;
    IF OBJECT_ID('dbo.TODVZ_EBELGE_GIDEN','U') IS NOT NULL
      EXEC sp_executesql N'IF EXISTS(SELECT 1 FROM dbo.TODVZ_EBELGE_GIDEN WHERE BELGE_NO=@no) SET @v=1', N'@no varchar(40), @v bit OUTPUT', @no, @v OUTPUT;
    IF OBJECT_ID('dbo.TODVZ_FATURA','U') IS NOT NULL
      EXEC sp_executesql N'IF EXISTS(SELECT 1 FROM dbo.TODVZ_FATURA WHERE FATURA_NO=@no) SET @v=1', N'@no varchar(40), @v bit OUTPUT', @no, @v OUTPUT;
    SELECT @v V;`);
  return Boolean(r.recordset[0]?.V);
}

/** Tanımlı e-Belge numaratörleri (tür başına bir; yazıcıya özel satır önce) */
export async function ebelgeNumaratorleri(ctx?: DbBaglam): Promise<EbelgeNumaratoru[]> {
  const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
  const r = await pool.request().query(`
    IF OBJECT_ID('dbo.TODVZ_NUMERATOR','U') IS NULL SELECT TOP 0 0 TUR, '' ONEK, 0 BASLANGIC
    ELSE SELECT TUR, ONEK, BASLANGIC FROM dbo.TODVZ_NUMERATOR WHERE TUR IN (${Object.values(EBELGE_NUMARATOR_TURU).join(",")})
      ORDER BY TUR, CASE WHEN YAZICI_ID IS NULL THEN 1 ELSE 0 END, YAZICI_ID`);
  const sonuc: EbelgeNumaratoru[] = [];
  for (const x of r.recordset as any[]) {
    const belgeTuru = SERI_BELGE_TURLERI.find((t) => EBELGE_NUMARATOR_TURU[t] === Number(x.TUR));
    const o = numaratorOnekiCoz(x.ONEK);
    if (!belgeTuru || !o || sonuc.some((s) => s.belgeTuru === belgeTuru)) continue;
    sonuc.push({ belgeTuru, ...o, sonraki: Number(x.BASLANGIC) || 1 });
  }
  return sonuc;
}

/**
 * Giden kutusuna yazılan belgenin numarası kadar numaratörü ilerletir. Yalnız ileri gider ve yalnız aynı serinin satırını
 * değiştirir. Belge bu noktada kayıtlıdır: sayaç yazılamazsa gönderim durmaz (sonraki numara giden kutusundan da hesaplanır).
 */
export async function ebelgeNumaratorIlerlet(gidenTuru: string | null | undefined, belgeNo: string, ctx?: DbBaglam): Promise<void> {
  const tur = GIDEN_TURU[String(gidenTuru || "").trim()];
  const no = String(belgeNo || "").trim().toUpperCase();
  if (!tur || !FATURA_NO_BICIMI.test(no)) return;
  try {
    const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
    await pool.request()
      .input("tur", sql.Int, EBELGE_NUMARATOR_TURU[tur])
      .input("onek", sql.VarChar(7), no.slice(0, 7))
      .input("seri", sql.VarChar(7), Number(no.slice(3, 7)) === buYil() ? no.slice(0, 3) : no.slice(0, 7))
      .input("sonraki", sql.Int, Number(no.slice(7)) + 1)
      .query(`IF OBJECT_ID('dbo.TODVZ_NUMERATOR','U') IS NOT NULL
        UPDATE dbo.TODVZ_NUMERATOR SET BASLANGIC=@sonraki WHERE TUR=@tur AND RTRIM(ONEK) IN (@onek,@seri) AND BASLANGIC<@sonraki`);
  } catch (e: any) {
    logger.warn(`[e-Belge] Numaratör ilerletilemedi (${tur} ${no}): ${e?.message}`);
  }
}

/**
 * Perakende ve Ticari fişin numarası (ikisi de TODVZ_FATURA'da, kayıt işleminin içinde çalışır).
 * Verilen numara boşsa, başka fişte ya da giden kutusunda varsa yeni numara üretilir: numaratör sayacı ile bu serinin fişlerdeki
 * ve giden kutusundaki en büyük sırasının bir fazlasından büyük olanı. Kullanılan numara kadar sayaç ilerler.
 */
const FATURA_NUMARA_URET = `
  DECLARE @KILIT NVARCHAR(60) = N'LKY_FATURA_NO_' + @IN_ONEK;
  DECLARE @KS INT;
  EXEC @KS = sp_getapplock @Resource = @KILIT, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 15000;
  IF @KS < 0 THROW 50010, N'Fatura numarası başka bir kayıt tarafından alınıyor; yeniden deneyin.', 1;
  DECLARE @GEN_NO VARCHAR(50) = NULLIF(LTRIM(RTRIM(@IN_FATURA_NO)), '');
  DECLARE @NUMARATOR BIT = CASE WHEN OBJECT_ID('dbo.TODVZ_NUMERATOR','U') IS NULL THEN 0 ELSE 1 END;
  DECLARE @GIDEN BIT = CASE WHEN OBJECT_ID('dbo.TODVZ_EBELGE_GIDEN','U') IS NULL THEN 0 ELSE 1 END;
  IF @GEN_NO IS NOT NULL AND EXISTS (SELECT 1 FROM dbo.TODVZ_FATURA WHERE FATURA_NO = @GEN_NO AND FATURA_ID <> @IN_FATURA_ID) SET @GEN_NO = NULL;
  -- Sarraf fişine F10'da ayrılmış numara (docs/NUMARATOR_YOL_HARITASI.md §5b)
  DECLARE @SARRAF BIT = CASE WHEN OBJECT_ID('dbo.TODVZ_SARRAF_FISI','U') IS NULL THEN 0 ELSE 1 END;
  IF @GEN_NO IS NOT NULL AND @IN_FATURA_ID = 0 AND @SARRAF = 1
  BEGIN
    IF EXISTS (SELECT 1 FROM dbo.TODVZ_SARRAF_FISI WHERE IRSALIYE_NO = @GEN_NO) SET @GEN_NO = NULL;
  END;
  -- Yeni fiş: numara ekranda dururken Sarraf / e-Banka belgesi aynı seriden gönderilmiş olabilir
  IF @GEN_NO IS NOT NULL AND @IN_FATURA_ID = 0 AND @GIDEN = 1
    EXEC sp_executesql N'IF EXISTS (SELECT 1 FROM dbo.TODVZ_EBELGE_GIDEN WHERE BELGE_NO = @n) SET @n = NULL', N'@n VARCHAR(50) OUTPUT', @n = @GEN_NO OUTPUT;
  IF @GEN_NO IS NULL
  BEGIN
    DECLARE @SAYAC INT = 1, @SON INT = 0;
    IF @NUMARATOR = 1
      SELECT TOP 1 @SAYAC = ISNULL(NULLIF(BASLANGIC, 0), 1) FROM dbo.TODVZ_NUMERATOR WITH (UPDLOCK)
        WHERE TUR = @IN_TUR AND RTRIM(ONEK) IN (@IN_ONEK, @IN_SERI) ORDER BY CASE WHEN YAZICI_ID IS NULL THEN 1 ELSE 0 END, YAZICI_ID;
    SELECT @SON = ISNULL(MAX(TRY_CAST(RIGHT(RTRIM(FATURA_NO), 9) AS INT)), 0) FROM dbo.TODVZ_FATURA
      WHERE LEN(FATURA_NO) = 16 AND LEFT(FATURA_NO, 7) = @IN_ONEK AND FATURA_ID <> @IN_FATURA_ID;
    IF @GIDEN = 1
      EXEC sp_executesql N'SELECT @s = CASE WHEN MAX(TRY_CAST(RIGHT(RTRIM(BELGE_NO), 9) AS INT)) > @s THEN MAX(TRY_CAST(RIGHT(RTRIM(BELGE_NO), 9) AS INT)) ELSE @s END
        FROM dbo.TODVZ_EBELGE_GIDEN WHERE LEN(BELGE_NO) = 16 AND LEFT(BELGE_NO, 7) = @o', N'@s INT OUTPUT, @o VARCHAR(7)', @s = @SON OUTPUT, @o = @IN_ONEK;
    IF @SAYAC IS NULL OR @SAYAC < @SON + 1 SET @SAYAC = @SON + 1;
    SET @GEN_NO = @IN_ONEK + RIGHT(REPLICATE('0', 9) + CAST(@SAYAC AS VARCHAR(10)), 9);
    IF @SARRAF = 1 WHILE EXISTS (SELECT 1 FROM dbo.TODVZ_SARRAF_FISI WHERE IRSALIYE_NO = @GEN_NO)
    BEGIN
      SET @SAYAC = @SAYAC + 1;
      SET @GEN_NO = @IN_ONEK + RIGHT(REPLICATE('0', 9) + CAST(@SAYAC AS VARCHAR(10)), 9);
    END;
  END;
  -- Yalnız kullanılan serinin sayacı, yalnız ileri
  DECLARE @SIRA INT = CASE WHEN LEN(@GEN_NO) = 16 AND LEFT(@GEN_NO, 7) = @IN_ONEK THEN TRY_CAST(RIGHT(@GEN_NO, 9) AS INT) END;
  IF @NUMARATOR = 1 AND @SIRA IS NOT NULL
    UPDATE dbo.TODVZ_NUMERATOR SET BASLANGIC = @SIRA + 1 WHERE TUR = @IN_TUR AND RTRIM(ONEK) IN (@IN_ONEK, @IN_SERI) AND BASLANGIC < @SIRA + 1;
  SELECT @GEN_NO AS GENERATED_FATURA_NO;`;

export async function faturaNumarasiUret(
  istek: sql.Request,
  g: { faturaId: number; faturaNo: string | null; belgeTuru: SeriBelgeTuru; seri: string; tarih: Date }
): Promise<string> {
  const yil = (Number.isNaN(g.tarih.getTime()) ? new Date() : g.tarih).getFullYear();
  const onek = `${g.seri}${yil}`;
  const r = await istek
    .input("IN_FATURA_ID", sql.Int, g.faturaId || 0)
    .input("IN_FATURA_NO", sql.VarChar(50), g.faturaNo || null)
    .input("IN_TUR", sql.Int, EBELGE_NUMARATOR_TURU[g.belgeTuru])
    .input("IN_ONEK", sql.VarChar(7), onek)
    // Yılı yazılmamış ön ek ("EFA") bu yılın sayacıdır
    .input("IN_SERI", sql.VarChar(7), yil === buYil() ? g.seri : onek)
    .query(FATURA_NUMARA_URET);
  return String(r.recordset?.[0]?.GENERATED_FATURA_NO || "").trim();
}

/**
 * Sarraf fişinin F10'daki asıl numarası (docs/NUMARATOR_YOL_HARITASI.md §5b): fiş kaydedilmeden hemen önce ayrılır, sayaç ilerler.
 * Fişin numarası bu serideyse, sayaçtan çıkmışsa ve hâlâ gönderilebilecek sıradaysa değişmez.
 */
const SARRAF_NUMARA_AYIR = `
  SET XACT_ABORT ON;
  BEGIN TRAN;
  DECLARE @KILIT NVARCHAR(60) = N'LKY_FATURA_NO_' + @ONEK;
  DECLARE @KS INT;
  EXEC @KS = sp_getapplock @Resource = @KILIT, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 15000;
  IF @KS < 0 THROW 50010, N'Belge numarası başka bir kayıt tarafından alınıyor; yeniden deneyin.', 1;
  DECLARE @SAYAC INT = NULL, @SON INT = 0, @GIDENSON INT = 0, @NO VARCHAR(16) = NULL, @AYRILDI BIT = 0;
  IF OBJECT_ID('dbo.TODVZ_NUMERATOR','U') IS NOT NULL
    SELECT TOP 1 @SAYAC = ISNULL(NULLIF(BASLANGIC, 0), 1) FROM dbo.TODVZ_NUMERATOR WITH (UPDLOCK)
      WHERE TUR = @TUR AND RTRIM(ONEK) IN (@ONEK, @SERI) ORDER BY CASE WHEN YAZICI_ID IS NULL THEN 1 ELSE 0 END, YAZICI_ID;
  IF OBJECT_ID('dbo.TODVZ_EBELGE_GIDEN','U') IS NOT NULL
    EXEC sp_executesql N'SELECT @s = ISNULL(MAX(TRY_CAST(RIGHT(RTRIM(BELGE_NO), 9) AS INT)), 0) FROM dbo.TODVZ_EBELGE_GIDEN WHERE LEN(BELGE_NO) = 16 AND LEFT(BELGE_NO, 7) = @o',
      N'@s INT OUTPUT, @o VARCHAR(7)', @s = @GIDENSON OUTPUT, @o = @ONEK;
  IF @ICESON > @GIDENSON SET @GIDENSON = @ICESON;
  IF OBJECT_ID('dbo.TODVZ_FATURA','U') IS NOT NULL
    EXEC sp_executesql N'SELECT @s = ISNULL(MAX(TRY_CAST(RIGHT(RTRIM(FATURA_NO), 9) AS INT)), 0) FROM dbo.TODVZ_FATURA WHERE LEN(FATURA_NO) = 16 AND LEFT(FATURA_NO, 7) = @o',
      N'@s INT OUTPUT, @o VARCHAR(7)', @s = @SON OUTPUT, @o = @ONEK;
  DECLARE @VSIRA INT = CASE WHEN LEN(@VERILEN) = 16 AND LEFT(@VERILEN, 7) = @ONEK THEN TRY_CAST(RIGHT(@VERILEN, 9) AS INT) END;
  -- Numaratör tanımlı değilse yalnız fişin kendi kayıtlı numarası korunur
  IF @VSIRA > @GIDENSON
    AND (@VSIRA < @SAYAC OR (@SAYAC IS NULL AND @VSIRA < 100000000 AND EXISTS (SELECT 1 FROM dbo.TODVZ_SARRAF_FISI WHERE SARRAF_FISI_ID = @FIS AND IRSALIYE_NO = @VERILEN)))
    AND NOT EXISTS (SELECT 1 FROM dbo.TODVZ_SARRAF_FISI WHERE IRSALIYE_NO = @VERILEN AND SARRAF_FISI_ID <> @FIS)
  BEGIN
    SET @NO = @VERILEN;
    IF OBJECT_ID('dbo.TODVZ_FATURA','U') IS NOT NULL
      EXEC sp_executesql N'IF EXISTS (SELECT 1 FROM dbo.TODVZ_FATURA WHERE FATURA_NO = @n) SET @n = NULL', N'@n VARCHAR(16) OUTPUT', @n = @NO OUTPUT;
  END;
  IF @NO IS NULL
  BEGIN
    IF @GIDENSON > @SON SET @SON = @GIDENSON;
    DECLARE @SIRA INT = CASE WHEN ISNULL(@SAYAC, 1) > @SON + 1 THEN ISNULL(@SAYAC, 1) ELSE @SON + 1 END;
    SET @NO = @ONEK + RIGHT(REPLICATE('0', 9) + CAST(@SIRA AS VARCHAR(10)), 9);
    WHILE EXISTS (SELECT 1 FROM dbo.TODVZ_SARRAF_FISI WHERE IRSALIYE_NO = @NO AND SARRAF_FISI_ID <> @FIS)
    BEGIN
      SET @SIRA = @SIRA + 1;
      SET @NO = @ONEK + RIGHT(REPLICATE('0', 9) + CAST(@SIRA AS VARCHAR(10)), 9);
    END;
    IF @SAYAC IS NOT NULL
      UPDATE dbo.TODVZ_NUMERATOR SET BASLANGIC = @SIRA + 1 WHERE TUR = @TUR AND RTRIM(ONEK) IN (@ONEK, @SERI) AND BASLANGIC < @SIRA + 1;
    SET @AYRILDI = 1;
  END;
  COMMIT;
  SELECT @NO NO, @AYRILDI AYRILDI;`;

export async function sarrafNumarasiAyir(
  g: { fisId: number | null; verilen: string | null; belgeTuru: SeriBelgeTuru; seri: string; yil: number; iceSon: number },
  ctx?: DbBaglam
): Promise<{ no: string; ayrildi: boolean }> {
  const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
  const onek = `${g.seri}${g.yil}`;
  const r = await pool.request()
    .input("FIS", sql.Int, g.fisId || 0)
    .input("VERILEN", sql.VarChar(20), String(g.verilen || "").trim().toUpperCase() || null)
    .input("TUR", sql.Int, EBELGE_NUMARATOR_TURU[g.belgeTuru])
    .input("ONEK", sql.VarChar(7), onek)
    .input("SERI", sql.VarChar(7), g.yil === buYil() ? g.seri : onek)
    .input("ICESON", sql.Int, Math.max(0, Math.trunc(g.iceSon) || 0))
    .query(SARRAF_NUMARA_AYIR);
  const x = r.recordset?.[0];
  return { no: String(x?.NO || "").trim(), ayrildi: Boolean(x?.AYRILDI) };
}

/** Fiş kaydedilemediyse ayrılan numara geri verilir (arada başka numara alınmadıysa) */
export async function sarrafNumarasiGeriVer(belgeTuru: SeriBelgeTuru, no: string, ctx?: DbBaglam): Promise<void> {
  if (!FATURA_NO_BICIMI.test(no)) return;
  const sira = Number(no.slice(7));
  try {
    const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
    await pool.request().input("tur", sql.Int, EBELGE_NUMARATOR_TURU[belgeTuru]).input("sira", sql.Int, sira)
      .input("onek", sql.VarChar(7), no.slice(0, 7)).input("seri", sql.VarChar(7), Number(no.slice(3, 7)) === buYil() ? no.slice(0, 3) : no.slice(0, 7))
      .query(`IF OBJECT_ID('dbo.TODVZ_NUMERATOR','U') IS NOT NULL
        UPDATE dbo.TODVZ_NUMERATOR SET BASLANGIC=@sira WHERE TUR=@tur AND RTRIM(ONEK) IN (@onek,@seri) AND BASLANGIC=@sira+1`);
  } catch (e: any) {
    logger.warn(`[e-Belge] Ayrılan sarraf numarası geri verilemedi (${no}): ${e?.message}`);
  }
}
