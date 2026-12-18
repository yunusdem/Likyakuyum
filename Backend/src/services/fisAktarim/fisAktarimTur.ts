import sql from "mssql";
import { AlanBaglami } from "./fisAktarimYon.js";
import { TanimEsleme, kisalt } from "./fisAktarimOrtak.js";

/** Aktarım adayı: kaynak alanda henüz aktarılmamış belge */
export interface Aday {
  id: number;
  /** Uyarıda gösterilecek belge adı (seri / belge no) */
  belge: string;
  tarih: Date | null;
  guid?: string | null;
}

export interface CalismaBaglami {
  kaynakPool: sql.ConnectionPool;
  hedefPool: sql.ConnectionPool;
  kaynak: AlanBaglami;
  hedef: AlanBaglami;
  esleme: TanimEsleme;
  /** "Yine de aktar": onay bekleyen (kilitli dönem / numara çakışması) belgeler aktarılır; yalnız numarası çakışan yeni numarayla (FA11b) */
  zorla: boolean;
  /** Bu çalışmanın başlangıcı (kaynak sunucu saati): bu çalışmada uyarı alan belge yeniden denenmez */
  baslangic: Date;
  /** Hedef alanın dönem onay tarihi */
  donemOnay: Date | null;
  /** Geçişi yapan kullanıcının hedef alandaki id'si (belgenin kullanıcısı hedefte yoksa) */
  hedefKullaniciId: number | null;
  /** Yalnız bu belgeler (elle aktarma); boşsa bütün adaylar */
  idler?: number[];
  elle: boolean;
}

export type AktarSonucu = { hedefId: number } | { neden: string; onayGerekir?: boolean };

export interface TurIsleyici {
  tur: string;
  ad: string;
  /** Türün tabloları iki alanda da var mı (yoksa atlanır) */
  hazirMi(c: CalismaBaglami): Promise<boolean>;
  /** Aktarılmamış adaylar, eskiden yeniye (DURUM 1 ve bu çalışmada uyarı almışlar hariç; zorla: yalnız onay bekleyenler) */
  adaylar(c: CalismaBaglami, adet: number): Promise<Aday[]>;
  kalan(c: CalismaBaglami): Promise<number>;
  /** Hedefte kopyası zaten olanlar (kaynak id → hedef id): kaydedilmeden bağlanır */
  bagla(c: CalismaBaglami, adaylar: Aday[]): Promise<Map<number, number>>;
  aktar(c: CalismaBaglami, aday: Aday): Promise<AktarSonucu>;
  /**
   * Yarıda kalmış aktarım (kaynakta durum işleniyor / uyarı, hedefte kopyası bulunan) bağlanmadan önce tamamlanır: kayıttan sonraki
   * adımlar (A'daki numara, e-Belge kayıtları, kilitli dönemde tarih…) yeniden çalışır. Hata atarsa belge uyarıda kalır.
   */
  tamamla?(c: CalismaBaglami, aday: Aday, hedefId: number): Promise<void>;
  /** Elle aktarmada fişin hedefteki kendi kopyasını kaynaktaki son haliyle yeniden kaydeder (FA6); yoksa tür güncellenmez */
  guncelle?(c: CalismaBaglami, aday: Aday, hedefId: number): Promise<AktarSonucu>;
}

/**
 * Açık küme (#ACIK): kaynak tablonun kimlikleri − sonuçlanmış eşlemeler − karşı alandan gelmiş kopyalar.
 * Sonuçlanmış: aktarılmış (1) hiç gelmez; bu çalışmada uyarı (2) ya da onay bekleyen (3) olan da gelmez. Zorla çalışmasında
 * yalnız bu çalışmada onay bekleyenler gelir. EXCEPT iki dar taramayla çalışır, fiş başına arama yapmaz: 24 bin fişlik alanda
 * aktarılacak fiş yokken geçiş beklemesi bu sayede kısadır. @TUR, @H (hedef db), @BAS, @Z bağlanır; sorgu sonunda #ACIK silinir.
 */
