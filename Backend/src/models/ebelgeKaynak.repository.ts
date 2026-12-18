import type { KendiKayit } from "../utils/kendiKayit.js";
import sql from "mssql";
import { getDbPool } from "../config/mssql.config.js";
import { DbContext, EbelgeSqlRepository } from "./ebelgeSql.repository.js";
import { ApiError } from "../utils/ApiError.js";
import { logger } from "../utils/logger.js";
import { NIHAI_TUKETICI, PERAKENDE_EVRAK_TURU } from "../services/ebelgePerakende.js";
import { PerakendeSqlRepository } from "./perakendeSql.repository.js";
import { PosEntegrasyonSqlRepository } from "./posEntegrasyonSql.repository.js";
import { gibeGonderildiMi } from "./ebelgeGonderimKilidi.js";
import { arbitrajDovizDetay, arbitrajTablosuVar, dovizBelgeKaynagiSql } from "./arbitrajEbelge.js";
import { aktarildigiAlan, aktarilmamisSql, aktarimTablosuVar } from "../services/fisAktarim/aktarilmisBelge.js";

export type KaynakKimlik = { evrakTuru: number; belgeId: number; belgeTuru: number; belgeNo?: string };
/** Perakende fişi (TODVZ_FATURA) — docs/PERAKENDE_EBELGE_YOL_HARITASI.md P11 */
export const perakendeMi = (k: { evrakTuru: number }) => k.evrakTuru === PERAKENDE_EVRAK_TURU;
/** Sarraf fişi (TODVZ_SARRAF_FISI); eski anahtarlarla uyum için evrakTuru 0 kalır (e-Banka mutabakatı da 0 kullanır) */
export const sarrafMi = (k: { evrakTuru: number }) => k.evrakTuru === 0;
/**
 * e-Döviz fişleri ayrı bir görünümden gelir ve `EVRAK_TURU` taşımaz.
 * Tek bir anahtar şemasında toplamak için bu sabit kullanılır; fatura görünümü
 * yalnızca EVRAK_TURU=0 döndürdüğü için çakışma olmaz.
 */
export const DOVIZ_EVRAK_TURU = 99;
export const dovizMi = (k: { evrakTuru: number }) => k.evrakTuru === DOVIZ_EVRAK_TURU;
export const kaynakAnahtar = (k: KaynakKimlik) => `${k.evrakTuru}:${k.belgeId}:${k.belgeTuru}${dovizMi(k) && k.belgeNo ? ':' + k.belgeNo.trim() : ''}`;
/** `kaynakAnahtar`'ın tersi: giden kaydındaki KAYNAK_FIS_ID'den kimliği geri kurar. */
export const kaynakKimlikCoz = (anahtar: string): KaynakKimlik | null => {
  const [evrak, id, tur, ...no] = (anahtar || '').split(':');
  const k = { evrakTuru: Number(evrak), belgeId: Number(id), belgeTuru: Number(tur), belgeNo: no.join(':') || undefined };
  return Number.isInteger(k.evrakTuru) && Number.isInteger(k.belgeId) && Number.isInteger(k.belgeTuru) && anahtar?.includes(':') ? k : null;
};
/** İptal edilmiş döviz fişinin satır belgesi: Gönder ile belge + iptal (ya da yalnız iptal) gider (docs/EBELGE_IPTAL_YOL_HARITASI.md K2) */
export const IPTAL_GONDERILECEK = 'IPTAL_GONDERILECEK';
/**
 * Veri aktarımında eski programla hiç e-Döviz gönderilmemiş müşterinin döviz fişleri (docs/VERITABANI_TASIMA_YOL_HARITASI.md §14.6 S2):
 * fiş başına '99:FIS_ID:TIP' kaydı. Gönderilmez, seçilemez; GİB'e gitmediği için silme / iptal engeli sayılmaz (aktarimCift.ESKI_DONEM_DURUMU).
 */
export const ESKI_DONEM = 'ESKI_DONEM';
const ESKI_DONEM_ENGELI = 'Eski program dönemine ait fiş; e-Döviz gönderilmez (veri aktarımında işaretlendi).';
export function kaynakSecim(k: any): { secilebilir: boolean; engel: string | null; irsaliyeBekliyor?: boolean } {
  let engel: string | null = null;
  if (k.durum === ESKI_DONEM) return { secilebilir: false, engel: k.hata?.trim() || ESKI_DONEM_ENGELI };
  // e-Döviz iptal durumları (Faz 2): iptal fişte gönderilecek ya da sonucu belirsiz kalmış iptal Kaynak'tan gönderilir;
  // iptal edilmemiş fişin iptali yalnız fişten yapılır (K14)
  if (k.kaynak === 'DOVIZ' && (k.durum === IPTAL_GONDERILECEK || (k.durum === 'IPTAL_BELIRSIZ' && Number(k.fisIptal) === 1))) return { secilebilir: true, engel: null };
  if (k.kaynak === 'DOVIZ' && k.durum === 'IPTAL') engel = 'Belge GİB\'de iptal edildi.';
  else if (k.kaynak === 'DOVIZ' && k.durum === 'IPTAL_EDILIYOR') engel = 'İptal bildirimi sürüyor; sonuç birkaç dakika içinde kesinleşir.';
  else if (k.kaynak === 'DOVIZ' && k.durum === 'IPTAL_BELIRSIZ') engel = 'İptal sonucu alınamadı; döviz fişini açıp İptal Et ile yeniden deneyin.';
  // Kuyum (Sarraf / Perakende) iptal durumları (Faz 4.2): iptal yalnız fişten (K14); iptal fiş gönderilmez
  else if (k.kaynak !== 'DOVIZ' && k.durum === 'IPTAL') engel = 'Belge GİB\'de iptal edildi.';
  else if (k.kaynak !== 'DOVIZ' && k.durum === 'IPTAL_EDILIYOR') engel = 'İptal bildirimi sürüyor; sonuç birkaç dakika içinde kesinleşir.';
  else if (k.kaynak !== 'DOVIZ' && k.durum === 'IPTAL_BELIRSIZ') engel = 'İptal sonucu alınamadı; fişi açıp İptal Et ile yeniden deneyin.';
  else if (k.durum === 'IPTAL_PORTAL') engel = 'Fiş iptal edildi; belge ICE üzerinden iptal edilemiyor, GİB portalından iptal edilmeli (e-Fatura: alıcı onayıyla ya da iade faturasıyla).';
  else if (k.durum === 'IPTAL_FIS' || (k.kaynak !== 'DOVIZ' && Number(k.fisIptal) === 1)) engel = 'Fiş iptal edildi; e-Belge gönderilmez.';
  else if (k.kaynak === 'DOVIZ' && Number(k.fisIptal) === 1 && k.durum === 'KONTROL_GEREKLI') engel = 'Fiş iptal edildi; belge eski programın gönderim kaydını taşıyor, iptal bildirimi buradan gönderilemez.';
  else if (k.uuid) engel = 'Belge giden kutusunda mevcut. Gönderim durumunu giden kutusundan kontrol edin.';
  // Perakende (P1, P6): iade gönderilmez; VKN'li cariden alışta belgeyi karşı taraf keser; POS onayı bitmeden satış gönderilmez
  else if (k.kaynak === 'PERAKENDE' && k.belgeTuru === 2) engel = 'İade fişi bu ekrandan gönderilmez.';
  else if (k.kaynak === 'PERAKENDE' && k.belgeTuru === 0 && String(k.aliciVkn || '').replace(/\D/g, '').length === 10) engel = 'Gönderilmez: mükellef (VKN\'li) cariden alışta faturayı karşı taraf keser.';
  // Sarraf (evrakTuru 0; belgeTuru 1 satış, 2 satışın e-İrsaliyesi, 3 alış → e-Gider): Perakende ile aynı kurallar
  else if (k.kaynak === 'SARRAF' && k.belgeTuru === 3 && String(k.aliciVkn || '').replace(/\D/g, '').length === 10) engel = 'Gönderilmez: mükellef (VKN\'li) kişiden alışta faturayı karşı taraf keser.';
  else if ((k.kaynak === 'PERAKENDE' || k.kaynak === 'TICARI' || k.kaynak === 'SARRAF') && Number(k.posBekliyor) === 1) engel = 'POS tahsilatı bekleniyor: kart ödemesi cihazda onaylanmadan e-belge gönderilmez.';
  else if (k.kaynak !== 'DOVIZ' && k.kaynak !== 'PERAKENDE' && k.kaynak !== 'TICARI' && k.kaynak !== 'SARRAF' && ![0, 1].includes(k.belgeTuru)) engel = 'Bu belge türünü kendi e-İrsaliye / e-Gider ekranından gönderin.';
  else if (Number(k.eskiDurum || 0) !== 0) engel = `Kaynak sistemde işlem kaydı var (durum ${k.eskiDurum}). ICE durumunu kontrol edin.`;
  else if (k.eskiHata?.trim()) engel = `Kaynak sistem hata açıklaması: ${k.eskiHata.trim()}`;
  else if (k.kaynak !== 'DOVIZ' && k.eskiEttn) engel = 'Kaynak faturada ETTN mevcut. Yeniden göndermeden önce ICE durumunu kontrol edin.';
  // Gönderilmiş belge (bizden ya da veri aktarımında "eski programla gönderildi" işaretli): sonuç belli, doğrulama gerekmez
  else if (k.durum === 'GONDERILDI') engel = 'Belge gönderilmiş; yeniden gönderilemez.';
  else if (!['GONDERILMEDI', 'HATA'].includes(k.durum)) engel = 'Belge daha önce işleme alınmış. Gönderim sonucu doğrulanmalıdır.';
  // Sarraf satışının e-İrsaliyesi: taşıma bilgisi fişte olmadığı için toplu gönderime girmez, satırdaki düğmeyle ekranı açılır
  else if (k.kaynak === 'SARRAF' && k.belgeTuru === 2) return { secilebilir: false, engel: IRSALIYE_BEKLIYOR, irsaliyeBekliyor: true };
  return { secilebilir: !engel, engel };
}
/** irsaliyeBekliyor satırında ekranda "e-İrsaliye oluştur" düğmesi görünür */
const IRSALIYE_BEKLIYOR = 'Plaka ve sevk bilgisi girilip gönderilecek.';
/**
 * Ekrandaki durum (docs/KAYNAK_ALTIN_SIFRELER_YOL_HARITASI.md K1): Hazır / Gönderilmedi / Gönderildi / İptal (+ Eski program dönemi).
 * Hazır = gönderilmemiş, engeli ve kayıtlı hatası yok; gönderilmemiş öteki her şey (hata, engel, sonucu doğrulanacak) Gönderilmedi.
 * İptal: iptal durumları ya da iptal edilmiş fiş. SQL'deki süzgeç (KAYNAK_SINIF_SQL) aynı ayrımı yapar; HAZIR / GONDERILMEDI ayrımı burada.
 */
