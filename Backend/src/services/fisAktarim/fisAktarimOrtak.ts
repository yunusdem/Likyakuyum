import sql from "mssql";
import { logger } from "../../utils/logger.js";

/**
 * Alan geçişinde fiş aktarımının ortak parçaları (docs/ALAN_FIS_AKTARIM.md §4.3–4.4):
 * eşleme tabloları (göç 063), tek çalışma kilidi, id listesi, eksik tanımın hedefe kopyası.
 */

/** LKY_FIS_AKTARIM.DURUM */
export const DURUM = { ISLENIYOR: 0, AKTARILDI: 1, UYARI: 2, ONAY_BEKLIYOR: 3 } as const;

export const kisalt = (v: unknown, n: number): string => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** id listesi XML'i: uyumluluk düzeyi 100'de OPENJSON / STRING_SPLIT yok (<i>1</i><i>2</i>) */
export const idXml = (ids: number[]): string => ids.filter((x) => Number.isInteger(x)).map((x) => `<i>${x}</i>`).join("");
export const XML_IDLER = (degisken: string) => `(SELECT X.i.value('.', 'INT') AS ID FROM ${degisken}.nodes('/i') X(i))`;

/** Göç 063 tabloları kurulmuş mu (göç sunucuda açılışta çalışır; yoksa aktarım yapılmaz) */
export const tablolarVarMi = async (pool: sql.ConnectionPool, gelen = false): Promise<boolean> => {
  const r = await pool
    .request()
    .query(`SELECT CASE WHEN OBJECT_ID('dbo.${gelen ? "LKY_FIS_AKTARIM_GELEN" : "LKY_FIS_AKTARIM"}','U') IS NULL THEN 0 ELSE 1 END AS V`);
  return Number(r.recordset?.[0]?.V) === 1;
};

/** Kaynak alanda belgenin aktarım durumu (UPDATE yoksa INSERT; uyarıda deneme sayısı artar) */
export const durumYaz = async (
  pool: sql.ConnectionPool,
  d: { tur: string; kaynakId: number; hedefDb: string; durum: number; hedefId?: number | null; neden?: string | null; elle?: boolean }
): Promise<void> => {
  await pool
    .request()
    .input("T", sql.VarChar(20), d.tur)
    .input("K", sql.Int, d.kaynakId)
    .input("H", sql.NVarChar(128), d.hedefDb)
    .input("D", sql.TinyInt, d.durum)
    .input("HI", sql.Int, d.hedefId ?? null)
    .input("N", sql.NVarChar(400), d.neden ? kisalt(d.neden, 400) : null)
    .input("E", sql.Bit, d.elle ? 1 : 0).query(`
      UPDATE dbo.LKY_FIS_AKTARIM SET DURUM=@D, HEDEF_ID=COALESCE(@HI, HEDEF_ID), NEDEN=@N, ELLE=CASE WHEN @E=1 THEN 1 ELSE ELLE END,
        DENEME=DENEME + CASE WHEN @D IN (2,3) THEN 1 ELSE 0 END, TARIH=GETDATE()
      WHERE TUR=@T AND KAYNAK_ID=@K AND HEDEF_DB=@H;
      IF @@ROWCOUNT=0
        INSERT INTO dbo.LKY_FIS_AKTARIM (TUR, KAYNAK_ID, HEDEF_DB, HEDEF_ID, DURUM, NEDEN, DENEME, ELLE)
        VALUES (@T, @K, @H, @HI, @D, @N, CASE WHEN @D IN (2,3) THEN 1 ELSE 0 END, @E);`);
};

/** Hedef alanda gelen kopyanın kaydı (aynı kaynak belge ikinci kez yazılmaz) */
export const gelenYaz = async (
  pool: sql.ConnectionPool | sql.Transaction,
  d: { kaynakDb: string; tur: string; kaynakId: number; hedefId: number }
): Promise<void> => {
  await new sql.Request(pool as any)
    .input("KD", sql.NVarChar(128), d.kaynakDb)
    .input("T", sql.VarChar(20), d.tur)
    .input("K", sql.Int, d.kaynakId)
    .input("HI", sql.Int, d.hedefId).query(`
      IF NOT EXISTS (SELECT 1 FROM dbo.LKY_FIS_AKTARIM_GELEN WHERE KAYNAK_DB=@KD AND TUR=@T AND KAYNAK_ID=@K)
        INSERT INTO dbo.LKY_FIS_AKTARIM_GELEN (KAYNAK_DB, TUR, KAYNAK_ID, HEDEF_ID) VALUES (@KD, @T, @K, @HI);`);
};