export const acikKume = (tablo: string, idKolon: string) => `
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

export const adayIstegi = (c: CalismaBaglami, tur: string): sql.Request =>
  c.kaynakPool
    .request()
    .input("TUR", sql.VarChar(20), tur)
    .input("H", sql.NVarChar(128), c.hedef.dbName)
    .input("BAS", sql.DateTime, c.baslangic)
    .input("Z", sql.Bit, c.zorla ? 1 : 0);

/** Elle aktarmada seçilen belgeler: id XML'i ve süzgeç */
export const idSuzgeci = (c: CalismaBaglami, req: sql.Request, idKolon: string): string => {
  if (!c.idler?.length) return "";
  req.input("IDX", sql.NVarChar(sql.MAX), c.idler.map((x) => `<i>${Number(x)}</i>`).join(""));
  return ` AND ${idKolon} IN (SELECT X.i.value('.', 'INT') FROM (SELECT CAST(@IDX AS XML) AS D) Q CROSS APPLY Q.D.nodes('/i') X(i))`;
};

export const belgeAdi = (...parcalar: unknown[]): string =>
  kisalt(
    parcalar
      .map((p) => String(p ?? "").trim())
      .filter(Boolean)
      .join(" / "),
    80
  );

/** GİB'e ulaşmış ama sonucu henüz kesinleşmemiş e-Belge durumları: bu sırada fiş aktarılmaz (sonuç kaynak alana yazılacak) */
export const GECICI_GIDEN_DURUMLARI = ["KUYRUKTA", "GONDERILIYOR", "BELIRSIZ", "ONAYLANIYOR", "IPTAL_EDILIYOR", "IPTAL_BELIRSIZ"];

/**
 * Doğal kimliği (GUID / ETTN) olmayan belgeler (stok giriş, fire, kasa hareketi…): hedefte kopyası yalnız gelen kaydından bilinir
 * (LKY_FIS_AKTARIM_GELEN). Kopya yazılıp kaynağa "aktarıldı" yazılamadan kesilen çalışmanın belgesi böylece ikinci kez yazılmaz.
 */
export const gelenIleBagla = async (c: CalismaBaglami, tur: string, adaylar: Aday[]): Promise<Map<number, number>> => {
  const sonuc = new Map<number, number>();
  if (!adaylar.length) return sonuc;
  const r = await c.hedefPool
    .request()
    .input("KD", sql.NVarChar(128), c.kaynak.dbName)
    .input("T", sql.VarChar(20), tur)
    .input("X", sql.NVarChar(sql.MAX), adaylar.map((a) => `<i>${a.id}</i>`).join("")).query(`
      DECLARE @xd XML = CAST(@X AS XML);
      SELECT G.KAYNAK_ID, G.HEDEF_ID FROM dbo.LKY_FIS_AKTARIM_GELEN G
      WHERE G.KAYNAK_DB=@KD AND G.TUR=@T AND G.KAYNAK_ID IN (SELECT X.i.value('.', 'INT') FROM @xd.nodes('/i') X(i))`);
  for (const x of r.recordset || []) sonuc.set(Number(x.KAYNAK_ID), Number(x.HEDEF_ID));
  return sonuc;
};

/**
 * Kilit ve numara kararı (FA11, FA11b): numara çakışması ya da kilitli dönem (onaylı dönem / onaylı sayım) onay ister. "Yine de aktar"da
 * belge yalnız numarası hedefte başka bir belgede kullanılıyorsa yeni numarayla aktarılır; numarası boşsa kendi numarasıyla (yeni numara
 * kendi numarasını yakardı: kaynaktaki numara hiçbir yerden gönderilmez, seride boşluk kalırdı). GİB'e gönderilmiş belge yeniden numaralanamaz.
 */
export const kilitKarari = (
  c: CalismaBaglami,
  o: { tarih: Date | null; cakisan?: string | null; gonderildi?: boolean; sayimKilidi?: string | null; numarasiz?: boolean }
): { sonuc: AktarSonucu } | { yeniNumara: boolean; donemKilitli: boolean } => {
  const donemKilitli = !!(c.donemOnay && o.tarih && o.tarih.getTime() <= c.donemOnay.getTime());
  const kilitli = donemKilitli || !!o.sayimKilidi;
  if (o.cakisan && o.gonderildi) {
    return { sonuc: { neden: `Numara (${o.cakisan}) hedef alanda başka bir belgede kullanılmış; GİB'e gönderilmiş belge yeniden numaralanamaz.` } };
  }
  if ((o.cakisan || kilitli) && !c.zorla) {
    const nedenler: string[] = [];
    if (o.cakisan) nedenler.push(`numara (${o.cakisan}) hedef alanda başka bir belgede kullanılmış`);
    if (donemKilitli) nedenler.push(`tarih hedef alanın onaylanmış dönemine düşüyor (${c.donemOnay!.toLocaleDateString("tr-TR")})`);
    if (o.sayimKilidi) nedenler.push(o.sayimKilidi);
    const sonra = o.numarasiz ? "aktarılır" : o.cakisan ? "yeni numarayla aktarılır" : "kendi numarasıyla aktarılır";
    return { sonuc: { neden: `${nedenler.join("; ")}. "Yine de aktar" denirse ${sonra}.`, onayGerekir: true } };
  }
  return { yeniNumara: c.zorla && !!o.cakisan && !o.gonderildi, donemKilitli };
};