export type KaynakGorunenDurum = 'HAZIR' | 'GONDERILMEDI' | 'GONDERILDI' | 'IPTAL' | 'ESKI_DONEM';
export function kaynakGorunenDurum(k: { durum?: string | null; fisIptal?: number | null; hata?: string | null; secilebilir: boolean }): KaynakGorunenDurum {
  const d = String(k.durum || '');
  if (d === ESKI_DONEM) return 'ESKI_DONEM';
  if (d.startsWith('IPTAL') || Number(k.fisIptal) === 1) return 'IPTAL';
  if (d === 'GONDERILDI') return 'GONDERILDI';
  return k.secilebilir && !String(k.hata || '').trim() ? 'HAZIR' : 'GONDERILMEDI';
}
/** Kaynak listesinde dönen en çok satır (K2): fazlası için tarih aralığı daraltılır */
export const KAYNAK_LISTE_SINIRI = 2000;
/**
 * Gayri resmi fiş (docs/KAYNAK_GAYRI_RESMI.md G1): fişin istatistik kodunun Fiş Dizayn Tipi 1. e-Belgeye konu değildir: Kaynak
 * listesine gelmez, hazırlanmaz, gönderilmez (G2). Programın öteki yerlerindeki kuralla aynı (ISNULL(IST.FIS_DIZAYN_TIPI,0) <> 1).
 */
export const GAYRI_RESMI_DIZAYN_TIPI = 1;
export const GAYRI_RESMI_ENGELI = 'Gayri resmi fiş (istatistik kodunun Fiş Dizayn Tipi 1): e-Belge gönderilmez.';
/** Fişin istatistik kolonu verilir (ör. F.ISTATISTIK_ID); istatistiği olmayan fiş gayri resmi sayılmaz */
export const gayriResmiSql = (istatistikKolonu: string) =>
  `EXISTS (SELECT 1 FROM dbo.TODVZ_ISTATISTIK GRI WHERE GRI.ISTATISTIK_ID=${istatistikKolonu} AND GRI.FIS_DIZAYN_TIPI=${GAYRI_RESMI_DIZAYN_TIPI})`;
/** GİB'e ulaşmış belgenin giden durumları (gönderilmiş / kuyrukta / iptal sürecinde): ebelgeGonderimKilidi.gibeGonderildiMi ile aynı */
const GIB_GIDEN_DURUMLARI = "'GONDERILDI','KUYRUKTA','GONDERILIYOR','BELIRSIZ','ONAYLANIYOR','IPTAL_EDILIYOR','IPTAL_BELIRSIZ','IPTAL'";
/**
 * Liste satırı kalır mı (G2, G3): gayri resmi değilse ya da belgesi GİB'e ulaşmışsa (bu değişiklikten önce gönderilmiş belgenin durumu
 * ve iptali gözden kaybolmasın). "GİB'e ulaşmış" gibeGonderildiMi ile aynı: giden kaydı GIB_GIDEN_DURUMLARI'nda ya da kaynak kaydı
 * gönderilmedi / hata / eski dönem dışında. G: satırın giden kaydı, R: kaynak kaydı (list sorgusundaki OUTER APPLY'lar).
 */
const listedeKalirSql = (istatistikKolonu: string) => `(NOT ${gayriResmiSql(istatistikKolonu)}
          OR G.GONDERIM_DURUMU IN (${GIB_GIDEN_DURUMLARI}) OR ISNULL(R.DURUM,'GONDERILMEDI') NOT IN ('GONDERILMEDI','HATA','${ESKI_DONEM}'))`;
/** Belge bu alandan GİB'e ulaşmış mı (listedeKalirSql'in ikinci yarısı; G / R listenin kayıtları): başka alana aktarılmış fiş (FA3) */
const gibeUlasmisSql = `(G.GONDERIM_DURUMU IN (${GIB_GIDEN_DURUMLARI}) OR ISNULL(R.DURUM,'GONDERILMEDI') NOT IN ('GONDERILMEDI','HATA','${ESKI_DONEM}'))`;
/** Kaynak listesinin Belge türü süzgeci (docs/KAYNAK_BELGE_TURU_FILTRE.md B1) */
export type KaynakEBelgeTuru = "EFATURA" | "EARSIV" | "EIRSALIYE" | "EGIDER" | "EDOVIZ";
/**
 * Gönderilmiş belgenin türü giden kaydından (B2): EFatura / EArsiv / EIrsaliye / EGiderPusulasi / EDoviz. Reddedilen (HATA) gönderim
 * türü belirlemez; yeniden gönderimde tür değişebilir. Giden kaydı yoksa NULL (fişe kaydedilmiş tür kullanılır). G: listedeki giden kaydı.
 */
const gidenTuruSql = `CASE WHEN G.UUID IS NULL OR ISNULL(G.GONDERIM_DURUMU,'')='HATA' THEN NULL
          WHEN UPPER(RTRIM(G.BELGE_TURU)) LIKE 'EGIDER%' THEN 'EGIDER'
          WHEN UPPER(RTRIM(G.BELGE_TURU)) IN ('EFATURA','EARSIV','EIRSALIYE','EDOVIZ') THEN UPPER(RTRIM(G.BELGE_TURU)) END`;
/**
 * Giden kaydı yokken Sarraf satırının türü (B2, B3): alış e-Gider, irsaliye satırı e-İrsaliye, satışta fişin Belge Türü (GİB sorgusunun
 * sonucu): nihai tüketici e-Arşiv, 1 e-Fatura, 2 (e-İrsaliye) cari kartta e-Fatura posta kutusu varsa e-Fatura. S: kaynakTuru'lu sarraf fişi.
 * Liste ve önizleme (onizlemeTuru) aynı kuralı kullanır.
 */
const sarrafTurSql = `CASE WHEN S.kaynakTuru=3 THEN 'EGIDER' WHEN S.kaynakTuru=2 THEN 'EIRSALIYE'
          WHEN ISNULL(NULLIF(RTRIM(S.VERGI_KIMLIK_NO),''),'${NIHAI_TUKETICI}')='${NIHAI_TUKETICI}' THEN 'EARSIV'
          WHEN S.BELGE_TURU=1 THEN 'EFATURA'
          WHEN S.BELGE_TURU=2 AND EXISTS (SELECT 1 FROM dbo.TODVZ_CARI_KART CK WHERE CK.CARI_KART_ID=S.CARI_KART_ID AND NULLIF(RTRIM(CK.E_FATURA_POSTA_KUTUSU),'') IS NOT NULL) THEN 'EFATURA'
          ELSE 'EARSIV' END`;
/** Giden kaydı yokken Perakende / Ticari satırının türü (B2): alış e-Gider, satışta fişe kayıtta yazılan senaryo. F: TODVZ_FATURA. */
const perakendeTurSql = `CASE WHEN F.FATURA_TIPI=0 THEN 'EGIDER'
          WHEN ISNULL(NULLIF(UPPER(RTRIM(F.SENARYO)),''),'EARSIVFATURA')='EARSIVFATURA' THEN 'EARSIV' ELSE 'EFATURA' END`;
