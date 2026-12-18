import sql from "mssql";
import { GAYRI_RESMI_DIZAYN_TIPI } from "../../models/ebelgeKaynak.repository.js";
import { logger } from "../../utils/logger.js";
import { CalismaBaglami } from "./fisAktarimTur.js";

/**
 * Numaratör ileri alma (docs/ALAN_FIS_AKTARIM.md FA14, §4.11). Kopyalar kaynaktaki numarasıyla yazılır; hedefte bundan sonra kesilen
 * belge numarayı kaldığı yerden sürdürmeli: kopyalanan numaraları (ve kaynağın o seriden verdiği, henüz gelmemiş numaraları) yeniden
 * vermemeli, arada numara atlamamalı.
 *
 * Eski programdan gelen eş alanlarda numaratör tetikleyicilerle ortaktır (iki alanın sayacı aynı); orada yapılacak bir şey yoktur.
 * Tetikleyicisi olmayan (ya da sayaçları ayrışmış) eşlerde hedefin sayacı kaynağın gerisinde kalır: döviz fişinin belge no'su
 * (e-Döviz) sayaçtan çakışma denetimsiz alınır, sonraki fiş kopyalanmış bir numarayı yeniden alır. Bu işlev hedefin sayacını
 * kaynağınkine çeker:
 *  - Yalnız ileri, iki yönde: hedefin sayacı geride ise kaynağınkine, kaynağınki geride ise (hedef kopyaya yeni numara verdi ya da
 *    kendi belgesini kesti) hedefinkine eşitlenir. Hiçbir sayaç geri alınmaz.
 *  - Yalnız aynı seri: aynı tür + yazıcı, aynı ön ek / uzunluk / sıfır doldurma. Ön eki farklı seri ayrı seridir.
 *  - Yalnız aktarılan belgelerin serisi: seri kaynağın aktarılacak (gayri resmi olmayan) döviz / sarraf / perakende / ticari
 *    belgelerinde kullanılıyorsa. Hedefin kendi gayri resmi serisi kaynağınkiyle aynı ön eki taşısa da ileri alınmaz (numarası yanardı).
 *  - Tür 10–13 (vezne transferi, dekont…) eski programın tetikleyicisinde de ortak değildir: kopya hedefin kendi sırasından numara alır.
 *  - Yazılan alanın numaratör tetikleyicisi üçüncü bir alana yazıyorsa (ya da tanımı okunamıyorsa) dokunulmaz: tetikleyici o alanın
 *    sayacını geri çekebilirdi. Öbür alana yazan tetikleyici varsa değer öbür alandan aynı cümlede kilitlenerek okunur (UPDLOCK):
 *    tetikleyici oraya oranın o anki değerini yazar; okuma ile yazma arasında numara verilip sayacın geri çekilmesi olmaz.
 */

const ORTAK_OLMAYAN_TURLER = [10, 11, 12, 13];

interface NumaratorSatiri {
  TUR: number;
  Y: number;
  ONEK: string;
  BASLANGIC: number;
  UZUNLUK: number;
  Z: number;
  BITIS: number | null;
}

const satirlariOku = async (p: sql.ConnectionPool): Promise<NumaratorSatiri[]> =>
  (
    await p.request().query(`
      IF OBJECT_ID('dbo.TODVZ_NUMERATOR','U') IS NULL SELECT TOP 0 0 AS TUR
      ELSE SELECT TUR, ISNULL(YAZICI_ID,0) AS Y, RTRIM(ISNULL(ONEK,'')) AS ONEK, CAST(ISNULL(BASLANGIC,1) AS BIGINT) AS BASLANGIC,
        ISNULL(UZUNLUK,0) AS UZUNLUK, CAST(ISNULL(ONUNE_SIFIR_KOY,1) AS INT) AS Z, CAST(BITIS AS BIGINT) AS BITIS FROM dbo.TODVZ_NUMERATOR`)
  ).recordset.map((x: any) => ({ ...x, BASLANGIC: Number(x.BASLANGIC), BITIS: x.BITIS == null ? null : Number(x.BITIS), ONEK: String(x.ONEK) }));

