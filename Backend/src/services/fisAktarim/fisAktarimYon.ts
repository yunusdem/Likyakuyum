import sql from "mssql";
import { env } from "../../config/env.config.js";
import { adminYapilandirildiMi } from "../../config/adminDb.config.js";
import { getDbPool, getStoredDbCredentials, setDbCredentials } from "../../config/mssql.config.js";
import { FirmaSqlRepository } from "../../models/admin/firmaSql.repository.js";
import { MerkezGirisService, firmaEngeli, musteriNoTemizle } from "../merkezGiris.service.js";
import { logger } from "../../utils/logger.js";

/**
 * Alan geçişinde fiş aktarımının yönü (docs/ALAN_FIS_AKTARIM.md §4.2, FA8).
 * X alanından Y alanına aktarım ancak hepsi doğruysa yapılır:
 *   1. X'te "Fişleri bu alandan aktar" işaretli (TODVZ_TANIM.FISLERI_AKTARILACAK_ALAN = 1)
 *   2. X'in Fiş Aktarma Alanı (DIGER_VERITABANI_ADI) Y'nin veritabanı, X'in kendisi değil
 *   3. Y aynı müşteri noya bağlı, kurulum firması değil, çalışabilir (bulutta merkez kaydından)
 *   4. Y'de işaret yok ya da Y fişlerini X'e aktarmıyor (karşılıklı işaret: hiçbir yöne aktarım yapılmaz)
 * R → A hiçbir zaman: R'de işaret yoktur; eski programın veritabanlarında da A=1, R=0.
 */

export interface AlanBaglami {
  firmaId?: number;
  dbServer: string;
  dbName: string;
}

export interface AktarimYonu {
  kaynak: AlanBaglami;
  hedef: AlanBaglami & { unvan: string };
}

export interface YonSonucu {
  yon: AktarimYonu | null;
  /** Aktarım yapılamamasının kullanıcıya gösterilecek nedeni (işaret yoksa boş: aktarım zaten istenmemiş) */
  uyari?: string;
}

const temiz = (v: unknown) => String(v ?? "").trim().replace(/[[\]]/g, "");
const ayni = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

interface TanimYonu {
  isaret: boolean;
  diger: string;
}

/** Alanın yön tanımı: işaret ve Fiş Aktarma Alanı. Tablo ya da kolon yoksa işaretsiz sayılır. */
export const tanimYonuOku = async (pool: sql.ConnectionPool): Promise<TanimYonu> => {
  const r = await pool.request().query(`
    IF OBJECT_ID('dbo.TODVZ_TANIM','U') IS NULL OR COL_LENGTH('dbo.TODVZ_TANIM','DIGER_VERITABANI_ADI') IS NULL
      SELECT CAST(0 AS BIT) AS ISARET, CAST(NULL AS VARCHAR(200)) AS DIGER
    ELSE IF COL_LENGTH('dbo.TODVZ_TANIM','FISLERI_AKTARILACAK_ALAN') IS NULL
      EXEC('SELECT TOP 1 CAST(0 AS BIT) AS ISARET, DIGER_VERITABANI_ADI AS DIGER FROM dbo.TODVZ_TANIM WITH (NOLOCK)')
    ELSE
      EXEC('SELECT TOP 1 CAST(ISNULL(FISLERI_AKTARILACAK_ALAN,0) AS BIT) AS ISARET, DIGER_VERITABANI_ADI AS DIGER FROM dbo.TODVZ_TANIM WITH (NOLOCK)')`);
  const row = r.recordset?.[0];
  return { isaret: !!row?.ISARET, diger: temiz(row?.DIGER) };
};