/** Hedef alanda bu kaynak belgenin kopyası (yoksa null) */
export const gelenBul = async (pool: sql.ConnectionPool, kaynakDb: string, tur: string, kaynakId: number): Promise<number | null> => {
  const r = await pool
    .request()
    .input("KD", sql.NVarChar(128), kaynakDb)
    .input("T", sql.VarChar(20), tur)
    .input("K", sql.Int, kaynakId)
    .query(`SELECT TOP 1 HEDEF_ID FROM dbo.LKY_FIS_AKTARIM_GELEN WHERE KAYNAK_DB=@KD AND TUR=@T AND KAYNAK_ID=@K`);
  return r.recordset?.[0]?.HEDEF_ID ?? null;
};

/**
 * Toplu bağlama: hedefte kopyası zaten olan belgeler (eski programın aktardıkları, yarıda kalmış çalışma) kaydedilmeden bağlanır.
 * Kaynakta DURUM 1, hedefte gelen kaydı yazılır.
 */
export const topluBagla = async (
  kaynakPool: sql.ConnectionPool,
  hedefPool: sql.ConnectionPool,
  d: { tur: string; kaynakDb: string; hedefDb: string; ciftler: { kaynakId: number; hedefId: number }[] }
): Promise<void> => {
  if (!d.ciftler.length) return;
  const xml = d.ciftler.map((c) => `<c k="${c.kaynakId}" h="${c.hedefId}"/>`).join("");
  await kaynakPool
    .request()
    .input("X", sql.NVarChar(sql.MAX), xml)
    .input("T", sql.VarChar(20), d.tur)
    .input("H", sql.NVarChar(128), d.hedefDb).query(`
      DECLARE @xd XML = CAST(@X AS XML);
      SELECT C.c.value('@k','INT') AS K, C.c.value('@h','INT') AS HI INTO #C FROM @xd.nodes('/c') C(c);
      UPDATE A SET DURUM=1, HEDEF_ID=C.HI, NEDEN=NULL, TARIH=GETDATE()
      FROM dbo.LKY_FIS_AKTARIM A JOIN #C C ON C.K=A.KAYNAK_ID WHERE A.TUR=@T AND A.HEDEF_DB=@H;
      INSERT INTO dbo.LKY_FIS_AKTARIM (TUR, KAYNAK_ID, HEDEF_DB, HEDEF_ID, DURUM)
      SELECT @T, C.K, @H, C.HI, 1 FROM #C C
      WHERE NOT EXISTS (SELECT 1 FROM dbo.LKY_FIS_AKTARIM A WHERE A.TUR=@T AND A.KAYNAK_ID=C.K AND A.HEDEF_DB=@H);`);
  await hedefPool
    .request()
    .input("X", sql.NVarChar(sql.MAX), xml)
    .input("T", sql.VarChar(20), d.tur)
    .input("KD", sql.NVarChar(128), d.kaynakDb).query(`
      DECLARE @xd XML = CAST(@X AS XML);
      INSERT INTO dbo.LKY_FIS_AKTARIM_GELEN (KAYNAK_DB, TUR, KAYNAK_ID, HEDEF_ID)
      SELECT @KD, @T, C.c.value('@k','INT'), C.c.value('@h','INT') FROM @xd.nodes('/c') C(c)
      WHERE NOT EXISTS (SELECT 1 FROM dbo.LKY_FIS_AKTARIM_GELEN G WHERE G.KAYNAK_DB=@KD AND G.TUR=@T AND G.KAYNAK_ID=C.c.value('@k','INT'));`);
};

/**
 * Tek çalışma kilidi: aynı kaynak → hedef aktarımı aynı anda iki yerden (iki kullanıcı Ctrl+Alt+Z, elle aktarma) yürümez.
 * Kaynak alanın veritabanında oturum kilidi; bağlantı çalışma boyunca ayrılır ve sonunda bırakılır.
 */
export const kilitAl = async (pool: sql.ConnectionPool, hedefDb: string): Promise<(() => Promise<void>) | null> => {
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const r = await new sql.Request(tx)
      .input("R", sql.NVarChar(255), `LKY_FIS_AKTARIM:${hedefDb.toLowerCase()}`)
      .query(`DECLARE @s INT; EXEC @s = sp_getapplock @Resource=@R, @LockMode='Exclusive', @LockOwner='Transaction', @LockTimeout=0; SELECT @s AS S;`);
    if (Number(r.recordset?.[0]?.S) < 0) {
      await tx.rollback().catch(() => undefined);
      return null;
    }
  } catch (err) {
    await tx.rollback().catch(() => undefined);
    throw err;
  }
  return async () => {
    await tx.commit().catch((e) => logger.warn(`[Fiş aktarımı] Kilit bırakılamadı: ${e?.message || e}`));
  };
};