/** Gönderilmeden (hazırlıkta) duran fişin kaynak kaydına yazılan hatanın öneki; hazırlık geçince bu kayıt silinir */
export const ON_KONTROL_ONEKI = 'Ön kontrol: ';
export class EbelgeKaynakRepository {
  private static async pool(ctx?: DbContext) {
    const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
    await EbelgeSqlRepository.ensureTablesExist(pool);
    // Liste sorgusu Perakende ve POS tablolarına doğrudan başvurur; henüz hiç kullanılmamış veritabanında da var olsunlar
    await PerakendeSqlRepository.ensureTablesAndProcedures(pool);
    await PosEntegrasyonSqlRepository.ensureTables(pool);
    await pool.request().query(`
      IF OBJECT_ID('dbo.TODVZ_EBELGE_KAYNAK','U') IS NULL
      BEGIN TRY
        CREATE TABLE dbo.TODVZ_EBELGE_KAYNAK (
          ANAHTAR varchar(80) NOT NULL PRIMARY KEY, BELGE_NO varchar(40) NOT NULL,
          DURUM varchar(30) NOT NULL, HATA nvarchar(2000) NULL, TARIH datetime2 NOT NULL DEFAULT SYSDATETIME()
        );
      END TRY BEGIN CATCH IF ERROR_NUMBER() <> 2714 THROW; END CATCH;
      -- Sarraf fişi iptal işareti (göç 056; liste okuyor). Perakende'ninki ensureTablesAndProcedures'ta.
      IF OBJECT_ID('dbo.TODVZ_SARRAF_FISI','U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_SARRAF_FISI','IPTAL') IS NULL
      BEGIN TRY
        ALTER TABLE dbo.TODVZ_SARRAF_FISI ADD [IPTAL] BIT NOT NULL CONSTRAINT DF_TODVZ_SARRAF_FISI_IPTAL DEFAULT (0);
      END TRY BEGIN CATCH IF ERROR_NUMBER() NOT IN (2705, 2714) THROW; END CATCH;
      -- Sarraf fişinin istatistiği (gayri resmi süzgeci, docs/KAYNAK_GAYRI_RESMI.md G2; sarraf kaydı da ekler). Perakende'ninki ensureTablesAndProcedures'ta.
      IF OBJECT_ID('dbo.TODVZ_SARRAF_FISI','U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_SARRAF_FISI','ISTATISTIK_ID') IS NULL
      BEGIN TRY
        ALTER TABLE dbo.TODVZ_SARRAF_FISI ADD [ISTATISTIK_ID] INT NULL;
      END TRY BEGIN CATCH IF ERROR_NUMBER() <> 2705 THROW; END CATCH;
      IF OBJECT_ID('dbo.VODVZ_SARRAF_FISI','V') IS NULL
        THROW 50001, 'Sarraf fişi görünümü (VODVZ_SARRAF_FISI) bu veritabanında bulunamadı.', 1;
      IF OBJECT_ID('dbo.VODVZ_GONDERIME_HAZIR_E_DOVIZ_FISI','V') IS NULL
        THROW 50002, 'Kaynak e-Döviz görünümü bu veritabanında bulunamadı.', 1;
    `);
    return pool;
  }
  static async list(f: { kendi?: KendiKayit | null; arama?: string; durum?: string; belgeTuru?: number; kaynak?: "FATURA" | "IRSALIYE" | "GIDER" | "DOVIZ" | "PERAKENDE_SATIS" | "PERAKENDE_ALIS" | "TICARI_SATIS"; gruplar?: string[]; eBelgeTuru?: KaynakEBelgeTuru; baslangicTarihi?: string; bitisTarihi?: string; sayfa?: number }, ctx?: DbContext) {
    const pool = await this.pool(ctx);
    // Başka alana aktarılmış fiş (docs/ALAN_FIS_AKTARIM.md FA3): e-Belgesi aktarıldığı alandan gider; buradan GİB'e ulaşmamışsa gelmez
    const akt = await aktarimTablosuVar(pool);
    const aktarilmamis = (tur: string, id: string) => (akt ? ` AND ${aktarilmamisSql(tur, id, gibeUlasmisSql)}` : "");
    // "Tümü"de yalnız firmanın lisansındaki fiş grupları (gruplar verilmezse hepsi)
    const grup = (g: string) => !f.gruplar || f.gruplar.includes(g);
    // Durum süzgeci (K1): Hazır ve Gönderilmedi SQL'de birlikte "bekleyen" sınıfıyla gelir, ayrımı kaynakSecim'den sonra yapılır.
    // Eski "HATA" (Gönderilemedi) değeri Gönderilmedi sayılır.
    const istenen = f.durum === 'HATA' ? 'GONDERILMEDI' : f.durum || null;
    const sinif = istenen === 'HAZIR' || istenen === 'GONDERILMEDI' ? 'BEKLEYEN' : istenen;
    // Kendi kayıtları yetkisi: üç kaynakta da ekleyen ya da kart veznesi (ortak alan denetimi 19.11.2026)
    const r = pool.request().input("kkKullanici", sql.Int, f.kendi?.kullaniciId ?? null).input("kkVezne", sql.Int, f.kendi?.vezneId ?? 0).input("arama", sql.NVarChar(200), `%${f.arama || ""}%`)
      .input("sinif", sql.VarChar(30), sinif).input("tur", sql.Int, f.belgeTuru ?? null)
      .input("kaynak", sql.VarChar(20), f.kaynak || null).input("ebt", sql.VarChar(12), f.eBelgeTuru || null)
      .input("gD", sql.Bit, grup("doviz")).input("gS", sql.Bit, grup("sarraf")).input("gP", sql.Bit, grup("perakende")).input("gT", sql.Bit, grup("ticari"))
      .input("ilk", sql.Date, f.baslangicTarihi || null).input("son", sql.Date, f.bitisTarihi || null)
      .input("sinir", sql.Int, KAYNAK_LISTE_SINIRI);
    // Arbitraj karşı bacağı ana fişin ek e-Döviz belgesidir (docs/ARBITRAJ_EBELGE_RAPOR.md A8): görünüm satırlarıyla birlikte gelir
    const dovizKaynagi = dovizBelgeKaynagiSql(await arbitrajTablosuVar(pool));
    // e-Döviz fişleri görünümden gelir (EVRAK_TURU yoktur; DOVIZ_EVRAK_TURU sabitiyle temsil edilir).
    // İptal edilmiş döviz fişleri de listelenir (docs/EBELGE_IPTAL_YOL_HARITASI.md K2, Y2): gönderilmemiş / iptali
    // gitmemiş belge "İptal — gönderilecek" (IPTAL_GONDERILECEK), sonra İptal ediliyor / İptal edildi. Eski programın
    // gönderim kaydını taşıyan iptal fiş KONTROL_GEREKLI. Sarraf ve Perakende fişleri aşağıda doğrudan tablolarından eklenir.
    const result = await r.query(`
      SELECT ${DOVIZ_EVRAK_TURU} evrakTuru, D.BELGE_ID belgeId, D.FIS_TIPI belgeTuru,
        CAST('DOVIZ' AS varchar(20)) kaynak, CAST(RTRIM(D.BELGE_NO) AS varchar(40)) belgeNo, D.TARIH tarih, CAST(RTRIM(D.UNVAN) AS nvarchar(300)) unvan,
        CAST(D.MIKTAR AS decimal(19,4)) tutar, CAST(RTRIM(D.PARA_KODU) AS varchar(10)) paraBirimi, CAST(RTRIM(D.ETTN) AS varchar(40)) eskiEttn,
        CAST(D.E_BELGE_DURUMU AS int) eskiDurum, CAST(D.E_BELGE_HATA_ACIKLAMASI AS nvarchar(2000)) eskiHata,
        CAST(COALESCE(
          -- İptal edilmiş fiş (Faz 2)
          CASE WHEN ISNULL(D.IPTAL,0)=0 THEN NULL
            -- Eski program dönemi (veri aktarımı, §14.6 S2): iptal edilse de gönderilmez
            WHEN G.GONDERIM_DURUMU IS NULL AND R.DURUM='${ESKI_DONEM}' THEN '${ESKI_DONEM}'
            WHEN G.GONDERIM_DURUMU IN ('IPTAL','IPTAL_EDILIYOR','IPTAL_BELIRSIZ') THEN G.GONDERIM_DURUMU
            WHEN G.GONDERIM_DURUMU IN ('KUYRUKTA','GONDERILIYOR','BELIRSIZ','ONAYLANIYOR') THEN 'IPTAL_EDILIYOR'
            WHEN G.GONDERIM_DURUMU='GONDERILDI' THEN '${IPTAL_GONDERILECEK}'
            WHEN G.GONDERIM_DURUMU='HATA' THEN 'HATA'
            WHEN R.DURUM='GONDERILDI' OR ISNULL(D.E_BELGE_DURUMU,0)<>0 OR R.DURUM IN ('GONDERILIYOR','KONTROL_GEREKLI') THEN 'KONTROL_GEREKLI'
            WHEN NULLIF(RTRIM(D.E_BELGE_HATA_ACIKLAMASI),'') IS NOT NULL THEN 'HATA'
            ELSE '${IPTAL_GONDERILECEK}' END,
          -- Gönderim kuyruğu görünmez (docs/EBELGE_KUYRUK_YOL_HARITASI.md): sonucu beklenen belge "Gönderildi"
          CASE WHEN G.GONDERIM_DURUMU IN ('KUYRUKTA','GONDERILIYOR','BELIRSIZ','ONAYLANIYOR') THEN 'GONDERILDI' ELSE G.GONDERIM_DURUMU END,R.DURUM,
          CASE WHEN NULLIF(RTRIM(D.E_BELGE_HATA_ACIKLAMASI),'') IS NOT NULL THEN 'HATA'
            WHEN ISNULL(D.E_BELGE_DURUMU,0)=0 THEN 'GONDERILMEDI'
            ELSE 'KONTROL_GEREKLI' END) AS varchar(30)) durum,
        CASE WHEN G.GONDERIM_DURUMU IN ('KUYRUKTA','GONDERILIYOR','BELIRSIZ','ONAYLANIYOR') THEN NULL ELSE COALESCE(G.ICE_RESPONSE_MESAJ,R.HATA,D.E_BELGE_HATA_ACIKLAMASI) END hata,
        G.UUID uuid,
        CAST(NULL AS varchar(20)) aliciVkn, CAST(0 AS int) posBekliyor, CAST(ISNULL(D.IPTAL,0) AS int) fisIptal,
        CAST('EDOVIZ' AS varchar(12)) eBelgeTuru,
        -- Sonucu entegratörden beklenen belge (docs/NUMARA_BOSLUGU_VE_ASKIDAKI_BELGE.md T2): "Gönderildi" sekmesinde kalır, rozeti "Entegratör cevabı bekleniyor"
        CAST(CASE WHEN G.GONDERIM_DURUMU IN ('KUYRUKTA','GONDERILIYOR','BELIRSIZ','ONAYLANIYOR') THEN 1 ELSE 0 END AS int) askida
      INTO #Kaynak
      FROM ${dovizKaynagi} D
      -- Numarasız eski anahtar (99:FIS_ID:TIP, veri aktarımı) yalnız fişin kendi satırlarınındır; bacak yalnız numaralı anahtarıyla eşleşir
      OUTER APPLY (SELECT TOP 1 R.* FROM dbo.TODVZ_EBELGE_KAYNAK R
        WHERE (D.ARBITRAJ=0 AND R.ANAHTAR=CONCAT('${DOVIZ_EVRAK_TURU}:',D.BELGE_ID,':',D.FIS_TIPI))
          OR R.ANAHTAR=CONCAT('${DOVIZ_EVRAK_TURU}:',D.BELGE_ID,':',D.FIS_TIPI,':',RTRIM(D.BELGE_NO))
        ORDER BY CASE WHEN R.DURUM='HATA' THEN 1 ELSE 0 END,R.TARIH DESC) R
      OUTER APPLY (SELECT TOP 1 * FROM dbo.TODVZ_EBELGE_GIDEN G
        -- ICE, reddettiği belgenin numarasını da kaydeder ("bu tarihte zaten
        -- oluşturulmuş"); HATA dahil her giden kaydı numarayı kilitler. Düzeltme
        -- yeni numaralı fişle yapılır.
        WHERE G.BELGE_NO=RTRIM(D.BELGE_NO) OR G.UUID=NULLIF(RTRIM(D.ETTN),'')
        ORDER BY G.OLUSTURMA_TARIHI DESC) G
      WHERE (@kkKullanici IS NULL OR EXISTS (SELECT 1 FROM dbo.TODVZ_FIS KF WHERE KF.FIS_ID=D.BELGE_ID AND (KF.EKLEYEN_ID=@kkKullanici OR (@kkVezne>0 AND KF.VEZNE_ID=@kkVezne)))) AND ((@kaynak IS NULL AND @gD=1) OR @kaynak='DOVIZ')
        AND (@ebt IS NULL OR @ebt='EDOVIZ')
        AND (@tur IS NULL OR D.FIS_TIPI=@tur)
        AND (@ilk IS NULL OR D.TARIH>=@ilk) AND (@son IS NULL OR D.TARIH<DATEADD(day,1,@son))
        AND (D.BELGE_NO LIKE @arama OR D.UNVAN LIKE @arama)
        -- Gayri resmi döviz fişi gelmez (docs/KAYNAK_GAYRI_RESMI.md G2, G3); istatistik görünümde değil, fişin kendisinde
        AND ${listedeKalirSql('(SELECT GRF.ISTATISTIK_ID FROM dbo.TODVZ_FIS GRF WHERE GRF.FIS_ID=D.BELGE_ID)')}${aktarilmamis('DOVIZ', 'D.BELGE_ID')};

      -- Sarraf fişleri doğrudan tablodan (eski görünüm yalnız "e-Fatura" seçili ve e-belge başlangıç tarihi tanımlı
      -- fişleri veriyordu, numara olarak da fişin iç numarasını). Fiş, belge türü ve numara biçimi ne olursa olsun
      -- listelenir; e-Belge numarası gönderimde kesinleşir ve kaynak kaydına yazılır.
      -- belgeNo (docs/KAYNAK_BELGE_TURU_FILTRE.md B5): fişin Belge No'su (IRSALIYE_NO; kayıtta F1 / F10 verir), gönderilmiş ya da
      -- gönderimi süren belgede kaynak kaydındaki numara. Seri no (FIS_NO) belge no değildir, yazılmaz; numara yoksa boş.
      -- e-İrsaliye satırının numarası yalnız kendi kaynak kaydında (irsaliye gönderiminde verilir).
      -- belgeTuru: 1 satış, 3 alış (e-Gider); fişte e-İrsaliye seçiliyse satış ayrıca
      -- 2 ile de gelir (irsaliye faturaya ek belge, docs/NUMARATOR_YOL_HARITASI.md N3).
      -- eBelgeTuru (B2, B3): giden kaydının türü; gönderilmemişte alış e-Gider, irsaliye satırı e-İrsaliye, satışta fişin Belge Türü
      -- (GİB sorgusunun sonucu): nihai tüketici e-Arşiv, 1 e-Fatura, 2 (e-İrsaliye) cari kartta e-Fatura posta kutusu varsa e-Fatura.
      -- Fişin kayıtta üretilmiş ETTN'si gönderim sayılmaz (eskiEttn boş); durum yalnız bizim kayıtlarımızdan.
      -- Reddedilen gönderimden sonra yeni numarayla yeniden gönderilebilsin diye HATA'daki giden kaydı seçimi kilitlemez.
      IF ((@kaynak IS NULL AND @gS=1) OR @kaynak IN ('FATURA','IRSALIYE','GIDER')) AND (@ebt IS NULL OR @ebt<>'EDOVIZ')
      INSERT INTO #Kaynak (evrakTuru,belgeId,belgeTuru,kaynak,belgeNo,tarih,unvan,tutar,paraBirimi,eskiEttn,eskiDurum,eskiHata,durum,hata,uuid,aliciVkn,posBekliyor,fisIptal,eBelgeTuru,askida)
      SELECT 0, S.SARRAF_FISI_ID, S.kaynakTuru, 'SARRAF', ISNULL(CASE WHEN S.kaynakTuru=2 THEN NULLIF(RTRIM(R.BELGE_NO),'')
          WHEN R.DURUM IS NOT NULL AND R.DURUM NOT IN ('GONDERILMEDI','HATA') THEN COALESCE(NULLIF(RTRIM(R.BELGE_NO),''), NULLIF(RTRIM(S.IRSALIYE_NO),''))
          ELSE COALESCE(NULLIF(RTRIM(S.IRSALIYE_NO),''), NULLIF(RTRIM(R.BELGE_NO),'')) END, ''),
        S.TARIH, RTRIM(S.UNVAN), ISNULL(T.TOPLAM,0), 'TRY', NULL, CASE WHEN S.kaynakTuru=2 THEN 0 ELSE ISNULL(S.E_FATURA_DURUMU,0) END, CASE WHEN S.kaynakTuru<>2 THEN NULLIF(RTRIM(S.E_FATURA_HATA_ACIKLAMASI),'') END,
        -- İptal edilmiş fiş (docs/EBELGE_IPTAL_YOL_HARITASI.md Faz 4.2): belgenin iptal durumu; e-Fatura / e-Gider ICE'den iptal
        -- edilemediği için açık kalan belge IPTAL_PORTAL, gönderilmemiş belge IPTAL_FIS (gönderilmez)
        CASE WHEN ISNULL(S.IPTAL,0)=1 THEN
          CASE WHEN G.GONDERIM_DURUMU IN ('IPTAL','IPTAL_EDILIYOR','IPTAL_BELIRSIZ') THEN G.GONDERIM_DURUMU
            WHEN G.GONDERIM_DURUMU='GONDERILDI' THEN 'IPTAL_PORTAL' ELSE 'IPTAL_FIS' END
        ELSE
        COALESCE(CASE WHEN G.GONDERIM_DURUMU IN ('KUYRUKTA','GONDERILIYOR','BELIRSIZ','ONAYLANIYOR') THEN 'GONDERILDI' ELSE G.GONDERIM_DURUMU END, R.DURUM,
          CASE WHEN CASE WHEN S.kaynakTuru<>2 THEN NULLIF(RTRIM(S.E_FATURA_HATA_ACIKLAMASI),'') END IS NOT NULL THEN 'HATA' WHEN (S.kaynakTuru=2 OR ISNULL(S.E_FATURA_DURUMU,0)=0) THEN 'GONDERILMEDI' ELSE 'KONTROL_GEREKLI' END) END,
        CASE WHEN G.GONDERIM_DURUMU IN ('KUYRUKTA','GONDERILIYOR','BELIRSIZ','ONAYLANIYOR') THEN NULL ELSE COALESCE(G.ICE_RESPONSE_MESAJ,R.HATA,CASE WHEN S.kaynakTuru<>2 THEN NULLIF(RTRIM(S.E_FATURA_HATA_ACIKLAMASI),'') END) END,
        CASE WHEN G.GONDERIM_DURUMU='HATA' THEN NULL ELSE G.UUID END, RTRIM(S.VERGI_KIMLIK_NO),
        CASE WHEN EXISTS (SELECT 1 FROM dbo.TODVZ_POS_ISLEM I WHERE I.BELGE_TURU='sarraf' AND I.BELGE_ID=S.SARRAF_FISI_ID AND I.DURUM IN ('BEKLIYOR','BELIRSIZ'))
          THEN 1 ELSE 0 END, CAST(ISNULL(S.IPTAL,0) AS int),
        COALESCE(${gidenTuruSql}, ${sarrafTurSql}), CAST(CASE WHEN G.GONDERIM_DURUMU IN ('KUYRUKTA','GONDERILIYOR','BELIRSIZ','ONAYLANIYOR') THEN 1 ELSE 0 END AS int)
      FROM (SELECT X.*, K.kaynakTuru FROM dbo.TODVZ_SARRAF_FISI X
        CROSS APPLY (SELECT CASE WHEN X.TIP=0 THEN 3 ELSE 1 END kaynakTuru UNION ALL SELECT 2 WHERE ISNULL(X.TIP,1)<>0 AND X.BELGE_TURU=2) K) S
      OUTER APPLY (SELECT TOP 1 R.* FROM dbo.TODVZ_EBELGE_KAYNAK R WHERE R.ANAHTAR=CONCAT('0:',S.SARRAF_FISI_ID,':',S.kaynakTuru)
        ORDER BY R.TARIH DESC) R
      OUTER APPLY (SELECT TOP 1 * FROM dbo.TODVZ_EBELGE_GIDEN G WHERE G.KAYNAK_FIS_ID=CONCAT('0:',S.SARRAF_FISI_ID,':',S.kaynakTuru)
        ORDER BY G.OLUSTURMA_TARIHI DESC) G
      -- Tutar fişin kendi satırlarından (müşterinin ödediği; eski satır görünümü has gram × has kuru veriyordu)
      OUTER APPLY (SELECT SUM(ISNULL(E.TUTAR,0)) TOPLAM FROM dbo.TODVZ_SARRAF_FISI_SATIRI E WHERE E.SARRAF_FISI_ID=S.SARRAF_FISI_ID) T
      WHERE (@kkKullanici IS NULL OR S.EKLEYEN_ID=@kkKullanici OR (@kkVezne>0 AND S.VEZNE_ID=@kkVezne)) AND (@kaynak IS NULL OR (@kaynak='FATURA' AND S.kaynakTuru=1) OR (@kaynak='IRSALIYE' AND S.kaynakTuru=2) OR (@kaynak='GIDER' AND S.kaynakTuru=3))
        AND (@tur IS NULL OR S.kaynakTuru=@tur)
        AND (@ilk IS NULL OR S.TARIH>=@ilk) AND (@son IS NULL OR S.TARIH<DATEADD(day,1,@son))
        AND (S.FIS_NO LIKE @arama OR S.IRSALIYE_NO LIKE @arama OR S.UNVAN LIKE @arama OR R.BELGE_NO LIKE @arama)
        AND ${listedeKalirSql('S.ISTATISTIK_ID')}${aktarilmamis('SARRAF', 'S.SARRAF_FISI_ID')}; -- gayri resmi sarraf fişi gelmez (G2, G3)

      -- Perakende fişleri (docs/PERAKENDE_EBELGE_YOL_HARITASI.md): evrakTuru 98, belgeTuru = fiş tipi (0 alış, 1 satış, 2 iade).
      -- Durum yalnız bizim kayıtlarımızdan (giden kutusu / kaynak kaydı) gelir; eskiDurum 0 sayılır.
      -- posBekliyor (P6): fişin POS işlemi varken bekleyen / belirsiz işlem var ya da onaylı tutar POS satır toplamını karşılamıyor.
      -- Ticari satış fişi (FIS_KAYNAGI 1, docs/TICARI_ISLEMLER_YOL_HARITASI.md T16) aynı tablodan, kaynak 'TICARI' ile gelir
      -- eBelgeTuru (docs/KAYNAK_BELGE_TURU_FILTRE.md B2): giden kaydının türü; gönderilmemişte alış e-Gider, satışta fişe kayıtta yazılan
      -- senaryo (ekrandaki GİB sorgusunun sonucu): EARSIVFATURA / boş e-Arşiv, diğeri e-Fatura
      IF ((@kaynak IS NULL AND (@gP=1 OR @gT=1)) OR @kaynak IN ('PERAKENDE_SATIS','PERAKENDE_ALIS','TICARI_SATIS')) AND (@ebt IS NULL OR @ebt NOT IN ('EDOVIZ','EIRSALIYE'))
      INSERT INTO #Kaynak (evrakTuru,belgeId,belgeTuru,kaynak,belgeNo,tarih,unvan,tutar,paraBirimi,eskiEttn,eskiDurum,eskiHata,durum,hata,uuid,aliciVkn,posBekliyor,fisIptal,eBelgeTuru,askida)
      SELECT ${PERAKENDE_EVRAK_TURU}, F.FATURA_ID, F.FATURA_TIPI, CASE WHEN ISNULL(F.FIS_KAYNAGI,0)=1 THEN 'TICARI' ELSE 'PERAKENDE' END, RTRIM(F.FATURA_NO), F.TARIH, RTRIM(F.ALICI_UNVAN),
        F.GENEL_TOPLAM, CASE WHEN ISNULL(RTRIM(PB.KOD),'TL') IN ('TL','TRY') THEN 'TRY' ELSE RTRIM(PB.KOD) END, NULL, 0, NULL,
        -- İptal edilmiş fiş: Sarraf'taki gibi (Faz 4.2)
        CASE WHEN ISNULL(F.IPTAL,0)=1 THEN
          CASE WHEN G.GONDERIM_DURUMU IN ('IPTAL','IPTAL_EDILIYOR','IPTAL_BELIRSIZ') THEN G.GONDERIM_DURUMU
            WHEN G.GONDERIM_DURUMU='GONDERILDI' THEN 'IPTAL_PORTAL' ELSE 'IPTAL_FIS' END
        ELSE
        COALESCE(CASE WHEN G.GONDERIM_DURUMU IN ('KUYRUKTA','GONDERILIYOR','BELIRSIZ','ONAYLANIYOR') THEN 'GONDERILDI' ELSE G.GONDERIM_DURUMU END, R.DURUM, 'GONDERILMEDI') END,
        CASE WHEN G.GONDERIM_DURUMU IN ('KUYRUKTA','GONDERILIYOR','BELIRSIZ','ONAYLANIYOR') THEN NULL ELSE COALESCE(G.ICE_RESPONSE_MESAJ,R.HATA) END,
        G.UUID, RTRIM(F.ALICI_VKN_TCKN),
        CASE WHEN EXISTS (SELECT 1 FROM dbo.TODVZ_POS_ISLEM I WHERE I.BELGE_TURU='perakende' AND I.BELGE_ID=F.FATURA_ID)
          AND (EXISTS (SELECT 1 FROM dbo.TODVZ_POS_ISLEM I WHERE I.BELGE_TURU='perakende' AND I.BELGE_ID=F.FATURA_ID AND I.DURUM IN ('BEKLIYOR','BELIRSIZ'))
            OR ISNULL((SELECT SUM(O.TUTAR) FROM dbo.TODVZ_FATURA_ODEME O WHERE O.FATURA_ID=F.FATURA_ID AND O.ODEME_ARACI_TURU=2),0)
             > ISNULL((SELECT SUM(I.TUTAR) FROM dbo.TODVZ_POS_ISLEM I WHERE I.BELGE_TURU='perakende' AND I.BELGE_ID=F.FATURA_ID AND I.DURUM='ONAY' AND I.IADE_DURUMU=0),0) + 0.005)
          THEN 1 ELSE 0 END, CAST(ISNULL(F.IPTAL,0) AS int),
        COALESCE(${gidenTuruSql}, ${perakendeTurSql}), CAST(CASE WHEN G.GONDERIM_DURUMU IN ('KUYRUKTA','GONDERILIYOR','BELIRSIZ','ONAYLANIYOR') THEN 1 ELSE 0 END AS int)
      FROM dbo.TODVZ_FATURA F
      LEFT JOIN dbo.TODVZ_PARA PB ON PB.PARA_ID=F.PARA_ID
      OUTER APPLY (SELECT TOP 1 R.* FROM dbo.TODVZ_EBELGE_KAYNAK R WHERE R.ANAHTAR=CONCAT('${PERAKENDE_EVRAK_TURU}:',F.FATURA_ID,':',F.FATURA_TIPI)
        ORDER BY CASE WHEN R.DURUM='HATA' THEN 1 ELSE 0 END,R.TARIH DESC) R
      OUTER APPLY (SELECT TOP 1 * FROM dbo.TODVZ_EBELGE_GIDEN G WHERE G.BELGE_NO=RTRIM(F.FATURA_NO) OR G.UUID=CAST(F.ETTN AS varchar(40))
        ORDER BY G.OLUSTURMA_TARIHI DESC) G
      WHERE (@kkKullanici IS NULL OR F.EKLEYEN_ID=@kkKullanici OR (@kkVezne>0 AND F.VEZNE_ID=@kkVezne)) AND ((@kaynak IS NULL AND ((@gP=1 AND ISNULL(F.FIS_KAYNAGI,0)=0) OR (@gT=1 AND ISNULL(F.FIS_KAYNAGI,0)=1)))
          OR (@kaynak='PERAKENDE_SATIS' AND F.FATURA_TIPI<>0 AND ISNULL(F.FIS_KAYNAGI,0)=0) OR (@kaynak='PERAKENDE_ALIS' AND F.FATURA_TIPI=0 AND ISNULL(F.FIS_KAYNAGI,0)=0)
          OR (@kaynak='TICARI_SATIS' AND ISNULL(F.FIS_KAYNAGI,0)=1))
        AND NOT (ISNULL(F.FIS_KAYNAGI,0)=1 AND F.FATURA_TIPI=2) -- Ticari iade fişi (TA6) satış gibi gönderilmez; e-Gider Pusulası (iade) ile
        AND (@tur IS NULL OR F.FATURA_TIPI=@tur)
        AND (@ilk IS NULL OR F.TARIH>=@ilk) AND (@son IS NULL OR F.TARIH<DATEADD(day,1,@son))
        AND (F.FATURA_NO LIKE @arama OR F.ALICI_UNVAN LIKE @arama)
        AND ${listedeKalirSql('F.ISTATISTIK_ID')}${aktarilmamis('FATURA', 'F.FATURA_ID')}; -- gayri resmi perakende / ticari fişi gelmez (G2, G3)
      -- Durum sınıfları (docs/KAYNAK_ALTIN_SIFRELER_YOL_HARITASI.md K1; kaynakGorunenDurum ile aynı): ESKI_DONEM; IPTAL = iptal
      -- durumları ya da iptal edilmiş fiş; GONDERILDI; BEKLEYEN = gönderilmemiş öteki her şey (Hazır + Gönderilmedi; ayrımı uygulamada).
      -- Sayfalama yok: süzgece uyan satırların en çok @sinir kadarı döner (K2), toplam her zaman tam sayıdır.
      -- Belge türü süzgeci (docs/KAYNAK_BELGE_TURU_FILTRE.md B1) Kaynak süzgeciyle birlikte uygulanır
      SELECT * INTO #Secilen FROM #Kaynak WHERE (@ebt IS NULL OR eBelgeTuru=@ebt) AND (@sinif IS NULL
        OR (@sinif='${ESKI_DONEM}' AND durum='${ESKI_DONEM}')
        OR (@sinif='IPTAL' AND durum<>'${ESKI_DONEM}' AND (durum LIKE 'IPTAL%' OR fisIptal=1))
        OR (@sinif='GONDERILDI' AND durum='GONDERILDI' AND fisIptal=0)
        OR (@sinif='BEKLEYEN' AND durum NOT IN ('GONDERILDI','${ESKI_DONEM}') AND durum NOT LIKE 'IPTAL%' AND fisIptal=0));
      SELECT COUNT(*) toplam FROM #Secilen;
      -- Sıralama (docs/EBELGE_SIRA_VE_HIZ.md S2; B4'ün yerine): gün eski → yeni, aynı gün belge no küçükten büyüğe (numarasız satır günün
      -- sonunda). Toplu gönderim de bu sırayla. Sınır yine en yeni günleri verir: önce en yeni @sinir satır seçilir, sonra eskiden yeniye dizilir
      SELECT X.* FROM (SELECT TOP (@sinir) * FROM #Secilen
        ORDER BY CAST(tarih AS date) DESC, CASE WHEN NULLIF(RTRIM(belgeNo),'') IS NULL THEN 1 ELSE 0 END, belgeNo, evrakTuru, belgeId, belgeTuru) X
        ORDER BY CAST(X.tarih AS date), CASE WHEN NULLIF(RTRIM(X.belgeNo),'') IS NULL THEN 1 ELSE 0 END, X.belgeNo, X.evrakTuru, X.belgeId, X.belgeTuru;
    `);
    const sets = result.recordsets as any[];
    const ham: number = sets[0][0].toplam;
    let kayitlar = sets[1].map((k: any) => { const s = { ...k, ...kaynakSecim(k) }; return { ...s, gorunenDurum: kaynakGorunenDurum(s) }; });
    if (istenen === 'HAZIR' || istenen === 'GONDERILMEDI') kayitlar = kayitlar.filter((k: any) => k.gorunenDurum === istenen);
    const kesildi = ham > KAYNAK_LISTE_SINIRI;
    // Hazır / Gönderilmedi ayrımı uygulamada yapıldığı için sınır aşılınca kesin sayı bilinmez: ham (bekleyen) sayı döner
    return { toplam: kesildi ? ham : kayitlar.length, kayitlar, sinir: KAYNAK_LISTE_SINIRI, kesildi };
  }
  /**
   * Hazırlıkta (gönderilmeden, ön kontrolde) duran fişin nedeni kaynak kaydına yazılır: listede "Gönderilmedi" ve nedeniyle görünür (K1).
   * DURUM 'HATA' olduğu için fiş yine seçilir, gönderilir (reserve HATA'yı devralır) ve silinebilir. Gönderilmiş / işlemdeki kayda dokunmaz.
   * Asıl işlemi bozmaz: yazılamazsa yalnız günlüğe düşer.
   */
  static async hazirlikHatasi(k: KaynakKimlik, mesaj: string, ctx?: DbContext) {
    try {
      const pool = await this.pool(ctx);
      await pool.request().input("key", sql.VarChar(80), kaynakAnahtar(k)).input("no", sql.VarChar(40), dovizMi(k) ? String(k.belgeNo || '').trim() : '')
        .input("mesaj", sql.NVarChar(2000), (ON_KONTROL_ONEKI + mesaj).slice(0, 2000)).query(`
        SET XACT_ABORT ON;
        BEGIN TRANSACTION;
        IF EXISTS(SELECT 1 FROM dbo.TODVZ_EBELGE_KAYNAK WITH(UPDLOCK,HOLDLOCK) WHERE ANAHTAR=@key)
          UPDATE dbo.TODVZ_EBELGE_KAYNAK SET HATA=@mesaj,TARIH=SYSDATETIME() WHERE ANAHTAR=@key AND DURUM IN ('HATA','GONDERILMEDI');
        ELSE INSERT dbo.TODVZ_EBELGE_KAYNAK(ANAHTAR,BELGE_NO,DURUM,HATA) VALUES(@key,@no,'HATA',@mesaj);
        COMMIT;`);
    } catch (e: any) {
      logger.warn(`[e-Belge] Kaynak hazırlık hatası yazılamadı (${kaynakAnahtar(k)}): ${e?.message}`);
    }
  }
  /** Hazırlık geçince önceki ön kontrol hatası kaldırılır (fiş yeniden "Hazır" görünür); ICE'nin verdiği hatalara dokunulmaz */
  static async hazirlikHatasiTemizle(k: KaynakKimlik, ctx?: DbContext) {
    try {
      const pool = await this.pool(ctx);
      await pool.request().input("key", sql.VarChar(80), kaynakAnahtar(k)).input("onek", sql.NVarChar(40), ON_KONTROL_ONEKI + '%')
        .query(`DELETE FROM dbo.TODVZ_EBELGE_KAYNAK WHERE ANAHTAR=@key AND DURUM='HATA' AND HATA LIKE @onek`);
    } catch (e: any) {
      logger.warn(`[e-Belge] Kaynak hazırlık hatası temizlenemedi (${kaynakAnahtar(k)}): ${e?.message}`);
    }
  }
  /**
   * e-Döviz detayı: başlık `VODVZ_GONDERIME_HAZIR_E_DOVIZ_FISI`'nden, belge içeriği
   * `VODVZ_E_DOVIZ_BELGESI_XSLT`'ten okunur (FIS_ID = BELGE_ID ile eşleşir).
   * `VODVZ_E_DOVIZ_BELGESI` görünümü yalnızca UUID taşıdığı için henüz
   * gönderilmemiş fişlerde kullanılamaz; bu yüzden XSLT görünümü kaynak alınır.
   */
  static async dovizDetay(k: KaynakKimlik, ctx?: DbContext) {
    const pool = await this.pool(ctx);
    // e-Belge Not (docs/EDOVIZ_SURUM2_YOL_HARITASI.md K8): kolon göç 036 ile eklenir; göç çalışmamış veritabanında boş.
    const notKolonu = (await pool.request().query(`SELECT COL_LENGTH('dbo.TODVZ_FIS', 'E_BELGE_NOT') AS L`)).recordset[0]?.L != null
      ? "F.E_BELGE_NOT AS FIS_E_BELGE_NOT" : "CAST(NULL AS NVARCHAR(500)) AS FIS_E_BELGE_NOT";
    const res = await pool.request().input("id", sql.Int, k.belgeId).input("tip", sql.Int, k.belgeTuru)
      .input("no", sql.VarChar(40), k.belgeNo?.trim() || null).query(`
      -- ICE, Ek_Bilgiler.Istatistik_No'yu belge türüyle doğrular; kod fişin istatistik tanımından gelir.
      -- Banka hesabı: e-Döviz 2.0 ödeme yöntemi (seçiliyse TL tarafı havale, K2).
      -- İptal edilmiş fiş de okunur (docs/EBELGE_IPTAL_YOL_HARITASI.md Faz 2): gönderimi dovizGirdisi IPTAL ile durdurur,
      -- gönder + iptal yolu ayrı. FIS_IPTAL_GUNU: fişin iptal günü (K4), kaydın yazıldığı sunucu saatiyle.
      SELECT TOP 2 D.*, RTRIM(I.KOD) AS ISTATISTIK_KOD, I.FIS_TIPI AS ISTATISTIK_FIS_TIPI,
             F.BANKA_HESABI_ID AS FIS_BANKA_HESABI_ID, F.GISE_USD_KURU AS FIS_GISE_USD_KURU, ${notKolonu},
             CONVERT(char(10), F.IPTAL_TARIHI, 23) AS FIS_IPTAL_GUNU
      FROM dbo.VODVZ_GONDERIME_HAZIR_E_DOVIZ_FISI D
      LEFT JOIN dbo.TODVZ_FIS F ON F.FIS_ID=D.BELGE_ID
      LEFT JOIN dbo.TODVZ_ISTATISTIK I ON I.ISTATISTIK_ID=F.ISTATISTIK_ID
      WHERE D.BELGE_ID=@id AND D.FIS_TIPI=@tip AND (@no IS NULL OR RTRIM(D.BELGE_NO)=@no);
      SELECT TOP 2 X.* FROM dbo.VODVZ_E_DOVIZ_BELGESI_XSLT X
      JOIN dbo.VODVZ_GONDERIME_HAZIR_E_DOVIZ_FISI D ON X.FIS_ID=D.BELGE_ID AND RTRIM(X.ID)=RTRIM(D.BELGE_NO)
        AND (NULLIF(RTRIM(D.ETTN),'') IS NULL OR X.UUID=D.ETTN)
      WHERE D.BELGE_ID=@id AND D.FIS_TIPI=@tip AND (@no IS NULL OR RTRIM(D.BELGE_NO)=@no);
    `);
    const sets = res.recordsets as any;
    // Arbitraj karşı bacağı görünümde yoktur: belge ana fişin görünüm satırı şablon alınarak kurulur (docs/ARBITRAJ_EBELGE_RAPOR.md A3)
    if (!sets[0].length && k.belgeNo?.trim()) {
      const bacak = await arbitrajDovizDetay(pool, k, notKolonu);
      if (bacak) return { baslik: bacak, satirlar: [] as any[] };
    }
    if (sets[0].length !== 1) {
      throw ApiError.notFound("Kaynak döviz fişi bulunamadı veya tekil değil.");
    }
    if (sets[1].length !== 1) throw ApiError.conflict('Döviz belgesinin ayrıntıları tekil olarak okunamadı. Fişin belge numarası ve ETTN alanlarını kontrol edin.');
    return { baslik: { ...sets[1][0], ...sets[0][0] }, satirlar: [] as any[] };
  }