/** Aynı seri: tür + yazıcı + ön ek + uzunluk + sıfır doldurma (bitiş sınırı numaranın biçimini değiştirmez) */
const anahtar = (s: NumaratorSatiri) => `${s.TUR}|${s.Y}|${s.ONEK}|${s.UZUNLUK}|${s.Z}`;

/**
 * Bu seriden numara taşıyan, aktarılacak (gayri resmi olmayan) belge var mı (kaynakta). Numara: ön ek + yalnız rakam, uzunluk
 * tanımlıysa o uzunlukta. Her tablo ayrı sp_executesql ile (kolonu olmayan eski şemada toplu derleme hatası olmasın).
 */
const SERI_KULLANIMI = (() => {
  const uyar = (kolon: string) => `(LEN(RTRIM(${kolon})) > @L AND (@U = 0 OR LEN(RTRIM(${kolon})) = @U)
      AND LEFT(RTRIM(${kolon}), @L) COLLATE Latin1_General_BIN = @O COLLATE Latin1_General_BIN
      AND SUBSTRING(RTRIM(${kolon}), @L + 1, 60) NOT LIKE '%[^0-9]%')`;
  const tablo = (ad: string, kolonlar: string[]) => {
    const ic = `IF EXISTS (SELECT 1 FROM dbo.${ad} F WHERE NOT EXISTS (SELECT 1 FROM dbo.TODVZ_ISTATISTIK GRI WHERE GRI.ISTATISTIK_ID=F.ISTATISTIK_ID AND GRI.FIS_DIZAYN_TIPI=${GAYRI_RESMI_DIZAYN_TIPI})
        AND (${kolonlar.map((k) => uyar(`F.${k}`)).join(" OR ")})) SET @v = 1`.replace(/'/g, "''");
    return `
    IF @V = 0 AND OBJECT_ID('dbo.${ad}','U') IS NOT NULL AND COL_LENGTH('dbo.${ad}','ISTATISTIK_ID') IS NOT NULL
      ${kolonlar.map((k) => `AND COL_LENGTH('dbo.${ad}','${k}') IS NOT NULL`).join(" ")}
      EXEC sp_executesql N'${ic}', N'@v BIT OUTPUT, @O VARCHAR(50), @L INT, @U INT', @v = @V OUTPUT, @O = @O, @L = @L, @U = @U;`;
  };
  return `
    DECLARE @L INT = LEN(@O), @V BIT = 0;${tablo("TODVZ_FIS", ["SERI_NO", "BELGE_NO"])}${tablo("TODVZ_SARRAF_FISI", ["FIS_NO", "IRSALIYE_NO"])}${tablo("TODVZ_FATURA", ["FATURA_NO"])}
    SELECT @V AS V;`;
})();

/**
 * Hedefin numaratör güncelleme tetikleyicileri: kaynaktan başka bir alana yazan (ya da tanımı okunamayan) varsa engel; kaynağa yazan
 * varsa `kaynagaYazar` (güncelleme kaynaktaki satırı kilitleyerek yapılır).
 */
async function tetikDurumu(R: sql.ConnectionPool, kaynakDb: string): Promise<{ engel: string | null; kaynagaYazar: boolean }> {
  // R: yazılacak alan; kaynakDb: öbür alan (yalnız ona yazan tetikleyici kabul)
  let kaynagaYazar = false;
  const r = await R.request().query(`
    SELECT T.name AS AD, OBJECT_DEFINITION(T.object_id) AS TANIM FROM sys.triggers T
    WHERE T.parent_id = OBJECT_ID('dbo.TODVZ_NUMERATOR') AND T.is_disabled = 0
      AND EXISTS (SELECT 1 FROM sys.trigger_events E WHERE E.object_id = T.object_id AND E.type_desc = 'UPDATE')`);
  for (const t of r.recordset || []) {
    const tanim: string | null = t.TANIM ?? null;
    if (tanim == null) return { engel: `numaratör tetikleyicisi (${t.AD}) şifreli, nereye yazdığı okunamıyor`, kaynagaYazar };
    const yazilan = [...tanim.matchAll(/\[?([A-Za-z0-9_$#@.-]+?)\]?\s*\.\s*\[?dbo\]?\s*\.\s*\[?TODVZ_NUMERATOR\b/gi)].map((m) => m[1].toLowerCase());
    const baska = yazilan.filter((ad) => ad !== kaynakDb.toLowerCase());
    if (baska.length) return { engel: `numaratör tetikleyicisi (${t.AD}) başka bir alana (${[...new Set(baska)].join(", ")}) yazıyor`, kaynagaYazar };
    if (yazilan.length) kaynagaYazar = true;
  }
  return { engel: null, kaynagaYazar };
}

export interface NumaratorSonucu {
  /** İleri alınan seriler: "R TUR 14 DAA2026: 120 → 19895" */
  ilerletilen: string[];
  /** İleri alınamadıysa nedeni (aktarım sürer) */
  uyari?: string;
}

/** Bir alanın sayacını öbür alanın değerine ileri alır (yalnız küçükse). Öbür alana yazan tetikleyici varsa öbür satır kilitlenir. */
async function ileriAl(
  yazilan: sql.ConnectionPool,
  digerDb: string,
  r: NumaratorSatiri,
  hedefDeger: number,
  digereYazar: boolean
): Promise<number | null> {
  const istek = yazilan.request().input("T", sql.Int, r.TUR).input("Y", sql.Int, r.Y).input("O", sql.VarChar(50), r.ONEK).input("B", sql.BigInt, hedefDeger);
  const kosul = `N.TUR=@T AND ISNULL(N.YAZICI_ID,0)=@Y AND RTRIM(ISNULL(N.ONEK,'')) COLLATE Latin1_General_BIN = @O COLLATE Latin1_General_BIN`;
  const u = digereYazar
    ? await istek.query(`SET XACT_ABORT ON; BEGIN TRAN;
        DECLARE @YENI BIGINT, @ADET INT;
        UPDATE N SET BASLANGIC = K.BASLANGIC, @YENI = K.BASLANGIC
        FROM dbo.TODVZ_NUMERATOR N
          JOIN [${digerDb.replace(/]/g, "]]")}].dbo.TODVZ_NUMERATOR K WITH (UPDLOCK, HOLDLOCK)
            ON K.TUR = N.TUR AND ISNULL(K.YAZICI_ID,0) = ISNULL(N.YAZICI_ID,0)
            AND RTRIM(ISNULL(K.ONEK,'')) COLLATE Latin1_General_BIN = RTRIM(ISNULL(N.ONEK,'')) COLLATE Latin1_General_BIN
        WHERE ${kosul} AND N.BASLANGIC < K.BASLANGIC;
        SET @ADET = @@ROWCOUNT;
        COMMIT;
        SELECT @ADET AS ADET, @YENI AS YENI;`)
    : await istek.query(`UPDATE N SET BASLANGIC=@B FROM dbo.TODVZ_NUMERATOR N WHERE ${kosul} AND N.BASLANGIC < @B; SELECT @@ROWCOUNT AS ADET, @B AS YENI;`);
  const yeni = u.recordset?.[0]?.YENI;
  return Number(u.recordset?.[0]?.ADET) > 0 && yeni != null ? Number(yeni) : null;
}

/**
 * Kaynak ile hedefin ortak serilerinde sayaçları birbirine çeker, yalnız ileri: geride kalan öndekine eşitlenir.
 *  - Hedef geride: kopyalanan numaralar hedefte yeniden verilmesin.
 *  - Kaynak geride (hedef kopyaya yeni numara verdi ya da kendi belgesini kesti): kaynağın sonraki belgesi hedefte kullanılmış
 *    numarayı almasın (aktarımda çakışıp onay beklemesin). Kaynağa yalnız sayaç yazılır; fiş aktarılmaz (FA8 değişmez).
 */
/** Eşitlemenin gerektirdiği bağlam: iki alanın bağlantısı ve adı (aktarım bağlamı ya da ters yön geçişi) */
export type NumaratorBaglami = Pick<CalismaBaglami, "kaynakPool" | "hedefPool"> & { kaynak: { dbName: string }; hedef: { dbName: string } };

export async function numaratorIleriAl(c: NumaratorBaglami): Promise<NumaratorSonucu> {
  const sonuc: NumaratorSonucu = { ilerletilen: [] };
  const { kaynakPool: A, hedefPool: R } = c;
  const [aSatir, rSatir] = await Promise.all([satirlariOku(A), satirlariOku(R)]);
  if (!aSatir.length || !rSatir.length) return sonuc;
  const kaynakta = new Map<string, NumaratorSatiri>();
  for (const s of aSatir) if (!kaynakta.has(anahtar(s))) kaynakta.set(anahtar(s), s);

  const adaylar = rSatir
    .filter((s) => !ORTAK_OLMAYAN_TURLER.includes(Number(s.TUR)) && s.ONEK.length > 0)
    .map((s) => ({ r: s, a: kaynakta.get(anahtar(s)) }))
    .filter((x): x is { r: NumaratorSatiri; a: NumaratorSatiri } => !!x.a && x.a.BASLANGIC !== x.r.BASLANGIC);
  if (!adaylar.length) return sonuc;

  const kullanilan = new Map<string, boolean>();
  const seriKullaniliyor = async (s: NumaratorSatiri) => {
    const k = `${s.ONEK}|${s.UZUNLUK}`;
    if (!kullanilan.has(k)) {
      const v = await A.request().input("O", sql.VarChar(50), s.ONEK).input("U", sql.Int, s.UZUNLUK || 0).query(SERI_KULLANIMI);
      kullanilan.set(k, Number(v.recordset?.[0]?.V) === 1);
    }
    return kullanilan.get(k)!;
  };
  const ilerletilecek: typeof adaylar = [];
  for (const x of adaylar) if (await seriKullaniliyor(x.a)) ilerletilecek.push(x);
  if (!ilerletilecek.length) return sonuc;

  const hatalar: string[] = [];
  const engeller: string[] = [];
  const yonler = [
    { ad: "hedefin", kisa: "R", yazilan: R, yazilanDb: c.hedef.dbName, digerDb: c.kaynak.dbName, liste: ilerletilecek.filter((x) => x.a.BASLANGIC > x.r.BASLANGIC) },
    { ad: "kaynağın", kisa: "A", yazilan: A, yazilanDb: c.kaynak.dbName, digerDb: c.hedef.dbName, liste: ilerletilecek.filter((x) => x.r.BASLANGIC > x.a.BASLANGIC) },
  ];
  for (const y of yonler) {
    if (!y.liste.length) continue;
    const { engel, kaynagaYazar } = await tetikDurumu(y.yazilan, y.digerDb);
    if (engel) {
      engeller.push(`${y.ad} numaratörü ileri alınmadı: ${engel}`);
      continue;
    }
    for (const { r, a } of y.liste) {
      const once = y.kisa === "R" ? r : a;
      const hedefDeger = y.kisa === "R" ? a.BASLANGIC : r.BASLANGIC;
      try {
        const yeni = await ileriAl(y.yazilan, y.digerDb, once, hedefDeger, kaynagaYazar);
        if (yeni != null) sonuc.ilerletilen.push(`${y.kisa} TUR ${r.TUR} ${r.ONEK}: ${once.BASLANGIC} → ${yeni}`);
      } catch (err: any) {
        hatalar.push(`${y.kisa} TUR ${r.TUR} ${r.ONEK}: ${err?.message || err}`);
      }
    }
  }
  if (sonuc.ilerletilen.length) {
    logger.info(`[Fiş aktarımı] ${c.kaynak.dbName} ↔ ${c.hedef.dbName}: numaratörler eşitlendi (${sonuc.ilerletilen.join("; ")}).`);
  }
  const sorun = [...engeller, ...(hatalar.length ? [`numaratör ileri alınamadı (${hatalar.join("; ")})`] : [])];
  if (sorun.length) {
    sonuc.uyari = `${sorun.join("; ")}. Sonraki belgede numara çakışabilir; Numaratörler ekranından kontrol edin.`;
    logger.warn(`[Fiş aktarımı] ${c.kaynak.dbName} ↔ ${c.hedef.dbName}: ${sonuc.uyari}`);
  }
  return sonuc;
}

/**
 * Kayıt işlevinin kopyaya verip aktarımın kaynaktaki numarayla değiştirdiği GİB numarası (perakende / ticari: R'nin seri tanımı A'nın
 * numarasını "başka türün numarası" sayıp yeni numara vermiş olabilir) geri verilir: numara hiçbir belgede yoksa ve sayaç o numaradan
 * sonra ilerlemediyse sayaç bir geri alınır. Numara yanmaz, seride boşluk kalmaz. Serinin uygulama kilidiyle (FATURA_NUMARA_URET gibi).
 */
export async function verilenNumarayiGeriAl(R: sql.ConnectionPool, no: string): Promise<boolean> {
  const n = String(no || "").trim().toUpperCase();
  if (!/^[A-Z0-9]{3}\d{4}\d{9}$/.test(n)) return false;
  const sira = Number(n.slice(7));
  const yil = Number(n.slice(3, 7));
  const buYil = Number(new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" }).slice(0, 4));
  const r = await R.request()
    .input("NO", sql.VarChar(16), n)
    .input("SIRA", sql.Int, sira)
    .input("ONEK", sql.VarChar(7), n.slice(0, 7))
    .input("SERI", sql.VarChar(7), yil === buYil ? n.slice(0, 3) : n.slice(0, 7)).query(`
      SET XACT_ABORT ON; BEGIN TRAN;
      DECLARE @KILIT NVARCHAR(60) = N'LKY_FATURA_NO_' + @ONEK, @KS INT, @ADET INT = 0;
      EXEC @KS = sp_getapplock @Resource = @KILIT, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 15000;
      IF @KS >= 0 AND OBJECT_ID('dbo.TODVZ_NUMERATOR','U') IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM dbo.TODVZ_FATURA WHERE RTRIM(FATURA_NO) = @NO)
        AND (OBJECT_ID('dbo.TODVZ_SARRAF_FISI','U') IS NULL OR NOT EXISTS (SELECT 1 FROM dbo.TODVZ_SARRAF_FISI WHERE RTRIM(IRSALIYE_NO) = @NO))
      BEGIN
        DECLARE @GIDENDE BIT = 0;
        IF OBJECT_ID('dbo.TODVZ_EBELGE_GIDEN','U') IS NOT NULL
          EXEC sp_executesql N'IF EXISTS (SELECT 1 FROM dbo.TODVZ_EBELGE_GIDEN WHERE RTRIM(BELGE_NO) = @n) SET @g = 1', N'@n VARCHAR(16), @g BIT OUTPUT', @n = @NO, @g = @GIDENDE OUTPUT;
        IF @GIDENDE = 0
        BEGIN
          UPDATE dbo.TODVZ_NUMERATOR SET BASLANGIC = @SIRA
          WHERE TUR IN (${[22, 26, 27, 28].join(", ")}) AND RTRIM(ONEK) IN (@ONEK, @SERI) AND BASLANGIC = @SIRA + 1;
          SET @ADET = @@ROWCOUNT;
        END;
      END;
      COMMIT;
      SELECT @ADET AS ADET;`);
  return Number(r.recordset?.[0]?.ADET) > 0;
}
