import sql from "mssql";

/**
 * Veri aktarımı — veritabanı yapısını okuma (docs/VERITABANI_TASIMA_YOL_HARITASI.md).
 * Tüm sorgular master (ya da herhangi bir) bağlantıdan, tam adla ([db].sys.*) çalışır; aynı bağlantı kaynak ve hedefi okur.
 */

export interface KolonBilgisi {
  ad: string;
  /** Sistem tipi: int, varchar, char, float, datetime, bit, varbinary … */
  tip: string;
  /** Kullanıcı tanımlı tip adı (ör. TUR, KAYIT_ID); yoksa sistem tipiyle aynı */
  kullaniciTipi: string;
  /** Bayt cinsinden uzunluk; -1 = max */
  uzunluk: number;
  hassasiyet: number;
  olcek: number;
  bosOlabilir: boolean;
  kimlik: boolean;
  hesaplanan: boolean;
  varsayilan: string | null;
  sira: number;
  /** Metin kolonunun harf düzeni (collation); metin değilse null */
  harfDuzeni?: string | null;
  /** Kimlik kolonunun tohumu / artışı (eklenti tablosu aynı yapıyla kurulurken) */
  kimlikTohum?: number | null;
  kimlikArtis?: number | null;
}

export interface TetikBilgisi {
  ad: string;
  kapali: boolean;
  sifreli: boolean;
  tanim: string | null;
}

export interface TabloBilgisi {
  ad: string;
  kolonlar: KolonBilgisi[];
  birincilAnahtar: string[];
  kimlikKolonu: string | null;
  satir: number;
  /** Bu tablonun yabancı anahtarla bağlandığı tablolar */
  bagliOlduguTablolar: string[];
  tetikler: TetikBilgisi[];
}

export type Sema = Map<string, TabloBilgisi>;

/** [ad] — köşeli parantez kaçışıyla */
export const q = (ad: string): string => `[${String(ad).replace(/]/g, "]]")}]`;
/** N'metin' */
export const n = (metin: string): string => `N'${String(metin).replace(/'/g, "''")}'`;
export const tamAd = (db: string, tablo: string): string => `${q(db)}.[dbo].${q(tablo)}`;

const anahtar = (ad: string): string => ad.toUpperCase();