/** Hedef alanın bağlantısı: bulutta merkez kaydından (kendi SQL kullanıcısıyla), kurulumda kaynak alanın bilgileriyle. */
const hedefBul = async (
  kaynak: AlanBaglami,
  hedefDb: string
): Promise<{ baglam: AlanBaglami & { unvan: string }; pool: sql.ConnectionPool } | { uyari: string }> => {
  if (!env.KURULUM_MODU && adminYapilandirildiMi() && kaynak.firmaId) {
    const mevcut = await FirmaSqlRepository.idIleBul(kaynak.firmaId);
    const no = musteriNoTemizle(mevcut?.musteriNo || "");
    if (!mevcut || !no) return { uyari: "Bu alanın müşteri kaydı bulunamadı; fiş aktarımı yapılamadı." };
    const eslesen = (await FirmaSqlRepository.musteriNoIleListele(no)).find((f) => ayni(temiz(f.dbName), hedefDb));
    if (!eslesen || eslesen.firmaId === kaynak.firmaId) {
      return { uyari: `Fiş Aktarma Alanı (${hedefDb}) bu müşteriye ait bir alan değil; fiş aktarımı yapılmadı.` };
    }
    const firma = await FirmaSqlRepository.idIleBul(eslesen.firmaId);
    if (!firma || firma.baglantiModu === "setup") return { uyari: `Fiş Aktarma Alanı (${hedefDb}) kullanılamıyor; fiş aktarımı yapılmadı.` };
    const engel = firmaEngeli(firma);
    if (engel) return { uyari: `Fiş Aktarma Alanı (${hedefDb}) şu an kullanılamıyor (${engel}); fiş aktarımı yapılmadı.` };
    const b = await MerkezGirisService.firmaBaglantisi(firma.firmaId);
    setDbCredentials(b.dbServer, b.dbName, b.dbUser, b.dbSifre);
    const pool = await getDbPool(b.dbServer, b.dbName, b.dbUser, b.dbSifre);
    return { baglam: { firmaId: firma.firmaId, dbServer: b.dbServer, dbName: b.dbName, unvan: firma.unvan }, pool };
  }
  // Kurulum / merkezsiz: aynı SQL sunucusunda, kaynak alanın kullanıcısıyla (kurulumdaki bütün alanlar aynı işletmenindir)
  const c = getStoredDbCredentials(kaynak.dbServer, kaynak.dbName);
  if (c?.user && c?.password) setDbCredentials(kaynak.dbServer, hedefDb, c.user, c.password);
  const pool = await getDbPool(kaynak.dbServer, hedefDb, c?.user, c?.password);
  const var_ = await pool.request().query(`SELECT CASE WHEN OBJECT_ID('dbo.TODVZ_FIS','U') IS NULL THEN 0 ELSE 1 END AS V`);
  if (!var_.recordset?.[0]?.V) return { uyari: `Fiş Aktarma Alanı (${hedefDb}) bir program veritabanı değil; fiş aktarımı yapılmadı.` };
  return { baglam: { dbServer: kaynak.dbServer, dbName: hedefDb, unvan: hedefDb }, pool };
};

/** Kaynak alanın aktarım yönü; aktarım yoksa yon null (uyari doluysa kullanıcıya gösterilir). */
export const aktarimYonu = async (kaynak: AlanBaglami, kaynakPool?: sql.ConnectionPool): Promise<YonSonucu> => {
  const pool = kaynakPool ?? (await getDbPool(kaynak.dbServer, kaynak.dbName));
  const t = await tanimYonuOku(pool);
  if (!t.isaret || !t.diger) return { yon: null };
  if (ayni(t.diger, temiz(kaynak.dbName))) return { yon: null, uyari: "Fiş Aktarma Alanı bu alanın kendisi; fiş aktarımı yapılmadı." };

  let hedef: Awaited<ReturnType<typeof hedefBul>>;
  try {
    hedef = await hedefBul(kaynak, t.diger);
  } catch (err: any) {
    logger.warn(`[Fiş aktarımı] Hedef alan (${t.diger}) açılamadı: ${err?.message || err}`);
    return { yon: null, uyari: `Fiş Aktarma Alanı (${t.diger}) açılamadı; fiş aktarımı yapılmadı. Sonraki geçişte yeniden denenir.` };
  }
  if ("uyari" in hedef) return { yon: null, uyari: hedef.uyari };

  const karsi = await tanimYonuOku(hedef.pool);
  if (karsi.isaret && ayni(karsi.diger, temiz(kaynak.dbName))) {
    return {
      yon: null,
      uyari: `İki alan da "Fişleri bu alandan aktar" işaretli ve birbirini gösteriyor; hiçbir yöne fiş aktarılmadı. Firma Tanımları › Muhasebe'de işareti yalnız fişlerin aktarılacağı alanda bırakınız.`,
    };
  }
  return { yon: { kaynak, hedef: hedef.baglam } };
};

