import sql from "mssql";
import { BOSALTILACAK_TABLOLAR, KART_KULLANIMLARI, STOK_KART_ALT_TABLOLARI, tabloSinifi, yilDegistir } from "./devirTablolari.js";
import { type Bakiyeler, type MaliyetYontemi, tumBakiyeler, vezneKapanis } from "./devirBakiye.js";

/**
 * Yıl sonu devri motoru (docs/DEVIR_YOL_HARITASI.md §5, F3): eski yılın yedeğinden açılmış yeni veritabanında, TEK İŞLEMDE:
 *  1) tetikleyiciler kapatılır (eski programın eşitleme tetikleyicileri başka veritabanına yazmasın), 2) hareket tabloları boşaltılır,
 *  3) yalnız son kur tablosu kalır, 4) devretmeyen kartlar silinir (kullanılan kart silinmez), 5) açılışlar yeni yılın 01.01'ine yazılır
 *  (cari / emanet / kasa hesabı / banka / POS / ticari stok), 6) vezne açılışı "fark yaz" ile: hedef − (açılışların ve devreden ürünlerin vezneye
 *  etkisi) bakiye düzeltmesi olarak yazılır, anlık vezne bakiyesi hedefe eşitlenir, 7) numaratörler (K14), eş alan / konsolide adları,
 *  8) tetikleyiciler eski hâline döner. Açılış kayıtları LKY_DEVIR_ACILIS'te tutulur (Devri Yenile bunları silip yeniden yazar, K24).
 * Açılış tarihi yeni yılın 01.01'idir (K4, S29: kullanıcı kararı 09.12.2026): yeni yıl raporlarında ilk hareket "2026 yılından devir" olarak çıkar.
 * Açılış kesimden sonra tarihli olduğundan onu okuyan yerler (vezne "fark yaz", Yenile, K27) tarihe değil LKY_DEVIR_ACILIS kimliğine bakar
 * (devirBakiye `acilisDahil`); Kâr / Zarar dönem başı pozisyonu 01.01 tarihli açılışı devir sayar (rapor/kaynak.ts devirAcilisKaydi).
 */

/** Pool ya da Transaction: ikisi de request() verir. İşlem içindeki sorgular aynı bağlantıdan gitmeli (klon havuzu tek bağlantılıdır). */
export type Istekci = { request(): sql.Request };
const havuzGibi = (i: Istekci) => i as unknown as sql.ConnectionPool;

export type NumaratorYontemi = "SIFIRLA" | "DEVAM";
export type TicariMaliyet = "ORTALAMA" | "SON_ALIS";

/** Kullanıcının devirden çıkardıkları (K9, K20: liste hepsi seçili açılır; burada yalnız işareti kaldırılanlar gelir) */
export interface DevirHaric {
  vezne?: string[]; // "vezneId:paraId"
  cariKart?: number[];
  cariBakiye?: string[]; // "cariKartId:paraId"
  emanet?: string[]; // "cariKartId:paraId"
  hesap?: string[]; // "hesapId:paraId"
  banka?: number[];
  pos?: number[];
  stokKart?: number[];
  stokBakiye?: number[];
  urun?: string[]; // "ALTIN:id" | "OZEL:id"
}

export interface DevirSecimi {
  haric: DevirHaric;
  kayitsizMusteri: boolean;
  maliyetYontemi: MaliyetYontemi;
  numaratorYontemi: NumaratorYontemi;
  ticariMaliyet: TicariMaliyet;
}

export interface MotorBaglam {
  eskiYil: number;
  yeniYil: number;
  /** Kesim günü (YYYY-AA-GG), dahil */
  gun: string;
  kaynakDbAdi: string;
  /** Eş alanın (R + A) yeni veritabanı adı; eş yoksa null */
  esYeniDbAdi: string | null;
  /** Eş alanın eski yıl veritabanı adı (tetikleyici uyarısı); eş yoksa null */
  esKaynakDbAdi?: string | null;
  /** Devri yapanın bu veritabanındaki kullanıcı kimliği (açılışların EKLEYEN_ID'si); yoksa ilk yönetici */
  kullaniciId: number | null;
  /** Para → birim açılış maliyeti (TL, K12) */
  maliyetler: Map<number, number>;
  /** Merkezde kullanılan cari kartlar (mobil erişim): silinmez */
  kilitliCariler: number[];
}

export interface MotorSonucu {
  beklenen: Bakiyeler;
  silinen: { cari: number; stok: number; urun: number; kayitsizMusteri: number; kurTablosu: number };
  kullanildigiIcinKalan: { cari: number; stok: number };
  bosaltilan: { tablo: string; satir: number }[];
  siniflandirilmamis: string[];
  numaratorler: { tur: number; eskiOnek: string; yeniOnek: string; eskiSayac: number; yeniSayac: number }[];
  tetikUyarilari: string[];
  acilisSayilari: Record<string, number>;
}

const ACIKLAMA = (eskiYil: number) => `${eskiYil} yılından devir`;
const EPS = 0.0000005;
const dolu = (x: number) => Math.abs(x) > EPS;
const sayiListesi = (x: unknown): number[] => (Array.isArray(x) ? x.map(Number).filter((n) => Number.isInteger(n) && n > 0) : []);
const metinKumesi = (x: unknown): Set<string> => new Set(Array.isArray(x) ? x.map((s) => String(s)) : []);
const kd = (ad: string) => `[${String(ad).replace(/]/g, "]]")}]`;
const nm = (s: string) => `N'${String(s).replace(/'/g, "''")}'`;
/** Sayıyı SQL'e güvenli yazar (float, bilimsel gösterim yok) */
const sq = (n: number) => {
  const v = Number(n);
  if (!Number.isFinite(v)) return "0";
  return v.toPrecision(17).includes("e") ? v.toFixed(12) : String(v);
};

/** Hedef bakiyelerden kullanıcının seçtiklerini süzer: yeni yılın açılışında olması gereken (devir raporunun "devredilen" sütunu) */
export function beklenenBakiyeler(hedef: Bakiyeler, secim: DevirSecimi): Bakiyeler {
  const h = secim.haric || {};
  const vezne = metinKumesi(h.vezne), cariB = metinKumesi(h.cariBakiye), emanet = metinKumesi(h.emanet), hesap = metinKumesi(h.hesap), urun = metinKumesi(h.urun);
  const banka = new Set(sayiListesi(h.banka)), pos = new Set(sayiListesi(h.pos)), stokB = new Set(sayiListesi(h.stokBakiye));
  return {
    vezne: hedef.vezne.filter((x) => !vezne.has(`${x.vezneId}:${x.paraId}`)),
    cari: hedef.cari.filter((x) => !cariB.has(`${x.cariKartId}:${x.paraId}`)),
    emanet: hedef.emanet.filter((x) => !emanet.has(`${x.cariKartId}:${x.paraId}`)),
    hesap: hedef.hesap.filter((x) => !hesap.has(`${x.hesapId}:${x.paraId}`)),
    banka: hedef.banka.filter((x) => !banka.has(x.bankaId)),
    pos: hedef.pos.filter((x) => !pos.has(x.posCihaziId)),
    stok: hedef.stok.filter((x) => dolu(x.miktar) && !stokB.has(x.stokKartId)),
    urun: hedef.urun.filter((x) => !urun.has(`${x.tur}:${x.id}`)),
  };
}