  /**
   * Sarraf fişi başlık + satırlar (evrakTuru 0). Başlık fiş görünümünden (il / ilçe / vergi dairesi adları), gönderim
   * durumu tablodan; satırlar fişin kendi satırlarından (ürün adı ve birimi TODVZ_PARA'dan). Eski "gönderime hazır" ve
   * "e-fatura satırı" görünümleri kullanılmaz: biri yalnız "e-Fatura" seçili fişleri, diğeri fişten farklı tutar veriyordu.
   */
  static async detay(k: KaynakKimlik, ctx?: DbContext) {
    const pool = await this.pool(ctx);
    // Fişte seçilen GİB kodu (docs/EBANKA_FATURALANDIRMA_YOL_HARITASI.md EF29); kolon sarraf kaydı ilk çalışınca eklenir
    const kodKolonu = (await pool.request().query(`SELECT COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'E_BELGE_ISTISNA_KODU') AS L`)).recordset[0]?.L != null;
    const istisnaKolonu = kodKolonu ? "RTRIM(S.E_BELGE_ISTISNA_KODU) AS E_BELGE_ISTISNA_KODU" : "CAST(NULL AS VARCHAR(10)) AS E_BELGE_ISTISNA_KODU";
    // Satırın İşçilik (TL) sütunu (yusuf, göç 021); faturada işçilik satırı bundan (EF35). Kolon yoksa 0.
    const tlKolonu = (await pool.request().query(`SELECT COL_LENGTH('dbo.TODVZ_SARRAF_FISI_SATIRI', 'ISCILIK_TUTARI') AS L`)).recordset[0]?.L != null
      ? "ISNULL(S.ISCILIK_TUTARI, 0) ISCILIK_TUTARI" : "CAST(0 AS FLOAT) ISCILIK_TUTARI";
    const res = await pool.request().input("id", sql.Int, k.belgeId).query(`
      SELECT F.*, S.E_FATURA_DURUMU, S.E_FATURA_HATA_ACIKLAMASI, RTRIM(S.FIS_NO) SARRAF_FIS_NO, RTRIM(S.IRSALIYE_NO) SARRAF_BELGE_NO, T.E_FATURA_KDV_MUAFIYET_KODU, T.E_FATURA_KDV_MUAFIYET_ADI,
             ${istisnaKolonu}
      FROM dbo.VODVZ_SARRAF_FISI F
      JOIN dbo.TODVZ_SARRAF_FISI S ON S.SARRAF_FISI_ID=F.SARRAF_FISI_ID
      OUTER APPLY (SELECT TOP 1 E_FATURA_KDV_MUAFIYET_KODU, E_FATURA_KDV_MUAFIYET_ADI FROM dbo.VODVZ_E_BELGE_TANIMI) T
      WHERE F.SARRAF_FISI_ID=@id;
      -- MILYEM / HAS_GRAM / ürün has oranı: kuyum gider pusulasında satır adına (docs/E_GIDER_YOL_HARITASI.md K19)
      SELECT S.SATIR_NO, RTRIM(P.AD) URUN_ADI, P.BIRIM URUN_BIRIM, S.MIKTAR, S.ADET, S.ISCILIK_HAS_GRAM, S.TUTAR,
             S.MILYEM, S.HAS_GRAM, ISNULL(P.HAS_ORANI, 0) PARA_HAS_ORANI, P.URUN_TIPI, RTRIM(P.KOD) URUN_KODU, S.URUN_TIPI SATIR_URUN_TIPI, ${tlKolonu}
        FROM dbo.TODVZ_SARRAF_FISI_SATIRI S LEFT JOIN dbo.TODVZ_PARA P ON P.PARA_ID=S.URUN_ID
        WHERE S.SARRAF_FISI_ID=@id ORDER BY S.SATIR_NO, S.SARRAF_FISI_SATIRI_ID;
    `);
    const sets = res.recordsets as any;
    if (sets[0].length !== 1) throw ApiError.notFound("Sarraf fişi bulunamadı veya tekil değil.");
    return { baslik: sets[0][0], satirlar: sets[1] as any[] };
  }
  /**
   * Önizlemenin belge türü (docs/EBELGE_RAPOR_ONIZLEME.md Ö3): listedeki "Tür" kolonuyla aynı kural (giden kaydının türü, yoksa fişe kayıtta
   * yazılan tür); entegratöre sorulmaz. Sarraf ve Perakende / Ticari fişi; diğerinde ya da fiş yoksa null.
   */
  static async onizlemeTuru(k: KaynakKimlik, ctx?: DbContext): Promise<KaynakEBelgeTuru | null> {
    const sorgu = sarrafMi(k) ? `
      SELECT COALESCE(${gidenTuruSql}, ${sarrafTurSql}) tur
      FROM (SELECT X.*, @kt kaynakTuru FROM dbo.TODVZ_SARRAF_FISI X WHERE X.SARRAF_FISI_ID=@id) S
      OUTER APPLY (SELECT TOP 1 * FROM dbo.TODVZ_EBELGE_GIDEN G WHERE G.KAYNAK_FIS_ID=CONCAT('0:',S.SARRAF_FISI_ID,':',S.kaynakTuru)
        ORDER BY G.OLUSTURMA_TARIHI DESC) G;`
      : perakendeMi(k) ? `
      SELECT COALESCE(${gidenTuruSql}, ${perakendeTurSql}) tur
      FROM dbo.TODVZ_FATURA F
      OUTER APPLY (SELECT TOP 1 * FROM dbo.TODVZ_EBELGE_GIDEN G WHERE G.BELGE_NO=RTRIM(F.FATURA_NO) OR G.UUID=CAST(F.ETTN AS varchar(40))
        ORDER BY G.OLUSTURMA_TARIHI DESC) G
      WHERE F.FATURA_ID=@id AND F.FATURA_TIPI=@kt;` : "";
    if (!sorgu) return null;
    const pool = await this.pool(ctx);
    const res = await pool.request().input("id", sql.Int, k.belgeId).input("kt", sql.Int, k.belgeTuru).query(sorgu);
    const tur = String(res.recordset[0]?.tur ?? "").trim().toUpperCase();
    return (["EFATURA", "EARSIV", "EIRSALIYE", "EGIDER", "EDOVIZ"] as const).find((t) => t === tur) ?? null;
  }
  /** Perakende fişi başlık + satırlar; firma e-Belge tanımındaki KDV muafiyet kodu Sarraf'taki gibi başlığa eklenir (P2). */
  static async perakendeDetay(k: KaynakKimlik, ctx?: DbContext) {
    const pool = await this.pool(ctx);
    const res = await pool.request().input("id", sql.Int, k.belgeId).input("tip", sql.Int, k.belgeTuru).query(`
      SELECT F.*, RTRIM(PB.KOD) AS PARA_KODU, T.E_FATURA_KDV_MUAFIYET_KODU, T.E_FATURA_KDV_MUAFIYET_ADI
      FROM dbo.TODVZ_FATURA F
      LEFT JOIN dbo.TODVZ_PARA PB ON PB.PARA_ID=F.PARA_ID
      OUTER APPLY (SELECT TOP 1 E_FATURA_KDV_MUAFIYET_KODU, E_FATURA_KDV_MUAFIYET_ADI FROM dbo.VODVZ_E_BELGE_TANIMI) T
      WHERE F.FATURA_ID=@id AND F.FATURA_TIPI=@tip;
      SELECT * FROM dbo.TODVZ_FATURA_SATIRI WHERE FATURA_ID=@id ORDER BY SATIR_NO, FATURA_SATIR_ID;
    `);
    const sets = res.recordsets as any;
    if (sets[0].length !== 1) throw ApiError.notFound("Perakende fişi bulunamadı.");
    return { baslik: sets[0][0], satirlar: sets[1] as any[] };
  }
  /** İptal edilmiş Sarraf / Perakende fişinin e-Belgesi hazırlanmaz, gönderilmez (Faz 4.2; ekrandaki engelin sunucu karşılığı) */
  static async iptalFisEngeli(k: KaynakKimlik, ctx?: DbContext) {
    if (!sarrafMi(k) && !perakendeMi(k)) return;
    const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
    const [tablo, kolon] = sarrafMi(k) ? ["TODVZ_SARRAF_FISI", "SARRAF_FISI_ID"] : ["TODVZ_FATURA", "FATURA_ID"];
    const r = await pool.request().input("id", sql.Int, k.belgeId).query(`
      IF COL_LENGTH('dbo.${tablo}', 'IPTAL') IS NULL SELECT CAST(0 AS int) AS IPTAL;
      ELSE EXEC sp_executesql N'SELECT CAST(ISNULL(IPTAL,0) AS int) AS IPTAL FROM dbo.${tablo} WHERE ${kolon}=@id', N'@id int', @id;`);
    if (Number(r.recordset?.[0]?.IPTAL) === 1) throw ApiError.badRequest("Fiş iptal edilmiş; e-Belgesi gönderilmez.");
  }
  /**
   * Gayri resmi fişin e-Belgesi hazırlanmaz, gönderilmez (docs/KAYNAK_GAYRI_RESMI.md G2; liste süzgecinin sunucu karşılığı). Belgesi
   * GİB'e daha önce ulaşmış fişte engel yok (G3, listede de görünür): döviz belgesinin iptal bildirimi gidebilsin; aynı belgenin yeniden
   * gönderimi zaten öteki kilitlerle durur. GİB'e ulaşma: fişin kaynak / giden kayıtları (gibeGonderildiMi) ya da satırın belge numarası.
   */
  static async gayriResmiEngeli(k: KaynakKimlik, ctx?: DbContext) {
    await this.aktarilmisEngeli(k, ctx);
    const fis = dovizMi(k) ? ["TODVZ_FIS", "FIS_ID"] : sarrafMi(k) ? ["TODVZ_SARRAF_FISI", "SARRAF_FISI_ID"] : perakendeMi(k) ? ["TODVZ_FATURA", "FATURA_ID"] : null;
    if (!fis) return;
    const pool = await this.pool(ctx);
    const r = await pool.request().input("id", sql.Int, k.belgeId).input("no", sql.VarChar(40), String(k.belgeNo || "").trim()).query(`
      SELECT CAST(CASE WHEN ${gayriResmiSql("X.ISTATISTIK_ID")} THEN 1 ELSE 0 END AS int) AS GR,
        CAST(CASE WHEN @no<>'' AND EXISTS (SELECT 1 FROM dbo.TODVZ_EBELGE_GIDEN G WHERE G.BELGE_NO=@no AND G.GONDERIM_DURUMU IN (${GIB_GIDEN_DURUMLARI}))
          THEN 1 ELSE 0 END AS int) AS GIB
      FROM dbo.${fis[0]} X WHERE X.${fis[1]}=@id`);
    const x = r.recordset?.[0];
    if (Number(x?.GR) !== 1 || Number(x?.GIB) === 1) return;
    if (await gibeGonderildiMi(pool, k.evrakTuru, k.belgeId)) return;
    throw ApiError.badRequest(GAYRI_RESMI_ENGELI);
  }
  /**
   * Başka alana aktarılmış fiş (docs/ALAN_FIS_AKTARIM.md FA3; liste süzgecinin sunucu karşılığı): e-Belgesi aktarıldığı alandan gider.
   * Belgesi bu alandan GİB'e daha önce ulaşmışsa engel yok (durumu ve iptali buradan izlenir). gayriResmiEngeli'nden çağrılır.
   */
  static async aktarilmisEngeli(k: KaynakKimlik, ctx?: DbContext) {
    const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
    const a = await aktarildigiAlan(pool, k.evrakTuru, k.belgeId);
    if (!a || (await gibeGonderildiMi(pool, k.evrakTuru, k.belgeId))) return;
    throw ApiError.badRequest(a.suruyor
      ? `Fiş şu an ${a.hedefDb} alanına aktarılıyor; e-Belgesi o alandan gönderilir.`
      : `Fiş ${a.hedefDb} alanına aktarıldı; e-Belgesi o alandan gönderilir.`);
  }
  static async reserve(k: KaynakKimlik, belgeNo: string, ctx?: DbContext) {
    await this.aktarilmisEngeli(k, ctx); // her gönderim buradan geçer (FA3)
    const pool = await this.pool(ctx);
    try {
      const r = await pool.request().input("key", sql.VarChar(80), kaynakAnahtar(k)).input("no", sql.VarChar(40), belgeNo).query(`
        SET XACT_ABORT ON;
        BEGIN TRANSACTION;
        IF @key LIKE '99:%' AND EXISTS(SELECT 1 FROM dbo.TODVZ_EBELGE_KAYNAK WITH(UPDLOCK,HOLDLOCK)
          WHERE ANAHTAR=LEFT(@key,LEN(@key)-CHARINDEX(':',REVERSE(@key))) AND DURUM='${ESKI_DONEM}')
        BEGIN ROLLBACK; THROW 50004, N'${ESKI_DONEM_ENGELI}', 1; END;
        IF @key LIKE '99:%' AND EXISTS(SELECT 1 FROM dbo.TODVZ_EBELGE_KAYNAK WITH(UPDLOCK,HOLDLOCK)
          WHERE ANAHTAR=LEFT(@key,LEN(@key)-CHARINDEX(':',REVERSE(@key))) AND DURUM<>'HATA')
        BEGIN ROLLBACK; THROW 50003, 'Fiş daha önce işleme alınmış; giden kutusunu kontrol edin.', 1; END;
        IF EXISTS(SELECT 1 FROM dbo.TODVZ_EBELGE_KAYNAK WITH(UPDLOCK,HOLDLOCK) WHERE ANAHTAR=@key)
          UPDATE dbo.TODVZ_EBELGE_KAYNAK SET DURUM='GONDERILIYOR',BELGE_NO=@no,HATA=NULL,TARIH=SYSDATETIME() WHERE ANAHTAR=@key AND DURUM='HATA';
        ELSE INSERT dbo.TODVZ_EBELGE_KAYNAK(ANAHTAR,BELGE_NO,DURUM) VALUES(@key,@no,'GONDERILIYOR');
        DECLARE @n int=@@ROWCOUNT;
        COMMIT;
        SELECT @n n;
      `);
      if (r.recordset[0].n !== 1) throw ApiError.conflict("Kaynak belge daha önce işleme alınmış; durumunu kontrol edin.");
    } catch (e: any) {
      if ([2601,2627,1205].includes(e.number)) throw ApiError.conflict("Kaynak belge başka bir işlem tarafından alındı.");
      if (e.number === 50004) throw ApiError.conflict(ESKI_DONEM_ENGELI);
      throw e;
    }
  }
  static async sonuc(k: KaynakKimlik, durum: string, mesaj: string, ctx?: DbContext) {
    const pool = await this.pool(ctx);
    await pool.request().input("key",sql.VarChar(80),kaynakAnahtar(k)).input("durum",sql.VarChar(30),durum)
      .input("mesaj",sql.NVarChar(2000),mesaj.slice(0,2000)).query(`UPDATE dbo.TODVZ_EBELGE_KAYNAK SET DURUM=@durum,HATA=@mesaj,TARIH=SYSDATETIME() WHERE ANAHTAR=@key`);
    // Perakende fişine geri yazılır (P5): 1 = Gönderildi, diğerlerinde 0. GIB_STATU_KODU'na yazılmaz: canlı veritabanında
    // kolonun tipi farklı olabiliyor (metin yazınca "Conversion failed" verdi, 10.10.2026). Belge ICE'ye gitmiş olabilir;
    // fişe geri yazamamak gönderimi hatalı göstermemeli.
    if (sarrafMi(k) && k.belgeTuru !== 2) { // e-İrsaliye fişin fatura durumunu değiştirmez
      // Sarraf fişine geri yazılır: 1 = Gönderildi; diğerlerinde 0 (reddedilen fiş yeniden gönderilebilsin). Hiç
      // yazılmamış (boş) alan boş kalır: fiş değişmemiş sayılsın, yeniden hazırlamadan tekrar gönderilebilsin.
      try {
        await pool.request().input("id", sql.Int, k.belgeId).input("durum", sql.VarChar(30), durum)
          .query(`UPDATE dbo.TODVZ_SARRAF_FISI SET E_FATURA_DURUMU = CASE WHEN @durum='GONDERILDI' THEN 1 WHEN E_FATURA_DURUMU IS NULL THEN NULL ELSE 0 END WHERE SARRAF_FISI_ID=@id`);
      } catch (err: any) {
        logger.warn(`[e-Belge] Sarraf fişine durum yazılamadı (${k.belgeId}): ${err?.message}`);
      }
      // Fişin belge numarası GİB'e giden numarayla aynı olur (docs/NUMARATOR_YOL_HARITASI.md N2)
      if (durum === "GONDERILDI") {
        try {
          await pool.request().input("id", sql.Int, k.belgeId).input("key", sql.VarChar(80), kaynakAnahtar(k))
            .query(`UPDATE S SET IRSALIYE_NO = RTRIM(R.BELGE_NO) FROM dbo.TODVZ_SARRAF_FISI S JOIN dbo.TODVZ_EBELGE_KAYNAK R ON R.ANAHTAR=@key
              WHERE S.SARRAF_FISI_ID=@id AND NULLIF(RTRIM(R.BELGE_NO),'') IS NOT NULL AND LEN(RTRIM(R.BELGE_NO)) <= 16 AND ISNULL(RTRIM(S.IRSALIYE_NO),'') <> RTRIM(R.BELGE_NO)`);
        } catch (err: any) {
          logger.warn(`[e-Belge] Sarraf fişine belge numarası yazılamadı (${k.belgeId}): ${err?.message}`);
        }
      }
    }
    if (perakendeMi(k)) {
      try {
        await pool.request().input("id", sql.Int, k.belgeId).input("durum", sql.VarChar(30), durum)
          .query(`UPDATE dbo.TODVZ_FATURA SET E_BELGE_DURUMU = CASE WHEN @durum='GONDERILDI' THEN 1 ELSE 0 END WHERE FATURA_ID=@id`);
      } catch (err: any) {
        logger.warn(`[e-Belge] Perakende fişine durum yazılamadı (${k.belgeId}): ${err?.message}`);
      }
    }
  }
}
