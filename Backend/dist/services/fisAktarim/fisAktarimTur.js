import sql from "mssql";
import { kisalt } from "./fisAktarimOrtak.js";
/**
 * Açık küme (#ACIK): kaynak tablonun kimlikleri − sonuçlanmış eşlemeler − karşı alandan gelmiş kopyalar.
 * Sonuçlanmış: aktarılmış (1) hiç gelmez; bu çalışmada uyarı (2) ya da onay bekleyen (3) olan da gelmez. Zorla çalışmasında
 * yalnız bu çalışmada onay bekleyenler gelir. EXCEPT iki dar taramayla çalışır, fiş başına arama yapmaz: 24 bin fişlik alanda
 * aktarılacak fiş yokken geçiş beklemesi bu sayede kısadır. @TUR, @H (hedef db), @BAS, @Z bağlanır; sorgu sonunda #ACIK silinir.
 */
export const acikKume = (tablo, idKolon) => `
SET NOCOUNT ON;
IF OBJECT_ID('tempdb..#ACIK') IS NOT NULL DROP TABLE #ACIK;
CREATE TABLE #ACIK (ID INT NOT NULL PRIMARY KEY);
IF @Z = 0
  INSERT INTO #ACIK (ID)
  SELECT ${idKolon} FROM ${tablo}
  EXCEPT SELECT LA.KAYNAK_ID FROM dbo.LKY_FIS_AKTARIM LA
         WHERE LA.TUR=@TUR AND LA.HEDEF_DB=@H AND (LA.DURUM=1 OR (LA.DURUM IN (2,3) AND LA.TARIH>=@BAS))
  EXCEPT SELECT LG.HEDEF_ID FROM dbo.LKY_FIS_AKTARIM_GELEN LG WHERE LG.TUR=@TUR AND LG.KAYNAK_DB=@H;
ELSE
  INSERT INTO #ACIK (ID)
  SELECT LA.KAYNAK_ID FROM dbo.LKY_FIS_AKTARIM LA WHERE LA.TUR=@TUR AND LA.HEDEF_DB=@H AND LA.DURUM=3 AND LA.TARIH>=@BAS
  EXCEPT SELECT LG.HEDEF_ID FROM dbo.LKY_FIS_AKTARIM_GELEN LG WHERE LG.TUR=@TUR AND LG.KAYNAK_DB=@H;
`;
export const adayIstegi = (c, tur) => c.kaynakPool
    .request()
    .input("TUR", sql.VarChar(20), tur)
    .input("H", sql.NVarChar(128), c.hedef.dbName)
    .input("BAS", sql.DateTime, c.baslangic)
    .input("Z", sql.Bit, c.zorla ? 1 : 0);
/** Elle aktarmada seçilen belgeler: id XML'i ve süzgeç */
export const idSuzgeci = (c, req, idKolon) => {
    if (!c.idler?.length)
        return "";
    req.input("IDX", sql.NVarChar(sql.MAX), c.idler.map((x) => `<i>${Number(x)}</i>`).join(""));
    return ` AND ${idKolon} IN (SELECT X.i.value('.', 'INT') FROM (SELECT CAST(@IDX AS XML) AS D) Q CROSS APPLY Q.D.nodes('/i') X(i))`;
};
export const belgeAdi = (...parcalar) => kisalt(parcalar
    .map((p) => String(p ?? "").trim())
    .filter(Boolean)
    .join(" / "), 80);
/** GİB'e ulaşmış ama sonucu henüz kesinleşmemiş e-Belge durumları: bu sırada fiş aktarılmaz (sonuç kaynak alana yazılacak) */
export const GECICI_GIDEN_DURUMLARI = ["KUYRUKTA", "GONDERILIYOR", "BELIRSIZ", "ONAYLANIYOR", "IPTAL_EDILIYOR", "IPTAL_BELIRSIZ"];
/**
 * Doğal kimliği (GUID / ETTN) olmayan belgeler (stok giriş, fire, kasa hareketi…): hedefte kopyası yalnız gelen kaydından bilinir
 * (LKY_FIS_AKTARIM_GELEN). Kopya yazılıp kaynağa "aktarıldı" yazılamadan kesilen çalışmanın belgesi böylece ikinci kez yazılmaz.
 */
export const gelenIleBagla = async (c, tur, adaylar) => {
    const sonuc = new Map();
    if (!adaylar.length)
        return sonuc;
    const r = await c.hedefPool
        .request()
        .input("KD", sql.NVarChar(128), c.kaynak.dbName)
        .input("T", sql.VarChar(20), tur)
        .input("X", sql.NVarChar(sql.MAX), adaylar.map((a) => `<i>${a.id}</i>`).join("")).query(`
      DECLARE @xd XML = CAST(@X AS XML);
      SELECT G.KAYNAK_ID, G.HEDEF_ID FROM dbo.LKY_FIS_AKTARIM_GELEN G
      WHERE G.KAYNAK_DB=@KD AND G.TUR=@T AND G.KAYNAK_ID IN (SELECT X.i.value('.', 'INT') FROM @xd.nodes('/i') X(i))`);
    for (const x of r.recordset || [])
        sonuc.set(Number(x.KAYNAK_ID), Number(x.HEDEF_ID));
    return sonuc;
};
/**
 * Kilit ve numara kararı (FA11, FA11b): numara çakışması ya da kilitli dönem (onaylı dönem / onaylı sayım) onay ister. "Yine de aktar"da
 * belge yalnız numarası hedefte başka bir belgede kullanılıyorsa yeni numarayla aktarılır; numarası boşsa kendi numarasıyla (yeni numara
 * kendi numarasını yakardı: kaynaktaki numara hiçbir yerden gönderilmez, seride boşluk kalırdı). GİB'e gönderilmiş belge yeniden numaralanamaz.
 */