// ---------------------------------------------------------------------------------------------------------------------------
// Eksik tanımın hedefe kopyası (FA10): koduyla bulunamayan tanım satırı hedefe kopyalanır; hedefte olan tanıma dokunulmaz.
// ---------------------------------------------------------------------------------------------------------------------------

interface KolonBilgisi {
  ad: string;
  kimlik: boolean;
  yazilamaz: boolean;
  ikili: boolean;
}

/** Değer bağlama: boş değer ikili kolona NVARCHAR olarak gidemez (örtük dönüşüm yok), türüyle gönderilir */
const bagla = (req: sql.Request, ad: string, k: KolonBilgisi, v: unknown) => {
  if ((v === undefined || v === null) && k.ikili) req.input(ad, sql.VarBinary(sql.MAX), null);
  else req.input(ad, v === undefined ? null : (v as any));
};

const kolonOnbellegi = new WeakMap<sql.ConnectionPool, Map<string, KolonBilgisi[]>>();

export const kolonlar = async (pool: sql.ConnectionPool, tablo: string): Promise<KolonBilgisi[]> => {
  let m = kolonOnbellegi.get(pool);
  if (!m) kolonOnbellegi.set(pool, (m = new Map()));
  const var_ = m.get(tablo);
  if (var_) return var_;
  const r = await pool.request().input("T", sql.NVarChar(128), `dbo.${tablo}`).query(`
    SELECT c.name AS AD, c.is_identity AS KIMLIK, CAST(CASE WHEN c.is_computed=1 OR t.name IN ('timestamp','rowversion') THEN 1 ELSE 0 END AS BIT) AS YAZILAMAZ,
      CAST(CASE WHEN TYPE_NAME(c.system_type_id) IN ('varbinary','binary','image') THEN 1 ELSE 0 END AS BIT) AS IKILI
    FROM sys.columns c JOIN sys.types t ON t.user_type_id=c.user_type_id WHERE c.object_id=OBJECT_ID(@T) ORDER BY c.column_id`);
  const k = (r.recordset || []).map((x: any) => ({ ad: String(x.AD), kimlik: !!x.KIMLIK, yazilamaz: !!x.YAZILAMAZ, ikili: !!x.IKILI }));
  m.set(tablo, k);
  return k;
};

export const kolonVar = async (pool: sql.ConnectionPool, tablo: string, kolon: string): Promise<boolean> =>
  (await kolonlar(pool, tablo)).some((k) => k.ad.toUpperCase() === kolon.toUpperCase());

/**
 * Kaynaktaki satırı hedefe kopyalar; ortak kolonlar yazılır, kimlik kolonu hedefte üretilir. `degistir` kolonları verilen değerle
 * (null dahil) yazılır: hedefte anlamı olmayan id'ler (muhasebe hesabı, yazıcı...) burada temizlenir ya da eşlenmiş id verilir.
 * Yeni satırın kimliği döner.
 */
export const satirKopyala = async (
  kaynakPool: sql.ConnectionPool,
  hedefPool: sql.ConnectionPool,
  tablo: string,
  idKolon: string,
  id: number,
  degistir: Record<string, unknown> = {}
): Promise<number> => {
  const kaynakSatir = (await kaynakPool.request().input("I", sql.Int, id).query(`SELECT * FROM dbo.${tablo} WHERE ${idKolon}=@I`)).recordset?.[0];
  if (!kaynakSatir) throw new Error(`${tablo} ${id} kaynakta bulunamadı`);
  const yeni = await satirEkle(hedefPool, tablo, kaynakSatir, degistir);
  if (yeni == null) {
    if (kaynakSatir[idKolon] != null) return Number(kaynakSatir[idKolon]);
    throw new Error(`${tablo} kopyalandı ama yeni kimlik okunamadı`);
  }
  return yeni;
};

/**
 * Verilen satırı (başka alandan okunmuş) hedef tabloya ekler: iki tarafta ortak kolonlar, kimlik ve hesaplanan kolon hariç.
 * Tabloda kimlik kolonu varsa yeni kimlik döner, yoksa null. `tx` verilirse aynı işlem içinde yazar.
 */
export const satirEkle = async (
  hedefPool: sql.ConnectionPool,
  tablo: string,
  satir: Record<string, unknown>,
  degistir: Record<string, unknown> = {},
  tx?: sql.Transaction
): Promise<number | null> => {
  const hedefK = await kolonlar(hedefPool, tablo);
  const yazilacak = hedefK.filter((k) => !k.kimlik && !k.yazilamaz && (k.ad in satir || k.ad in degistir));
  const req = tx ? new sql.Request(tx) : hedefPool.request();
  yazilacak.forEach((k, i) => bagla(req, `p${i}`, k, k.ad in degistir ? degistir[k.ad] : satir[k.ad]));
  const kimlikVar = hedefK.some((k) => k.kimlik);
  const r = await req.query(`
    INSERT INTO dbo.${tablo} (${yazilacak.map((k) => `[${k.ad}]`).join(",")}) VALUES (${yazilacak.map((_, i) => `@p${i}`).join(",")});
    SELECT ${kimlikVar ? "CAST(SCOPE_IDENTITY() AS INT)" : "CAST(NULL AS INT)"} AS YENI;`);
  const yeni = r.recordset?.[0]?.YENI;
  return yeni == null ? null : Number(yeni);
};

