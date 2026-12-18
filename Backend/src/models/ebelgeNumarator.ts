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
 * Fişin numarası bu serideyse, sayaçtan çıkmışsa ve hâlâ gönderilebilecek sıradaysa değişmez. Değişmiyorsa sebebi de döner;
 * düzeltmede (`@KESIN`) yeni numara ayrılmaz, kayıt sebebiyle reddedilir (§5f).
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
  -- Verilen numara neden korunamıyor (ilk tutan sebep; NULL → korunur)
  DECLARE @NEDEN VARCHAR(10) = NULL, @DIGER VARCHAR(50) = NULL;
  IF @VERILEN IS NOT NULL AND @VSIRA IS NULL SET @NEDEN = 'SERI';
  IF @NEDEN IS NULL AND @VSIRA IS NOT NULL AND OBJECT_ID('dbo.TODVZ_EBELGE_GIDEN','U') IS NOT NULL
  BEGIN
    EXEC sp_executesql N'SELECT TOP 1 @d = RTRIM(ISNULL(GONDERIM_DURUMU, ''?'')) FROM dbo.TODVZ_EBELGE_GIDEN WHERE BELGE_NO = @n
      ORDER BY CASE WHEN GONDERIM_DURUMU = ''HATA'' THEN 1 ELSE 0 END', N'@d VARCHAR(50) OUTPUT, @n VARCHAR(16)', @d = @DIGER OUTPUT, @n = @VERILEN;
    IF @DIGER IS NOT NULL SET @NEDEN = 'GIDEN';
  END;
  IF @NEDEN IS NULL AND @VSIRA IS NOT NULL
    SELECT TOP 1 @NEDEN = 'FIS', @DIGER = RTRIM(ISNULL(FIS_NO, '')) FROM dbo.TODVZ_SARRAF_FISI WHERE IRSALIYE_NO = @VERILEN AND SARRAF_FISI_ID <> @FIS;
  IF @NEDEN IS NULL AND @VSIRA IS NOT NULL AND OBJECT_ID('dbo.TODVZ_FATURA','U') IS NOT NULL
  BEGIN
    EXEC sp_executesql N'SELECT TOP 1 @d = RTRIM(FATURA_NO) FROM dbo.TODVZ_FATURA WHERE FATURA_NO = @n', N'@d VARCHAR(50) OUTPUT, @n VARCHAR(16)', @d = @DIGER OUTPUT, @n = @VERILEN;
    IF @DIGER IS NOT NULL SET @NEDEN = 'FATURA';
  END;
  IF @NEDEN IS NULL AND @VSIRA <= @GIDENSON SET @NEDEN = 'SIRA';
  -- Numaratör tanımlı değilse yalnız fişin kendi kayıtlı numarası korunur
  IF @NEDEN IS NULL AND @VSIRA IS NOT NULL
    AND NOT (@VSIRA < @SAYAC OR (@SAYAC IS NULL AND @VSIRA < 100000000 AND EXISTS (SELECT 1 FROM dbo.TODVZ_SARRAF_FISI WHERE SARRAF_FISI_ID = @FIS AND IRSALIYE_NO = @VERILEN)))
    SET @NEDEN = 'SAYAC';
  IF @VSIRA IS NOT NULL AND @NEDEN IS NULL SET @NO = @VERILEN;
  -- Kesin: verilen numara korunamıyorsa yeni numara ayrılmaz, sebep döner (Sarraf fişi düzeltmesi, §5f)
  IF @NO IS NULL AND (@KESIN = 0 OR @VERILEN IS NULL)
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
  SELECT @NO NO, @AYRILDI AYRILDI, @NEDEN NEDEN, @GIDENSON GIDENSON, @SAYAC SAYAC, @DIGER DIGER;`;

/**
 * Verilen numaranın korunamama sebebi: SERI (bu seri + yıl değil), GIDEN (giden kutusunda; `diger` durumu), SIRA (GİB'e gitmiş son
 * numaradan büyük değil; `gidenSon`), SAYAC (numaratörden henüz çıkmamış; `sayac`), FIS (başka sarraf fişinde; `diger` seri no),
 * FATURA (Perakende / Ticari fişte).
 */
export type SarrafNumaraNedeni = "SERI" | "GIDEN" | "SIRA" | "SAYAC" | "FIS" | "FATURA";

/**
 * `kesin`: verilen numara korunamıyorsa yeni numara ayrılmaz, `no` boş ve `neden` dolu döner (Sarraf fişi düzeltmesi;
 * docs/NUMARATOR_YOL_HARITASI.md §5f). Kesin değilse eskisi gibi seri sonundan yeni numara ayrılır.
 */
export async function sarrafNumarasiAyir(
  g: { fisId: number | null; verilen: string | null; belgeTuru: SeriBelgeTuru; seri: string; yil: number; iceSon: number; kesin?: boolean },
  ctx?: DbBaglam
): Promise<{ no: string; ayrildi: boolean; neden: SarrafNumaraNedeni | null; gidenSon: number; sayac: number | null; diger: string }> {
  const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
  const onek = `${g.seri}${g.yil}`;
  const r = await pool.request()
    .input("FIS", sql.Int, g.fisId || 0)
    .input("VERILEN", sql.VarChar(20), String(g.verilen || "").trim().toUpperCase() || null)
    .input("TUR", sql.Int, EBELGE_NUMARATOR_TURU[g.belgeTuru])
    .input("ONEK", sql.VarChar(7), onek)
    .input("SERI", sql.VarChar(7), g.yil === buYil() ? g.seri : onek)
    .input("ICESON", sql.Int, Math.max(0, Math.trunc(g.iceSon) || 0))
    .input("KESIN", sql.Bit, g.kesin ? 1 : 0)
    .query(SARRAF_NUMARA_AYIR);
  const x = r.recordset?.[0];
  return {
    no: String(x?.NO || "").trim(),
    ayrildi: Boolean(x?.AYRILDI),
    neden: (String(x?.NEDEN || "").trim() || null) as SarrafNumaraNedeni | null,
    gidenSon: Number(x?.GIDENSON) || 0,
    sayac: x?.SAYAC == null ? null : Number(x.SAYAC),
    diger: String(x?.DIGER || "").trim(),
  };
}

/**
 * Silinen fişin GİB numarasının boşluğu kapatılır (docs/NUMARATOR_YOL_HARITASI.md §5d): numara serinin GİB'e gitmiş son sırasından
 * büyükse, aynı seride daha büyük numaralı, gönderilmemiş Sarraf (IRSALIYE_NO) ve Perakende / Ticari (FATURA_NO) fişlerin numarası
 * birer geri kayar, numaratör sayacı bir geri alınır. Fiş silindikten sonra, F10 numara ayırmasıyla aynı kilitle çalışır.
 * GİB'e gitmiş son sıra: giden kutusu (her durum: reddedilen numara da ICE'de kalır), Kaynak'ta gönderilmiş / süren kayıt, önceki
 * entegratörden devir ve `disSon` (ICE'nin son numarası; alınamadıysa 0).
 */
const SERI_BOSLUGU_KAPAT = `
  SET XACT_ABORT ON;
  BEGIN TRAN;
  DECLARE @KILIT NVARCHAR(60) = N'LKY_FATURA_NO_' + @ONEK;
  DECLARE @KS INT;
  EXEC @KS = sp_getapplock @Resource = @KILIT, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 15000;
  IF @KS < 0 THROW 50010, N'Belge numarası başka bir kayıt tarafından alınıyor; yeniden deneyin.', 1;
  DECLARE @SONUC VARCHAR(30) = 'KAYDIRILDI', @G INT = CASE WHEN @DISSON > 0 THEN @DISSON ELSE 0 END, @s INT;
  DECLARE @GIDEN BIT = CASE WHEN OBJECT_ID('dbo.TODVZ_EBELGE_GIDEN','U') IS NULL THEN 0 ELSE 1 END;
  DECLARE @KAYNAK BIT = CASE WHEN OBJECT_ID('dbo.TODVZ_EBELGE_KAYNAK','U') IS NULL THEN 0 ELSE 1 END;
  DECLARE @FATURA BIT = CASE WHEN OBJECT_ID('dbo.TODVZ_FATURA','U') IS NULL THEN 0 ELSE 1 END;
  DECLARE @NUMARATOR BIT = CASE WHEN OBJECT_ID('dbo.TODVZ_NUMERATOR','U') IS NULL THEN 0 ELSE 1 END;

  -- Sayaç en başta bir geri alınır, kaydırılmazsa sonda geri verilir. Satır bu işlem bitene kadar kilitli kalır: F1 kaydının
  -- numaratör yordamı (uygulama kilidi almaz) sayacı kaydırmadan sonraki haliyle okur; sayacı ilerletip henüz kaydedilmemiş bir
  -- kayıt varsa önce onun bitmesi beklenir ve fişi kayacaklar arasına girer.
  DECLARE @SAYAC TABLE (YAZICI_ID INT NULL, TUR INT NOT NULL, ONEK VARCHAR(50) COLLATE DATABASE_DEFAULT NULL);
  IF @NUMARATOR = 1
    UPDATE dbo.TODVZ_NUMERATOR SET BASLANGIC = BASLANGIC - 1
    OUTPUT inserted.YAZICI_ID, inserted.TUR, inserted.ONEK INTO @SAYAC
    WHERE TUR IN (@TUR_EFATURA, @TUR_EARSIV, @TUR_EGIDER) AND RTRIM(ONEK) IN (@ONEK, @SERI) AND BASLANGIC > @N;

  IF @GIDEN = 1
  BEGIN
    SET @s = NULL;
    EXEC sp_executesql N'SELECT @s = MAX(TRY_CAST(RIGHT(RTRIM(BELGE_NO), 9) AS INT)) FROM dbo.TODVZ_EBELGE_GIDEN
      WHERE LEN(BELGE_NO) = 16 AND LEFT(BELGE_NO, 7) = @o', N'@s INT OUTPUT, @o VARCHAR(7)', @s = @s OUTPUT, @o = @ONEK;
    IF @s > @G SET @G = @s;
  END;
  IF @KAYNAK = 1
  BEGIN
    SET @s = NULL;
    EXEC sp_executesql N'SELECT @s = MAX(TRY_CAST(RIGHT(RTRIM(BELGE_NO), 9) AS INT)) FROM dbo.TODVZ_EBELGE_KAYNAK
      WHERE LEN(BELGE_NO) = 16 AND LEFT(BELGE_NO, 7) = @o AND DURUM NOT IN (''GONDERILMEDI'', ''HATA'', ''ESKI_DONEM'')',
      N'@s INT OUTPUT, @o VARCHAR(7)', @s = @s OUTPUT, @o = @ONEK;
    IF @s > @G SET @G = @s;
  END;
  IF OBJECT_ID('dbo.TODVZ_EBELGE_SERI_DEVIR','U') IS NOT NULL
  BEGIN
    SET @s = NULL;
    EXEC sp_executesql N'SELECT @s = MAX(SON_SIRA) FROM dbo.TODVZ_EBELGE_SERI_DEVIR WHERE SERI = LEFT(@o, 3) AND YIL = CAST(RIGHT(@o, 4) AS INT)',
      N'@s INT OUTPUT, @o VARCHAR(7)', @s = @s OUTPUT, @o = @ONEK;
    IF @s > @G SET @G = @s;
  END;
  IF @N <= @G SET @SONUC = 'GIB_SIRASI';

  -- Silinen numara başka bir fişte de duruyorsa boşluk yoktur
  IF @SONUC = 'KAYDIRILDI' AND EXISTS (SELECT 1 FROM dbo.TODVZ_SARRAF_FISI WHERE RTRIM(IRSALIYE_NO) = @NO) SET @SONUC = 'NUMARA_KULLANIMDA';
  IF @SONUC = 'KAYDIRILDI' AND @FATURA = 1
    EXEC sp_executesql N'IF EXISTS (SELECT 1 FROM dbo.TODVZ_FATURA WHERE RTRIM(FATURA_NO) = @no) SET @r = ''NUMARA_KULLANIMDA''',
      N'@no VARCHAR(16), @r VARCHAR(30) OUTPUT', @no = @NO, @r = @SONUC OUTPUT;
  -- Alan geçişinde fiş aktarımı (docs/ALAN_FIS_AKTARIM.md §4.12): silinen fiş başka alana aktarılmışsa (numarası orada duruyor) ya da
  -- başka alandan aktarılmış bir kopyaysa (aslı numarasıyla kaynak alanda duruyor) numara kaydırılmaz
  IF @SONUC = 'KAYDIRILDI' AND @SILINEN_ID > 0 AND OBJECT_ID('dbo.LKY_FIS_AKTARIM','U') IS NOT NULL
    EXEC sp_executesql N'IF EXISTS (SELECT 1 FROM dbo.LKY_FIS_AKTARIM WHERE KAYNAK_ID = @i AND (DURUM IN (0, 1) OR HEDEF_ID IS NOT NULL)
        AND TUR IN (CASE @t WHEN ''S'' THEN ''SARRAF'' ELSE ''FATURA'' END, CASE @t WHEN ''S'' THEN ''SARRAF'' ELSE ''TICARI'' END))
      SET @r = ''AKTARILMIS_FIS''', N'@i INT, @t CHAR(1), @r VARCHAR(30) OUTPUT', @i = @SILINEN_ID, @t = @SILINEN_TUR, @r = @SONUC OUTPUT;
  IF @SONUC = 'KAYDIRILDI' AND @SILINEN_ID > 0 AND OBJECT_ID('dbo.LKY_FIS_AKTARIM_GELEN','U') IS NOT NULL
    EXEC sp_executesql N'IF EXISTS (SELECT 1 FROM dbo.LKY_FIS_AKTARIM_GELEN WHERE HEDEF_ID = @i
        AND TUR IN (CASE @t WHEN ''S'' THEN ''SARRAF'' ELSE ''FATURA'' END, CASE @t WHEN ''S'' THEN ''SARRAF'' ELSE ''TICARI'' END))
      SET @r = ''AKTARILMIS_FIS''', N'@i INT, @t CHAR(1), @r VARCHAR(30) OUTPUT', @i = @SILINEN_ID, @t = @SILINEN_TUR, @r = @SONUC OUTPUT;

  -- Kayacak fişler: aynı seride, silinen numaradan büyük, ilk hanesi 0 olan (F1'in Fiş Dizayn Tipi numarası değil) GİB numaraları
  -- Metin kolonları firma veritabanının harf düzeninde (canlıda tempdb SQL_Latin1: karşılaştırmada "collation conflict" olmasın)
  CREATE TABLE #KAYAN (TUR CHAR(1) COLLATE DATABASE_DEFAULT NOT NULL, ID INT NOT NULL,
    ESKI VARCHAR(16) COLLATE DATABASE_DEFAULT NOT NULL, YENI VARCHAR(16) COLLATE DATABASE_DEFAULT NULL);
  IF @SONUC = 'KAYDIRILDI'
  BEGIN
    INSERT #KAYAN (TUR, ID, ESKI)
      SELECT 'S', SARRAF_FISI_ID, RTRIM(IRSALIYE_NO) FROM dbo.TODVZ_SARRAF_FISI WITH (UPDLOCK)
      WHERE LEN(IRSALIYE_NO) = 16 AND LEFT(IRSALIYE_NO, 7) = @ONEK AND SUBSTRING(IRSALIYE_NO, 8, 1) = '0'
        AND TRY_CAST(RIGHT(RTRIM(IRSALIYE_NO), 9) AS INT) > @N;
    IF @FATURA = 1
      EXEC sp_executesql N'INSERT #KAYAN (TUR, ID, ESKI)
        SELECT ''F'', FATURA_ID, RTRIM(FATURA_NO) FROM dbo.TODVZ_FATURA WITH (UPDLOCK)
        WHERE LEN(FATURA_NO) = 16 AND LEFT(FATURA_NO, 7) = @o AND SUBSTRING(FATURA_NO, 8, 1) = ''0''
          AND TRY_CAST(RIGHT(RTRIM(FATURA_NO), 9) AS INT) > @n', N'@o VARCHAR(7), @n INT', @o = @ONEK, @n = @N;
    -- Kayacak fişlerden biri başka alana aktarılmış ya da başka alandan aktarılmış bir kopyaysa kaydırılmaz: iki alandaki numarası ayrışırdı
    IF OBJECT_ID('dbo.LKY_FIS_AKTARIM','U') IS NOT NULL
      EXEC sp_executesql N'IF EXISTS (SELECT 1 FROM #KAYAN K JOIN dbo.LKY_FIS_AKTARIM L ON L.KAYNAK_ID = K.ID
          AND L.TUR IN (CASE K.TUR WHEN ''S'' THEN ''SARRAF'' ELSE ''FATURA'' END, CASE K.TUR WHEN ''S'' THEN ''SARRAF'' ELSE ''TICARI'' END)
          WHERE L.DURUM IN (0, 1) OR L.HEDEF_ID IS NOT NULL)
        SET @r = ''AKTARILMIS_FIS''', N'@r VARCHAR(30) OUTPUT', @r = @SONUC OUTPUT;
    IF @SONUC = 'KAYDIRILDI' AND OBJECT_ID('dbo.LKY_FIS_AKTARIM_GELEN','U') IS NOT NULL
      EXEC sp_executesql N'IF EXISTS (SELECT 1 FROM #KAYAN K JOIN dbo.LKY_FIS_AKTARIM_GELEN G ON G.HEDEF_ID = K.ID
          AND G.TUR IN (CASE K.TUR WHEN ''S'' THEN ''SARRAF'' ELSE ''FATURA'' END, CASE K.TUR WHEN ''S'' THEN ''SARRAF'' ELSE ''TICARI'' END))
        SET @r = ''AKTARILMIS_FIS''', N'@r VARCHAR(30) OUTPUT', @r = @SONUC OUTPUT;
    -- Kayacak fişlerden biri gönderilmiş ya da gönderiliyor görünüyorsa (numarası gönderimde değişmiş olabilir) kaydırılmaz
    IF @GIDEN = 1 AND @SONUC = 'KAYDIRILDI'
      EXEC sp_executesql N'IF EXISTS (SELECT 1 FROM #KAYAN K JOIN dbo.TODVZ_EBELGE_GIDEN G
          ON G.KAYNAK_FIS_ID LIKE CASE K.TUR WHEN ''S'' THEN ''0:'' ELSE ''98:'' END + CAST(K.ID AS VARCHAR(12)) + '':%''
        WHERE G.GONDERIM_DURUMU IN (''GONDERILDI'',''KUYRUKTA'',''GONDERILIYOR'',''BELIRSIZ'',''ONAYLANIYOR'',''IPTAL_EDILIYOR'',''IPTAL_BELIRSIZ'',''IPTAL''))
        SET @r = ''GONDERILMIS_FIS''', N'@r VARCHAR(30) OUTPUT', @r = @SONUC OUTPUT;
    IF @KAYNAK = 1 AND @SONUC = 'KAYDIRILDI'
      EXEC sp_executesql N'IF EXISTS (SELECT 1 FROM #KAYAN K JOIN dbo.TODVZ_EBELGE_KAYNAK R
          ON R.ANAHTAR LIKE CASE K.TUR WHEN ''S'' THEN ''0:'' ELSE ''98:'' END + CAST(K.ID AS VARCHAR(12)) + '':%''
        WHERE R.DURUM NOT IN (''GONDERILMEDI'', ''HATA'', ''ESKI_DONEM''))
        SET @r = ''GONDERILMIS_FIS''', N'@r VARCHAR(30) OUTPUT', @r = @SONUC OUTPUT;
  END;

  IF @SONUC = 'KAYDIRILDI'
  BEGIN
    UPDATE #KAYAN SET YENI = @ONEK + RIGHT(REPLICATE('0', 9) + CAST(TRY_CAST(RIGHT(ESKI, 9) AS INT) - 1 AS VARCHAR(10)), 9);
    UPDATE S SET IRSALIYE_NO = K.YENI FROM dbo.TODVZ_SARRAF_FISI S JOIN #KAYAN K ON K.TUR = 'S' AND K.ID = S.SARRAF_FISI_ID;
    IF @FATURA = 1
      EXEC sp_executesql N'UPDATE F SET FATURA_NO = K.YENI FROM dbo.TODVZ_FATURA F JOIN #KAYAN K ON K.TUR = ''F'' AND K.ID = F.FATURA_ID';
    -- Perakende işçilik kasa kaydı fişe açıklamadaki fatura no ile bağlı ("Perakende Fişi İşçilik - Fatura No: <no>")
    IF OBJECT_ID('dbo.TODVZ_HESAP_HAREKETI','U') IS NOT NULL
      EXEC sp_executesql N'UPDATE H SET ACIKLAMA = LEFT(H.ACIKLAMA, LEN(H.ACIKLAMA) - 16) + K.YENI
        FROM dbo.TODVZ_HESAP_HAREKETI H JOIN #KAYAN K ON K.TUR = ''F'' AND H.ACIKLAMA LIKE ''Perakende Fi%lik - Fatura No: '' + K.ESKI';
    -- Gönderilmemiş / reddedilmiş Kaynak kaydının belge no'su
    IF @KAYNAK = 1
      EXEC sp_executesql N'UPDATE R SET BELGE_NO = K.YENI FROM dbo.TODVZ_EBELGE_KAYNAK R
        JOIN #KAYAN K ON R.ANAHTAR LIKE CASE K.TUR WHEN ''S'' THEN ''0:'' ELSE ''98:'' END + CAST(K.ID AS VARCHAR(12)) + '':%''
        WHERE RTRIM(R.BELGE_NO) = K.ESKI AND R.DURUM IN (''GONDERILMEDI'', ''HATA'')';
    -- POS kaydına yazılmış belge no (fişin eski numarasıysa)
    IF OBJECT_ID('dbo.TODVZ_POS_ISLEM','U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_POS_ISLEM', 'BELGE_NO') IS NOT NULL
      EXEC sp_executesql N'UPDATE P SET BELGE_NO = K.YENI FROM dbo.TODVZ_POS_ISLEM P
        JOIN #KAYAN K ON P.BELGE_ID = K.ID AND P.BELGE_TURU = CASE K.TUR WHEN ''S'' THEN ''sarraf'' ELSE ''perakende'' END
        WHERE RTRIM(P.BELGE_NO) = K.ESKI';
  END
  ELSE IF @NUMARATOR = 1
    -- Kaydırılmadı: baştaki geri alma geri verilir
    UPDATE N SET BASLANGIC = N.BASLANGIC + 1 FROM dbo.TODVZ_NUMERATOR N
    JOIN @SAYAC S ON S.TUR = N.TUR AND ISNULL(S.YAZICI_ID, -1) = ISNULL(N.YAZICI_ID, -1) AND ISNULL(S.ONEK, '') = ISNULL(N.ONEK, '');
  COMMIT;
  SELECT @SONUC SONUC, @G GIB_SON;
  SELECT TUR, ID, ESKI, YENI FROM #KAYAN WHERE YENI IS NOT NULL ORDER BY ESKI, TUR, ID;
  DROP TABLE #KAYAN;`;