/** Kartı silinemeyecek (bakiyesi devreden) cariler ve stoklar — K21 kilidi */
export function kilitliKartlar(beklenen: Bakiyeler): { cari: Set<number>; stok: Set<number> } {
  return {
    cari: new Set([...beklenen.cari.map((x) => x.cariKartId), ...beklenen.emanet.map((x) => x.cariKartId)]),
    stok: new Set(beklenen.stok.map((x) => x.stokKartId)),
  };
}

const tablolar = async (i: Istekci): Promise<Set<string>> =>
  new Set((await i.request().query(`SELECT UPPER(name) n FROM sys.tables WHERE schema_id = SCHEMA_ID('dbo')`)).recordset.map((x: any) => String(x.n)));
const kolonVar = async (i: Istekci, tablo: string, kolon: string) =>
  Number((await i.request().input("t", sql.NVarChar(200), `dbo.${tablo}`).input("k", sql.NVarChar(128), kolon).query(`SELECT CASE WHEN COL_LENGTH(@t,@k) IS NULL THEN 0 ELSE 1 END v`)).recordset[0]?.v) === 1;

/** Kart tabloları: devirde yeni yılın kimlikleri ileri bir aralıktan başlar (Devri Yenile, K24) */
export const SINIR_TABLOLARI: readonly string[] = [
  "TODVZ_CARI_KART", "TODVZ_STOK_KART", "TODVZ_ALTIN_URUN", "TODVZ_OZEL_URUN", ...STOK_KART_ALT_TABLOLARI,
  // Bakiyesi devreden tanımlar ve kullanıcı (K24): yeni yılda sonradan açılan kasa hesabı / banka / POS eski yılın sonradan açtığıyla aynı
  // kimliği alırsa Yenile eski yılın bakiyesini yanlış karta yazardı
  "TODVZ_PARA", "TODVZ_VEZNE", "TODVZ_HESAP", "TODVZ_BANKA", "TODVZ_POS_CIHAZI", "TODVZ_KULLANICI",
];
export const KIMLIK_ARALIGI = 100000;

/**
 * Eski yıl devirden sonra da kart açabilir (kesimden önceye kayıt girilir); yeni yıl da açar. İkisi aynı kimliği alırsa Devri Yenile eski yılın
 * kartını yeni yıla getiremez, bakiyesi başka karta yazılırdı. Yeni yılın kimlik sayacı KIMLIK_ARALIGI ileri alınır; eski yılın sonraki
 * kartları (SON_ID'den büyük, aralığın altında) Yenile'de aynı kimlikle getirilir. SON_ID'ye kadar olup yeni yılda bulunmayan kart yeni
 * yılda silinmiştir: geri getirilmez.
 */
async function kimlikAraliklariniAc(i: Istekci, mevcut: Set<string>): Promise<void> {
  await i.request().batch(`DELETE FROM dbo.LKY_DEVIR_SINIR;`);
  for (const t of SINIR_TABLOLARI) {
    if (!mevcut.has(t)) continue;
    // Son verilen kimlik: hiç satır yazılmamış tabloda (last_value NULL) ilk satır tohum değerini alır, sınır tohumun bir altıdır
    // (IDENT_CURRENT burada tohumu döner; eski yılın ilk kartı sınırın üstünde sayılmazdı)
    const r = await i.request().input("t", sql.NVarChar(200), `dbo.${t}`).query(`
      SELECT CASE WHEN OBJECTPROPERTY(OBJECT_ID(@t),'TableHasIdentity') = 1 THEN 1 ELSE 0 END k,
        (SELECT TOP 1 ISNULL(CAST(ic.last_value AS bigint), CAST(ic.seed_value AS bigint) - CAST(ic.increment_value AS bigint))
         FROM sys.identity_columns ic WHERE ic.object_id = OBJECT_ID(@t)) s`);
    if (Number(r.recordset[0]?.k) !== 1) continue;
    const son = Number(r.recordset[0].s) || 0;
    const yeni = son + KIMLIK_ARALIGI;
    await i.request().batch(`DBCC CHECKIDENT ('dbo.${t}', RESEED, ${yeni}) WITH NO_INFOMSGS;
      INSERT INTO dbo.LKY_DEVIR_SINIR (TABLO, SON_ID, YENI_BASLANGIC) VALUES ('${t}', ${son}, ${yeni});`);
  }
}

/** Kimlik listesini geçici tabloya yazar (#ad (ID int)); parametresiz, doğrulanmış tamsayılarla 1000'erli */
export async function kimlikTablosu(i: Istekci, ad: string, idler: number[]): Promise<void> {
  await i.request().batch(`IF OBJECT_ID('tempdb..${ad}') IS NOT NULL DROP TABLE ${ad}; CREATE TABLE ${ad} (ID int NOT NULL PRIMARY KEY);`);
  const tekil = [...new Set(idler.filter((n) => Number.isInteger(n) && n > 0))];
  for (let k = 0; k < tekil.length; k += 1000) {
    const parca = tekil.slice(k, k + 1000);
    await i.request().batch(`INSERT INTO ${ad} (ID) VALUES ${parca.map((n) => `(${n})`).join(",")};`);
  }
}