/**
 * İçerikle eşleme (FA13): doğal kimliği olmayan belge (kasa / cari / dekont / banka hareketi, vezne transferi, stok belgeleri) hedefte
 * aynı içerikle varsa kopyası sayılır, yeniden yazılmaz. Alanlardan biri diğerinin kopyasıysa aynı kayıtlar iki alanda da durur.
 * İmza iki alanda aynı SQL ile kurulur (kodlarla: hesap, cari, vezne, para, stok kartı), her hedef kaydı bir kez eşlenir (sayıya duyarlı):
 * aynı imzalı iki kaynak kaydına hedefte bir kayıt varsa yalnız biri bağlanır. Hedefte başka bir kaynağın kopyası olan kayıt eşlenmez.
 * `from` takma adı B (ana tablo); `ifade` NVARCHAR imza; `hedefKosul` hedefte ek koşul (ör. iptal edilmemiş).
 */
export interface IcerikImzasi {
  from: string;
  ifade: string;
  hedefKosul?: string;
}

/** İmza parçaları: tarih (milisaniyeyle), kod, sayı (4 ondalık), metin; satır listesi (satır sırasıyla) */
export const imzaParca = {
  tarih: (x: string) => `ISNULL(CONVERT(NVARCHAR(23), ${x}, 121), N'')`,
  kod: (x: string) => `ISNULL(RTRIM(CAST(${x} AS NVARCHAR(100))), N'')`,
  sayi: (x: string) => `ISNULL(CONVERT(NVARCHAR(40), CAST(ROUND(${x}, 4) AS DECIMAL(28,4))), N'')`,
  metin: (x: string) => `ISNULL(RTRIM(CAST(${x} AS NVARCHAR(400))), N'')`,
  satirlar: (tablo: string, fk: string, ifade: string, joins = "", sira = "S.SATIR_NO") =>
    `ISNULL(STUFF((SELECT N';' + ${ifade} FROM dbo.${tablo} S ${joins} WHERE S.${fk}=B.${fk} ORDER BY ${sira} FOR XML PATH(''), TYPE).value('.', 'NVARCHAR(MAX)'), 1, 1, N''), N'')`,
  birlestir: (parcalar: string[]) => parcalar.join(" + N'|' + "),
};

export const icerikleBagla = async (
  c: CalismaBaglami,
  tur: string,
  t: { idKolon: string },
  imza: IcerikImzasi,
  adaylar: Aday[]
): Promise<Map<number, number>> => {
  const sonuc = new Map<number, number>();
  if (!adaylar.length) return sonuc;
  const gunler = [...new Set(adaylar.map((a) => (a.tarih instanceof Date ? a.tarih.toISOString().slice(0, 10) : a.tarih ? String(a.tarih).slice(0, 10) : "")).filter(Boolean))];
  if (!gunler.length) return sonuc;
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
  const havuz = new Map<string, number[]>();
  for (const x of hedef.recordset || []) {
    const k = String(x.IMZA);
    if (!havuz.has(k)) havuz.set(k, []);
    havuz.get(k)!.push(Number(x.ID));
  }
  const imzalar = new Map<number, string>((kaynak.recordset || []).map((x: any) => [Number(x.ID), String(x.IMZA)]));
  for (const a of [...adaylar].sort((x, y) => x.id - y.id)) {
    const k = imzalar.get(a.id);
    const liste = k !== undefined ? havuz.get(k) : undefined;
    if (liste?.length) sonuc.set(a.id, liste.shift()!);
  }
  return sonuc;
};