export type SeriBoslukSonucu = "KAYDIRILDI" | "GIB_SIRASI" | "NUMARA_KULLANIMDA" | "GONDERILMIS_FIS" | "AKTARILMIS_FIS";
export interface SeriBoslukKapatma {
  sonuc: SeriBoslukSonucu;
  /** Serinin GİB'e gitmiş son sırası */
  gibSon: number;
  kayanlar: { tur: "sarraf" | "fatura"; id: number; eski: string; yeni: string }[];
}

export async function seriBoslugunuKapat(
  no: string,
  disSon: number,
  ctx?: DbBaglam,
  silinen?: { tur: "S" | "F"; id: number }
): Promise<SeriBoslukKapatma> {
  const temiz = String(no || "").trim().toUpperCase();
  if (!FATURA_NO_BICIMI.test(temiz) || temiz[7] !== "0") throw new Error(`GİB numarası değil: ${no}`);
  const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
  const r = await pool.request()
    .input("NO", sql.VarChar(16), temiz)
    .input("N", sql.Int, Number(temiz.slice(7)))
    .input("ONEK", sql.VarChar(7), temiz.slice(0, 7))
    // Yılı yazılmamış ön ek ("EAR") bu yılın sayacıdır
    .input("SERI", sql.VarChar(7), Number(temiz.slice(3, 7)) === buYil() ? temiz.slice(0, 3) : temiz.slice(0, 7))
    .input("DISSON", sql.Int, Math.max(0, Math.trunc(disSon) || 0))
    .input("SILINEN_ID", sql.Int, silinen?.id ?? 0)
    .input("SILINEN_TUR", sql.Char(1), silinen?.tur ?? "S")
    .input("TUR_EFATURA", sql.Int, EBELGE_NUMARATOR_TURU.EFatura)
    .input("TUR_EARSIV", sql.Int, EBELGE_NUMARATOR_TURU.EArsiv)
    .input("TUR_EGIDER", sql.Int, EBELGE_NUMARATOR_TURU.EGider)
    .query(SERI_BOSLUGU_KAPAT);
  const sets = r.recordsets as any[];
  const bas = sets[0]?.[0] || {};
  return {
    sonuc: String(bas.SONUC || "GIB_SIRASI") as SeriBoslukSonucu,
    gibSon: Number(bas.GIB_SON) || 0,
    kayanlar: (sets[1] || []).map((x: any) => ({
      tur: x.TUR === "S" ? "sarraf" : "fatura",
      id: Number(x.ID),
      eski: String(x.ESKI || "").trim(),
      yeni: String(x.YENI || "").trim(),
    })),
  };
}