/** Devir ve Devri Yenile'nin yeni veritabanında tuttuğu kayıt tabloları */
export async function kayitTablolariniKur(i: Istekci): Promise<void> {
  await i.request().batch(`
    IF OBJECT_ID('dbo.LKY_DEVIR','U') IS NULL
      CREATE TABLE dbo.LKY_DEVIR (
        DEVIR_NO INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        KAYNAK_DB NVARCHAR(128) NOT NULL, ESKI_YIL INT NOT NULL, YENI_YIL INT NOT NULL, KESIM DATE NOT NULL,
        SECENEKLER NVARCHAR(MAX) NULL, TARIH DATETIME NOT NULL DEFAULT GETDATE(), ISLEM VARCHAR(10) NOT NULL DEFAULT 'DEVIR');
    IF OBJECT_ID('dbo.LKY_DEVIR_ACILIS','U') IS NULL
      CREATE TABLE dbo.LKY_DEVIR_ACILIS (TABLO VARCHAR(60) NOT NULL, KAYIT_ID INT NOT NULL, CONSTRAINT PK_LKY_DEVIR_ACILIS PRIMARY KEY (TABLO, KAYIT_ID));
    IF OBJECT_ID('dbo.LKY_DEVIR_MALIYET','U') IS NULL
      CREATE TABLE dbo.LKY_DEVIR_MALIYET (
        PARA_ID INT NOT NULL PRIMARY KEY, MIKTAR FLOAT NOT NULL, BIRIM_MALIYET FLOAT NOT NULL, YONTEM VARCHAR(20) NOT NULL, KESIM DATE NOT NULL);
    IF OBJECT_ID('dbo.LKY_DEVIR_SINIR','U') IS NULL
      CREATE TABLE dbo.LKY_DEVIR_SINIR (TABLO VARCHAR(60) NOT NULL PRIMARY KEY, SON_ID BIGINT NOT NULL, YENI_BASLANGIC BIGINT NOT NULL);
    IF OBJECT_ID('dbo.TODVZ_VEZNE_BAKIYE_DUZELTME','U') IS NULL
      CREATE TABLE dbo.TODVZ_VEZNE_BAKIYE_DUZELTME (
        VEZNE_BAKIYE_DUZELTME_ID INT IDENTITY(1,1) NOT NULL PRIMARY KEY, VEZNE_ID INT NOT NULL, PARA_ID INT NOT NULL, MIKTAR FLOAT NOT NULL,
        ESKI_MIKTAR FLOAT NULL, YENI_MIKTAR FLOAT NULL, TARIH DATETIME NOT NULL, KAYNAK TINYINT NOT NULL, ACIKLAMA VARCHAR(200) NULL,
        EKLEYEN_ID INT NULL, EKLEME_ZAMANI DATETIME NOT NULL DEFAULT GETDATE());`);
}

/** Açık tetikleyicileri kapatır; geri açmak için kapatılanların listesini döner */
export async function tetikleyicileriKapat(i: Istekci): Promise<{ tablo: string; ad: string }[]> {
  const r = await i.request().query(`SELECT OBJECT_NAME(t.parent_id) tablo, t.name ad FROM sys.triggers t
    WHERE t.parent_class = 1 AND t.is_disabled = 0 AND OBJECTPROPERTY(t.parent_id, 'IsUserTable') = 1`);
  const kapatilan = r.recordset.map((x: any) => ({ tablo: String(x.tablo), ad: String(x.ad) }));
  for (const t of kapatilan) await i.request().batch(`DISABLE TRIGGER ${kd(t.ad)} ON dbo.${kd(t.tablo)};`);
  return kapatilan;
}

export async function tetikleyicileriAc(i: Istekci, liste: { tablo: string; ad: string }[]): Promise<void> {
  for (const t of liste) await i.request().batch(`ENABLE TRIGGER ${kd(t.ad)} ON dbo.${kd(t.tablo)};`);
}

/**
 * Hareket tablolarını boşaltır. Silme sırası yabancı anahtarlara göre (önce çocuk); başka tablonun başvurmadığı tablo TRUNCATE (hızlı, işlem
 * içinde geri alınabilir), başvurulan DELETE. Sınıflandırılmamış tablo adlarını döner (olduğu gibi kalır).
 */
async function hareketleriBosalt(i: Istekci, mevcut: Set<string>): Promise<{ bosaltilan: { tablo: string; satir: number }[]; siniflandirilmamis: string[] }> {
  const bosalt = [...mevcut].filter((t) => tabloSinifi(t) === "BOSALT");
  const fk = (await i.request().query(`SELECT UPPER(OBJECT_NAME(parent_object_id)) cocuk, UPPER(OBJECT_NAME(referenced_object_id)) ebeveyn FROM sys.foreign_keys`)).recordset as { cocuk: string; ebeveyn: string }[];
  const basvurulan = new Set(fk.map((f) => f.ebeveyn));
  // Topolojik sıra: bir tabloyu silmeden önce ona başvuran (boşaltılacak) çocuklar silinir
  const kalan = new Set(bosalt);
  const sira: string[] = [];
  while (kalan.size) {
    const hazir = [...kalan].filter((t) => !fk.some((f) => f.ebeveyn === t && f.cocuk !== t && kalan.has(f.cocuk)));
    const secilen = hazir.length ? hazir : [...kalan]; // döngü varsa (olmamalı) kalanlar sırayla
    for (const t of secilen.sort()) {
      sira.push(t);
      kalan.delete(t);
    }
  }
  const bosaltilan: { tablo: string; satir: number }[] = [];
  for (const t of sira) {
    const n = Number((await i.request().query(`SELECT COUNT_BIG(*) n FROM dbo.${kd(t)}`)).recordset[0]?.n) || 0;
    if (!n) continue;
    if (basvurulan.has(t)) await i.request().batch(`DELETE FROM dbo.${kd(t)};`);
    else await i.request().batch(`TRUNCATE TABLE dbo.${kd(t)};`);
    bosaltilan.push({ tablo: t, satir: n });
  }
  const siniflandirilmamis = [...mevcut].filter((t) => tabloSinifi(t) === "BILINMIYOR").sort();
  return { bosaltilan, siniflandirilmamis };
}

/** Kur: her kur türünün kesime kadarki son tablosu ve kesimden sonrakiler kalır (geç devirde yeni yılın ilk günlerinin kurları gerekir) */
async function kurlariBuda(i: Istekci, gun: string): Promise<number> {
  const r = await i.request().input("t", sql.Date, gun).query(`
    IF OBJECT_ID('dbo.TODVZ_KUR_TABLOSU','U') IS NULL BEGIN SELECT 0 n; RETURN; END
    ;WITH SON AS (
      SELECT KUR_TABLOSU_ID, ROW_NUMBER() OVER (PARTITION BY TUR ORDER BY TARIH DESC, ZAMAN DESC, KUR_TABLOSU_ID DESC) s
      FROM dbo.TODVZ_KUR_TABLOSU WHERE CAST(TARIH AS date) <= @t)
    SELECT KUR_TABLOSU_ID INTO #kurKalan FROM SON WHERE s = 1
    UNION SELECT KUR_TABLOSU_ID FROM dbo.TODVZ_KUR_TABLOSU WHERE CAST(TARIH AS date) > @t;
    IF OBJECT_ID('dbo.TODVZ_KUR','U') IS NOT NULL
      DELETE K FROM dbo.TODVZ_KUR K WHERE NOT EXISTS (SELECT 1 FROM #kurKalan X WHERE X.KUR_TABLOSU_ID = K.KUR_TABLOSU_ID);
    DELETE T FROM dbo.TODVZ_KUR_TABLOSU T WHERE NOT EXISTS (SELECT 1 FROM #kurKalan X WHERE X.KUR_TABLOSU_ID = T.KUR_TABLOSU_ID);
    SELECT @@ROWCOUNT n;
    DROP TABLE #kurKalan;`);
  return Number(r.recordset?.[0]?.n) || 0;
}