/**
 * Hedefteki satırı kaynak satırın değerleriyle günceller (ortak kolonlar; `haric` ve kimlik hariç, `degistir` verilen değerle).
 * Kayıt işlevinin yazmadığı alanları (kimlik bilgileri, GM, e-Belge durumu…) kopyada kaynaktakiyle aynı yapmak için.
 */
export const satirGuncelle = async (
  hedefPool: sql.ConnectionPool,
  tablo: string,
  kosul: Record<string, unknown>,
  satir: Record<string, unknown>,
  haric: string[],
  degistir: Record<string, unknown> = {}
): Promise<void> => {
  const haricU = new Set(haric.map((h) => h.toUpperCase()));
  const kosulU = new Set(Object.keys(kosul).map((h) => h.toUpperCase()));
  const hedefK = await kolonlar(hedefPool, tablo);
  const yazilacak = hedefK.filter(
    (k) => !k.kimlik && !k.yazilamaz && !haricU.has(k.ad.toUpperCase()) && !kosulU.has(k.ad.toUpperCase()) && (k.ad in satir || k.ad in degistir)
  );
  if (!yazilacak.length) return;
  const req = hedefPool.request();
  yazilacak.forEach((k, i) => bagla(req, `p${i}`, k, k.ad in degistir ? degistir[k.ad] : satir[k.ad]));
  const kosulKolon = Object.keys(kosul);
  kosulKolon.forEach((k, i) => req.input(`k${i}`, kosul[k] as any));
  await req.query(
    `UPDATE dbo.${tablo} SET ${yazilacak.map((k, i) => `[${k.ad}]=@p${i}`).join(",")} WHERE ${kosulKolon.map((k, i) => `[${k}]=@k${i}`).join(" AND ")}`
  );
};

const TANIM_ADI: Record<string, string> = {
  TODVZ_PARA: "para birimi",
  TODVZ_ISTATISTIK: "istatistik kodu",
  TODVZ_VEZNE: "vezne",
  TODVZ_CARI_KART: "cari kart",
  TODVZ_POS_CIHAZI: "POS cihazı",
  TODVZ_ISKONTO: "iskonto / hesap",
  TODVZ_BANKA: "banka hesabı",
  TODVZ_STOK_KART: "stok kartı",
  TODVZ_STOK_GRUP: "stok grubu",
  TODVZ_STOK_FIYAT_LISTESI: "fiyat listesi",
  TODVZ_STOK_PARCALAMA_SABLON: "parçalama şablonu",
  TODVZ_HESAP: "kasa hesabı",
};

/**
 * Belgenin veznesi aktarılamıyorsa nedeni. `null`: vezne kaynak alanda bulunamadı. `0`: VEZNE_ID 0 geçerli bir vezne (bazı firmalarda
 * Ana Kasa) ama hedefteki karşılığı 0 kimlikliyse döviz, sarraf, perakende, ticari, stok giriş / tedarikçi iadesi, dekont ve vezne
 * transferi kayıt işlevleri 0'ı "seçilmemiş" sayar (döviz kullanıcının kimliğine, ötekiler 1'e yazar, vezne transferi reddeder):
 * belge başka vezneye işlenmesin diye aktarılmaz. Kasa ve cari hareketi kayıt işlevleri 0'ı olduğu gibi yazar; onlar aktarılır.
 */
export const vezneNedeni = (vezneId: number | null, kimin = "Fişin"): string =>
  vezneId == null
    ? `${kimin} veznesi kaynak alanda bulunamadı.`
    : `${kimin} veznesi hedef alanda 0 kimlikli; bu belgenin kayıt işlevi 0 kimlikli vezneye yazamıyor (başka vezneye işlerdi), aktarılmadı.`;

/** Tablo bu alanda var mı (kolon önbelleğinden) */
export const tabloVar = async (pool: sql.ConnectionPool, tablo: string): Promise<boolean> => (await kolonlar(pool, tablo)).length > 0;

/**
 * Tanım eşleme önbelleği (bir çalışma boyunca): kaynak id → hedef id. Koduyla bulunur; bulunamazsa kopyalanır.
 * Hedefte anlamı olmayan bağlı id'ler (muhasebe hesabı, yazıcı) kopyada boşaltılır.
 */