/**
 * Fiş kaydedilemediyse ayrılan numara geri verilir (arada başka numara alınmadıysa). Geri verildiyse true; false ise sayaç ilerlemiş
 * (araya Perakende / Ticari numarası girdi) ya da sayaç yok: çağıran boşluğu kaydırmayla kapatır (docs/NUMARA_BOSLUGU_VE_ASKIDAKI_BELGE.md NB3).
 */
export async function sarrafNumarasiGeriVer(belgeTuru: SeriBelgeTuru, no: string, ctx?: DbBaglam): Promise<boolean> {
  if (!FATURA_NO_BICIMI.test(no)) return false;
  const sira = Number(no.slice(7));
  try {
    const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
    const r = await pool.request().input("tur", sql.Int, EBELGE_NUMARATOR_TURU[belgeTuru]).input("sira", sql.Int, sira)
      .input("onek", sql.VarChar(7), no.slice(0, 7)).input("seri", sql.VarChar(7), Number(no.slice(3, 7)) === buYil() ? no.slice(0, 3) : no.slice(0, 7))
      .query(`IF OBJECT_ID('dbo.TODVZ_NUMERATOR','U') IS NOT NULL
        UPDATE dbo.TODVZ_NUMERATOR SET BASLANGIC=@sira WHERE TUR=@tur AND RTRIM(ONEK) IN (@onek,@seri) AND BASLANGIC=@sira+1`);
    return (r.rowsAffected ?? []).some((n) => n > 0);
  } catch (e: any) {
    logger.warn(`[e-Belge] Ayrılan sarraf numarası geri verilemedi (${no}): ${e?.message}`);
    return false;
  }
}