/**
 * Kartı kullanan kalan kayıtlar için NOT EXISTS koşulları (yalnız var olan tablo / kolonlar). Kartın kendi tablosundaki öz başvurular da sayılır
 * (silinecek kartın kendisi hariç).
 */
async function kullanimKosullari(i: Istekci, mevcut: Set<string>, tur: "cari" | "stok", takma: string, pk: string): Promise<string> {
  const kartTablosu = tur === "cari" ? "TODVZ_CARI_KART" : "TODVZ_STOK_KART";
  const alt = new Set<string>(tur === "stok" ? STOK_KART_ALT_TABLOLARI : []);
  const liste = new Map<string, { tablo: string; kolon: string }>();
  for (const k of KART_KULLANIMLARI[tur]) liste.set(`${k.tablo}.${k.kolon}`, k);
  // Veritabanındaki yabancı anahtarlar da (bilinen listede olmasa bile): kullanılan kart silinmeye çalışılıp işlem düşmesin
  const fk = await i.request().input("t", sql.NVarChar(200), `dbo.${kartTablosu}`).query(`
    SELECT UPPER(OBJECT_NAME(c.parent_object_id)) tablo, COL_NAME(c.parent_object_id, c.parent_column_id) kolon
    FROM sys.foreign_key_columns c WHERE c.referenced_object_id = OBJECT_ID(@t)`);
  for (const x of fk.recordset as any[]) if (!alt.has(String(x.tablo))) liste.set(`${x.tablo}.${x.kolon}`, { tablo: String(x.tablo), kolon: String(x.kolon) });
  const parcalar: string[] = [];
  for (const k of liste.values()) {
    if (!mevcut.has(k.tablo) || !(await kolonVar(i, k.tablo, k.kolon))) continue;
    const ozBasvuru = k.tablo === kartTablosu;
    parcalar.push(`NOT EXISTS (SELECT 1 FROM dbo.${kd(k.tablo)} R WHERE R.${kd(k.kolon)} = ${takma}.${pk}${ozBasvuru ? ` AND R.${pk} <> ${takma}.${pk}` : ""})`);
  }
  return parcalar.length ? ` AND ${parcalar.join(" AND ")}` : "";
}

export async function acilisVarsayilanlari(i: Istekci, kullaniciId: number | null): Promise<{ kullaniciId: number; vezneId: number }> {
  const r = await i.request().input("k", sql.Int, kullaniciId).query(`
    SELECT
      COALESCE((SELECT KULLANICI_ID FROM dbo.TODVZ_KULLANICI WHERE KULLANICI_ID = @k),
               (SELECT MIN(KULLANICI_ID) FROM dbo.TODVZ_KULLANICI WHERE ISNULL(CAST(SISTEM_YONETICISI AS int),0) = 1),
               (SELECT MIN(KULLANICI_ID) FROM dbo.TODVZ_KULLANICI)) k,
      COALESCE((SELECT V.VEZNE_ID FROM dbo.TODVZ_KULLANICI U JOIN dbo.TODVZ_VEZNE V ON V.VEZNE_ID = U.VEZNE_ID WHERE U.KULLANICI_ID = @k),
               (SELECT MIN(VEZNE_ID) FROM dbo.TODVZ_VEZNE)) v`);
  const x = r.recordset[0] || {};
  if (!x.k) throw new Error("Veritabanında kullanıcı yok; açılış kayıtları yazılamaz.");
  if (!x.v) throw new Error("Veritabanında vezne yok; açılış kayıtları yazılamaz.");
  return { kullaniciId: Number(x.k), vezneId: Number(x.v) };
}

/**
 * Açılış kayıtlarını yazar (cari, emanet, kasa hesabı, banka / POS devri, ticari stok, açılış maliyeti) ve LKY_DEVIR_ACILIS'e işler.
 * Vezneyi en son "fark yaz"la eşitler. Devir ve Devri Yenile ortak kullanır; önceki açılışlar çağırmadan önce silinmiş olmalı.
 */