export class TanimEsleme {
  private onbellek = new Map<string, number | null>();
  /** Bu çalışmada hedefe kopyalanan tanımlar (bilgi için) */
  public kopyalanan: string[] = [];

  private tetikleyiciOnbellegi = new Map<string, boolean>();

  constructor(
    private kaynak: sql.ConnectionPool,
    private hedef: sql.ConnectionPool,
    private kaynakDb: string
  ) {}

  /**
   * Hedef tabloda kaynak alana yazan açık tetikleyici var mı (eski programın eşitleme tetikleyicileri: R'de TIODVZ_PARA → A).
   * Varsa kopya kaynak alanda aynı kodla ikinci satır açar; kopyalanmaz, kullanıcıdan hedefte tanımlaması istenir.
   */
  private async kaynagaYazanTetikleyici(tablo: string): Promise<boolean> {
    if (this.tetikleyiciOnbellegi.has(tablo)) return this.tetikleyiciOnbellegi.get(tablo)!;
    const r = await this.hedef
      .request()
      .input("T", sql.NVarChar(128), `dbo.${tablo}`)
      .input("D", sql.NVarChar(200), `%${this.kaynakDb.replace(/[[%_]/g, (m) => `[${m}]`)}%`)
      .query(`SELECT COUNT(*) AS N FROM sys.triggers t JOIN sys.sql_modules m ON m.object_id=t.object_id
              WHERE t.parent_id=OBJECT_ID(@T) AND t.is_disabled=0 AND m.definition LIKE @D`);
    const var_ = Number(r.recordset?.[0]?.N) > 0;
    this.tetikleyiciOnbellegi.set(tablo, var_);
    return var_;
  }

  private async kodIle(
    tablo: string,
    idKolon: string,
    kodKolon: string,
    id: number | null | undefined,
    kopyala: boolean,
    degistir: (satir: any) => Promise<Record<string, unknown>> | Record<string, unknown> = () => ({}),
    /** Kopyadan sonra bağlı satırlar (stok kartının barkodu / birimi / reçetesi…): önbelleğe yazıldıktan sonra çalışır (döngü olmaz) */
    sonra?: (yeniId: number, kaynakSatir: any) => Promise<void>
  ): Promise<number | null> {
    // 0 geçerli kimlik (bazı firmalarda Ana Kasa VEZNE_ID = 0); yalnız boş kimlik eşlenmez. Kaynakta 0 kimlikli satır yoksa null döner.
    if (id == null || (id as unknown) === "") return null;
    const n = Number(id);
    if (!Number.isInteger(n) || n < 0) return null;
    const anahtar = `${tablo}:${kodKolon}:${n}`;
    if (this.onbellek.has(anahtar)) return this.onbellek.get(anahtar)!;
    const k = (await this.kaynak.request().input("I", sql.Int, n).query(`SELECT * FROM dbo.${tablo} WHERE ${idKolon}=@I`)).recordset?.[0];
    if (!k) {
      this.onbellek.set(anahtar, null);
      return null;
    }
    const kod = String(k[kodKolon] ?? "").trim();
    let hedefId: number | null = null;
    if (kod) {
      const h = await this.hedef
        .request()
        .input("K", sql.NVarChar(200), kod)
        .query(`SELECT TOP 1 ${idKolon} AS ID FROM dbo.${tablo} WHERE LTRIM(RTRIM(${kodKolon}))=@K ORDER BY ${idKolon}`);
      hedefId = h.recordset?.[0]?.ID ?? null;
    }
    if (hedefId == null && kopyala && kod) {
      if (await this.kaynagaYazanTetikleyici(tablo)) {
        throw new Error(
          `'${kod}' (${TANIM_ADI[tablo] || tablo}) hedef alanda tanımlı değil ve bu alanda kopyalanamıyor (tablonun eşitleme tetikleyicisi var); hedef alanda tanımlayınız.`
        );
      }
      hedefId = await satirKopyala(this.kaynak, this.hedef, tablo, idKolon, n, await degistir(k));
      this.kopyalanan.push(`${tablo}:${kod}`);
      logger.info(`[Fiş aktarımı] ${tablo} '${kod}' hedef alana kopyalandı (${hedefId}).`);
      if (sonra) {
        this.onbellek.set(anahtar, hedefId);
        await sonra(hedefId, k);
      }
    }
    this.onbellek.set(anahtar, hedefId);
    return hedefId;
  }

  para = (id: number | null | undefined) => this.kodIle("TODVZ_PARA", "PARA_ID", "KOD", id, true);

  istatistik = (id: number | null | undefined) =>
    this.kodIle("TODVZ_ISTATISTIK", "ISTATISTIK_ID", "KOD", id, true, () => ({
      MUH_HESAP_ID: null,
      EFEKTIF_DEPO_HESAP_ID: null,
      EFEKTIF_VAZIYET_HESAP_ID: null,
    }));