/** Veritabanının dbo tablolarını, kolonlarını, birincil anahtarlarını, satır sayılarını, FK ve tetiklerini okur. */
export const semaOku = async (pool: sql.ConnectionPool | sql.Transaction, db: string, secenek: { tetikTanimi?: boolean } = {}): Promise<Sema> => {
  const istek = () => new sql.Request(pool as any);
  const D = q(db);
  const kolonlar = (
    await istek().query(`
      SELECT t.name AS TABLO, c.name AS KOLON, COALESCE(st.name, ut.name, N'?') AS TIP, COALESCE(ut.name, st.name, N'?') AS KTIP,
             c.max_length AS UZUNLUK, c.precision AS HASSASIYET,
             c.scale AS OLCEK, c.is_nullable AS BOS, c.is_identity AS KIMLIK, c.is_computed AS HESAP, c.column_id AS SIRA,
             dc.definition AS VARSAYILAN, c.collation_name AS HARF_DUZENI,
             CAST(ic.seed_value AS bigint) AS TOHUM, CAST(ic.increment_value AS bigint) AS ARTIS
      FROM ${D}.sys.tables t
      JOIN ${D}.sys.schemas s ON s.schema_id = t.schema_id AND s.name = 'dbo'
      JOIN ${D}.sys.columns c ON c.object_id = t.object_id
      -- LEFT JOIN: sistem tipi sys.types'ta kendi satırıyla bulunmayan kolon (hierarchyid, geography … system_type_id 240) iç birleştirmede
      -- listeden düşer ve o kolon hiç fark edilmeden aktarılmazdı; tip adı bulunamazsa '?' (dönüşüm tanımsız → aktarım durur)
      LEFT JOIN ${D}.sys.types ut ON ut.user_type_id = c.user_type_id
      LEFT JOIN ${D}.sys.types st ON st.user_type_id = c.system_type_id
      LEFT JOIN ${D}.sys.default_constraints dc ON dc.object_id = c.default_object_id
      LEFT JOIN ${D}.sys.identity_columns ic ON ic.object_id = c.object_id AND ic.column_id = c.column_id
      WHERE t.is_ms_shipped = 0
      ORDER BY t.name, c.column_id`)
  ).recordset as any[];

  const pk = (
    await istek().query(`
      SELECT t.name AS TABLO, c.name AS KOLON, ic.key_ordinal AS SIRA
      FROM ${D}.sys.indexes i
      JOIN ${D}.sys.tables t ON t.object_id = i.object_id
      JOIN ${D}.sys.schemas s ON s.schema_id = t.schema_id AND s.name = 'dbo'
      JOIN ${D}.sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
      JOIN ${D}.sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
      WHERE i.is_primary_key = 1
      ORDER BY t.name, ic.key_ordinal`)
  ).recordset as any[];

  const satirlar = (
    await istek().query(`
      SELECT t.name AS TABLO, SUM(p.rows) AS SATIR
      FROM ${D}.sys.tables t
      JOIN ${D}.sys.schemas s ON s.schema_id = t.schema_id AND s.name = 'dbo'
      JOIN ${D}.sys.partitions p ON p.object_id = t.object_id AND p.index_id IN (0, 1)
      WHERE t.is_ms_shipped = 0
      GROUP BY t.name`)
  ).recordset as any[];

  const fk = (
    await istek().query(`
      SELECT DISTINCT tp.name AS TABLO, tr.name AS HEDEF
      FROM ${D}.sys.foreign_keys f
      JOIN ${D}.sys.tables tp ON tp.object_id = f.parent_object_id
      JOIN ${D}.sys.tables tr ON tr.object_id = f.referenced_object_id`)
  ).recordset as any[];

  const tetik = (
    await istek().query(`
      SELECT t.name AS TABLO, tr.name AS AD, tr.is_disabled AS KAPALI,
             CASE WHEN m.definition IS NULL THEN 1 ELSE 0 END AS SIFRELI
             ${secenek.tetikTanimi ? ", m.definition AS TANIM" : ", CAST(NULL AS nvarchar(max)) AS TANIM"}
      FROM ${D}.sys.triggers tr
      JOIN ${D}.sys.tables t ON t.object_id = tr.parent_id
      LEFT JOIN ${D}.sys.sql_modules m ON m.object_id = tr.object_id
      WHERE tr.parent_class = 1`)
  ).recordset as any[];

  const sema: Sema = new Map();
  for (const k of kolonlar) {
    const a = anahtar(k.TABLO);
    if (!sema.has(a)) {
      sema.set(a, { ad: k.TABLO, kolonlar: [], birincilAnahtar: [], kimlikKolonu: null, satir: 0, bagliOlduguTablolar: [], tetikler: [] });
    }
    const t = sema.get(a)!;
    const kolon: KolonBilgisi = {
      ad: k.KOLON,
      tip: String(k.TIP).toLowerCase(),
      kullaniciTipi: String(k.KTIP),
      uzunluk: Number(k.UZUNLUK),
      hassasiyet: Number(k.HASSASIYET),
      olcek: Number(k.OLCEK),
      bosOlabilir: !!k.BOS,
      kimlik: !!k.KIMLIK,
      hesaplanan: !!k.HESAP,
      varsayilan: k.VARSAYILAN ?? null,
      sira: Number(k.SIRA),
      harfDuzeni: k.HARF_DUZENI ?? null,
      kimlikTohum: k.TOHUM === null || k.TOHUM === undefined ? null : Number(k.TOHUM),
      kimlikArtis: k.ARTIS === null || k.ARTIS === undefined ? null : Number(k.ARTIS),
    };
    t.kolonlar.push(kolon);
    if (kolon.kimlik) t.kimlikKolonu = kolon.ad;
  }
  for (const p of pk) sema.get(anahtar(p.TABLO))?.birincilAnahtar.push(p.KOLON);
  for (const s of satirlar) {
    const t = sema.get(anahtar(s.TABLO));
    if (t) t.satir = Number(s.SATIR) || 0;
  }
  for (const f of fk) {
    const t = sema.get(anahtar(f.TABLO));
    if (t && !t.bagliOlduguTablolar.includes(f.HEDEF)) t.bagliOlduguTablolar.push(f.HEDEF);
  }
  for (const r of tetik) {
    sema.get(anahtar(r.TABLO))?.tetikler.push({ ad: r.AD, kapali: !!r.KAPALI, sifreli: !!r.SIFRELI, tanim: r.TANIM ?? null });
  }
  return sema;
};