export async function acilislariYaz(
  i: Istekci,
  beklenen: Bakiyeler,
  b: { gun: string; eskiYil: number; kullaniciId: number; vezneId: number; maliyetler: Map<number, number>; maliyetYontemi: MaliyetYontemi; ticariMaliyet: TicariMaliyet; mevcut: Set<string> }
): Promise<Record<string, number>> {
  const aciklama = nm(ACIKLAMA(b.eskiYil));
  // Açılış yeni yılın 01.01'i (K4, S29), günün başı: aynı gün girilen fişlerden önce gelir. Kesimden sonraki tarih olduğu için açılışı okuyan
  // yerler LKY_DEVIR_ACILIS kimliğine bakar. Stok hareketi UTC tutar: 00:00 UTC hem ham tarihle hem +3 saatle (YEREL_GUN) 01.01'dir.
  const acilisGunu = `${b.eskiYil + 1}-01-01`;
  const tarih = `CAST('${acilisGunu}T00:00:00' AS datetime)`; // yerel saat tutan tablolar
  const tarihUtc = `CAST('${acilisGunu}T00:00:00' AS datetime)`; // UTC tutan tablolar (stok hareketi; yerel 03:00)
  const sayilar: Record<string, number> = {};

  // 1) Cari: cari × yön (borç / alacak) başına bir hareket (HAREKET_TIPI 5 "Devir"), para başına satır (K10)
  if (beklenen.cari.length) {
    await i.request().batch(`IF OBJECT_ID('tempdb..#ac') IS NOT NULL DROP TABLE #ac; CREATE TABLE #ac (CARI INT, TIP TINYINT, PARA INT, MEBLAG FLOAT);
      IF OBJECT_ID('tempdb..#ach') IS NOT NULL DROP TABLE #ach; CREATE TABLE #ach (ID INT, CARI INT, TIP TINYINT);`);
    for (let k = 0; k < beklenen.cari.length; k += 800) {
      const parca = beklenen.cari.slice(k, k + 800);
      await i.request().batch(`INSERT INTO #ac VALUES ${parca.map((x) => `(${x.cariKartId}, ${x.bakiye > 0 ? 0 : 1}, ${x.paraId}, ${sq(Math.abs(x.bakiye))})`).join(",")};`);
    }
    await i.request().batch(`
      INSERT INTO dbo.TODVZ_CARI_HAREKET (CARI_KART_ID, TARIH, HAREKET_TIPI, ACIKLAMA, TIP, EKLEYEN_ID, EKLEME_ZAMANI, GUNCELLEYEN_ID, GUNCELLEME_ZAMANI, VEZNE_ID)
      OUTPUT inserted.CARI_HAREKET_ID, inserted.CARI_KART_ID, inserted.TIP INTO #ach (ID, CARI, TIP)
      SELECT DISTINCT CARI, ${tarih}, 5, ${aciklama}, TIP, ${b.kullaniciId}, GETDATE(), ${b.kullaniciId}, GETDATE(), ${b.vezneId} FROM #ac;
      INSERT INTO dbo.TODVZ_CARI_HAREKET_SATIRI (CARI_HAREKET_ID, SATIR_NO, PARA_ID, MEBLAG)
      SELECT H.ID, ROW_NUMBER() OVER (PARTITION BY H.ID ORDER BY A.PARA), A.PARA, A.MEBLAG FROM #ac A JOIN #ach H ON H.CARI = A.CARI AND H.TIP = A.TIP;
      INSERT INTO dbo.LKY_DEVIR_ACILIS (TABLO, KAYIT_ID) SELECT 'TODVZ_CARI_HAREKET', ID FROM #ach;
      DROP TABLE #ac; DROP TABLE #ach;`);
    sayilar.cari = beklenen.cari.length;
  }

  // 2) Emanet: cari × yön başına bir dekont (alma TIP 0 / verme TIP 1), para başına satır; vezne etkisi 6. adımda dengelenir
  if (beklenen.emanet.length) {
    await i.request().batch(`IF OBJECT_ID('tempdb..#ae') IS NOT NULL DROP TABLE #ae; CREATE TABLE #ae (CARI INT, TIP TINYINT, PARA INT, MEBLAG FLOAT);
      IF OBJECT_ID('tempdb..#aed') IS NOT NULL DROP TABLE #aed; CREATE TABLE #aed (ID INT, CARI INT, TIP TINYINT);`);
    for (let k = 0; k < beklenen.emanet.length; k += 800) {
      const parca = beklenen.emanet.slice(k, k + 800);
      await i.request().batch(`INSERT INTO #ae VALUES ${parca.map((x) => `(${x.cariKartId}, ${x.miktar > 0 ? 0 : 1}, ${x.paraId}, ${sq(Math.abs(x.miktar))})`).join(",")};`);
    }
    await i.request().batch(`
      INSERT INTO dbo.TODVZ_CARI_DEKONT (TIP, TARIH, ACIKLAMA, KUR_CINSI, BORCLU_ID, ALACAKLI_ID, SATIR_DURUMU, EVRAK_TURU, EKLEYEN_ID, EKLEME_ZAMANI, GUNCELLEYEN_ID, GUNCELLEME_ZAMANI, VEZNE_ID)
      OUTPUT inserted.CARI_DEKONT_ID, inserted.BORCLU_ID, inserted.TIP INTO #aed (ID, CARI, TIP)
      SELECT DISTINCT TIP, ${tarih}, ${aciklama}, 0, CARI, CARI, 0, 0, ${b.kullaniciId}, GETDATE(), ${b.kullaniciId}, GETDATE(), ${b.vezneId} FROM #ae;
      INSERT INTO dbo.TODVZ_CARI_DEKONT_SATIRI (CARI_DEKONT_ID, TIP, SATIR_NO, PARA_ID, MEBLAG, KUR, GISE_KURU)
      SELECT D.ID, A.TIP, ROW_NUMBER() OVER (PARTITION BY D.ID ORDER BY A.PARA), A.PARA, A.MEBLAG, 0, 0 FROM #ae A JOIN #aed D ON D.CARI = A.CARI AND D.TIP = A.TIP;
      INSERT INTO dbo.LKY_DEVIR_ACILIS (TABLO, KAYIT_ID) SELECT 'TODVZ_CARI_DEKONT', ID FROM #aed;
      DROP TABLE #ae; DROP TABLE #aed;`);
    sayilar.emanet = beklenen.emanet.length;
  }

  // 3) Kasa hesabı: hesap × para başına bir hareket (K13)
  if (beklenen.hesap.length) {
    await i.request().batch(`IF OBJECT_ID('tempdb..#ah') IS NOT NULL DROP TABLE #ah; CREATE TABLE #ah (ID INT);`);
    for (let k = 0; k < beklenen.hesap.length; k += 800) {
      const parca = beklenen.hesap.slice(k, k + 800);
      await i.request().batch(`
        INSERT INTO dbo.TODVZ_HESAP_HAREKETI (HESAP_ID, TARIH, ACIKLAMA, TIP, PARA_ID, MEBLAG, KDV_ORANI, KDV, EKLEYEN_ID, EKLEME_ZAMANI, GUNCELLEYEN_ID, GUNCELLEME_ZAMANI, VEZNE_ID)
        OUTPUT inserted.HESAP_HAREKETI_ID INTO #ah (ID)
        VALUES ${parca.map((x) => `(${x.hesapId}, ${tarih}, ${aciklama}, ${x.bakiye > 0 ? 0 : 1}, ${x.paraId}, ${sq(Math.abs(x.bakiye))}, 0, 0, ${b.kullaniciId}, GETDATE(), ${b.kullaniciId}, GETDATE(), ${b.vezneId})`).join(",")};`);
    }
    await i.request().batch(`INSERT INTO dbo.LKY_DEVIR_ACILIS (TABLO, KAYIT_ID) SELECT 'TODVZ_HESAP_HAREKETI', ID FROM #ah; DROP TABLE #ah;`);
    sayilar.hesap = beklenen.hesap.length;
  }

  // 4) Banka ve POS devri: kartın DEVIR alanı kesim bakiyesi olur (devretmeyen 0)
  if (b.mevcut.has("TODVZ_BANKA") && (await kolonVar(i, "TODVZ_BANKA", "DEVIR"))) {
    await i.request().batch(`UPDATE dbo.TODVZ_BANKA SET DEVIR = 0;`);
    for (const x of beklenen.banka) await i.request().batch(`UPDATE dbo.TODVZ_BANKA SET DEVIR = ${sq(x.bakiye)} WHERE BANKA_ID = ${x.bankaId};`);
    sayilar.banka = beklenen.banka.length;
  }
  if (b.mevcut.has("TODVZ_POS_CIHAZI") && (await kolonVar(i, "TODVZ_POS_CIHAZI", "DEVIR"))) {
    await i.request().batch(`UPDATE dbo.TODVZ_POS_CIHAZI SET DEVIR = 0;`);
    for (const x of beklenen.pos) await i.request().batch(`UPDATE dbo.TODVZ_POS_CIHAZI SET DEVIR = ${sq(x.bakiye)} WHERE POS_CIHAZI_ID = ${x.posCihaziId};`);
    sayilar.pos = beklenen.pos.length;
  }

  // 5) Ticari stok: kart başına bir "Devir" hareketi (BELGE_TURU 0), birim maliyet seçilen yönteme göre (K26)
  if (beklenen.stok.length && b.mevcut.has("TODVZ_STOK_HAREKET")) {
    await i.request().batch(`IF OBJECT_ID('tempdb..#as') IS NOT NULL DROP TABLE #as; CREATE TABLE #as (ID INT);`);
    for (let k = 0; k < beklenen.stok.length; k += 800) {
      const parca = beklenen.stok.slice(k, k + 800);
      await i.request().batch(`
        INSERT INTO dbo.TODVZ_STOK_HAREKET (STOK_KART_ID, TARIH, BELGE_TURU, BELGE_ID, SATIR_NO, GIRIS, CIKIS, BIRIM_FIYAT, EKLEYEN_ID, EKLEME_ZAMANI)
        OUTPUT inserted.STOK_HAREKET_ID INTO #as (ID)
        VALUES ${parca
          .map((x) => {
            const m = b.ticariMaliyet === "SON_ALIS" ? x.sonAlis : x.ortalamaMaliyet;
            return `(${x.stokKartId}, ${tarihUtc}, 0, 0, 0, ${sq(Math.max(x.miktar, 0))}, ${sq(Math.max(-x.miktar, 0))}, ${sq(m)}, ${b.kullaniciId}, GETDATE())`;
          })
          .join(",")};`);
    }
    await i.request().batch(`INSERT INTO dbo.LKY_DEVIR_ACILIS (TABLO, KAYIT_ID) SELECT 'TODVZ_STOK_HAREKET', ID FROM #as; DROP TABLE #as;`);
    sayilar.stok = beklenen.stok.length;
  }

  // 6) Kuyum / döviz açılış maliyeti (K12): para başına kesimdeki pozisyon (devreden vezne + cari) ve birim maliyet; Kâr / Zarar havuzu buradan başlar
  await i.request().batch(`DELETE FROM dbo.LKY_DEVIR_MALIYET;`);
  {
    const poz = new Map<number, number>();
    for (const v of beklenen.vezne) poz.set(v.paraId, (poz.get(v.paraId) || 0) + v.miktar);
    for (const c of beklenen.cari) poz.set(c.paraId, (poz.get(c.paraId) || 0) + c.bakiye);
    const satir: string[] = [];
    for (const [paraId, miktar] of poz) {
      const m = b.maliyetler.get(paraId);
      if (m && m > 0 && miktar > EPS) satir.push(`(${paraId}, ${sq(miktar)}, ${sq(m)}, '${b.maliyetYontemi}', '${b.gun}')`);
    }
    if (satir.length) await i.request().batch(`INSERT INTO dbo.LKY_DEVIR_MALIYET (PARA_ID, MIKTAR, BIRIM_MALIYET, YONTEM, KESIM) VALUES ${satir.join(",")};`);
    sayilar.maliyet = satir.length;
  }

  // 7) Vezne "fark yaz": şu anki vezne (devreden ürünler, emanet / kasa açılışlarının etkisi) ile hedef arasındaki fark bakiye düzeltmesi (KAYNAK 2).
  //    Açılışlar 01.01 tarihli (kesimden sonra): kimliğiyle sayılır; kesimden sonra tarihli yeni yıl fişleri (Yenile) sayılmaz.
  const simdi = await vezneKapanis(havuzGibi(i), b.gun, true);
  const anahtar = (v: number, p: number) => `${v}:${p}`;
  const hedef = new Map(beklenen.vezne.map((x) => [anahtar(x.vezneId, x.paraId), x]));
  const suan = new Map(simdi.map((x) => [anahtar(x.vezneId, x.paraId), x]));
  const duzeltme: string[] = [];
  for (const k of new Set([...hedef.keys(), ...suan.keys()])) {
    const h = hedef.get(k)?.miktar || 0, s = suan.get(k)?.miktar || 0;
    const [v, p] = k.split(":").map(Number);
    if (dolu(h - s)) duzeltme.push(`(${v}, ${p}, ${sq(h - s)}, ${sq(s)}, ${sq(h)}, ${tarih}, 2, ${nm(ACIKLAMA(b.eskiYil))}, ${b.kullaniciId})`);
  }
  if (duzeltme.length) {
    await i.request().batch(`IF OBJECT_ID('tempdb..#ad') IS NOT NULL DROP TABLE #ad; CREATE TABLE #ad (ID INT);`);
    for (let k = 0; k < duzeltme.length; k += 800)
      await i.request().batch(`INSERT INTO dbo.TODVZ_VEZNE_BAKIYE_DUZELTME (VEZNE_ID, PARA_ID, MIKTAR, ESKI_MIKTAR, YENI_MIKTAR, TARIH, KAYNAK, ACIKLAMA, EKLEYEN_ID)
        OUTPUT inserted.VEZNE_BAKIYE_DUZELTME_ID INTO #ad (ID) VALUES ${duzeltme.slice(k, k + 800).join(",")};`);
    await i.request().batch(`INSERT INTO dbo.LKY_DEVIR_ACILIS (TABLO, KAYIT_ID) SELECT 'TODVZ_VEZNE_BAKIYE_DUZELTME', ID FROM #ad; DROP TABLE #ad;`);
  }
  sayilar.vezne = beklenen.vezne.length;
  sayilar.vezneDuzeltme = duzeltme.length;
  return sayilar;
}