  vezne = (id: number | null | undefined) =>
    this.kodIle("TODVZ_VEZNE", "VEZNE_ID", "KOD", id, true, async (s) => ({
      PARA_ID: await this.para(s.PARA_ID),
      ALIS_FISI_YAZICI_ID: null,
      SATIS_FISI_YAZICI_ID: null,
      ALTIN_ALIS_FISI_YAZICI_ID: null,
      ALTIN_SATIS_FISI_YAZICI_ID: null,
      MUSTERI_TANI_FORMU_YAZICI_ID: null,
    }));

  /** Cari kart (banka hesabı da cari karttır): istatistik ve favori para eşlenir, banka hesabı ve fotoğraf boşaltılır */
  cari = (id: number | null | undefined) =>
    this.kodIle("TODVZ_CARI_KART", "CARI_KART_ID", "KOD", id, true, async (s) => ({
      ALIS_ISTATISTIK_ID: await this.istatistik(s.ALIS_ISTATISTIK_ID),
      SATIS_ISTATISTIK_ID: await this.istatistik(s.SATIS_ISTATISTIK_ID),
      ARBITRAJ_ALIS_ISTATISTIK_ID: await this.istatistik(s.ARBITRAJ_ALIS_ISTATISTIK_ID),
      ARBITRAJ_SATIS_ISTATISTIK_ID: await this.istatistik(s.ARBITRAJ_SATIS_ISTATISTIK_ID),
      FAVORI_PARA_ID: await this.para(s.FAVORI_PARA_ID),
      BANKA_HESABI_ID: null,
      FOTOGRAF_ID: null,
      YETKILI_KISI_ID: null,
    }));

  /** POS cihazı (koduyla; bağlı cari eşlenir) */
  pos = (id: number | null | undefined) =>
    this.kodIle("TODVZ_POS_CIHAZI", "POS_CIHAZI_ID", "KOD", id, true, async (s) => ({ CARI_KART_ID: await this.cari(s.CARI_KART_ID), DEVIR: 0 }));

  /** İskonto / hesap tanımı (Sarraf ödemesinde hesap; koduyla) */
  iskonto = (id: number | null | undefined) => this.kodIle("TODVZ_ISKONTO", "ISKONTO_ID", "KOD", id, true);

  /**
   * Banka hesabı (TODVZ_BANKA): IBAN'la, IBAN'ı yoksa hesap numarasıyla; bulunamazsa kopyalanır (muhasebe kodu boşaltılır). Kopyanın
   * devri (açılış bakiyesi) 0: kaynağın açılışı hedefte ikinci kez sayılmasın (hedefin bakiyesi aktarılan hareketlerden oluşur).
   * POS cihazının devri de aynı nedenle 0.
   */
  banka = async (id: number | null | undefined): Promise<number | null> =>
    (await this.kodIle("TODVZ_BANKA", "BANKA_ID", "IBAN", id, true, () => ({ MUH_HESAP_KODLARI: null, DEVIR: 0 }))) ??
    this.kodIle("TODVZ_BANKA", "BANKA_ID", "HESAP_NO", id, true, () => ({ MUH_HESAP_KODLARI: null, DEVIR: 0 }));

  /** Kasa hesabı (TODVZ_HESAP): koduyla; kopyada bağlı iskonto / hesap tanımı eşlenir */
  hesap = (id: number | null | undefined) =>
    this.kodIle("TODVZ_HESAP", "HESAP_ID", "KOD", id, true, async (s) => ({ ISKONTO_ID: await this.iskonto(s.ISKONTO_ID), EKLEYEN_ID: null, GUNCELLEYEN_ID: null }));

  /** Stok grubu (adı tekil) */
  stokGrup = (id: number | null | undefined) => this.kodIle("TODVZ_STOK_GRUP", "STOK_GRUP_ID", "AD", id, true, () => ({ EKLEYEN_ID: null }));

  /** Fiyat listesi (adı tekil); yalnız listenin kendisi (fiyatlar kartla gelir) */
  fiyatListesi = (id: number | null | undefined) => this.kodIle("TODVZ_STOK_FIYAT_LISTESI", "FIYAT_LISTESI_ID", "AD", id, true, () => ({ EKLEYEN_ID: null }));