export const tabloBul = (sema: Sema, ad: string): TabloBilgisi | undefined => sema.get(anahtar(ad));
export const kolonBul = (t: TabloBilgisi | undefined, ad: string): KolonBilgisi | undefined =>
  t?.kolonlar.find((k) => k.ad.toUpperCase() === ad.toUpperCase());

/** Kolonun SQL tip tanımı (CAST hedefi): varchar(20), decimal(18,4), nvarchar(max) … */
export const tipTanimi = (k: KolonBilgisi): string => {
  const t = k.tip;
  if (["varchar", "char", "varbinary", "binary"].includes(t)) return `${t}(${k.uzunluk === -1 ? "max" : k.uzunluk})`;
  if (["nvarchar", "nchar"].includes(t)) return `${t}(${k.uzunluk === -1 ? "max" : k.uzunluk / 2})`;
  if (["decimal", "numeric"].includes(t)) return `${t}(${k.hassasiyet},${k.olcek})`;
  if (["datetime2", "time", "datetimeoffset"].includes(t)) return `${t}(${k.olcek})`;
  return t;
};

/** Metin tiplerinde karakter cinsinden uzunluk (max için null) */
export const karakterUzunlugu = (k: KolonBilgisi): number | null => {
  if (k.uzunluk === -1) return null;
  if (["nvarchar", "nchar"].includes(k.tip)) return k.uzunluk / 2;
  if (["varchar", "char", "varbinary", "binary"].includes(k.tip)) return k.uzunluk;
  return null;
};

/** Eklenti tablosunun kolonlarında izin verilen sistem tipleri (aynı yapıyla kurulabilenler) */
const KURULABILIR_TIPLER = [
  "varchar", "char", "nvarchar", "nchar", "text", "ntext", "tinyint", "smallint", "int", "bigint", "bit", "decimal", "numeric", "money", "smallmoney",
  "float", "real", "varbinary", "binary", "image", "date", "datetime", "datetime2", "smalldatetime", "datetimeoffset", "time", "uniqueidentifier",
];

/**
 * Bizim şemada olmayan (eklenti) tablonun hedefte aynı yapıyla kurulması için CREATE TABLE (docs/VERITABANI_TASIMA_YOL_HARITASI.md §14.6 S1).
 * Taban tipler kullanılır (kullanıcı tanımlı tipin hedefteki tanımı farklı olabilir); harf düzeni, boş olabilirlik, kimlik tohumu / artışı,
 * varsayılan ve birincil anahtar kaynaktan. Kurulamayan yapı (hesaplanan kolon, rowversion, desteklenmeyen tip): { hata }.
 */
export const tabloOlusturmaKomutu = (db: string, t: TabloBilgisi): { komut: string } | { hata: string } => {
  const satirlar: string[] = [];
  for (const k of [...t.kolonlar].sort((a, b) => a.sira - b.sira)) {
    if (k.hesaplanan) return { hata: `${k.ad} hesaplanan kolon` };
    if (!KURULABILIR_TIPLER.includes(k.tip)) return { hata: `${k.ad} kolonunun tipi (${k.tip}) desteklenmiyor` };
    let s = `${q(k.ad)} ${tipTanimi(k)}`;
    if (k.harfDuzeni && METIN_TIPLERI.includes(k.tip)) s += ` COLLATE ${k.harfDuzeni}`;
    if (k.kimlik) s += ` IDENTITY(${k.kimlikTohum ?? 1}, ${k.kimlikArtis ?? 1})`;
    s += k.bosOlabilir ? " NULL" : " NOT NULL";
    if (k.varsayilan) s += ` DEFAULT ${k.varsayilan}`;
    satirlar.push(s);
  }
  if (!satirlar.length) return { hata: "kolon yok" };
  if (t.birincilAnahtar.length) satirlar.push(`PRIMARY KEY (${t.birincilAnahtar.map(q).join(", ")})`);
  return { komut: `CREATE TABLE ${tamAd(db, t.ad)} (\n  ${satirlar.join(",\n  ")}\n);` };
};

export const METIN_TIPLERI = ["varchar", "char", "nvarchar", "nchar", "text", "ntext"];
export const SAYI_TIPLERI = ["tinyint", "smallint", "int", "bigint", "bit", "decimal", "numeric", "money", "smallmoney", "float", "real"];
export const IKILI_TIPLER = ["varbinary", "binary", "image", "timestamp", "rowversion"];