/** Numaratörler (K14). Önekinde eski yıl geçenler (e-Döviz DAA2026 gibi; GİB numarası yıl taşır) her iki yöntemde de yeni yıla geçer ve 1'den başlar. */
async function numaratorler(i: Istekci, b: { eskiYil: number; yeniYil: number; yontem: NumaratorYontemi }) {
  const r = await i.request().query(`IF OBJECT_ID('dbo.TODVZ_NUMERATOR','U') IS NULL SELECT TOP 0 0 YAZICI_ID, 0 TUR, '' ONEK, 0 BASLANGIC ELSE
    SELECT YAZICI_ID, TUR, ONEK, BASLANGIC FROM dbo.TODVZ_NUMERATOR`);
  const degisen: MotorSonucu["numaratorler"] = [];
  for (const x of r.recordset as any[]) {
    const eskiOnek = String(x.ONEK ?? "");
    const yil = yilDegistir(eskiOnek.trim(), b.eskiYil, b.yeniYil);
    const yeniOnek = yil ?? eskiOnek;
    const sifirla = !!yil || b.yontem === "SIFIRLA";
    const yeniSayac = sifirla ? 1 : Number(x.BASLANGIC);
    if (yeniOnek === eskiOnek && yeniSayac === Number(x.BASLANGIC)) continue;
    await i.request()
      .input("y", sql.Int, x.YAZICI_ID)
      .input("t", sql.TinyInt, x.TUR)
      .input("eo", sql.VarChar(50), x.ONEK)
      .input("o", sql.VarChar(50), yeniOnek)
      .input("s", sql.Int, yeniSayac)
      .query(`UPDATE dbo.TODVZ_NUMERATOR SET ONEK = @o, BASLANGIC = @s
              WHERE ((YAZICI_ID IS NULL AND @y IS NULL) OR YAZICI_ID = @y) AND TUR = @t AND ((ONEK IS NULL AND @eo IS NULL) OR ONEK = @eo)`);
    degisen.push({ tur: Number(x.TUR), eskiOnek, yeniOnek, eskiSayac: Number(x.BASLANGIC), yeniSayac });
  }
  return degisen;
}