  /**
   * Stok kartı (Ticari): koduyla; yoksa kopyalanır — grubu, parası, tedarikçisi eşlenir; ek birimleri, hedefte boşta olan barkodları,
   * reçetesi (malzemeleri de koduyla) ve fiyat listesi fiyatları birlikte gelir. Satış / stok hareketi kartın kendisiyle hedefte oluşur.
   */
  stokKart = (id: number | null | undefined): Promise<number | null> =>
    this.kodIle(
      "TODVZ_STOK_KART",
      "STOK_KART_ID",
      "KOD",
      id,
      true,
      async (s) => ({
        STOK_GRUP_ID: await this.stokGrup(s.STOK_GRUP_ID),
        PARA_ID: await this.para(s.PARA_ID),
        TEDARIKCI_CARI_ID: await this.cari(s.TEDARIKCI_CARI_ID),
        EKLEYEN_ID: null,
        GUNCELLEYEN_ID: null,
      }),
      async (yeni, k) => {
        const A = this.kaynak, R = this.hedef;
        const satirlar = async (tablo: string) =>
          (await tabloVar(A, tablo)) && (await tabloVar(R, tablo))
            ? (await A.request().input("I", sql.Int, k.STOK_KART_ID).query(`SELECT * FROM dbo.${tablo} WHERE STOK_KART_ID=@I`)).recordset || []
            : [];
        const birimEs = new Map<number, number | null>();
        for (const b of await satirlar("TODVZ_STOK_BIRIM")) birimEs.set(Number(b.STOK_BIRIM_ID), await satirEkle(R, "TODVZ_STOK_BIRIM", b, { STOK_KART_ID: yeni }));
        for (const b of await satirlar("TODVZ_STOK_BARKOD")) {
          const dolu = await R.request().input("B", sql.NVarChar(100), String(b.BARKOD ?? "").trim()).query(`SELECT TOP 1 1 AS V FROM dbo.TODVZ_STOK_BARKOD WHERE LTRIM(RTRIM(BARKOD))=@B`);
          if (dolu.recordset?.length) {
            logger.warn(`[Fiş aktarımı] Stok kartı '${String(k.KOD).trim()}': barkod ${b.BARKOD} hedefte başka kartta; kopyaya eklenmedi.`);
            continue;
          }
          await satirEkle(R, "TODVZ_STOK_BARKOD", b, { STOK_KART_ID: yeni, STOK_BIRIM_ID: b.STOK_BIRIM_ID ? birimEs.get(Number(b.STOK_BIRIM_ID)) ?? null : null });
        }
        for (const r of await satirlar("TODVZ_STOK_RECETE")) {
          const malzeme = await this.stokKart(r.MALZEME_KART_ID);
          if (!malzeme) throw new Error(`Stok kartı '${String(k.KOD).trim()}': reçetedeki malzeme kaynak alanda bulunamadı.`);
          await satirEkle(R, "TODVZ_STOK_RECETE", r, { STOK_KART_ID: yeni, MALZEME_KART_ID: malzeme });
        }
        for (const f of await satirlar("TODVZ_STOK_KART_FIYAT")) {
          const liste = await this.fiyatListesi(f.FIYAT_LISTESI_ID);
          if (liste) await satirEkle(R, "TODVZ_STOK_KART_FIYAT", f, { STOK_KART_ID: yeni, FIYAT_LISTESI_ID: liste, GUNCELLEYEN_ID: null });
        }
      }
    );

  /** Parçalama şablonu (adı tekil): girdi kartı ve satırları koduyla */
  parcalamaSablon = (id: number | null | undefined): Promise<number | null> =>
    this.kodIle(
      "TODVZ_STOK_PARCALAMA_SABLON",
      "SABLON_ID",
      "AD",
      id,
      true,
      async (s) => ({ GIRDI_KART_ID: await this.stokKart(s.GIRDI_KART_ID), EKLEYEN_ID: null }),
      async (yeni, k) => {
        if (!(await tabloVar(this.kaynak, "TODVZ_STOK_PARCALAMA_SABLON_SATIR")) || !(await tabloVar(this.hedef, "TODVZ_STOK_PARCALAMA_SABLON_SATIR"))) return;
        const rs = (await this.kaynak.request().input("I", sql.Int, k.SABLON_ID).query(`SELECT * FROM dbo.TODVZ_STOK_PARCALAMA_SABLON_SATIR WHERE SABLON_ID=@I`)).recordset || [];
        for (const x of rs) {
          const kart = await this.stokKart(x.STOK_KART_ID);
          if (!kart) throw new Error(`Parçalama şablonu '${String(k.AD).trim()}': satırdaki stok kartı kaynak alanda bulunamadı.`);
          await satirEkle(this.hedef, "TODVZ_STOK_PARCALAMA_SABLON_SATIR", x, { SABLON_ID: yeni, STOK_KART_ID: kart });
        }
      }
    );