/**
 * Ters yön (R → A geçişi): seçilen alan bu alana fiş aktarıyorsa (seçilenin Fiş Aktarma Alanı bu alan) o yön döner. Bu geçişte fiş
 * aktarılmaz (FA8); yalnız numaratörler eşitlenir (FA14): R'de kesilen belgelerden sonra A'nın sayacı R'nin gerisinde kalmasın.
 * Merkez kaydı olmayan kurulumda, başka müşterinin alanında ya da yön yoksa null.
 */
export const tersYon = async (bu: AlanBaglami, secilenFirmaId: number): Promise<AktarimYonu | null> => {
  if (env.KURULUM_MODU || !adminYapilandirildiMi() || !bu.firmaId || !secilenFirmaId || secilenFirmaId === bu.firmaId) return null;
  const [buFirma, secilen] = await Promise.all([FirmaSqlRepository.idIleBul(bu.firmaId), FirmaSqlRepository.idIleBul(secilenFirmaId)]);
  const no = musteriNoTemizle(buFirma?.musteriNo || "");
  if (!buFirma || !secilen || !no || musteriNoTemizle(secilen.musteriNo || "") !== no) return null;
  if (secilen.baglantiModu === "setup" || firmaEngeli(secilen)) return null;
  const b = await MerkezGirisService.firmaBaglantisi(secilen.firmaId);
  setDbCredentials(b.dbServer, b.dbName, b.dbUser, b.dbSifre);
  const y = await aktarimYonu({ firmaId: secilen.firmaId, dbServer: b.dbServer, dbName: b.dbName });
  if (!y.yon || !ayni(temiz(y.yon.hedef.dbName), temiz(bu.dbName))) return null;
  return y.yon;
};

/**
 * Firma Tanımları kaydında işaret denetimi: bu alan işaretlenirken Fiş Aktarma Alanı da bu alana aktarıyorsa (karşılıklı) reddedilir.
 * Hata metni döner; sorun yoksa null. Hedef açılamazsa engel olmaz (aktarım anında yeniden denetlenir).
 */
export const isaretDenetle = async (kaynak: AlanBaglami, isaret: boolean, digerDb: string): Promise<string | null> => {
  const hedefDb = temiz(digerDb);
  if (!isaret || !hedefDb) return null;
  if (ayni(hedefDb, temiz(kaynak.dbName))) return "Fiş Aktarma Alanı bu alanın kendisi olamaz.";
  try {
    const hedef = await hedefBul(kaynak, hedefDb);
    if ("uyari" in hedef) return null;
    const karsi = await tanimYonuOku(hedef.pool);
    if (karsi.isaret && ayni(karsi.diger, temiz(kaynak.dbName))) {
      return `${hedefDb} alanı fişlerini zaten bu alana aktarıyor. Aktarım tek yönlüdür: "Fişleri bu alandan aktar" işaretini önce ${hedefDb} alanında kaldırınız.`;
    }
  } catch (err: any) {
    logger.warn(`[Fiş aktarımı] İşaret denetiminde hedef (${hedefDb}) açılamadı: ${err?.message || err}`);
  }
  return null;
};