/** Eş alan (Fiş Aktarma, K8) ve konsolide veritabanı adları yeni yıla */
async function adlariGuncelle(i: Istekci, b: { eskiYil: number; yeniYil: number; esYeniDbAdi: string | null; mevcut: Set<string> }) {
  if (b.mevcut.has("TODVZ_TANIM") && (await kolonVar(i, "TODVZ_TANIM", "DIGER_VERITABANI_ADI"))) {
    const r = await i.request().query(`SELECT TOP 1 DIGER_VERITABANI_ADI d FROM dbo.TODVZ_TANIM`);
    const eski = String(r.recordset[0]?.d ?? "").trim();
    let yeni: string | null = null;
    if (b.esYeniDbAdi) yeni = b.esYeniDbAdi.replace(/_dvz$/i, "");
    else if (eski) yeni = yilDegistir(eski, b.eskiYil, b.yeniYil);
    if (yeni && yeni !== eski) await i.request().input("a", sql.VarChar(200), yeni).query(`UPDATE dbo.TODVZ_TANIM SET DIGER_VERITABANI_ADI = @a`);
  }
  if (b.mevcut.has("TODVZ_KONSOLIDE_VERITABANI")) {
    const kolonlar = (await i.request().query(`SELECT c.name FROM sys.columns c JOIN sys.types t ON t.user_type_id = c.user_type_id
      WHERE c.object_id = OBJECT_ID('dbo.TODVZ_KONSOLIDE_VERITABANI') AND t.name IN ('varchar','nvarchar','char','nchar') AND c.name LIKE '%VERITABANI%'`)).recordset.map((x: any) => String(x.name));
    for (const k of kolonlar) {
      const satirlar = (await i.request().query(`SELECT DISTINCT ${kd(k)} v FROM dbo.TODVZ_KONSOLIDE_VERITABANI WHERE ${kd(k)} IS NOT NULL`)).recordset;
      for (const s of satirlar) {
        const yeni = yilDegistir(String(s.v).trim(), b.eskiYil, b.yeniYil);
        if (yeni) await i.request().input("e", sql.NVarChar(400), s.v).input("y", sql.NVarChar(400), yeni).query(`UPDATE dbo.TODVZ_KONSOLIDE_VERITABANI SET ${kd(k)} = @y WHERE ${kd(k)} = @e`);
      }
    }
  }
}

/**
 * Tetikleyici / yordam gövdelerinde eski yılın (kendisinin ya da eşinin) veritabanı adı geçiyorsa uyarı: yeni yılda eski yıla yazabilir.
 * Şifreli gövdeler okunamaz (definition NULL): etkin şifreli tetikleyiciler ayrıca adıyla yazılır (eski programın başka veritabanına
 * yazan tetikleyicileri böyledir).
 */
async function tetikUyarilari(i: Istekci, adlar: string[]): Promise<string[]> {
  const uyarilar: string[] = [];
  for (const ad of [...new Set(adlar.filter(Boolean))]) {
    const r = await i.request().input("a", sql.NVarChar(200), `%${ad}%`).query(`
      SELECT OBJECT_NAME(m.object_id) n, o.type_desc t FROM sys.sql_modules m JOIN sys.objects o ON o.object_id = m.object_id
      WHERE m.definition LIKE @a`);
    for (const x of r.recordset) uyarilar.push(`${x.t} ${x.n} gövdesinde ${ad} geçiyor`);
  }
  const sifreli = (await i.request().query(`
    SELECT OBJECT_NAME(m.object_id) n FROM sys.sql_modules m JOIN sys.triggers t ON t.object_id = m.object_id
    WHERE m.definition IS NULL AND t.is_disabled = 0 ORDER BY 1`)).recordset.map((x: any) => String(x.n));
  if (sifreli.length)
    uyarilar.push(`Şifreli (içeriği okunamayan) etkin tetikleyici: ${sifreli.slice(0, 15).join(", ")}${sifreli.length > 15 ? ` (+${sifreli.length - 15})` : ""}. Başka veritabanına yazıyorsa yeni yılda da yazar; eski programdan geliyorsa denetleyin.`);
  return uyarilar;
}

/**
 * Yeni yıl veritabanını hazırlar (tek işlem `tx` içinde çağrılır). `hedef`: aynı veritabanının (eski yılın kopyası) boşaltmadan önceki
 * kesim bakiyeleri. Dönen `beklenen`: açılışta olması gereken (devir raporu bununla karşılaştırır).
 */