  /** Kayıtsız müşteri (kodu yok): adı + kimlik numarasıyla bulunur, yoksa kopyalanır */
  kayitsizMusteri = async (id: number | null | undefined): Promise<number | null> => {
    const n = Number(id);
    if (!n || n <= 0) return null;
    const anahtar = `TODVZ_KAYITSIZ_MUSTERI:${n}`;
    if (this.onbellek.has(anahtar)) return this.onbellek.get(anahtar)!;
    const k = (await this.kaynak.request().input("I", sql.Int, n).query(`SELECT * FROM dbo.TODVZ_KAYITSIZ_MUSTERI WHERE KAYITSIZ_MUSTERI_ID=@I`)).recordset?.[0];
    let hedefId: number | null = null;
    if (k) {
      const h = await this.hedef
        .request()
        .input("A", sql.NVarChar(300), String(k.AD ?? "").trim())
        .input("V", sql.NVarChar(50), String(k.VERGI_KIMLIK_NO ?? "").trim())
        .query(`SELECT TOP 1 KAYITSIZ_MUSTERI_ID AS ID FROM dbo.TODVZ_KAYITSIZ_MUSTERI
                WHERE LTRIM(RTRIM(ISNULL(AD,'')))=@A AND LTRIM(RTRIM(ISNULL(VERGI_KIMLIK_NO,'')))=@V ORDER BY KAYITSIZ_MUSTERI_ID`);
      hedefId = h.recordset?.[0]?.ID ?? null;
      if (hedefId == null) {
        hedefId = await satirKopyala(this.kaynak, this.hedef, "TODVZ_KAYITSIZ_MUSTERI", "KAYITSIZ_MUSTERI_ID", n);
        this.kopyalanan.push(`TODVZ_KAYITSIZ_MUSTERI:${String(k.AD ?? "").trim()}`);
      }
    }
    this.onbellek.set(anahtar, hedefId);
    return hedefId;
  };

  /** Kullanıcı ve yazıcı kopyalanmaz (şifre, yetki); adıyla bulunamazsa null */
  kullanici = (id: number | null | undefined) => this.kodIle("TODVZ_KULLANICI", "KULLANICI_ID", "AD", id, false);
  yazici = (id: number | null | undefined) => this.kodIle("TODVZ_YAZICI", "YAZICI_ID", "AD", id, false);
}

/** Hedef alanın dönem onay tarihi (yoksa null) */
export const donemOnayTarihi = async (pool: sql.ConnectionPool): Promise<Date | null> => {
  const r = await pool.request().query(`
    IF COL_LENGTH('dbo.TODVZ_TANIM','DONEM_ONAY_TARIHI') IS NULL SELECT CAST(NULL AS DATETIME) AS T
    ELSE EXEC('SELECT TOP 1 DONEM_ONAY_TARIHI AS T FROM dbo.TODVZ_TANIM WITH (NOLOCK)')`);
  const t = r.recordset?.[0]?.T;
  return t ? new Date(t) : null;
};

export const tarihMetni = (d: unknown): string | null => {
  if (!d) return null;
  const t = d instanceof Date ? d : new Date(String(d));
  return isNaN(t.getTime()) ? null : t.toISOString();
};

/**
 * Hızlı Satış işareti (TODVZ_HIZLI_SATIS_FIS: modül + fiş kimliği): kaynaktaki fiş hızlı satıştan geldiyse kopyası da işaretlenir
 * (raporlar ve fiş listesi "Hızlı Satış" ayrımını hedefte de görsün). Tablo iki alanda da yoksa atlanır.
 */
export const hizliSatisIsaretiKopyala = async (
  kaynakPool: sql.ConnectionPool,
  hedefPool: sql.ConnectionPool,
  modul: string,
  kaynakId: number,
  hedefId: number,
  hedefKullaniciId: number | null
): Promise<void> => {
  const q = `SELECT CASE WHEN OBJECT_ID('dbo.TODVZ_HIZLI_SATIS_FIS','U') IS NULL THEN 0 ELSE 1 END AS V`;
  if (Number((await kaynakPool.request().query(q)).recordset?.[0]?.V) !== 1) return;
  const var_ = await kaynakPool.request().input("M", sql.VarChar(20), modul).input("I", sql.Int, kaynakId)
    .query(`SELECT TOP 1 1 AS V FROM dbo.TODVZ_HIZLI_SATIS_FIS WHERE MODUL=@M AND FIS_ID=@I`);
  if (!var_.recordset?.length) return;
  if (Number((await hedefPool.request().query(q)).recordset?.[0]?.V) !== 1) return;
  await hedefPool.request().input("M", sql.VarChar(20), modul).input("I", sql.Int, hedefId).input("K", sql.Int, hedefKullaniciId)
    .query(`IF NOT EXISTS (SELECT 1 FROM dbo.TODVZ_HIZLI_SATIS_FIS WHERE MODUL=@M AND FIS_ID=@I)
      INSERT INTO dbo.TODVZ_HIZLI_SATIS_FIS (MODUL, FIS_ID, KULLANICI_ID) VALUES (@M, @I, @K)`);
};