export const kilitKarari = (c, o) => {
    const donemKilitli = !!(c.donemOnay && o.tarih && o.tarih.getTime() <= c.donemOnay.getTime());
    const kilitli = donemKilitli || !!o.sayimKilidi;
    if (o.cakisan && o.gonderildi) {
        return { sonuc: { neden: `Numara (${o.cakisan}) hedef alanda başka bir belgede kullanılmış; GİB'e gönderilmiş belge yeniden numaralanamaz.` } };
    }
    if ((o.cakisan || kilitli) && !c.zorla) {
        const nedenler = [];
        if (o.cakisan)
            nedenler.push(`numara (${o.cakisan}) hedef alanda başka bir belgede kullanılmış`);
        if (donemKilitli)
            nedenler.push(`tarih hedef alanın onaylanmış dönemine düşüyor (${c.donemOnay.toLocaleDateString("tr-TR")})`);
        if (o.sayimKilidi)
            nedenler.push(o.sayimKilidi);
        const sonra = o.numarasiz ? "aktarılır" : o.cakisan ? "yeni numarayla aktarılır" : "kendi numarasıyla aktarılır";
        return { sonuc: { neden: `${nedenler.join("; ")}. "Yine de aktar" denirse ${sonra}.`, onayGerekir: true } };
    }
    return { yeniNumara: c.zorla && !!o.cakisan && !o.gonderildi, donemKilitli };
};
/** İmza parçaları: tarih (milisaniyeyle), kod, sayı (4 ondalık), metin; satır listesi (satır sırasıyla) */
export const imzaParca = {
    tarih: (x) => `ISNULL(CONVERT(NVARCHAR(23), ${x}, 121), N'')`,
    kod: (x) => `ISNULL(RTRIM(CAST(${x} AS NVARCHAR(100))), N'')`,
    sayi: (x) => `ISNULL(CONVERT(NVARCHAR(40), CAST(ROUND(${x}, 4) AS DECIMAL(28,4))), N'')`,
    metin: (x) => `ISNULL(RTRIM(CAST(${x} AS NVARCHAR(400))), N'')`,
    satirlar: (tablo, fk, ifade, joins = "", sira = "S.SATIR_NO") => `ISNULL(STUFF((SELECT N';' + ${ifade} FROM dbo.${tablo} S ${joins} WHERE S.${fk}=B.${fk} ORDER BY ${sira} FOR XML PATH(''), TYPE).value('.', 'NVARCHAR(MAX)'), 1, 1, N''), N'')`,
    birlestir: (parcalar) => parcalar.join(" + N'|' + "),
};
export const icerikleBagla = async (c, tur, t, imza, adaylar) => {
    const sonuc = new Map();
    if (!adaylar.length)
        return sonuc;
    const gunler = [...new Set(adaylar.map((a) => (a.tarih instanceof Date ? a.tarih.toISOString().slice(0, 10) : a.tarih ? String(a.tarih).slice(0, 10) : "")).filter(Boolean))];
    if (!gunler.length)
        return sonuc;
    const kaynak = await c.kaynakPool
        .request()
        .input("X", sql.NVarChar(sql.MAX), adaylar.map((a) => `<i>${a.id}</i>`).join("")).query(`
      DECLARE @xd XML = CAST(@X AS XML);
      SELECT B.${t.idKolon} AS ID, ${imza.ifade} AS IMZA FROM ${imza.from}
      WHERE B.${t.idKolon} IN (SELECT X.i.value('.', 'INT') FROM @xd.nodes('/i') X(i))`);
    const hedef = await c.hedefPool
        .request()
        .input("T", sql.VarChar(20), tur)
        .input("X", sql.NVarChar(sql.MAX), gunler.map((g) => `<d>${g}</d>`).join("")).query(`
      DECLARE @xd XML = CAST(@X AS XML);
      SELECT B.${t.idKolon} AS ID, ${imza.ifade} AS IMZA FROM ${imza.from}
      WHERE CONVERT(DATE, B.TARIH) IN (SELECT X.d.value('.', 'DATE') FROM @xd.nodes('/d') X(d))
        AND NOT EXISTS (SELECT 1 FROM dbo.LKY_FIS_AKTARIM_GELEN G WHERE G.TUR=@T AND G.HEDEF_ID=B.${t.idKolon})${imza.hedefKosul ? ` AND ${imza.hedefKosul}` : ""}
      ORDER BY B.${t.idKolon}`);
    const havuz = new Map();
    for (const x of hedef.recordset || []) {
        const k = String(x.IMZA);
        if (!havuz.has(k))
            havuz.set(k, []);
        havuz.get(k).push(Number(x.ID));
    }
    const imzalar = new Map((kaynak.recordset || []).map((x) => [Number(x.ID), String(x.IMZA)]));
    for (const a of [...adaylar].sort((x, y) => x.id - y.id)) {
        const k = imzalar.get(a.id);
        const liste = k !== undefined ? havuz.get(k) : undefined;
        if (liste?.length)
            sonuc.set(a.id, liste.shift());
    }
    return sonuc;
};