export async function yeniYiliHazirla(tx: Istekci, hedef: Bakiyeler, secim: DevirSecimi, b: MotorBaglam): Promise<MotorSonucu> {
  const beklenen = beklenenBakiyeler(hedef, secim);
  const kilit = kilitliKartlar(beklenen);
  const h = secim.haric || {};
  await kayitTablolariniKur(tx);
  const kapatilan = await tetikleyicileriKapat(tx);
  const mevcut = await tablolar(tx);

  const { bosaltilan, siniflandirilmamis } = await hareketleriBosalt(tx, mevcut);
  await tx.request().batch(`DELETE FROM dbo.LKY_DEVIR_ACILIS;`);
  const kurTablosu = await kurlariBuda(tx, b.gun);

  // Barkodlu ürünler: devretmeyenler (satılmış ya da çıkarılmış) silinir; kesimden sonra satılmış olan stokta devreder
  let urunSilinen = 0;
  for (const T of ["ALTIN", "OZEL"] as const) {
    if (!mevcut.has(`TODVZ_${T}_URUN`)) continue;
    const kalan = beklenen.urun.filter((u) => u.tur === T).map((u) => u.id);
    await kimlikTablosu(tx, "#urunKalan", kalan);
    const r = await tx.request().query(`DELETE U FROM dbo.TODVZ_${T}_URUN U WHERE NOT EXISTS (SELECT 1 FROM #urunKalan K WHERE K.ID = U.${T}_URUN_ID); SELECT @@ROWCOUNT n;`);
    urunSilinen += Number(r.recordset?.[0]?.n) || 0;
    await tx.request().batch(`UPDATE U SET SATILDI = 0 FROM dbo.TODVZ_${T}_URUN U JOIN #urunKalan K ON K.ID = U.${T}_URUN_ID WHERE ISNULL(U.SATILDI,0) = 1; DROP TABLE #urunKalan;`);
  }

  // Kayıtsız müşteriler bir grup olarak seçilir (§5)
  let kayitsizSilinen = 0;
  if (!secim.kayitsizMusteri && mevcut.has("TODVZ_KAYITSIZ_MUSTERI")) {
    const r = await tx.request().query(`DELETE FROM dbo.TODVZ_KAYITSIZ_MUSTERI; SELECT @@ROWCOUNT n;`);
    kayitsizSilinen = Number(r.recordset?.[0]?.n) || 0;
  }

  // Cari kartlar: çıkarılan ve kilitli olmayan (bakiyesi devretmeyen, merkezde / başka kartta kullanılmayan) kartlar silinir
  let cariSilinen = 0, cariKalan = 0;
  const cariCikar = sayiListesi(h.cariKart).filter((id) => !kilit.cari.has(id) && !b.kilitliCariler.includes(id));
  if (cariCikar.length && mevcut.has("TODVZ_CARI_KART")) {
    await kimlikTablosu(tx, "#cariSil", cariCikar);
    const kosul = await kullanimKosullari(tx, mevcut, "cari", "C", "CARI_KART_ID");
    const r = await tx.request().query(`DELETE C FROM dbo.TODVZ_CARI_KART C JOIN #cariSil S ON S.ID = C.CARI_KART_ID WHERE 1 = 1${kosul}; SELECT @@ROWCOUNT n; DROP TABLE #cariSil;`);
    cariSilinen = Number(r.recordset?.[0]?.n) || 0;
    cariKalan = cariCikar.length - cariSilinen;
  }

  // Stok kartları: kendi alt kayıtlarıyla (birim, barkod, fiyat) silinir; reçete / şablon / kampanyada kullanılan kalır
  let stokSilinen = 0, stokKalan = 0;
  const stokCikar = sayiListesi(h.stokKart).filter((id) => !kilit.stok.has(id));
  if (stokCikar.length && mevcut.has("TODVZ_STOK_KART")) {
    await kimlikTablosu(tx, "#stokSil", stokCikar);
    const kosul = await kullanimKosullari(tx, mevcut, "stok", "K", "STOK_KART_ID");
    await tx.request().batch(`DELETE S FROM #stokSil S WHERE NOT EXISTS (SELECT 1 FROM dbo.TODVZ_STOK_KART K WHERE K.STOK_KART_ID = S.ID${kosul});`);
    for (const t of STOK_KART_ALT_TABLOLARI) {
      if (!mevcut.has(t)) continue;
      if (t === "TODVZ_STOK_BARKOD" && !(await kolonVar(tx, t, "STOK_KART_ID"))) {
        if (await kolonVar(tx, t, "STOK_BIRIM_ID"))
          await tx.request().batch(`DELETE B FROM dbo.TODVZ_STOK_BARKOD B JOIN dbo.TODVZ_STOK_BIRIM U ON U.STOK_BIRIM_ID = B.STOK_BIRIM_ID JOIN #stokSil S ON S.ID = U.STOK_KART_ID;`);
        continue;
      }
      if (await kolonVar(tx, t, "STOK_KART_ID")) await tx.request().batch(`DELETE T FROM dbo.${t} T JOIN #stokSil S ON S.ID = T.STOK_KART_ID;`);
    }
    const r = await tx.request().query(`DELETE K FROM dbo.TODVZ_STOK_KART K JOIN #stokSil S ON S.ID = K.STOK_KART_ID; SELECT @@ROWCOUNT n; DROP TABLE #stokSil;`);
    stokSilinen = Number(r.recordset?.[0]?.n) || 0;
    stokKalan = stokCikar.length - stokSilinen;
  }

  await kimlikAraliklariniAc(tx, mevcut);

  // Anlık vezne bakiyesi hedefe eşitlenir (açılıştan sonra yeni yılda fiş yok)
  if (mevcut.has("TODVZ_VEZNE_BAKIYE")) {
    await tx.request().batch(`DELETE FROM dbo.TODVZ_VEZNE_BAKIYE;`);
    for (let k = 0; k < beklenen.vezne.length; k += 800) {
      const parca = beklenen.vezne.slice(k, k + 800);
      if (parca.length) await tx.request().batch(`INSERT INTO dbo.TODVZ_VEZNE_BAKIYE (VEZNE_ID, PARA_ID, MIKTAR) VALUES ${parca.map((x) => `(${x.vezneId}, ${x.paraId}, ${sq(x.miktar)})`).join(",")};`);
    }
  }

  const v = await acilisVarsayilanlari(tx, b.kullaniciId);
  const acilisSayilari = await acilislariYaz(tx, beklenen, {
    gun: b.gun, eskiYil: b.eskiYil, kullaniciId: v.kullaniciId, vezneId: v.vezneId, maliyetler: b.maliyetler,
    maliyetYontemi: secim.maliyetYontemi, ticariMaliyet: secim.ticariMaliyet, mevcut,
  });
  const numaratorDegisen = await numaratorler(tx, { eskiYil: b.eskiYil, yeniYil: b.yeniYil, yontem: secim.numaratorYontemi });
  await adlariGuncelle(tx, { eskiYil: b.eskiYil, yeniYil: b.yeniYil, esYeniDbAdi: b.esYeniDbAdi, mevcut });

  await tx.request()
    .input("k", sql.NVarChar(128), b.kaynakDbAdi)
    .input("e", sql.Int, b.eskiYil)
    .input("y", sql.Int, b.yeniYil)
    .input("t", sql.Date, b.gun)
    .input("s", sql.NVarChar(sql.MAX), JSON.stringify(secim))
    .query(`INSERT INTO dbo.LKY_DEVIR (KAYNAK_DB, ESKI_YIL, YENI_YIL, KESIM, SECENEKLER, ISLEM) VALUES (@k, @e, @y, @t, @s, 'DEVIR')`);

  await tetikleyicileriAc(tx, kapatilan);
  const uyarilar = await tetikUyarilari(tx, [b.kaynakDbAdi, b.esKaynakDbAdi ?? ""]);

  return {
    beklenen,
    silinen: { cari: cariSilinen, stok: stokSilinen, urun: urunSilinen, kayitsizMusteri: kayitsizSilinen, kurTablosu },
    kullanildigiIcinKalan: { cari: cariKalan, stok: stokKalan },
    bosaltilan,
    siniflandirilmamis,
    numaratorler: numaratorDegisen,
    tetikUyarilari: uyarilar,
    acilisSayilari,
  };
}

/**
 * Yeni yılın açılışını eski yılın beklenen açılışıyla karşılaştırır (K27). Aynı işlem içinde, yazdıktan hemen sonra çağrılır. Açılışlar 01.01
 * tarihli: kimliğiyle sayılır; kesimden sonra tarihli yeni yıl fişleri (Yenile) sayılmaz.
 */
export async function acilisiOku(i: Istekci, gun: string): Promise<Bakiyeler> {
  return tumBakiyeler(havuzGibi(i), gun, true);
}

export { BOSALTILACAK_TABLOLAR };
